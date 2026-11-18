import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import axios from "axios";
import {onCall} from "firebase-functions/https";
import {PLATFORM_ACCOUNTS, postJournal} from "./ledger/index.js";
import {PaymentFlaggedError, PurposeHandler, chargeLedgerEntries, fulfillPayment, purposeOf, registerPurposeHandler} from "./fulfillment.js";
import {newPaymentReference} from "./paystack/client.js";
import {resolveCallbackUrl} from "./callback-url.js";
import {guardMoneyCall, treasuryError} from "./guards.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {emailConsultationBooked} from "../shared/booking-emails.js";
import {expertPrivateRef, expertUpcomingConsultations} from "../shared/expert-private.js";
import {START_OTP_TTL_MS, generateStartOtp, toWatInstant, curfewViolation} from "../shared/scheduling.js";

// Firestore, resolved when called: index.ts initialises the app after these imports load.
const db = () => admin.firestore();

/**
 * Refuse a slot that can't be booked, before any money moves. Card checkout
 * (initializeConsultationPayment) and wallet checkout (payWithWallet) both call this:
 *  - physical consultations must start by 10 PM (online is unrestricted);
 *  - the window must not overlap a consultation the expert has already booked.
 * The booking page's finalized session type wins; falls back to the dialog preference.
 * @param {any} requestData The accepted consultationRequests document.
 * @param {any} metadata The booking page's choices: sessionType, preferredDate, preferredTime.
 * @param {admin.firestore.Firestore} firestore The database.
 */
export async function assertConsultationSlotBookable(requestData: any, metadata: any, firestore: admin.firestore.Firestore): Promise<void> {
  const sessionType = metadata?.sessionType || requestData.preferences?.sessionType || "physical";
  if (sessionType === "physical") {
    const violation = curfewViolation(metadata?.preferredDate || "", metadata?.preferredTime || "", "start-by");
    if (violation) throw new Error(violation);
  }

  const newStart = toWatInstant(metadata?.preferredDate || "", metadata?.preferredTime || "");
  // Every booking needs a real start, and one that hasn't passed (BUG-041). The curfew check above
  // already refused past times, but only for in-person sessions: an online slot in the past made
  // the expert "late" (25% back to the client) the moment they joined, or a no-show (full refund,
  // expert strike) once the window was over. Same 5-minute allowance as curfewViolation.
  if (!newStart) throw new Error("Please pick a valid date and time for the session.");
  if (newStart.getTime() < Date.now() - 5 * 60 * 1000) {
    throw new Error("That time has already passed. Pick a later time.");
  }
  const newHours = Number(requestData.preferences?.hours) || 1;
  const newEnd = newStart.getTime() + newHours * 3600 * 1000;
  // Bookings live on the expert's private doc (they hold client details).
  const upcoming: any[] = await expertUpcomingConsultations(requestData.acceptedBy, firestore);
  const overlaps = upcoming.some((c) => {
    if (c.status === "cancelled") return false;
    const existingStart = toWatInstant(c.preferredDate || "", c.preferredTime || "");
    if (!existingStart) return false;
    const existingEnd = existingStart.getTime() + (Number(c.hours) || 1) * 3600 * 1000;
    return newStart.getTime() < existingEnd && existingStart.getTime() < newEnd;
  });
  if (overlaps) {
    throw new Error("This expert already has a booking that overlaps your selected time. Please choose a different time.");
  }
}


