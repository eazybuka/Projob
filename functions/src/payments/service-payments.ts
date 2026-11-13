import * as admin from "firebase-admin";
import {requireFeature} from "../shared/features.js";
import * as logger from "firebase-functions/logger";
import axios from "axios";
import {onCall} from "firebase-functions/https";
import {PLATFORM_ACCOUNTS, postJournal} from "./ledger/index.js";
import {PaymentFlaggedError, PurposeHandler, chargeLedgerEntries, fulfillPayment, purposeOf, registerPurposeHandler} from "./fulfillment.js";
import {newPaymentReference} from "./paystack/client.js";
import {resolveCallbackUrl} from "./callback-url.js";
import {guardMoneyCall} from "./guards.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {SERVICE_MAINTENANCE_FEE, computeServicePricing} from "../shared/pricing.js";
import {START_OTP_TTL_MS, generateStartOtp, parseServiceDateTime} from "../shared/scheduling.js";

// Firestore, resolved when called: index.ts initialises the app after these imports load.
const db = () => admin.firestore();


export const initializePayment = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"]},
  async (request: any) => {
    await guardMoneyCall(request, "payment_init");
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      // Paused for launch: refuse new service business even when called directly (AC-07).
      await requireFeature("services", "On-demand services aren't available yet.");

      const userId = request.auth.uid;
      const {requestId, cartIds, email, metadata, origin} = request.data;
      if (!requestId || !email) throw new Error("Missing required payment data: requestId and email are required");

      // Server-authoritative price calculation (AC-1 / Security):
      // Never trust client-supplied amount. Look up the verified service request doc.
      const requestDoc = await db().collection("serviceRequests").doc(requestId).get();
      if (!requestDoc.exists) throw new Error("Service request not found");
      const requestData = requestDoc.data()!;

      if (requestData.userId !== userId) {
        throw new Error("Unauthorized: you do not own this service request");
      }
      if (requestData.status !== "accepted" && requestData.status !== "confirmed") {
        throw new Error(`Cannot pay for request in status '${requestData.status}'`);
      }

      // Pricing formula per Jami standard (booking + VAT + maintenance + flat transport)
      const pricing = computeServicePricing(requestData);
      const bookingFee = pricing.servicesSubtotal;
      const bookingFeeVat = pricing.vatAmount;
      const maintenanceFee = pricing.maintenanceFee;
      const transportCost = pricing.transportFee;
      const authoritativeTotal = pricing.grossTotal;

      const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";
      const paymentReference = newPaymentReference("svc");

      const response = await axios.post(
        "https://api.paystack.co/transaction/initialize",
        {
          email,
          amount: authoritativeTotal * 100, // In kobo
          currency: "NGN",
          reference: paymentReference,
          callback_url: resolveCallbackUrl(origin),
          // Client metadata goes first so it can never override the server's own fields.
          metadata: {
            ...metadata,
            userId, requestId, cartIds: cartIds || requestData.cartIds || [],
            type: "service",
            custom_fields: [{display_name: "Service Request", variable_name: "request_id", value: requestId}],
            bookingFee,
            bookingFeeVat,
            maintenanceFee,
            transportCost,
            authoritativeTotal,
          },
          channels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
        },
        {headers: {"Authorization": `Bearer ${paystackSecretKey}`, "Content-Type": "application/json"}}
      );

      if (response.data.status) {
        await db().collection("payments").doc(response.data.data.reference).set({
          userId, requestId, cartIds: cartIds || requestData.cartIds || [],
          amount: authoritativeTotal,
          reference: response.data.data.reference,
          access_code: response.data.data.access_code,
          status: "pending",
          paymentType: "service",
          purpose: "service",
          amountKobo: Math.round(authoritativeTotal * 100),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        return {
          success: true,
          authorization_url: response.data.data.authorization_url,
          access_code: response.data.data.access_code,
          reference: response.data.data.reference,
          amount: authoritativeTotal,
        };
      } else {
        throw new Error("Failed to initialize payment with Paystack");
      }
    } catch (error: any) {
      logger.error("❌ initializePayment error:", error);
      throw new Error(error.message || "Failed to initialize payment");
    }
  }
);

