// =============================================================================
// EVENT CANCELLATION REFUNDS — a cancelled event refunds every paid ticket
// order back to the buyer's card, in full (ticket price, platform fee and VAT:
// none of it was earned).
//
// Ticket money sits in escrow until the event ends (event-payouts.ts), so a
// cancelled event's orders are refunded straight out of escrow:
//   start    escrow → refunds in transit (ledger), then Paystack Refund API
//   settle   Paystack confirms (refund.* webhook, or the sweep re-checking):
//              processed → refunds in transit → out of Paystack clearing
//              failed    → stays in transit, refund_error, an admin is alerted
//
// An event counts as cancelled however its status got there (cancelEvent, or
// an organiser editing the event document), because processEventRefunds
// sweeps every cancelled event. Settlement skips cancelled events and any
// order with a refundStatus, so the organiser is never paid for them.
//
// Order refundStatus: queued → processing → refunded, or refund_error (retried
// by the sweep up to MAX_REFUND_ATTEMPTS, then left for an admin).
// =============================================================================

import axios from "axios";
import {FieldValue, Firestore, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {raiseAlert} from "./alerts.js";
import {PLATFORM_ACCOUNTS} from "./ledger/index.js";
import {EntryBuilder, escrowAccountFor, moveMoney, recordCardRefund, toKobo} from "./wallets.js";

export const EVENT_ORDERS = "eventOrders";
const EVENTS = "events";
const EVENT_TICKETS = "eventTickets";
export const MAX_REFUND_ATTEMPTS = 5;

// ---------------------------------------------------------------------------
// Paystack refunds (replaceable in tests)
// ---------------------------------------------------------------------------

export interface RefundState {
  /** Paystack's refund id; null if it never got one. */
  id: string | null;
  /** pending, processing, needs-attention, failed or processed. */
  status: string;
}

export interface PaystackRefundApi {
  createRefund(input: {reference: string; amountKobo: number; note: string}): Promise<RefundState>;
  fetchRefund(id: string): Promise<RefundState>;
}

/** @return {Record<string, string>} Paystack auth headers. */
function paystackHeaders(): Record<string, string> {
  const secret = process.env.PAYSTACK_SECRET_KEY || "";
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not configured");
  return {"Authorization": `Bearer ${secret}`, "Content-Type": "application/json"};
}

/**
 * @param {unknown} data A Paystack refund object.
 * @return {RefundState} Its id and status.
 */
function toRefundState(data: unknown): RefundState {
  const d = (data || {}) as {id?: unknown; status?: unknown};
  return {id: d.id === undefined || d.id === null ? null : String(d.id), status: String(d.status || "unknown")};
}

let refundApi: PaystackRefundApi = {
  async createRefund({reference, amountKobo, note}) {
    const res = await axios.post("https://api.paystack.co/refund",
      {transaction: reference, amount: amountKobo, currency: "NGN", customer_note: note, merchant_note: note},
      {headers: paystackHeaders(), timeout: 20000});
    return toRefundState(res.data?.data);
  },
  async fetchRefund(id) {
    const res = await axios.get(`https://api.paystack.co/refund/${encodeURIComponent(id)}`, {headers: paystackHeaders(), timeout: 15000});
    return toRefundState(res.data?.data);
  },
};

/**
 * Replace the Paystack refund client (tests only).
 * @param {PaystackRefundApi} api The replacement.
 */
export function setPaystackRefundApi(api: PaystackRefundApi): void {
  refundApi = api;
}

/**
 * The Paystack refund client in use, shared with consultation card refunds so a test's
 * replacement (setPaystackRefundApi) covers both.
 * @return {PaystackRefundApi} The client.
 */
export function paystackRefunds(): PaystackRefundApi {
  return refundApi;
}

export type RefundNotifier = (uid: string, kind: "cancelled" | "refunded", order: FirebaseFirestore.DocumentData) => Promise<void>;
let notifier: RefundNotifier = async () => undefined;

/**
 * Set how buyers hear about cancellations and refunds (index.ts wires push + in-app).
 * @param {RefundNotifier} fn The notifier.
 */
export function setRefundNotifier(fn: RefundNotifier): void {
  notifier = fn;
}

/**
 * @param {unknown} err An axios error.
 * @return {string} Paystack's message, if any.
 */
function paystackError(err: unknown): string {
  const e = err as {response?: {data?: {message?: string}}; message?: string};
  return String(e.response?.data?.message || e.message || err);
}

// ---------------------------------------------------------------------------
// Cancelling
// ---------------------------------------------------------------------------

export interface CancelActor {
  type: "organiser" | "admin";
  id: string;
}

/**
 * Cancel an event and queue a refund for every paid order not yet paid out.
 * Refunds start on the next processEventRefunds sweep, or right away when
 * the caller runs startOrderRefund for the queued orders.
 * @param {Firestore} db The Firestore instance.
 * @param {string} eventId The event.
 * @param {CancelActor} actor Who cancelled it.
 * @param {string} reason Why (shown to buyers).
 * @return {Promise<number>} How many orders were queued for a refund.
 */
export async function cancelEvent(db: Firestore, eventId: string, actor: CancelActor, reason: string): Promise<number> {
  const why = String(reason || "").trim();
  if (why.length < 5) throw new Error("Give buyers a reason for the cancellation (at least 5 characters)");
  const ref = db.collection(EVENTS).doc(eventId);
  await db.runTransaction(async (t) => {
    const event = (await t.get(ref)).data();
    if (!event) throw new Error("Event not found");
    if (event.status === "cancelled") throw new Error("This event is already cancelled");
    if (event.ticketPayoutsSettledAt) {
      throw new Error("Ticket sales for this event were already paid out to the organiser; an admin must handle refunds");
    }
    t.update(ref, {
      status: "cancelled",
      statusBeforeCancel: event.status || null,
      cancelledAt: FieldValue.serverTimestamp(),
      cancelledBy: actor,
      cancellationReason: why,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return queueEventRefunds(db, eventId);
}

/**
 * Mark every paid, unsettled, not-yet-refunding order of a cancelled event
 * as queued, cancel its tickets and tell its buyer. Safe to repeat.
 * @param {Firestore} db The Firestore instance.
 * @param {string} eventId The (cancelled) event.
 * @return {Promise<number>} How many orders were newly queued.
 */
export async function queueEventRefunds(db: Firestore, eventId: string): Promise<number> {
  const orders = await db.collection(EVENT_ORDERS).where("eventId", "==", eventId).where("paymentStatus", "==", "paid").get();
  let queued = 0;
  for (const doc of orders.docs) {
    const order = doc.data();
    if (order.refundStatus || order.payoutStatus === "settled") continue;
    const newlyQueued = await db.runTransaction(async (t) => {
      const fresh = (await t.get(doc.ref)).data();
      if (!fresh || fresh.refundStatus || fresh.payoutStatus === "settled") return false;
      t.update(doc.ref, {refundStatus: "queued", refundAttempts: 0, refundQueuedAt: FieldValue.serverTimestamp()});
      return true;
    });
    if (!newlyQueued) continue;
    queued++;
    const tickets = await db.collection(EVENT_TICKETS).where("orderId", "==", doc.id).get();
    const batch = db.batch();
    tickets.docs.forEach((tk) => batch.update(tk.ref, {status: "cancelled", cancelledAt: FieldValue.serverTimestamp()}));
    if (!tickets.empty) await batch.commit();
    await notifier(String(order.userId || ""), "cancelled", {...order, id: doc.id}).catch((err) => logger.error(`❌ Cancel notice for ${doc.id}:`, err));
  }
  return queued;
}

// ---------------------------------------------------------------------------
// Refunding one order
// ---------------------------------------------------------------------------

/**
 * Move a queued (or failed) order's money from escrow to refunds in transit
 * and ask Paystack to refund the card. Safe to call again: the ledger journal
 * is idempotent and the order is claimed before Paystack is called.
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The eventOrders document id.
 * @return {Promise<string>} The order's refundStatus afterwards.
 */
export async function startOrderRefund(db: Firestore, orderId: string): Promise<string> {
  const ref = db.collection(EVENT_ORDERS).doc(orderId);
  const claimed = await db.runTransaction(async (t) => {
    // ---- reads ----
    const order = (await t.get(ref)).data();
    if (!order || !["queued", "refund_error"].includes(order.refundStatus) || order.payoutStatus === "settled") return null;
    if ((Number(order.refundAttempts) || 0) >= MAX_REFUND_ATTEMPTS) return null;
    const amountKobo = toKobo(order.grandTotal);

    if (amountKobo > 0) {
      await moveMoney(db, t, {
        journalId: `event_order:${orderId}:refund`,
        type: "event_refund",
        description: `Refund for cancelled event ${order.eventTitle || order.eventId} (order ${orderId})`,
        entries: new EntryBuilder()
          .debit(escrowAccountFor(order), amountKobo)
          .credit(PLATFORM_ACCOUNTS.refundsInTransit.accountId, amountKobo).entries,
        actor: {type: "system", id: "eventRefunds"},
        refs: {orderId, eventId: String(order.eventId || ""), paystackReference: String(order.paymentReference || "")},
      });
    }

    // ---- writes ----
    t.update(ref, amountKobo > 0 ? {
      refundStatus: "processing",
      refundAmountKobo: amountKobo,
      refundAttempts: FieldValue.increment(1),
      refundStartedAt: FieldValue.serverTimestamp(),
      refundError: null,
    } : {refundStatus: "refunded", paymentStatus: "refunded", refundAmountKobo: 0, refundedAt: FieldValue.serverTimestamp()});
    return {order, amountKobo};
  });
  if (!claimed) return (await ref.get()).data()?.refundStatus || "unknown";
  if (claimed.amountKobo === 0) return "refunded";

  let state: RefundState;
  try {
    state = await refundApi.createRefund({
      reference: String(claimed.order.paymentReference || ""),
      amountKobo: claimed.amountKobo,
      note: `Refund: ${claimed.order.eventTitle || "event"} was cancelled`,
    });
  } catch (err) {
    const message = paystackError(err);
    logger.error(`❌ Refund for ticket order ${orderId} could not start:`, message);
    await ref.update({refundStatus: "refund_error", refundError: message});
    await alertRefundProblem(db, orderId, claimed.order, `Paystack refused the refund: ${message}`);
    return "refund_error";
  }
  await ref.update({refundId: state.id, paystackRefundStatus: state.status});
  return state.status === "processed" || state.status === "failed" ? settleOrderRefund(db, orderId) : "processing";
}

/**
 * Apply Paystack's confirmed result for an order's refund (webhook or sweep).
 * Never trusts a caller: re-reads the refund from Paystack.
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The eventOrders document id.
 * @return {Promise<string>} The order's refundStatus afterwards.
 */
export async function settleOrderRefund(db: Firestore, orderId: string): Promise<string> {
  const ref = db.collection(EVENT_ORDERS).doc(orderId);
  const order = (await ref.get()).data();
  if (!order || order.refundStatus !== "processing" || !order.refundId) return order?.refundStatus || "unknown";

  const state = await refundApi.fetchRefund(String(order.refundId));
  if (state.status === "processed") {
    const done = await db.runTransaction(async (t) => {
      const fresh = (await t.get(ref)).data();
      if (!fresh || fresh.refundStatus !== "processing") return false;
      const amountKobo = Number(fresh.refundAmountKobo) || toKobo(fresh.grandTotal);
      await moveMoney(db, t, {
        journalId: `event_order:${orderId}:refunded`,
        type: "event_refund_paid",
        description: `Refund paid to the buyer's card (order ${orderId})`,
        entries: new EntryBuilder()
          .debit(PLATFORM_ACCOUNTS.refundsInTransit.accountId, amountKobo)
          .credit(PLATFORM_ACCOUNTS.paystackClearing.accountId, amountKobo).entries,
        actor: {type: "system", id: "paystack:refund"},
        refs: {orderId, refundId: String(fresh.refundId), paystackReference: String(fresh.paymentReference || "")},
      });
      recordCardRefund(db, t, fresh.paymentReference, amountKobo);
      t.update(ref, {refundStatus: "refunded", paymentStatus: "refunded", paystackRefundStatus: state.status, refundedAt: FieldValue.serverTimestamp()});
      return true;
    });
    if (done) await notifier(String(order.userId || ""), "refunded", {...order, id: orderId}).catch((err) => logger.error(`❌ Refund notice for ${orderId}:`, err));
    return "refunded";
  }
  if (state.status === "failed") {
    await ref.update({refundStatus: "refund_error", paystackRefundStatus: state.status, refundError: "Paystack reported the refund as failed"});
    await alertRefundProblem(db, orderId, order, "Paystack reported the refund as failed");
    return "refund_error";
  }
  if (state.status === "needs-attention") {
    await alertRefundProblem(db, orderId, order, "Paystack marked the refund as needing attention (often a low Paystack balance)");
  }
  await ref.update({paystackRefundStatus: state.status});
  return "processing";
}

/**
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The order.
 * @param {FirebaseFirestore.DocumentData} order The order data.
 * @param {string} problem What went wrong.
 */
async function alertRefundProblem(db: Firestore, orderId: string, order: FirebaseFirestore.DocumentData, problem: string) {
  await raiseAlert(db, {
    kind: "refund_problem",
    key: orderId,
    subject: `Event refund needs attention: ${order.eventTitle || orderId}`,
    message: `${problem}. Order ${orderId} (₦${Number(order.grandTotal) || 0}, buyer ${order.userEmail || order.userId}). ` +
      `The money is held in "refunds in transit"; the sweep retries up to ${MAX_REFUND_ATTEMPTS} times, then an admin must refund it by hand.`,
    details: {orderId, eventId: order.eventId || null, paymentReference: order.paymentReference || null},
  }).catch((err) => logger.error("❌ Could not raise refund alert:", err));
}

/**
 * The refund.* webhook: find the ticket order by its payment reference and
 * settle its refund.
 * @param {Firestore} db The Firestore instance.
 * @param {string} paymentReference The original charge's reference.
 * @return {Promise<string>} The order's refundStatus, or "unknown".
 */
export async function settleRefundByReference(db: Firestore, paymentReference: string): Promise<string> {
  const match = await db.collection(EVENT_ORDERS).where("paymentReference", "==", paymentReference).limit(1).get();
  return match.empty ? "unknown" : settleOrderRefund(db, match.docs[0].id);
}

// ---------------------------------------------------------------------------
// Sweep
// ---------------------------------------------------------------------------

/**
 * Queue, start, retry and re-check refunds for every cancelled event.
 * @param {Firestore} db The Firestore instance.
 * @return {Promise<Record<string, number>>} Counts of what was done.
 */
export async function processEventRefunds(db: Firestore): Promise<Record<string, number>> {
  const counts: Record<string, number> = {queued: 0, started: 0, settled: 0};
  const cancelled = await db.collection(EVENTS).where("status", "==", "cancelled").get();
  for (const event of cancelled.docs) {
    counts.queued += await queueEventRefunds(db, event.id);
  }

  const toStart = await db.collection(EVENT_ORDERS).where("refundStatus", "in", ["queued", "refund_error"]).limit(100).get();
  for (const doc of toStart.docs) {
    if ((Number(doc.data().refundAttempts) || 0) >= MAX_REFUND_ATTEMPTS) continue;
    try {
      await startOrderRefund(db, doc.id);
      counts.started++;
    } catch (err) {
      logger.error(`❌ Could not start refund for ${doc.id}:`, err);
    }
  }

  const inFlight = await db.collection(EVENT_ORDERS).where("refundStatus", "==", "processing").limit(100).get();
  for (const doc of inFlight.docs) {
    try {
      if (await settleOrderRefund(db, doc.id) === "refunded") counts.settled++;
    } catch (err) {
      logger.error(`❌ Could not re-check refund for ${doc.id}:`, err);
    }
  }
  return counts;
}

/** Every 15 minutes: refunds for cancelled events, including ones cancelled by editing the event. */
export const processEventRefundsJob = onSchedule(
  {schedule: "every 15 minutes", timeZone: "Africa/Lagos", region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], maxInstances: 1},
  async () => {
    const counts = await processEventRefunds(getFirestore());
    if (counts.queued || counts.started || counts.settled) logger.log("🎟️ Event refunds:", counts);
  }
);