export const initializeConsultationPayment = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"]},
  async (request: any) => {
    await guardMoneyCall(request, "payment_init");
    try {
      if (!request.auth) throw new Error("User must be authenticated");

      const userId = request.auth.uid;
      const {requestId, email, metadata, origin} = request.data;

      if (!requestId || !email) {
        throw new Error("Missing required fields: requestId, email");
      }

      // Load the accepted request; the price comes from it, never from the
      // client (AC-2). Verify ownership and that an expert has accepted.
      const requestDoc = await db().collection("consultationRequests").doc(requestId).get();
      if (!requestDoc.exists) throw new Error("Consultation request not found");
      const requestData = requestDoc.data()!;

      if (requestData.userId !== userId) {
        throw new Error("Unauthorized: this consultation request is not yours");
      }
      if (requestData.status !== "accepted" || !requestData.acceptedBy) {
        throw new Error("This request has not been accepted by an expert yet");
      }

      const quotedAmount = requestData.quotedAmount;
      if (typeof quotedAmount !== "number" || quotedAmount <= 0) {
        throw new Error("This request has no valid quote; cannot take payment");
      }

      // Curfew and double-booking: the last checkpoint before money moves, and the
      // earliest point preferredDate/preferredTime are known (chosen after acceptance).
      // Throws before any Paystack init, so no payment is created for an invalid booking.
      await assertConsultationSlotBookable(requestData, metadata, db());

      // Reuse an existing unconsumed payment attempt instead of minting a new
      // Paystack transaction on every call — a double-click or retry would
      // otherwise create a second real charge with no refund path. Paystack
      // authorization URLs stay valid for ~20 min, so only reuse one that's
      // still fresh; otherwise fall through and initialize a new one.
      const PAYMENT_REUSE_WINDOW_MS = 15 * 60 * 1000;
      const existingPending = await db().collection("payments")
        .where("requestId", "==", requestId)
        .where("status", "==", "pending")
        .where("paymentType", "==", "consultation")
        .get();
      for (const doc of existingPending.docs) {
        const p = doc.data();
        const createdMs = p.createdAt?.toMillis?.();
        if (typeof createdMs === "number" && Date.now() - createdMs < PAYMENT_REUSE_WINDOW_MS && p.authorization_url) {
          return {
            success: true,
            authorization_url: p.authorization_url,
            access_code: p.access_code,
            reference: p.reference,
          };
        }
      }

      const expertId = requestData.acceptedBy;
      const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";
      const reference = newPaymentReference("consultation");

      const response = await axios.post(
        "https://api.paystack.co/transaction/initialize",
        {
          email,
          amount: quotedAmount * 100, // kobo, from the stored quote only
          currency: "NGN",
          reference,
          callback_url: resolveCallbackUrl(origin),
          // Client metadata goes first so it can never override the server's own fields.
          metadata: {
            ...metadata,
            userId,
            requestId,
            expertId,
            paymentType: "consultation",
            custom_fields: [
              {
                display_name: "Consultation Request",
                variable_name: "request_id",
                value: requestId,
              },
            ],
          },
          channels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
        },
        {
          headers: {
            "Authorization": `Bearer ${paystackSecretKey}`,
            "Content-Type": "application/json",
          },
        }
      );

      if (response.data.status) {
        // Persist payment record for verification later
        await db().collection("payments").doc(reference).set({
          userId,
          requestId,
          expertId,
          amount: quotedAmount,
          reference,
          access_code: response.data.data.access_code,
          authorization_url: response.data.data.authorization_url,
          status: "pending",
          paymentType: "consultation",
          purpose: "consultation",
          amountKobo: Math.round(quotedAmount * 100),
          // What the booking page chose; fulfilment reads it from here, not
          // from Paystack metadata.
          booking: {
            sessionType: String(metadata?.sessionType || requestData.preferences?.sessionType || "physical"),
            preferredDate: String(metadata?.preferredDate || ""),
            preferredTime: String(metadata?.preferredTime || ""),
            address: String(metadata?.address || ""),
            contactNumber: String(metadata?.contactNumber || ""),
            userName: String(metadata?.userName || ""),
            email: String(email || ""),
            userLocation: metadata?.userLocation || null,
          },
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        return {
          success: true,
          authorization_url: response.data.data.authorization_url,
          access_code: response.data.data.access_code,
          reference,
        };
      } else {
        throw new Error("Failed to initialize consultation payment with Paystack");
      }
    } catch (error: any) {
      // treasuryError logs it and keeps the message: a plain Error reaches the app as "INTERNAL" (BUG-047).
      throw treasuryError("initializeConsultationPayment", error);
    }
  }
);


/**
 * Fulfil a paid consultation: create the order the client tracks, its
 * doorstep code, confirm the request, queue it on the expert's dashboard,
 * and hold the money in escrow on the ledger.
 * @param {FirebaseFirestore.Transaction} t The fulfilment transaction.
 * @param {HandlerContext} ctx The payment, the Paystack charge and who is fulfilling it.
 * @return {Promise<HandlerOutcome>} The booking created, plus post-commit side effects.
 */
const fulfillConsultationPayment: PurposeHandler = async (t, {db, reference, payment, transaction, source}) => {
  const requestId = String(payment.requestId || "");
  const userId = String(payment.userId || "");
  const expertId = String(payment.expertId || "");
  if (!requestId || !userId || !expertId) {
    throw new PaymentFlaggedError("Consultation payment is missing its requestId, userId or expertId");
  }

  // Booked by the pre-webhook verifyConsultationPayment.
  if (payment.bookingId) {
    return {result: {requestId, bookingId: payment.bookingId, orderId: payment.bookingId}};
  }

  const requestRef = db.collection("consultationRequests").doc(requestId);
  const expertRef = db.collection("field-experts").doc(expertId);

  // ---- reads ----
  const [preSnap, expertSnap, userSnap] = await Promise.all([
    t.get(requestRef),
    t.get(expertRef),
    t.get(db.collection("users").doc(userId)),
  ]);
  const preData = preSnap.data();
  if (!preData) throw new PaymentFlaggedError(`Consultation request ${requestId} not found`);
  if (preData.userId !== userId) throw new PaymentFlaggedError("The consultation request belongs to someone other than the payer");
  if (preData.bookingId) {
    if (preData.paymentReference === reference) {
      return {result: {requestId, bookingId: preData.bookingId, orderId: preData.bookingId}, paymentFields: {bookingId: preData.bookingId}};
    }
    throw new PaymentFlaggedError(
      `Consultation ${requestId} was already paid with ${preData.paymentReference}; this second charge needs a refund`
    );
  }
  if (preData.status !== "accepted") {
    throw new PaymentFlaggedError(`Consultation ${requestId} is '${preData.status}', so it can't be booked; refund or rebook manually`);
  }

  await postJournal(db, t, {
    journalId: `paystack:charge:${reference}`,
    type: "consultation_payment",
    description: `Card payment for consultation ${requestId}`,
    entries: chargeLedgerEntries(transaction, PLATFORM_ACCOUNTS.escrow.accountId),
    actor: {type: "system", id: `paystack:${source}`},
    refs: {paystackReference: reference, requestId, userId, expertId},
  });

  const expertData = expertSnap.data() || {};
  const userData = userSnap.data() || {};
  // Booking details saved server-side at init; older payments only have them in Paystack metadata.
  const meta: any = {...transaction.metadata, ...(payment.booking || {})};

  const hours: number = preData.preferences?.hours || 0;
  const ratePerHour: number = preData.ratePerHour || 0;
  const subtotal: number = preData.quotedSubtotal || 0;
  const vat: number = preData.quotedVat || 0;
  const totalAmount: number = preData.quotedAmount || payment.amount || 0;
  // Booking-page choice wins; falls back to the dialog preference.
  const sessionType: "online" | "physical" =
    (meta.sessionType || preData.preferences?.sessionType) === "online" ? "online" : "physical";
  const preferredDate = meta.preferredDate || "";
  const preferredTime = meta.preferredTime || "";

  // sessionEndsAt = preferred start (WAT) + booked hours. Drives the
  // time-based review unlock (AC-10).
  const startInstant = toWatInstant(preferredDate, preferredTime);
  const sessionEndsAt = startInstant ?
    admin.firestore.Timestamp.fromMillis(startInstant.getTime() + hours * 60 * 60 * 1000) :
    null;

  const clientName = userData.firstName ?
    `${userData.firstName} ${userData.lastName || ""}`.trim() :
    meta.userName || preData.userName || "";
  const expertName = expertData.userName || preData.acceptedByName || "Your expert";

  const bookingRef = db.collection("orders").doc();
  const bookingId = bookingRef.id;
  const startOtp = generateStartOtp();

  // ---- writes ----
  // Create the consultation order the user tracks under Orders.
  t.set(bookingRef, {
    bookingId: requestId,
    requestId,
    trackOrderId: bookingId,
    orderType: "consultation",
    orderStatus: "confirmed",
    paymentStatus: "paid",
    status: "confirmed",
    startOtpVerified: false,

    // Display fields the Orders → Consultations table reads.
    consultationName: preData.expertiseType || "Consultation",
    mode: sessionType,
    duration: `${hours} ${hours === 1 ? "hour" : "hours"}`,
    date: preferredDate,
    time: preferredTime,

    // Money (from the request quote snapshot; nothing re-rounds).
    hours,
    ratePerHour,
    subtotal,
    vat,
    // The expert's payout is 85% of `subtotal` plus this (consultationExpertPayout).
    transportFee: Number(preData.transportFee) || 0,
    maintenanceFee: Number(preData.maintenanceFee) || 0,
    totalAmount,
    amount: totalAmount,

    sessionType,
    sessionEndsAt,
    preferredDate,
    preferredTime,
    address: meta.address || "",
    userLocation: meta.userLocation || userData.location || null,
    contactNumber: meta.contactNumber || userData.phoneNumber || "",

    userId,
    userName: clientName,
    userEmail: userData.email || meta.email || "",
    userPhone: userData.phoneNumber || meta.contactNumber || "",
    userProfileImage: userData.profileImage || "",

    expertId,
    expertName,
    expertPhone: expertData.phoneNumber || "",
    expertProfileImage: expertData.profileImage || "",
    expertBio: expertData.bio || "",
    expertiseType: preData.expertiseType || "",

    // Mirror the expert as the "provider" so the expert/provider app —
    // which reads the orders collection keyed on providerId, exactly like
    // a service order — can see the booked consultation. Keep both id
    // fields for compatibility.
    providerId: expertId,
    providerName: expertName,
    providerPhone: expertData.phoneNumber || "",
    providerProfileImage: expertData.profileImage || "",
    providerBio: expertData.bio || "",
    providerRating: expertData.rating || 0,
    providerLocation: expertData.location || null,

    paymentReference: reference,
    ledgerJournalId: `paystack:charge:${reference}`,
    rating: null,
    review: null,
    ratedAt: null,
    statusHistory: {
      confirmed: admin.firestore.FieldValue.serverTimestamp(),
    },
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Doorstep code lives in orderSecrets (customer-only), not on the order.
  t.set(db.collection("orderSecrets").doc(bookingId), {
    startOtp,
    startOtpExpiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + START_OTP_TTL_MS),
    startOtpAttempts: 0,
    userId,
  });

  // Confirm the request and stamp the bookingId (request-level guard).
  t.update(requestRef, {
    status: "confirmed",
    paymentStatus: "paid",
    bookingId,
    paymentReference: reference,
    paymentCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Feed the expert's booking queue (the double-booking check reads it). It
  // holds the client's address and phone, so it goes on the private doc, never
  // the public field-experts profile.
  if (expertSnap.exists) {
    t.set(expertPrivateRef(expertId, db), {
      upcomingConsultations: admin.firestore.FieldValue.arrayUnion({
        bookingId,
        requestId,
        userId,
        userName: clientName,
        expertiseType: preData.expertiseType || "",
        hours,
        sessionType,
        totalAmount,
        preferredDate,
        preferredTime,
        address: meta.address || "",
        contactNumber: meta.contactNumber || "",
        paymentReference: reference,
        status: "upcoming",
        createdAt: new Date().toISOString(),
      }),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, {merge: true});
  }

  const afterCommit = async () => {
    logger.log(`✅ Consultation booking created: ${bookingId} for expert ${expertId}`);

    // Seed shared conversation thread so it appears in Inbox immediately
    await db.collection("conversations").doc(requestId).set({
      requestId,
      orderId: bookingId,
      participants: [userId, expertId],
      userId,
      userName: clientName,
      userProfileImage: userData.profileImage || "",
      expertId,
      expertName,
      expertProfileImage: expertData.profileImage || "",
      title: preData.expertiseType || "Consultation",
      lastMessage: "",
      lastMessageAt: null,
      lastSenderId: "",
      readBy: [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, {merge: true}).catch((e) => logger.warn("Conversation seeding error:", e));

    await sendInAppNotificationAndPush(expertId, {
      title: "📅 New Consultation Booked!",
      body: `${clientName || "A client"} booked a ${hours}-hour ${sessionType} consultation with you.`,
      category: "consultation",
      type: "consultation_booked",
      link: "/field-experts/consultations",
      data: {bookingId, requestId, userId, type: "consultation_booked", click_action: "OPEN_CONSULTATION_DETAILS"},
    }).catch((e) => logger.warn("Expert notification error:", e));

    await sendInAppNotificationAndPush(userId, {
      title: "📅 Consultation Confirmed!",
      body: `Your ${hours}-hour ${sessionType} consultation with ${expertName} is confirmed.`,
      category: "consultation",
      type: "consultation_confirmed",
      link: `/order/consultation/${requestId}`,
      data: {bookingId, requestId, expertId, type: "consultation_confirmed", click_action: "OPEN_CONSULTATION_DETAILS"},
    }).catch((e) => logger.warn("Client notification error:", e));
    await emailConsultationBooked({
      userId, expertId, requestId, clientName, expertName, hours, sessionType,
      preferredDate, preferredTime: String(preferredTime || ""), totalAmount, address: String(meta.address || ""),
    });
  };

  return {result: {requestId, bookingId, orderId: bookingId}, paymentFields: {bookingId}, afterCommit};
};

registerPurposeHandler("consultation", fulfillConsultationPayment);

export const verifyConsultationPayment = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"]},
  async (request: any) => {
    await guardMoneyCall(request, "payment_verify");
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      const {reference} = request.data;
      if (!reference) throw new Error("Payment reference is required");

      const paymentDoc = await db().collection("payments").doc(reference).get();
      if (!paymentDoc.exists) throw new Error("Consultation payment record not found");
      const paymentData = paymentDoc.data()!;
      if (paymentData.userId !== request.auth.uid) throw new Error("Unauthorized: this payment belongs to another user");
      if (purposeOf(paymentData) !== "consultation") throw new Error("This reference is not a consultation payment");

      // The webhook usually got here first; this is the browser's fallback.
      const outcome = await fulfillPayment(db(), reference, "callback");
      if (outcome.status === "fulfilled" || outcome.status === "already_fulfilled") {
        const {bookingId} = outcome.result as {bookingId: string};
        return {
          success: true,
          message: outcome.status === "fulfilled" ? "Consultation payment verified successfully" : "Payment already verified",
          orderId: bookingId,
          bookingId,
          trackOrderId: bookingId,
        };
      }
      if (outcome.status === "flagged") {
        throw new Error("We received your payment but couldn't confirm the booking automatically. Our team has been alerted and will contact you.");
      }
      throw new Error("Payment verification failed — transaction not successful");
    } catch (error: any) {
      // treasuryError logs it and keeps the message: a plain Error reaches the app as "INTERNAL" (BUG-047).
      throw treasuryError("verifyConsultationPayment", error);
    }
  }
);