// =============================================================================
// FUNCTION 8: Verify Paystack Payment + Create Order
//
// On successful payment verification:
//   1. Updates serviceRequests  → status: "confirmed", paymentStatus: "paid"
//   2. Updates incomingBookings → status: "confirmed", paymentStatus: "paid"
//   3. Creates orders/{orderId} document   ← NEW
//   4. Notifies provider of payment
//   5. Deletes cart items
//
// orders document fields:
// ─────────────────────────────────────────────────────────────────────────────
//  bookingId        string   — the requestId, ties back to serviceRequests
//  trackOrderId     string   — the order doc's own Firestore ID.
//                             Use this to navigate to /orders/:trackOrderId
//                             and listen with onSnapshot for realtime updates.
//  orderType        string   — "service" | "event" | "course"
//  orderStatus      string   — "confirmed" | "provider_en_route" |
//                             "service_started" | "completed" | "approved"
//  paymentStatus    string   — "paid"
//  service          object   — { serviceName, subcategoryName, subServiceName,
//                               price, duration, serviceId, subcategoryId, subServiceId }
//  duration         string   — e.g. "2h"
//  totalAmount      number
//  dueDate          Timestamp — parsed from preferredDate + preferredTime
//  preferredDate    string
//  preferredTime    string
//  userId           string
//  userName         string
//  userPhone        string
//  userEmail        string
//  userProfileImage string
//  providerId       string
//  providerName     string
//  providerPhone    string
//  providerEmail    string
//  providerProfileImage string
//  providerRating   number
//  location         string   — userAddress
//  userLocation     object   — { latitude, longitude }
//  paymentReference string
//  additionalNotes  string
//  rating           null     — filled after service approved
//  review           null
//  statusHistory    object   — { confirmed: Timestamp, provider_en_route: Timestamp, ... }
//  createdAt        Timestamp
//  updatedAt        Timestamp
// =============================================================================
/**
 * Fulfil a paid service booking: confirm the request, create the order and
 * its doorstep code, and hold the customer's money in escrow on the ledger.
 * Runs inside fulfillPayment's transaction, whichever of the webhook, the
 * /payment/callback page or the reconciler gets there first.
 * @param {FirebaseFirestore.Transaction} t The fulfilment transaction.
 * @param {HandlerContext} ctx The payment, the Paystack charge and who is fulfilling it.
 * @return {Promise<HandlerOutcome>} The order created, plus post-commit side effects.
 */
