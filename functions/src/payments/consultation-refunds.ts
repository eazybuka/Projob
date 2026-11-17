// =============================================================================
// CONSULTATION CARD REFUNDS — a cancelled consultation paid by card can be
// refunded to the card instead of the wallet (cancelPaidConsultation).
//
// The settlement (processConsultationAutoResolution with refundTo "card") has
// already moved the refund out of escrow into "refunds in transit". From there:
//   start    ask Paystack to refund the card (order.cardRefund: queued → processing)
//   settle   Paystack confirms (refund.* webhook, or the sweep re-checking):
//              processed → refunds in transit → out of Paystack clearing
//              failed / refused → retried by the sweep up to MAX_REFUND_ATTEMPTS,
//              then credited to the client's wallet so the money never sits stuck
//
// Uses the same Paystack refund client as event refunds (paystackRefunds()).
// =============================================================================

import {FieldValue, Firestore, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {raiseAlert} from "./alerts.js";
import {MAX_REFUND_ATTEMPTS, RefundState, paystackRefunds} from "./event-refunds.js";
import {PLATFORM_ACCOUNTS, userWalletAccount} from "./ledger/index.js";
import {EntryBuilder, moveMoney, recordCardRefund} from "./wallets.js";

const ORDERS = "orders";

export type CardRefundNotifier = (uid: string, kind: "refunded" | "credited_to_wallet", order: FirebaseFirestore.DocumentData) => Promise<void>;
let notifier: CardRefundNotifier = async () => undefined;

/**
 * Set how clients hear that their card refund landed or went to the wallet (index.ts wires it).
 * @param {CardRefundNotifier} fn The notifier.
 */
export function setCardRefundNotifier(fn: CardRefundNotifier): void {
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

/**
 * Whether a consultation order can be refunded to a card: it was paid by card through Paystack.
 * @param {FirebaseFirestore.DocumentData} order The order.
 * @return {boolean} True for a card-paid order.
 */
export function canRefundToCard(order: FirebaseFirestore.DocumentData | undefined): boolean {
  return Boolean(order && order.paymentMethod !== "wallet" && String(order.paymentReference || "").length > 0);
}

/**
 * Ask Paystack to refund a queued (or failed, retryable) card refund. Safe to call again:
 * the order is claimed in a transaction before Paystack is called.
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The consultation order.
 * @return {Promise<string>} The card refund's status afterwards.
 */
export async function startConsultationCardRefund(db: Firestore, orderId: string): Promise<string> {
  const ref = db.collection(ORDERS).doc(orderId);
  const claimed = await db.runTransaction(async (t) => {
    const order = (await t.get(ref)).data();
    const refund = order?.cardRefund;
    if (!order || !refund || !["queued", "refund_error"].includes(refund.status)) return null;
    t.update(ref, {
      "cardRefund.status": "processing",
      "cardRefund.attempts": FieldValue.increment(1),
      "cardRefund.startedAt": FieldValue.serverTimestamp(),
      "cardRefund.error": null,
    });
    return {order, amountKobo: Number(refund.amountKobo) || 0, attempts: (Number(refund.attempts) || 0) + 1};
  });
  if (!claimed) return (await ref.get()).data()?.cardRefund?.status || "unknown";

  let state: RefundState;
  try {
    state = await paystackRefunds().createRefund({
      reference: String(claimed.order.paymentReference),
      amountKobo: claimed.amountKobo,
      note: `Refund: ${claimed.order.consultationName || "consultation"} was cancelled`,
    });
  } catch (err) {
    return failCardRefund(db, orderId, `Paystack refused the refund: ${paystackError(err)}`, claimed.attempts);
  }
  await ref.update({"cardRefund.refundId": state.id, "cardRefund.paystackStatus": state.status});
  return state.status === "processed" || state.status === "failed" ? settleConsultationCardRefund(db, orderId) : "processing";
}

/**
 * Apply Paystack's result for a processing card refund (webhook or sweep). Re-reads the
 * refund from Paystack rather than trusting the caller.
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The consultation order.
 * @return {Promise<string>} The card refund's status afterwards.
 */
export async function settleConsultationCardRefund(db: Firestore, orderId: string): Promise<string> {
  const ref = db.collection(ORDERS).doc(orderId);
  const order = (await ref.get()).data();
  const refund = order?.cardRefund;
  if (!order || refund?.status !== "processing" || !refund.refundId) return refund?.status || "unknown";

  const state = await paystackRefunds().fetchRefund(String(refund.refundId));
  if (state.status === "processed") {
    const done = await db.runTransaction(async (t) => {
      const fresh = (await t.get(ref)).data();
      if (fresh?.cardRefund?.status !== "processing") return false;
      const amountKobo = Number(fresh.cardRefund.amountKobo) || 0;
      await moveMoney(db, t, {
        journalId: `consultation:${orderId}:card_refunded`,
        type: "consultation_card_refund_paid",
        description: `Consultation refund paid to the client's card (order ${orderId})`,
        entries: new EntryBuilder()
          .debit(PLATFORM_ACCOUNTS.refundsInTransit.accountId, amountKobo)
          .credit(PLATFORM_ACCOUNTS.paystackClearing.accountId, amountKobo).entries,
        actor: {type: "system", id: "paystack:refund"},
        refs: {orderId, refundId: String(fresh.cardRefund.refundId), paystackReference: String(fresh.paymentReference || "")},
      });
      recordCardRefund(db, t, fresh.paymentReference, amountKobo);
      t.update(ref, {"cardRefund.status": "refunded", "cardRefund.paystackStatus": state.status, "cardRefund.refundedAt": FieldValue.serverTimestamp()});
      return true;
    });
    if (done) await notifier(String(order.userId || ""), "refunded", {...order, id: orderId}).catch((err) => logger.error(`❌ Card refund notice for ${orderId}:`, err));
    return "refunded";
  }
  if (state.status === "failed") {
    return failCardRefund(db, orderId, "Paystack reported the refund as failed", Number(refund.attempts) || 1);
  }
  if (state.status === "needs-attention") {
    await alert(db, orderId, order, "Paystack marked the refund as needing attention (often a low Paystack balance)");
  }
  await ref.update({"cardRefund.paystackStatus": state.status});
  return "processing";
}

/**
 * A card refund that didn't go through: retry later, or after MAX_REFUND_ATTEMPTS credit
 * the client's wallet instead so the money never stays stuck in transit.
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The order.
 * @param {string} problem What went wrong.
 * @param {number} attempts Attempts made so far.
 * @return {Promise<string>} "refund_error" or "credited_to_wallet".
 */
async function failCardRefund(db: Firestore, orderId: string, problem: string, attempts: number): Promise<string> {
  const ref = db.collection(ORDERS).doc(orderId);
  logger.error(`❌ Card refund for consultation ${orderId}: ${problem}`);
  if (attempts < MAX_REFUND_ATTEMPTS) {
    await ref.update({"cardRefund.status": "refund_error", "cardRefund.error": problem});
    return "refund_error";
  }
  const order = (await ref.get()).data() || {};
  const credited = await db.runTransaction(async (t) => {
    const fresh = (await t.get(ref)).data();
    if (!fresh?.cardRefund || ["refunded", "credited_to_wallet"].includes(fresh.cardRefund.status)) return false;
    const amountKobo = Number(fresh.cardRefund.amountKobo) || 0;
    const userId = String(fresh.userId || "");
    await moveMoney(db, t, {
      journalId: `consultation:${orderId}:card_refund_to_wallet`,
      type: "consultation_refund",
      description: `Card refund failed; credited to the client's wallet instead (order ${orderId})`,
      entries: new EntryBuilder()
        .debit(PLATFORM_ACCOUNTS.refundsInTransit.accountId, amountKobo)
        .credit(userWalletAccount(userId), amountKobo).entries,
      actor: {type: "system", id: "consultationCardRefunds"},
      refs: {orderId},
      wallets: [{
        uid: userId,
        balanceDelta: amountKobo / 100,
        counters: {totalRefunded: amountKobo / 100},
        record: {
          type: "consultation_refund",
          title: `Refund: ${fresh.consultationName || "Consultation"}`,
          description: "Your card couldn't be refunded, so the refund was added to your wallet.",
          orderId,
          grossAmount: Number(fresh.totalAmount) || amountKobo / 100,
        },
      }],
    });
    t.update(ref, {"cardRefund.status": "credited_to_wallet", "cardRefund.error": problem, "refundMethod": "wallet_credit"});
    return true;
  });
  if (credited) {
    await alert(db, orderId, order, `${problem}. After ${attempts} attempts the refund was credited to the client's wallet instead.`);
    await notifier(String(order.userId || ""), "credited_to_wallet", {...order, id: orderId}).catch((err) => logger.error(`❌ Card refund notice for ${orderId}:`, err));
  }
  return "credited_to_wallet";
}

/**
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The order.
 * @param {FirebaseFirestore.DocumentData} order The order data.
 * @param {string} problem What happened.
 */
async function alert(db: Firestore, orderId: string, order: FirebaseFirestore.DocumentData, problem: string) {
  await raiseAlert(db, {
    kind: "refund_problem",
    key: orderId,
    subject: `Consultation card refund: ${order.consultationName || orderId}`,
    message: `${problem}. Order ${orderId} (₦${Number(order.cardRefund?.amountKobo || 0) / 100}, client ${order.userEmail || order.userId}).`,
    details: {orderId, paymentReference: order.paymentReference || null},
  }).catch((err) => logger.error("❌ Could not raise refund alert:", err));
}

/**
 * The refund.* webhook for consultations: find the order by its payment reference.
 * @param {Firestore} db The Firestore instance.
 * @param {string} paymentReference The original charge's reference.
 * @return {Promise<string>} The card refund's status, or "unknown".
 */
export async function settleConsultationRefundByReference(db: Firestore, paymentReference: string): Promise<string> {
  const match = await db.collection(ORDERS)
    .where("paymentReference", "==", paymentReference)
    .where("cardRefund.status", "==", "processing").limit(1).get();
  return match.empty ? "unknown" : settleConsultationCardRefund(db, match.docs[0].id);
}

/**
 * Start queued and failed card refunds, and re-check the ones in flight.
 * @param {Firestore} db The Firestore instance.
 * @return {Promise<Record<string, number>>} Counts of what was done.
 */
export async function processConsultationCardRefunds(db: Firestore): Promise<Record<string, number>> {
  const counts: Record<string, number> = {started: 0, settled: 0};
  const toStart = await db.collection(ORDERS).where("cardRefund.status", "in", ["queued", "refund_error"]).limit(100).get();
  for (const doc of toStart.docs) {
    try {
      await startConsultationCardRefund(db, doc.id);
      counts.started++;
    } catch (err) {
      logger.error(`❌ Could not start card refund for ${doc.id}:`, err);
    }
  }
  const inFlight = await db.collection(ORDERS).where("cardRefund.status", "==", "processing").limit(100).get();
  for (const doc of inFlight.docs) {
    try {
      if (await settleConsultationCardRefund(db, doc.id) === "refunded") counts.settled++;
    } catch (err) {
      logger.error(`❌ Could not re-check card refund for ${doc.id}:`, err);
    }
  }
  return counts;
}

/** Every 15 minutes: start, retry and re-check consultation card refunds. */
export const processConsultationCardRefundsJob = onSchedule(
  {schedule: "every 15 minutes", timeZone: "Africa/Lagos", region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], maxInstances: 1},
  async () => {
    const counts = await processConsultationCardRefunds(getFirestore());
    if (counts.started || counts.settled) logger.log("💳 Consultation card refunds:", counts);
  }
);
