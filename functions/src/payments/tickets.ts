import * as crypto from "crypto";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {naira, sendUserEmail} from "../shared/email.js";
import axios from "axios";
import {onCall} from "firebase-functions/https";
import {PLATFORM_ACCOUNTS, postJournal} from "./ledger/index.js";
import {PaymentFlaggedError, PurposeHandler, chargeLedgerEntries, fulfillPayment, purposeOf, registerPurposeHandler} from "./fulfillment.js";
import {newPaymentReference} from "./paystack/client.js";
import {resolveCallbackUrl} from "./callback-url.js";
import {guardMoneyCall, verifyAdminAuth, treasuryError} from "./guards.js";

// Firestore, resolved when called: index.ts initialises the app after these imports load.
const db = () => admin.firestore();

/** Most tickets of one tier in one order, when the tier sets no `maxPerOrder` (the provider form allows 1-100). */
export const MAX_TICKETS_PER_TIER = 100;

/**
 * The most of this tier one order may take: the organiser's `maxPerOrder`, capped at MAX_TICKETS_PER_TIER.
 * @param {any} tier The ticket tier from the event document.
 * @return {number} The per-order limit.
 */
function tierOrderLimit(tier: any): number {
  const set = Number(tier?.maxPerOrder);
  return Number.isInteger(set) && set >= 1 ? Math.min(set, MAX_TICKETS_PER_TIER) : MAX_TICKETS_PER_TIER;
}

/**
 * Check a client-supplied ticket quantity. Prices are multiplied by it and tickets are issued
 * in a `for (q < quantity)` loop, so a fraction would be charged pro rata but still issue a
 * whole ticket, and a negative would cancel out the price of other tiers in the same order.
 * @param {unknown} raw The quantity the client sent.
 * @param {any} tier The ticket tier it is for.
 * @return {number} The quantity, a whole number from 1 to the tier's per-order limit.
 */
export function checkTicketQuantity(raw: unknown, tier: any): number {
  const qty = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  const name = tier?.name || "this tier";
  if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1) {
    throw new Error(`Choose a whole number of tickets for ${name}, at least 1`);
  }
  const limit = tierOrderLimit(tier);
  if (qty > limit) throw new Error(`You can take at most ${limit} ticket(s) for ${name} in one order`);
  return qty;
}


// ============================================================================
// EVENT & TICKETING SYSTEM: PAYMENTS, TICKETS & GATE CHECK-IN
// ============================================================================