const fulfillServicePayment: PurposeHandler = async (t, {db, reference, payment, transaction, source}) => {
  const requestId = String(payment.requestId || "");
  const payerId = String(payment.userId || "");
  if (!requestId || !payerId) throw new PaymentFlaggedError("Service payment is missing its requestId or userId");

  // Booked by the pre-webhook verifyPayment: return that order, post nothing.
  if (payment.orderId) {
    return {result: {requestId, orderId: payment.orderId}};
  }

  const requestRef = db.collection("serviceRequests").doc(requestId);
  // Before the Phase 0 fix, verifyWalletTopUp could credit a service reference to a wallet.
  const legacyWalletTxRef = db.collection("wallets").doc(payerId).collection("transactions").doc(reference);

  // ---- reads ----
  const [requestSnap, legacyWalletTxSnap] = await Promise.all([t.get(requestRef), t.get(legacyWalletTxRef)]);
  const requestData = requestSnap.data();
  if (legacyWalletTxSnap.exists) throw new PaymentFlaggedError("This payment was already credited to a wallet by the old top-up flow");
  if (!requestData) throw new PaymentFlaggedError(`Service request ${requestId} not found`);
  if (requestData.userId !== payerId) throw new PaymentFlaggedError("The service request belongs to someone other than the payer");
  if (requestData.paymentStatus === "paid" && requestData.paymentReference && requestData.paymentReference !== reference) {
    throw new PaymentFlaggedError(`Request ${requestId} was already paid with ${requestData.paymentReference}; this second charge needs a refund`);
  }
  if (requestData.status !== "accepted" && requestData.status !== "confirmed") {
    throw new PaymentFlaggedError(`Request ${requestId} is '${requestData.status}', so it can't be booked; refund or rebook manually`);
  }
  const incomingRef = requestData.acceptedBy ?
    db.collection("users").doc(requestData.acceptedBy).collection("incomingBookings").doc(requestId) :
    null;
  const incomingSnap = incomingRef ? await t.get(incomingRef) : null;

  await postJournal(db, t, {
    journalId: `paystack:charge:${reference}`,
    type: "service_payment",
    description: `Card payment for service request ${requestId}`,
    entries: chargeLedgerEntries(transaction, PLATFORM_ACCOUNTS.escrow.accountId),
    actor: {type: "system", id: `paystack:${source}`},
    refs: {paystackReference: reference, requestId, userId: payerId},
  });

  // Build service object from first service (backward compatibility)
  const pricing = computeServicePricing(requestData);
  const servicesList = pricing.servicesList;
  const firstService = servicesList[0] || {};
  const serviceObject = {
    serviceName: firstService.serviceName || "",
    subcategoryName: firstService.subcategoryName || "",
    subServiceName: firstService.subServiceName || "",
    price: firstService.price || requestData.totalAmount || 0,
    duration: firstService.duration || "",
    serviceId: firstService.serviceId || "",
    subcategoryId: firstService.subcategoryId || "",
    subServiceId: firstService.subServiceId || "",
  };

  // Generate the doorstep start code (stored separately in
  // orderSecrets, not on the order doc — see below).
  const startOtp = generateStartOtp();
  const dueDateTime = parseServiceDateTime(requestData.preferredDate, requestData.preferredTime);

  // The auto-generated orderId IS the trackOrderId.
  // On your client, after payment verifies, navigate to /orders/:orderId
  // and call onSnapshot(doc(db, 'orders', orderId), ...) for realtime tracking.
  const orderRef = db.collection("orders").doc();
  const orderId = orderRef.id;

  // ---- writes ----
  t.update(requestRef, {
    status: "confirmed",
    paymentStatus: "paid",
    paymentReference: reference,
    paymentCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
    providerReminderSent: false,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  if (incomingRef && incomingSnap?.exists) {
    t.update(incomingRef, {
      status: "confirmed",
      paymentStatus: "paid",
      paymentReference: reference,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  t.set(orderRef, {
    bookingId: requestId,
    trackOrderId: orderId,
    orderType: "service",
    orderStatus: "confirmed",
    paymentStatus: "paid",
    services: servicesList,
    service: serviceObject,
    pricing: {
      servicesSubtotal: pricing.servicesSubtotal,
      transportFee: pricing.transportFee,
      vatAmount: pricing.vatAmount,
      maintenanceFee: pricing.maintenanceFee,
      grossTotal: pricing.grossTotal,
      platformCommissionRate: SERVICE_MAINTENANCE_FEE,
      platformCommissionAmount: pricing.platformCommission,
      providerServiceEarnings: pricing.providerServiceEarnings,
      providerTransportEarnings: pricing.transportFee,
      providerTotalPayout: pricing.providerTotalPayout,
    },
    startOtpVerified: false,
    duration: firstService.duration || "",
    totalAmount: pricing.grossTotal,
    dueDate: dueDateTime ? admin.firestore.Timestamp.fromDate(dueDateTime) : null,
    preferredDate: requestData.preferredDate || null,
    preferredTime: requestData.preferredTime || null,
    userId: requestData.userId,
    userName: requestData.userName || "",
    userPhone: requestData.userPhone || "",
    userEmail: requestData.userEmail || "",
    userProfileImage: requestData.userProfileImage || "",
    providerId: requestData.acceptedBy || "",
    providerName: requestData.acceptedByName || "",
    providerPhone: requestData.acceptedByPhone || "",
    providerEmail: requestData.acceptedByEmail || "",
    providerProfileImage: requestData.acceptedByProfileImage || "",
    providerRating: requestData.acceptedByRating || 0,
    location: requestData.userAddress || "",
    userLocation: requestData.userLocation || null,
    paymentReference: reference,
    ledgerJournalId: `paystack:charge:${reference}`,
    additionalNotes: requestData.additionalNotes || "",
    rating: null,
    review: null,
    statusHistory: {
      confirmed: admin.firestore.FieldValue.serverTimestamp(),
    },
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Doorstep code lives in its own collection, readable only by the
  // customer (see db().rules) — the order doc itself is readable
  // by the assigned provider too, so the code can't live there.
  t.set(db.collection("orderSecrets").doc(orderId), {
    startOtp,
    startOtpExpiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + START_OTP_TTL_MS),
    startOtpAttempts: 0,
    userId: requestData.userId,
  });

  const afterCommit = async () => {
    logger.log(`✅ Order created: ${orderId} for request ${requestId}`);

    // Seed shared conversation thread so it appears in Inbox immediately
    if (requestData.acceptedBy) {
      await db.collection("conversations").doc(orderId).set({
        orderId,
        participants: [requestData.userId, requestData.acceptedBy],
        userId: requestData.userId,
        userName: requestData.userName || "Client",
        userProfileImage: requestData.userProfileImage || "",
        expertId: requestData.acceptedBy,
        expertName: requestData.acceptedByName || "Service Specialist",
        expertProfileImage: requestData.acceptedByProfileImage || "",
        title: firstService.serviceName || "Service Booking",
        lastMessage: "",
        lastMessageAt: null,
        lastSenderId: "",
        readBy: [],
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, {merge: true}).catch((e) => logger.warn("Conversation seeding error:", e));

      await sendInAppNotificationAndPush(requestData.acceptedBy, {
        title: "💰 New Confirmed Order!",
        body: `${requestData.userName} has completed payment. Your order is confirmed!`,
        category: "order",
        type: "payment_confirmed",
        link: `/bookings/services/${orderId}`,
        data: {requestId, orderId, type: "payment_confirmed", click_action: "OPEN_ORDER_DETAILS"},
      }).catch((e) => logger.warn("Provider order notification error:", e));
    }

    await sendInAppNotificationAndPush(requestData.userId, {
      title: "🎉 Payment Successful!",
      body: "Your booking payment has been confirmed. You can now track your order live.",
      category: "order",
      type: "order_confirmed",
      link: `/order/${orderId}`,
      data: {requestId, orderId, type: "order_confirmed", click_action: "OPEN_ORDER_DETAILS"},
    }).catch((e) => logger.warn("Client order notification error:", e));

    // Delete cart items
    const cartIds = payment.cartIds;
    const cartIdsArray: string[] = Array.isArray(cartIds) ? cartIds : (cartIds ? String(cartIds).split(",") : []);
    await Promise.all(cartIdsArray.map((id: string) => db.collection("cart").doc(id.trim()).delete()));
  };

  return {result: {requestId, orderId}, paymentFields: {orderId}, afterCommit};
};

registerPurposeHandler("service", fulfillServicePayment);

export const verifyPayment = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"]},
  async (request) => {
    await guardMoneyCall(request, "payment_verify");
    try {
      if (!request.auth) throw new Error("User must be authenticated");

      const {reference} = request.data;
      if (!reference) throw new Error("Payment reference is required");

      // Only the payer can redeem their reference, and only as a service
      // booking — one Paystack charge must never be redeemable through two
      // different verify functions.
      const paymentDoc = await db().collection("payments").doc(reference).get();
      if (!paymentDoc.exists) throw new Error("Payment record not found");
      const paymentData = paymentDoc.data()!;
      if (paymentData.userId !== request.auth.uid) {
        throw new Error("Unauthorized: this payment belongs to another user");
      }
      if (purposeOf(paymentData) !== "service") {
        throw new Error("This reference is not a service payment");
      }

      // The webhook usually got here first; this is the browser's fallback.
      const outcome = await fulfillPayment(db(), reference, "callback");
      if (outcome.status === "fulfilled" || outcome.status === "already_fulfilled") {
        const {requestId, orderId} = outcome.result as {requestId: string; orderId: string};
        return {
          success: true,
          message: outcome.status === "fulfilled" ? "Payment verified successfully" : "Payment already verified",
          requestId,
          orderId, // ← use this to navigate: navigate(`/orders/${orderId}`)
          trackOrderId: orderId,
        };
      }
      if (outcome.status === "flagged") {
        throw new Error("We received your payment but couldn't confirm the booking automatically. Our team has been alerted and will contact you.");
      }
      throw new Error("Payment verification failed");
    } catch (error: any) {
      logger.error("❌ verifyPayment error:", error);
      throw new Error(error.message || "Failed to verify payment");
    }
  }
);
