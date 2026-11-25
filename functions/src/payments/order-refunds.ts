// =============================================================================
// ONE REFUND PATH FOR ORDERS WHOSE MONEY IS STILL HELD (spec 0009, order lifecycle)
//
// Every refund of a paid marketplace order whose escrow hasn't been released
// comes through refundUndeliveredOrder: the seller declining or not answering,
// the buyer cancelling, a late shipment, failed deliveries, a team that didn't
// fill, support's refund, and an accepted return (Phase 3: the money is held
// through the return window, so a returned item is refunded from escrow too).
// In one transaction it:
//   - moves the money out of escrow the way the buyer paid: card through
//     Paystack (queued here, sent by marketplace-card-refunds.ts), wallet to the wallet;
//   - after failed deliveries, pays the seller the delivery fee (held 48h like any payout);
//   - gives back stock (not for faulty returns), flash-sale units, EazyBuka credit, the coupon's use
//     (once no order of that checkout still uses it) and the promoter attribution;
//   - closes the order: cancelled (or returned), refunded, who and why, history.
// It does nothing to an order that has already left the allowed states, so a retry is safe.
// =============================================================================

import * as admin from "firebase-admin";
import {HttpsError} from "firebase-functions/v2/https";
import {PLATFORM_ACCOUNTS, providerPendingAccount, userWalletAccount} from "./ledger/index.js";
import {EntryBuilder, WalletLeg, escrowAccountFor, moveMoney, toKobo} from "./wallets.js";
import {recordEarningsHold} from "./holds.js";
import {productPaidByCard} from "./marketplace-card-refunds.js";
import {releaseFlashSaleUnits} from "./flash-sales.js";
import {PROMO_CODES} from "./promo-codes.js";
import {stageCreditRestore} from "../referrals.js";
import {stageAttributionReversed} from "../promoters/attribution.js";

const db = () => admin.firestore();

export type OrderActor = "buyer" | "seller" | "system" | "admin";

export interface RefundOptions {
  /** Machine reason, stored as cancelReason: e.g. "declined:out_of_stock", "accept_missed". */
  reason: string;
  by: OrderActor;
  /** The person, when it was a person. */
  byUid?: string;
  /** Shown to the buyer and seller, and kept in history. */
  note?: string;
  /** The deliveryStatus values this refund may run from. */
  allowed: string[];
  /** Extra checks on the order read in the transaction; throw to refuse, or return more fields to write. */
  check?: (order: FirebaseFirestore.DocumentData) => Record<string, unknown> | void;
  /** Failed deliveries (decided 2026-11-25): the seller keeps the delivery fee. */
  keepShippingFee?: boolean;
  /** Declined as out of stock: the products (or options) go to 0 instead of getting units back. */
  zeroStock?: boolean;
  /** Counted against the seller in seller_stats. */
  sellerMiss?: "accept" | "ship";
  /** Refuse (instead of quietly skip) when the order is no longer in an allowed state. */
  strict?: boolean;
  /** The journal id's suffix; team refunds keep their own. */
  journalSuffix?: string;
  /** Extra order fields to write with the cancellation. */
  extra?: Record<string, unknown>;
  /** Where the order ends: "cancelled" (default), or "returned" for an accepted return. */
  finalStatus?: "cancelled" | "returned";
  /** Put the units back in stock (default). A faulty item that came back isn't sold again. */
  restock?: boolean;
}

export interface UndeliveredRefund {
  /** What goes back to the buyer (naira), not counting credit. */
  amount: number;
  to: "card" | "wallet";
  /** The delivery fee paid to the seller instead (naira). */
  keptFee: number;
  /** The order already wasn't in an allowed state: nothing happened. */
  skipped: boolean;
  order: FirebaseFirestore.DocumentData | null;
}

/**
 * A history entry (Timestamps, not serverTimestamp, which arrays can't hold).
 * @param {string} status The state entered (or the event).
 * @param {OrderActor} by Who.
 * @param {string} note What happened.
 * @param {string} byUid The person, if any.
 * @return {FirebaseFirestore.FieldValue} An arrayUnion to put on history.
 */
