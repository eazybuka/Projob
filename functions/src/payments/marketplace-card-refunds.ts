// =============================================================================
// MARKETPLACE CARD REFUNDS: a product order paid by card is refunded to the
// card, the way Paystack-based shops do, instead of to the EazyBuka wallet.
// Used by every cancellation of a card-paid order (spec 0009; refundUndeliveredOrder).
//
// The refund has already moved out of escrow into "refunds in transit" and the
// order carries cardRefund {status: "queued", amountKobo}. From there:
//   start    ask Paystack to refund the card (queued → processing)
//   settle   Paystack confirms (refund.* webhook, or the sweep re-checking):
//              processed → refunds in transit → out of Paystack clearing
//              failed / refused → retried by the sweep up to MAX_REFUND_ATTEMPTS,
//              then credited to the buyer's wallet so the money never sits stuck
//
// Same steps and Paystack client as consultation card refunds.
// =============================================================================

import {FieldValue, Firestore, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {raiseAlert} from "./alerts.js";
import {MAX_REFUND_ATTEMPTS, RefundState, paystackRefunds} from "./event-refunds.js";
import {PLATFORM_ACCOUNTS, userWalletAccount} from "./ledger/index.js";
import {EntryBuilder, moveMoney, recordCardRefund} from "./wallets.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {naira} from "../shared/email.js";

const ORDERS = "product_orders";

/**
 * @param {unknown} err An axios error.
 * @return {string} Paystack's message, if any.
 */
function paystackError(err: unknown): string {
  const e = err as {response?: {data?: {message?: string}}; message?: string};
  return String(e.response?.data?.message || e.message || err);
}

/**
 * Whether a product order can be refunded to the card it was paid with.
 * @param {FirebaseFirestore.DocumentData | undefined} order The order.
 * @return {boolean} True for an order paid by card through Paystack.
 */
export function productPaidByCard(order: FirebaseFirestore.DocumentData | undefined): boolean {
  return Boolean(order && order.paymentMethod === "paystack" && String(order.paymentReference || "").startsWith("mkt"));
}

/**
 * @param {string} uid The buyer.
 * @param {string} orderId The order.
 * @param {number} amountKobo The refund.
 * @param {"card" | "wallet"} where Where it landed.
 */
async function tellBuyer(uid: string, orderId: string, amountKobo: number, where: "card" | "wallet"): Promise<void> {
  await sendInAppNotificationAndPush(uid, {
    title: "💳 Refund complete",
    body: where === "card" ?
      `${naira(amountKobo / 100)} is back on your card. Your bank may take a few days to show it.` :
      `Your card couldn't be refunded, so ${naira(amountKobo / 100)} was added to your EazyBuka wallet instead.`,
    category: "wallet", type: "marketplace_card_refund", link: `/order/product/${orderId}`,
    data: {type: "marketplace_card_refund", orderId},
  }).catch((e) => logger.warn("Card refund notification error:", e));
}

/**
 * Ask Paystack to refund a queued (or failed, retryable) card refund. Safe to call again:
 * the order is claimed in a transaction before Paystack is called.
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The product order.
 * @return {Promise<string>} The card refund's status afterwards.
 */
export async function startProductCardRefund(db: Firestore, orderId: string): Promise<string> {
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
      note: `Refund: EazyBuka order #${claimed.order.orderNumber || orderId}`,
    });
  } catch (err) {
    return failProductCardRefund(db, orderId, `Paystack refused the refund: ${paystackError(err)}`, claimed.attempts);
  }
  await ref.update({"cardRefund.refundId": state.id, "cardRefund.paystackStatus": state.status});
  return state.status === "processed" || state.status === "failed" ? settleProductCardRefund(db, orderId) : "processing";
}

/**
 * Apply Paystack's result for a processing card refund (webhook or sweep).
 * Re-reads the refund from Paystack rather than trusting the caller.
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The product order.
 * @return {Promise<string>} The card refund's status afterwards.
 */
export async function settleProductCardRefund(db: Firestore, orderId: string): Promise<string> {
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
        journalId: `product_order:${orderId}:card_refunded`,
        type: "marketplace_card_refund_paid",
        description: `Marketplace refund paid to the buyer's card (order ${orderId})`,
        entries: new EntryBuilder()
          .debit(PLATFORM_ACCOUNTS.refundsInTransit.accountId, amountKobo)
          .credit(PLATFORM_ACCOUNTS.paystackClearing.accountId, amountKobo).entries,
        actor: {type: "system", id: "paystack:refund"},
        refs: {orderId, refundId: String(fresh.cardRefund.refundId), paystackReference: String(fresh.paymentReference || "")},
      });
      recordCardRefund(db, t, fresh.paymentReference, amountKobo);
      t.update(ref, {
        "cardRefund.status": "refunded", "cardRefund.paystackStatus": state.status, "cardRefund.refundedAt": FieldValue.serverTimestamp(),
        "refundStatus": "refunded",
      });
      return true;
    });
    if (done) await tellBuyer(String(order.buyerId), orderId, Number(refund.amountKobo) || 0, "card");
    return "refunded";
  }
  if (state.status === "failed") {
    return failProductCardRefund(db, orderId, "Paystack reported the refund as failed", Number(refund.attempts) || 1);
  }
  if (state.status === "needs-attention") {
    await alert(db, orderId, order, "Paystack marked the refund as needing attention (often a low Paystack balance)");
  }
  await ref.update({"cardRefund.paystackStatus": state.status});
  return "processing";
}

