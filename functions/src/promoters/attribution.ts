import * as admin from "firebase-admin";
import {PROMOTERS} from "./profiles.js";
import {PROMO_CAMPAIGNS} from "./campaigns.js";

// =============================================================================
// PROMO ATTRIBUTION (spec 0007 §4.4–4.5, build step 5)
//
// promo_attributions/{orderId}: which promoter's code a seller order used and
// what it owes them. Backend-write only. Its status follows the money:
//
//   awaiting_payment  card checkout not paid yet (counts for nothing)
//   pending           paid, escrow held: counts against the campaign budget
//   held              delivered: commission is in promoter:{uid}:pending for 48h
//   paid              hold ended: commission is in the promoter's wallet
//   reversed          refunded or never paid before delivery: nothing owed
//
// The helpers below only write (increments and merges), so they can run after
// a transaction's reads. They keep the running totals on the campaign, the
// promoter's membership and the promoter in step with the status.
// =============================================================================

const db = () => admin.firestore();
const now = () => admin.firestore.FieldValue.serverTimestamp();

export const PROMO_ATTRIBUTIONS = "promo_attributions";

/** The promo fields placeProductOrder stores on a product order. */
export interface OrderPromo {
  promoterId?: string | null;
  campaignId?: string | null;
  commissionAmount?: number;
  promoEligibleSubtotal?: number;
  discountAmount?: number;
}

/**
 * @param {OrderPromo} order The order.
 * @return {boolean} Whether a promoter's code is attributed to it.
 */
export function hasPromoter(order: OrderPromo | undefined): boolean {
  return !!order?.promoterId && !!order?.campaignId;
}

/**
 * @param {Record<string, number>} changes Field → amount; zeros are left out.
 * @return {Record<string, FirebaseFirestore.FieldValue>} Increments for a merge.
 */
function increments(changes: Record<string, number>): Record<string, FirebaseFirestore.FieldValue> {
  return Object.fromEntries(Object.entries(changes).filter(([, n]) => n).map(([k, n]) => [k, admin.firestore.FieldValue.increment(n)]));
}

/**
 * Add to the campaign's, membership's and promoter's running totals.
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {OrderPromo} order The order.
 * @param {object} d What to add (negative to take away).
 */
function bumpStats(
  t: FirebaseFirestore.Transaction,
  order: OrderPromo,
  d: {orders?: number; revenue?: number; pending?: number; paid?: number; delivered?: number}
): void {
  const campaignRef = db().collection(PROMO_CAMPAIGNS).doc(String(order.campaignId));
  const {orders = 0, revenue = 0, pending = 0, paid = 0, delivered = 0} = d;
  // An empty stats map in a merge would replace the totals, so skip those.
  const bump = (ref: FirebaseFirestore.DocumentReference, changes: Record<string, number>) => {
    const stats = increments(changes);
    if (Object.keys(stats).length) t.set(ref, {stats}, {merge: true});
  };
  bump(campaignRef, {orders, revenue, commissionPending: pending, commissionPaid: paid});
  bump(campaignRef.collection("members").doc(String(order.promoterId)), {orders, revenue, commissionOwed: pending, commissionPaid: paid});
  bump(db().collection(PROMOTERS).doc(String(order.promoterId)), {orders, deliveredOrders: delivered, pending, earned: paid});
}

/**
 * @param {OrderPromo} order The order.
 * @return {number} What the buyer paid for the items the code covered.
 */
const attributedRevenue = (order: OrderPromo) => (Number(order.promoEligibleSubtotal) || 0) - (Number(order.discountAmount) || 0);

/**
 * The order's payment arrived (wallet at checkout, card in fulfilment):
 * awaiting_payment → pending, and it now counts.
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string} orderId The order.
 * @param {OrderPromo} order The order's data.
 */
export function stageAttributionPaid(t: FirebaseFirestore.Transaction, orderId: string, order: OrderPromo): void {
  if (!hasPromoter(order)) return;
  t.set(db().collection(PROMO_ATTRIBUTIONS).doc(orderId), {status: "pending", paidAt: now(), updatedAt: now()}, {merge: true});
  bumpStats(t, order, {orders: 1, revenue: attributedRevenue(order), pending: Number(order.commissionAmount) || 0});
}

/**
 * Delivered: the commission went to promoter:{uid}:pending for the hold.
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string} orderId The order.
 * @param {OrderPromo} order The order's data.
 * @param {string} journalId The settlement journal.
 */
export function stageAttributionHeld(t: FirebaseFirestore.Transaction, orderId: string, order: OrderPromo, journalId: string): void {
  if (!hasPromoter(order)) return;
  t.set(db().collection(PROMO_ATTRIBUTIONS).doc(orderId), {
    status: "held", heldAt: now(), updatedAt: now(), journalIds: admin.firestore.FieldValue.arrayUnion(journalId),
  }, {merge: true});
  bumpStats(t, order, {delivered: 1});
}

/**
 * The promoter's hold ended: the commission is now in their wallet.
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string} orderId The order.
 * @param {OrderPromo} promo The promoter and campaign, from the hold.
 * @param {number} amount The commission, in naira.
 * @param {string} journalId The hold-release journal.
 */
export function stageAttributionPaidOut(
  t: FirebaseFirestore.Transaction, orderId: string, promo: OrderPromo, amount: number, journalId: string
): void {
  if (!hasPromoter(promo)) return;
  t.set(db().collection(PROMO_ATTRIBUTIONS).doc(orderId), {
    status: "paid", paidOutAt: now(), updatedAt: now(), journalIds: admin.firestore.FieldValue.arrayUnion(journalId),
  }, {merge: true});
  bumpStats(t, promo, {pending: -amount, paid: amount});
}

/**
 * Refunded, or the card payment never came, before delivery: nothing is owed.
 * Only a paid order had counted, so only that one is taken off the totals.
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string} orderId The order.
 * @param {OrderPromo} order The order's data.
 * @param {boolean} wasPaid Whether the order had been paid (and so counted).
 */
export function stageAttributionReversed(t: FirebaseFirestore.Transaction, orderId: string, order: OrderPromo, wasPaid: boolean): void {
  if (!hasPromoter(order)) return;
  t.set(db().collection(PROMO_ATTRIBUTIONS).doc(orderId), {status: "reversed", reversedAt: now(), updatedAt: now()}, {merge: true});
  if (wasPaid) bumpStats(t, order, {orders: -1, revenue: -attributedRevenue(order), pending: -(Number(order.commissionAmount) || 0)});
}

/**
 * A delivered order was refunded and its commission taken back, from the
 * promoter's hold or, once paid out, from their wallet.
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string} orderId The order.
 * @param {OrderPromo} order The order's data.
 * @param {number} amount The commission taken back, in naira.
 * @param {boolean} wasPaidOut Whether the hold had already ended.
 * @param {string} journalId The refund journal.
 */
export function stageAttributionClawedBack(
  t: FirebaseFirestore.Transaction, orderId: string, order: OrderPromo, amount: number, wasPaidOut: boolean, journalId: string
): void {
  if (!hasPromoter(order)) return;
  t.set(db().collection(PROMO_ATTRIBUTIONS).doc(orderId), {
    status: "reversed", reversedAt: now(), clawedBack: amount, updatedAt: now(),
    journalIds: admin.firestore.FieldValue.arrayUnion(journalId),
  }, {merge: true});
  bumpStats(t, order, {
    orders: -1, revenue: -attributedRevenue(order), delivered: -1,
    ...(wasPaidOut ? {paid: -amount} : {pending: -amount}),
  });
}