export function historyEntry(status: string, by: OrderActor, note = "", byUid?: string): FirebaseFirestore.FieldValue {
  return admin.firestore.FieldValue.arrayUnion({
    status, by, ...(byUid ? {byUid} : {}), note: note.slice(0, 300), at: admin.firestore.Timestamp.now(),
  });
}

/**
 * Refund and cancel a paid order that hasn't been delivered. See the file header.
 * @param {string} orderId The product order.
 * @param {RefundOptions} opts Why, by whom, and what to keep.
 * @return {Promise<UndeliveredRefund | null>} What was refunded, or null when the order was never paid.
 */
export async function refundUndeliveredOrder(orderId: string, opts: RefundOptions): Promise<UndeliveredRefund | null> {
  const orderRef = db().collection("product_orders").doc(orderId);
  return db().runTransaction(async (t) => {
    // ---- reads ----
    const order = (await t.get(orderRef)).data();
    const skip = (why: string): UndeliveredRefund => {
      if (opts.strict) throw new HttpsError("failed-precondition", why);
      return {amount: 0, to: "wallet", keptFee: 0, skipped: true, order: order || null};
    };
    if (!order) return skip("Order not found");
    if (order.paymentStatus === "awaiting_payment") return null;
    if (order.paymentStatus !== "escrow_held") return skip(`This order's payment is already ${String(order.paymentStatus).replace(/_/g, " ")}`);
    if (!opts.allowed.includes(order.deliveryStatus)) {
      return skip(`This order is already ${String(order.deliveryStatus).replace(/_/g, " ")}`);
    }
    const checked = opts.check?.(order) || {};

    // The coupon's use goes back only when no other order of the checkout still uses it.
    let codeRef: FirebaseFirestore.DocumentReference | null = null;
    if (order.couponCode && order.checkoutId) {
      const siblings = await t.get(db().collection("product_orders").where("checkoutId", "==", order.checkoutId));
      const stillUsed = siblings.docs.some((d) => d.id !== orderId && d.data().couponCode && !["cancelled", "returned"].includes(d.data().deliveryStatus));
      const code = await t.get(db().collection(PROMO_CODES).doc(String(order.couponCode)));
      if (!stillUsed && code.exists && (Number(code.data()?.usedCount) || 0) > 0) codeRef = code.ref;
    }
    const items: Array<Record<string, unknown>> = Array.isArray(order.items) ? order.items : [];
    const productIds = [...new Set(items.map((i) => String(i.productId)))];
    const products = opts.zeroStock ?
      new Map((await Promise.all(productIds.map((id) => t.get(db().collection("products").doc(id))))).map((s) => [s.id, s])) :
      new Map<string, FirebaseFirestore.DocumentSnapshot>();

    // ---- money ----
    const label = order.orderNumber || orderId.slice(-6).toUpperCase();
    const totalKobo = toKobo(order.totalAmount);
    const keptKobo = opts.keepShippingFee ? Math.min(toKobo(order.shippingFee), totalKobo) : 0;
    const refundKobo = totalKobo - keptKobo;
    const toCard = refundKobo > 0 && productPaidByCard(order);
    const journalId = `product_order:${orderId}:${opts.journalSuffix || "refund"}`;
    if (totalKobo > 0) {
      const builder = new EntryBuilder().debit(escrowAccountFor(order), totalKobo);
      if (refundKobo > 0) builder.credit(toCard ? PLATFORM_ACCOUNTS.refundsInTransit.accountId : userWalletAccount(order.buyerId), refundKobo);
      if (keptKobo > 0) builder.credit(providerPendingAccount(order.providerId), keptKobo);
      const wallets: WalletLeg[] = [];
      if (refundKobo > 0 && !toCard) {
        wallets.push({
          uid: order.buyerId,
          balanceDelta: refundKobo / 100,
          counters: {totalRefunded: refundKobo / 100},
          record: {
            type: "marketplace_refund",
            title: `Refund: Order #${label}`,
            description: opts.note || "Your order was cancelled and refunded",
            orderId,
            reason: opts.reason,
          },
        });
      }
      if (keptKobo > 0) {
        wallets.push({
          uid: order.providerId,
          counters: {heldEarnings: keptKobo / 100, totalEarnings: keptKobo / 100},
          record: {
            type: "marketplace_payout",
            title: `Delivery fee: Order #${label}`,
            description: (opts.finalStatus === "returned" ? "The buyer returned it (change of mind); you keep the delivery fee." :
              "The delivery failed after repeated attempts; you keep the delivery fee.") + " Held for 48 hours",
            orderId,
            amount: keptKobo / 100,
            direction: "credit",
            reason: opts.reason,
          },
        });
      }
      await moveMoney(db(), t, {
        journalId,
        type: toCard ? "marketplace_card_refund" : "marketplace_refund",
        description: `Order ${label} cancelled (${opts.reason})` + (toCard ? ", refunded to the card" : ""),
        entries: builder.entries,
        actor: opts.by === "admin" ? {type: "admin", id: opts.byUid || "admin"} :
          opts.by === "system" ? {type: "system", id: opts.reason} : {type: "user", id: opts.byUid || String(order.buyerId)},
        reason: opts.note || undefined,
        refs: {orderId, ...(order.groupBuyId ? {groupBuyId: String(order.groupBuyId)} : {}), ...(toCard ? {paystackReference: String(order.paymentReference || "")} : {})},
        wallets,
      });
      if (keptKobo > 0) {
        recordEarningsHold(db(), t, {journalId, providerId: order.providerId, amountNaira: keptKobo / 100, orderId, description: `Delivery fee, order #${label}`});
      }
    }

    // ---- writes ----
    stageAttributionReversed(t, orderId, order, true);
    stageCreditRestore(db(), t, String(order.buyerId), Number(order.creditAmount) || 0, orderId, `Order #${label} was cancelled`);
    releaseFlashSaleUnits(db(), t, order);
    if (codeRef) t.update(codeRef, {usedCount: admin.firestore.FieldValue.increment(-1)});
    const inc = admin.firestore.FieldValue.increment;
    const now = admin.firestore.FieldValue.serverTimestamp();
    for (const id of productIds) {
      const qty = items.filter((i) => String(i.productId) === id).reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
      const update: Record<string, unknown> = {soldCount: inc(-qty), updatedAt: now};
      if (opts.zeroStock) {
        // Out of stock: the next buyer shouldn't hit the same wall. Options go to 0 one by one.
        const product = products.get(id)?.data();
        const variantIds = new Set(items.filter((i) => String(i.productId) === id && i.variantId).map((i) => String(i.variantId)));
        if (variantIds.size && Array.isArray(product?.variants)) {
          update.variants = product!.variants.map((v: Record<string, unknown>) => (variantIds.has(String(v.id)) ? {...v, stock: 0} : v));
        } else {
          update.stock = 0;
        }
      } else if (opts.restock !== false) {
        update.stock = inc(qty);
      }
      t.update(db().collection("products").doc(id), update);
    }
    t.update(orderRef, {
      paymentStatus: "refunded",
      deliveryStatus: opts.finalStatus || "cancelled",
      cancelledBy: opts.by,
      cancelReason: opts.reason,
      ...(opts.note ? {cancelNote: opts.note.slice(0, 300)} : {}),
      ...(opts.sellerMiss ? {sellerMiss: opts.sellerMiss} : {}),
      cancelledAt: now,
      refundAmount: refundKobo / 100,
      refundMethod: toCard ? "card" : "wallet",
      refundStatus: toCard ? "processing" : "refunded",
      ...(keptKobo > 0 ? {sellerKeptFee: keptKobo / 100} : {}),
      ...(toCard ? {cardRefund: {status: "queued", amountKobo: refundKobo, attempts: 0}} : {}),
      reminderAt: null,
      reminderKind: null,
      cancelRespondBy: null,
      history: historyEntry(opts.finalStatus || "cancelled", opts.by, opts.note || opts.reason, opts.byUid),
      updatedAt: now,
      ...(opts.extra || {}),
      ...checked,
    });
    return {amount: refundKobo / 100, to: toCard ? "card" as const : "wallet" as const, keptFee: keptKobo / 100, skipped: false, order};
  });
}