export const initializeTicketPayment = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true},
  async (request: any) => {
    await guardMoneyCall(request, "payment_init");
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      const userId = request.auth.uid;
      const {eventId, selectedTiers, email, origin, attendeeDetails} = request.data;

      if (!eventId || !email || !selectedTiers || !Array.isArray(selectedTiers) || selectedTiers.length === 0) {
        throw new Error("Missing required parameters: eventId, email, selectedTiers");
      }

      const eventDoc = await db().collection("events").doc(eventId).get();
      if (!eventDoc.exists) throw new Error("Event not found");
      const eventData = eventDoc.data()!;

      if (eventData.status !== "published" && eventData.status !== "Active") {
        throw new Error("This event is pending admin review and cannot accept ticket purchases yet.");
      }

      // Calculate totals and validate stock
      let subtotal = 0;
      let totalQuantity = 0;
      const orderItems: any[] = [];
      const availableTiers = eventData.ticketTiers || [];

      const seenTiers = new Set<string>();
      for (const item of selectedTiers) {
        const tier = availableTiers.find((t: any) => t.id === item?.tierId);
        if (!tier) throw new Error(`Ticket tier '${item?.tierId}' not found`);
        // One line per tier: stock is checked per line, so a repeated tier could oversell.
        if (seenTiers.has(tier.id)) throw new Error(`${tier.name || "A ticket tier"} is listed twice in this order`);
        seenTiers.add(tier.id);
        const quantity = checkTicketQuantity(item.quantity, tier);
        if ((Number(tier.remainingStock) || 0) < quantity) {
          throw new Error(`Not enough tickets remaining for ${tier.name}`);
        }
        const unitPrice = Number(tier.price) || 0;
        const itemSubtotal = unitPrice * quantity;
        subtotal += itemSubtotal;
        totalQuantity += quantity;

        orderItems.push({
          tierId: tier.id,
          tierName: tier.name,
          unitPrice,
          quantity,
          subtotal: itemSubtotal,
        });
      }

      if (totalQuantity <= 0) throw new Error("Please select at least 1 ticket");

      // Platform fee (5%) and VAT (7.5%)
      const platformFee = Math.round(subtotal * 0.05);
      const vat = Math.round((subtotal + platformFee) * 0.075);
      const grandTotal = subtotal + platformFee + vat;

      if (grandTotal <= 0) {
        throw new Error("This order has no paid items. Please use claimFreeTicket.");
      }

      const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";
      const reference = newPaymentReference("ticket");

      const response = await axios.post(
        "https://api.paystack.co/transaction/initialize",
        {
          email,
          amount: grandTotal * 100, // in kobo
          currency: "NGN",
          reference,
          callback_url: resolveCallbackUrl(origin),
          metadata: {
            userId,
            eventId,
            providerId: eventData.providerId || eventData.userId || "",
            eventTitle: eventData.title || eventData.eventName || "Event",
            paymentType: "ticket",
            orderItems,
            totalQuantity,
            subtotal,
            platformFee,
            vat,
            grandTotal,
            attendeeDetails: attendeeDetails || {},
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
        await db().collection("payments").doc(reference).set({
          userId,
          eventId,
          providerId: eventData.providerId || eventData.userId || "",
          amount: grandTotal,
          subtotal,
          platformFee,
          vat,
          reference,
          selectedTiers: orderItems,
          totalQuantity,
          attendeeDetails: attendeeDetails || {},
          access_code: response.data.data.access_code,
          status: "pending",
          paymentType: "ticket",
          purpose: "ticket",
          amountKobo: Math.round(grandTotal * 100),
          grandTotal,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        return {
          success: true,
          authorization_url: response.data.data.authorization_url,
          access_code: response.data.data.access_code,
          reference,
        };
      } else {
        throw new Error("Failed to initialize ticket payment with Paystack");
      }
    } catch (error: any) {
      // treasuryError logs it and keeps the message: a plain Error reaches the app as "INTERNAL" (BUG-047).
      throw treasuryError("initializeTicketPayment", error);
    }
  }
);


/**
 * Tell the buyer their tickets are ready (in the app, plus an email with the
 * codes they'll be asked for at the door) and the organiser that tickets sold.
 * Never throws: the tickets exist whatever happens here.
 * @param {object} o The order: buyer, organiser, event, quantity, total and ticket codes.
 */
async function tellTicketsIssued(o: {
  userId: string; providerId: string; orderId: string; eventId: string; eventTitle: string;
  totalQuantity: number; grandTotal: number; startDateTime: string; venue: string; codes: string[];
}): Promise<void> {
  const qty = `${o.totalQuantity} ticket${o.totalQuantity === 1 ? "" : "s"}`;
  const paid = o.grandTotal > 0 ? naira(o.grandTotal) : "Free";
  await sendInAppNotificationAndPush(o.userId, {
    title: "🎟️ Your tickets are ready",
    body: `${qty} for ${o.eventTitle}. Show the QR code at the entrance.`,
    category: "order", type: "event_tickets_issued", link: `/order/event/${o.orderId}`,
    data: {type: "event_tickets_issued", orderId: o.orderId, eventId: o.eventId},
  }).catch((e) => logger.warn("Ticket buyer notification error:", e));
  if (o.providerId && o.providerId !== o.userId) {
    await sendInAppNotificationAndPush(o.providerId, {
      title: "🎟️ Tickets sold",
      body: `Someone got ${qty} for ${o.eventTitle}${o.grandTotal > 0 ? ` (${paid})` : ""}.`,
      category: "order", type: "event_tickets_sold", link: `/events/event-details/${o.eventId}`,
      data: {type: "event_tickets_sold", orderId: o.orderId, eventId: o.eventId},
    }).catch((e) => logger.warn("Ticket organiser notification error:", e));
  }
  const when = o.startDateTime ? new Date(o.startDateTime) : null;
  await sendUserEmail(o.userId, {
    subject: `Your tickets for ${o.eventTitle}`,
    title: "Your tickets are ready",
    emoji: "🎟️",
    paragraphs: [
      `You have ${qty} for ${o.eventTitle}.`,
      "Open the app at the entrance to show your QR code. If you can't, give the ticket code below.",
    ],
    details: [
      ["Event", o.eventTitle],
      ...(when && !isNaN(when.getTime()) ?
        [["When", when.toLocaleString("en-NG", {dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos"})] as [string, string]] : []),
      ["Where", o.venue],
      ["Paid", paid],
      ["Order", o.orderId],
      ...o.codes.map((c, i) => [`Ticket ${i + 1}`, c] as [string, string]),
    ],
    cta: {label: "View your tickets", path: `/order/event/${o.orderId}`, app: "user"},
  });
}

/**
 * Fulfil a paid ticket order: take the tickets out of stock, create the
 * order, one QR pass per ticket and the host's attendee rows, and hold the
 * money in escrow on the ledger.
 * @param {FirebaseFirestore.Transaction} t The fulfilment transaction.
 * @param {HandlerContext} ctx The payment, the Paystack charge and who is fulfilling it.
 * @return {Promise<HandlerOutcome>} The ticket order created.
 */
const fulfillTicketPayment: PurposeHandler = async (t, {db, reference, payment, transaction, source}) => {
  const userId = String(payment.userId || "");
  const eventId = String(payment.eventId || "");
  if (!userId || !eventId) throw new PaymentFlaggedError("Ticket payment is missing its userId or eventId");

  // Issued by the pre-webhook verifyTicketPayment.
  if (payment.orderId) {
    return {result: {orderId: payment.orderId, eventId}};
  }

  const selectedTiers: any[] = Array.isArray(payment.selectedTiers) ? payment.selectedTiers : [];
  const attendeeDetails: any = payment.attendeeDetails || {};
  const totalQuantity = Number(payment.totalQuantity) || selectedTiers.reduce((n, it) => n + (Number(it.quantity) || 0), 0);
  const subtotal = Number(payment.subtotal) || 0;
  const platformFee = Number(payment.platformFee) || 0;
  const vat = Number(payment.vat) || 0;
  const grandTotal = transaction.amountKobo / 100;
  const providerIdFromPayment = String(payment.providerId || "");
  if (selectedTiers.length === 0 || totalQuantity <= 0) throw new PaymentFlaggedError("Ticket payment has no tickets on it");

  const eventRef = db.collection("events").doc(eventId);

  // ---- reads ----
  const [eventSnap, userSnap] = await Promise.all([t.get(eventRef), t.get(db.collection("users").doc(userId))]);
  const eventData = eventSnap.data();
  if (!eventData) throw new PaymentFlaggedError(`Event ${eventId} not found; this charge needs a refund`);

  // Never oversell: if a tier sold out while this buyer was paying, refund instead.
  const tiers: any[] = eventData.ticketTiers || [];
  // A pending payment made before quantities were checked at checkout could carry a fraction,
  // a negative or a repeated tier; the charge doesn't match the tickets, so an admin refunds it.
  const lineTiers = selectedTiers.map((item) => String(item?.tierId));
  if (new Set(lineTiers).size !== lineTiers.length) {
    throw new PaymentFlaggedError("Ticket payment lists a tier twice; this charge needs a refund");
  }
  for (const item of selectedTiers) {
    const quantity = Number(item?.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new PaymentFlaggedError(`Ticket payment has an invalid quantity (${item?.quantity}); this charge needs a refund`);
    }
  }
  for (const item of selectedTiers) {
    const tier = tiers.find((tt: any) => tt.id === item.tierId);
    if (!tier) throw new PaymentFlaggedError(`Ticket tier '${item.tierId}' no longer exists; this charge needs a refund`);
    if ((Number(tier.remainingStock) || 0) < (Number(item.quantity) || 0)) {
      throw new PaymentFlaggedError(`${tier.name || "A ticket tier"} sold out while this buyer was paying; this charge needs a refund`);
    }
  }

  await postJournal(db, t, {
    journalId: `paystack:charge:${reference}`,
    type: "ticket_payment",
    description: `Card payment for ${totalQuantity} ticket(s) to event ${eventId}`,
    entries: chargeLedgerEntries(transaction, PLATFORM_ACCOUNTS.escrow.accountId),
    actor: {type: "system", id: `paystack:${source}`},
    refs: {paystackReference: reference, eventId, userId},
  });

  const userData = userSnap.data() || {};
  const buyerName = userData.firstName ?
    `${userData.firstName} ${userData.lastName || ""}`.trim() :
    userData.userName || attendeeDetails?.name || "Guest";
  const eventTitle = eventData.title || eventData.eventName || "Event";
  const eventBannerUrl = eventData.bannerUrl || eventData.eventBannerUrl || "";
  const venueDisplay = eventData.venueName || eventData.venueAddress ||
    (eventData.eventType === "virtual" ? "Virtual Event" : "Venue TBA");
  const providerId = providerIdFromPayment || eventData.providerId || eventData.userId || "";
  const orderId = `EVO_${Date.now()}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  // ---- writes ----
  const updatedTiers = tiers.map((tier: any) => {
    const matchedItem = selectedTiers.find((it: any) => it.tierId === tier.id);
    return matchedItem ? {...tier, remainingStock: (Number(tier.remainingStock) || 0) - (Number(matchedItem.quantity) || 0)} : tier;
  });
  t.update(eventRef, {
    ticketTiers: updatedTiers,
    totalTicketsSold: admin.firestore.FieldValue.increment(totalQuantity),
    grossRevenue: admin.firestore.FieldValue.increment(subtotal || grandTotal),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  t.set(db.collection("eventOrders").doc(orderId), {
    id: orderId,
    userId,
    userName: buyerName,
    userEmail: userData.email || attendeeDetails?.email || "",
    userPhone: userData.phone || attendeeDetails?.phone || "",
    eventId,
    eventTitle,
    eventBannerUrl,
    eventStartDateTime: eventData.startDateTime || "",
    venueDisplay,
    providerId,
    items: selectedTiers,
    totalQuantity,
    subtotal,
    platformFee,
    vat,
    grandTotal,
    paymentStatus: "paid",
    paymentReference: reference,
    ledgerJournalId: `paystack:charge:${reference}`,
    paidAt: admin.firestore.FieldValue.serverTimestamp(),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // One pass per ticket, plus the host's attendee row
  const ticketCodes: string[] = [];
  let ticketIndex = 1;
  for (const item of selectedTiers) {
    for (let q = 0; q < (Number(item.quantity) || 0); q++) {
      const ticketId = `TKT_${orderId}_${ticketIndex++}`;
      const ticketCode = `${eventId.substring(0, 4).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const qrPayload = JSON.stringify({ticketId, ticketCode, eventId, tierId: item.tierId, userId});
      ticketCodes.push(ticketCode);

      t.set(db.collection("eventTickets").doc(ticketId), {
        id: ticketId,
        orderId,
        eventId,
        eventTitle,
        eventBannerUrl,
        eventStartDateTime: eventData.startDateTime || "",
        venueDisplay,
        providerId,
        userId,
        attendeeName: attendeeDetails?.name || buyerName,
        attendeeEmail: attendeeDetails?.email || userData.email || "",
        attendeePhone: attendeeDetails?.phone || userData.phone || "",
        tierId: item.tierId,
        tierName: item.tierName,
        pricePaid: item.unitPrice,
        ticketCode,
        qrPayload,
        status: "valid",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      t.set(eventRef.collection("attendees").doc(ticketId), {
        ticketId,
        orderId,
        buyerName,
        attendeeName: attendeeDetails?.name || buyerName,
        email: userData.email || attendeeDetails?.email || "",
        tierName: item.tierName,
        amount: item.unitPrice,
        quantity: 1,
        status: "valid",
        checkedIn: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  }

  return {
    result: {orderId, eventId},
    paymentFields: {orderId},
    afterCommit: async () => {
      logger.log(`✅ Ticket order ${orderId} issued for event ${eventId}`);
      await tellTicketsIssued({
        userId, providerId, orderId, eventId, eventTitle, totalQuantity, grandTotal: Number(grandTotal) || 0,
        startDateTime: eventData.startDateTime || "", venue: venueDisplay, codes: ticketCodes,
      });
    },
  };
};

registerPurposeHandler("ticket", fulfillTicketPayment);

export const verifyTicketPayment = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], cors: true},
  async (request: any) => {
    await guardMoneyCall(request, "payment_verify");
    try {
      const {reference} = request.data || {};
      if (!reference) throw new Error("Payment reference is required");

      const paymentDoc = await db().collection("payments").doc(reference).get();
      if (!paymentDoc.exists) throw new Error("Ticket payment record not found");
      const paymentData = paymentDoc.data()!;
      if (purposeOf(paymentData) !== "ticket") throw new Error("This reference is not a ticket payment");
      if (request.auth && paymentData.userId && paymentData.userId !== request.auth.uid) {
        throw new Error("Unauthorized: this payment belongs to another user");
      }

      // The webhook usually got here first; this is the browser's fallback.
      const outcome = await fulfillPayment(db(), reference, "callback");
      if (outcome.status === "fulfilled" || outcome.status === "already_fulfilled") {
        const {orderId, eventId} = outcome.result as {orderId: string; eventId: string};
        return {
          success: true,
          message: outcome.status === "fulfilled" ? "Ticket order confirmed" : "Order already confirmed",
          orderId,
          eventId,
        };
      }
      if (outcome.status === "flagged") {
        throw new Error("We received your payment but couldn't issue your tickets automatically. Our team has been alerted and will contact you.");
      }
      throw new Error("Payment verification failed - transaction not successful");
    } catch (error: any) {
      // treasuryError logs it and keeps the message: a plain Error reaches the app as "INTERNAL" (BUG-047).
      throw treasuryError("verifyTicketPayment", error);
    }
  }
);

export const claimFreeTicket = onCall(
  {region: "us-central1", cors: true, secrets: ["EMAIL_PASSWORD"]},
  async (request: any) => {
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      const userId = request.auth.uid;
      const {eventId, tierId, quantity, attendeeDetails} = request.data;

      if (!eventId || !tierId) throw new Error("Missing eventId or tierId");

      const eventDoc = await db().collection("events").doc(eventId).get();
      if (!eventDoc.exists) throw new Error("Event not found");
      const eventData = eventDoc.data()!;

      if (eventData.status !== "published" && eventData.status !== "Active") {
        throw new Error("This event is pending admin review and is not currently accepting registrations.");
      }

      const tier = (eventData.ticketTiers || []).find((t: any) => t.id === tierId);
      if (!tier) throw new Error("Ticket tier not found");
      if (Number(tier.price) > 0) throw new Error("This tier is not free. Payment required.");
      const qty = checkTicketQuantity(quantity ?? 1, tier);
      if ((Number(tier.remainingStock) || 0) < qty) throw new Error("No tickets remaining in this tier");

      const userDoc = await db().collection("users").doc(userId).get();
      const userData = userDoc.data() || {};
      const buyerName = userData.firstName ?
        `${userData.firstName} ${userData.lastName || ""}`.trim() :
        userData.userName || attendeeDetails?.name || "Guest";

      const orderId = `EVO_FREE_${Date.now()}_${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

      let ticketCodes: string[] = [];
      await db().runTransaction(async (transaction) => {
        ticketCodes = []; // a retried transaction makes new codes
        const freshDoc = await transaction.get(db().collection("events").doc(eventId));
        const freshData = freshDoc.data()!;
        // Re-check stock here: two claims for the last seats both pass the check above.
        const freshTier = (freshData.ticketTiers || []).find((t: any) => t.id === tierId);
        if (!freshTier || (Number(freshTier.remainingStock) || 0) < qty) {
          throw new Error("No tickets remaining in this tier");
        }
        const updatedTiers = (freshData.ticketTiers || []).map((t: any) => {
          if (t.id === tierId) {
            return {
              ...t,
              remainingStock: (Number(t.remainingStock) || 0) - qty,
            };
          }
          return t;
        });

        transaction.update(db().collection("events").doc(eventId), {
          ticketTiers: updatedTiers,
          totalTicketsSold: admin.firestore.FieldValue.increment(qty),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        // Create Order
        const orderRef = db().collection("eventOrders").doc(orderId);
        transaction.set(orderRef, {
          id: orderId,
          userId,
          userName: buyerName,
          userEmail: userData.email || attendeeDetails?.email || "",
          userPhone: userData.phone || attendeeDetails?.phone || "",
          eventId,
          eventTitle: eventData.title || eventData.eventName || "Event",
          eventBannerUrl: eventData.bannerUrl || eventData.eventBannerUrl || "",
          eventStartDateTime: eventData.startDateTime || "",
          venueDisplay: eventData.venueName || eventData.venueAddress || (eventData.eventType === "virtual" ? "Virtual Event" : "Venue TBA"),
          providerId: eventData.providerId || eventData.userId || "",
          items: [{
            tierId: tier.id,
            tierName: tier.name,
            unitPrice: 0,
            quantity: qty,
            subtotal: 0,
          }],
          totalQuantity: qty,
          subtotal: 0,
          platformFee: 0,
          vat: 0,
          grandTotal: 0,
          paymentStatus: "free",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        // Create Ticket Passes
        for (let i = 0; i < qty; i++) {
          const ticketId = `TKT_${orderId}_${i + 1}`;
          const ticketCode = `FREE-${eventId.substring(0, 4).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
          ticketCodes.push(ticketCode);
          const qrPayload = JSON.stringify({
            ticketId,
            ticketCode,
            eventId,
            tierId: tier.id,
            userId,
          });

          const ticketRef = db().collection("eventTickets").doc(ticketId);
          transaction.set(ticketRef, {
            id: ticketId,
            orderId,
            eventId,
            eventTitle: eventData.title || eventData.eventName || "Event",
            eventBannerUrl: eventData.bannerUrl || eventData.eventBannerUrl || "",
            eventStartDateTime: eventData.startDateTime || "",
            venueDisplay: eventData.venueName || eventData.venueAddress || (eventData.eventType === "virtual" ? "Virtual Event" : "Venue TBA"),
            providerId: eventData.providerId || eventData.userId || "",
            userId,
            attendeeName: attendeeDetails?.name || buyerName,
            attendeeEmail: attendeeDetails?.email || userData.email || "",
            attendeePhone: attendeeDetails?.phone || userData.phone || "",
            tierId: tier.id,
            tierName: tier.name,
            pricePaid: 0,
            ticketCode,
            qrPayload,
            status: "valid",
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });

          const attendeeRef = db().collection("events").doc(eventId).collection("attendees").doc(ticketId);
          transaction.set(attendeeRef, {
            ticketId,
            orderId,
            buyerName,
            attendeeName: attendeeDetails?.name || buyerName,
            email: userData.email || attendeeDetails?.email || "",
            tierName: tier.name,
            amount: 0,
            quantity: 1,
            status: "valid",
            checkedIn: false,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      });

      await tellTicketsIssued({
        userId, providerId: eventData.providerId || eventData.userId || "", orderId, eventId,
        eventTitle: eventData.title || eventData.eventName || "Event", totalQuantity: qty, grandTotal: 0,
        startDateTime: eventData.startDateTime || "",
        venue: eventData.venueName || eventData.venueAddress || (eventData.eventType === "virtual" ? "Virtual Event" : "Venue TBA"),
        codes: ticketCodes,
      });
      return {
        success: true,
        message: "Free ticket claimed successfully",
        orderId,
        eventId,
      };
    } catch (error: any) {
      // treasuryError logs it and keeps the message: a plain Error reaches the app as "INTERNAL" (BUG-047).
      throw treasuryError("claimFreeTicket", error);
    }
  }
);

/** What a gate scan returns to the organiser's scanner. */
export interface CheckInResult {
  success: boolean;
  resultCode: "VALID" | "ALREADY_CHECKED_IN" | "INVALID_TICKET" | "WRONG_EVENT" | "CANCELLED";
  message: string;
  ticket?: Record<string, unknown>;
}

/**
 * Check a scanned ticket in at the gate. The status check and the update run
 * in one transaction, so two scans of the same ticket at the same moment can't
 * both let someone in: the second one sees "checked_in".
 * @param {Firestore} firestore Firestore.
 * @param {string} eventId The event being checked in.
 * @param {string} scannedCode The QR payload (JSON), a ticket ID or a ticket code.
 * @param {string} staffUid Who scanned it.
 * @return {Promise<CheckInResult>} The outcome for the scanner.
 */
export async function checkInTicket(
  firestore: FirebaseFirestore.Firestore, eventId: string, scannedCode: string, staffUid: string
): Promise<CheckInResult> {
  let searchTicketCode = scannedCode.trim();
  let searchTicketId = scannedCode.trim();
  try {
    const parsed = JSON.parse(scannedCode);
    if (parsed?.ticketCode) searchTicketCode = String(parsed.ticketCode);
    if (parsed?.ticketId) searchTicketId = String(parsed.ticketId);
  } catch (_) {/* not JSON — fall back to treating scannedCode as a plain ticketCode/ticketId */}

  // Find the ticket first (a query can't be repeated safely in the transaction), then re-read it inside.
  let ticketRef: FirebaseFirestore.DocumentReference | null = null;
  if (searchTicketId && !searchTicketId.includes("/")) {
    const byId = firestore.collection("eventTickets").doc(searchTicketId);
    if ((await byId.get()).exists) ticketRef = byId;
  }
  if (!ticketRef && searchTicketCode) {
    const codeQuery = await firestore.collection("eventTickets").where("ticketCode", "==", searchTicketCode).limit(1).get();
    if (!codeQuery.empty) ticketRef = codeQuery.docs[0].ref;
  }
  if (!ticketRef) {
    return {success: false, resultCode: "INVALID_TICKET", message: "Invalid Ticket: No matching record found in database."};
  }
  const ref = ticketRef;

  // Mirrored on the organiser's attendee row, when there is one (older orders may not have it).
  const attendeeRef = firestore.collection("events").doc(eventId).collection("attendees").doc(ref.id);

  return firestore.runTransaction(async (t): Promise<CheckInResult> => {
    // Every read before any write, as transactions require.
    const [snap, attendee] = await Promise.all([t.get(ref), t.get(attendeeRef)]);
    const ticketData = snap.data();
    if (!snap.exists || !ticketData) {
      return {success: false, resultCode: "INVALID_TICKET", message: "Invalid Ticket: No matching record found in database."};
    }
    if (ticketData.eventId !== eventId) {
      return {
        success: false, resultCode: "WRONG_EVENT", message: "Invalid Ticket: This ticket is for a different event.",
        ticket: {attendeeName: ticketData.attendeeName, eventTitle: ticketData.eventTitle},
      };
    }
    if (ticketData.status === "checked_in") {
      return {
        success: false, resultCode: "ALREADY_CHECKED_IN", message: "Duplicate scan! Guest already checked in.",
        ticket: {attendeeName: ticketData.attendeeName, tierName: ticketData.tierName, checkedInAt: ticketData.checkedInAt},
      };
    }
    if (ticketData.status === "cancelled" || ticketData.status === "refunded") {
      return {
        success: false, resultCode: "CANCELLED", message: `Entry Denied: Ticket has been ${ticketData.status}.`,
        ticket: {attendeeName: ticketData.attendeeName},
      };
    }

    const checkedInAt = admin.firestore.FieldValue.serverTimestamp();
    t.update(ref, {status: "checked_in", checkedInAt, checkedInBy: staffUid});
    if (attendee.exists) t.update(attendeeRef, {status: "checked_in", checkedIn: true, checkedInAt});

    return {
      success: true, resultCode: "VALID", message: `Check-in successful! Welcome, ${ticketData.attendeeName}.`,
      ticket: {id: ref.id, attendeeName: ticketData.attendeeName, tierName: ticketData.tierName, pricePaid: ticketData.pricePaid},
    };
  });
}

export const validateAndCheckInTicket = onCall(
  {region: "us-central1", cors: true},
  async (request: any) => {
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      const providerUid = request.auth.uid;
      const {eventId, scannedCode} = request.data || {};

      if (typeof eventId !== "string" || !eventId || typeof scannedCode !== "string" || !scannedCode.trim()) {
        throw new Error("Missing eventId or scannedCode");
      }

      // Verify provider owns this event or is admin
      const eventDoc = await db().collection("events").doc(eventId).get();
      if (!eventDoc.exists) throw new Error("Event not found");
      const eventData = eventDoc.data()!;
      const isAuthorized = eventData.providerId === providerUid || eventData.userId === providerUid || (await verifyAdminAuth(request));
      if (!isAuthorized) throw new Error("You are not authorized to check in guests for this event");

      return await checkInTicket(db(), eventId, scannedCode, providerUid);
    } catch (error: any) {
      // treasuryError logs it and keeps the message: a plain Error reaches the app as "INTERNAL" (BUG-047).
      throw treasuryError("validateAndCheckInTicket", error);
    }
  }
);