/**
 * A card refund that didn't go through: retry later, or after MAX_REFUND_ATTEMPTS credit
 * the buyer's wallet instead so the money never stays stuck in transit.
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The order.
 * @param {string} problem What went wrong.
 * @param {number} attempts Attempts made so far.
 * @return {Promise<string>} "refund_error" or "credited_to_wallet".
 */
async function failProductCardRefund(db: Firestore, orderId: string, problem: string, attempts: number): Promise<string> {
  const ref = db.collection(ORDERS).doc(orderId);
  logger.error(`❌ Card refund for product order ${orderId}: ${problem}`);
  if (attempts < MAX_REFUND_ATTEMPTS) {
    await ref.update({"cardRefund.status": "refund_error", "cardRefund.error": problem});
    return "refund_error";
  }
  const order = (await ref.get()).data() || {};
  const credited = await db.runTransaction(async (t) => {
    const fresh = (await t.get(ref)).data();
    if (!fresh?.cardRefund || ["refunded", "credited_to_wallet"].includes(fresh.cardRefund.status)) return false;
    const amountKobo = Number(fresh.cardRefund.amountKobo) || 0;
    const buyerId = String(fresh.buyerId || "");
    await moveMoney(db, t, {
      journalId: `product_order:${orderId}:card_refund_to_wallet`,
      type: "marketplace_refund",
      description: `Card refund failed; credited to the buyer's wallet instead (order ${orderId})`,
      entries: new EntryBuilder()
        .debit(PLATFORM_ACCOUNTS.refundsInTransit.accountId, amountKobo)
        .credit(userWalletAccount(buyerId), amountKobo).entries,
      actor: {type: "system", id: "marketplaceCardRefunds"},
      refs: {orderId},
      wallets: [{
        uid: buyerId,
        balanceDelta: amountKobo / 100,
        counters: {totalRefunded: amountKobo / 100},
        record: {
          type: "marketplace_refund",
          title: `Refund: Order #${fresh.orderNumber || orderId.slice(-6).toUpperCase()}`,
          description: "Your card couldn't be refunded, so the refund was added to your wallet.",
          orderId,
        },
      }],
    });
    t.update(ref, {"cardRefund.status": "credited_to_wallet", "cardRefund.error": problem, "refundMethod": "wallet_credit", "refundStatus": "refunded"});
    return true;
  });
  if (credited) {
    await alert(db, orderId, order, `${problem}. After ${attempts} attempts the refund was credited to the buyer's wallet instead.`);
    await tellBuyer(String(order.buyerId), orderId, Number(order.cardRefund?.amountKobo) || 0, "wallet");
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
    subject: `Marketplace card refund: order ${order.orderNumber || orderId}`,
    message: `${problem}. Order ${orderId} (₦${Number(order.cardRefund?.amountKobo || 0) / 100}, buyer ${order.buyerEmail || order.buyerId}).`,
    details: {orderId, paymentReference: order.paymentReference || null},
  }).catch((err) => logger.error("❌ Could not raise refund alert:", err));
}

/**
 * The refund.* webhook for product orders: find the order by its payment reference.
 * @param {Firestore} db The Firestore instance.
 * @param {string} paymentReference The original charge's reference.
 * @return {Promise<string>} The card refund's status, or "unknown".
 */
export async function settleProductRefundByReference(db: Firestore, paymentReference: string): Promise<string> {
  const match = await db.collection(ORDERS)
    .where("paymentReference", "==", paymentReference)
    .where("cardRefund.status", "==", "processing").limit(1).get();
  return match.empty ? "unknown" : settleProductCardRefund(db, match.docs[0].id);
}

/**
 * Start queued and failed card refunds, and re-check the ones in flight.
 * @param {Firestore} db The Firestore instance.
 * @return {Promise<Record<string, number>>} Counts of what was done.
 */
export async function processProductCardRefunds(db: Firestore): Promise<Record<string, number>> {
  const counts: Record<string, number> = {started: 0, settled: 0};
  const toStart = await db.collection(ORDERS).where("cardRefund.status", "in", ["queued", "refund_error"]).limit(100).get();
  for (const doc of toStart.docs) {
    try {
      await startProductCardRefund(db, doc.id);
      counts.started++;
    } catch (err) {
      logger.error(`❌ Could not start card refund for ${doc.id}:`, err);
    }
  }
  const inFlight = await db.collection(ORDERS).where("cardRefund.status", "==", "processing").limit(100).get();
  for (const doc of inFlight.docs) {
    try {
      if (await settleProductCardRefund(db, doc.id) === "refunded") counts.settled++;
    } catch (err) {
      logger.error(`❌ Could not re-check card refund for ${doc.id}:`, err);
    }
  }
  return counts;
}

/** Every 15 minutes: start, retry and re-check marketplace card refunds. */
export const processProductCardRefundsJob = onSchedule(
  {schedule: "every 15 minutes", timeZone: "Africa/Lagos", region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], maxInstances: 1},
  async () => {
    const counts = await processProductCardRefunds(getFirestore());
    if (counts.started || counts.settled) logger.log("💳 Marketplace card refunds:", counts);
  }
);
