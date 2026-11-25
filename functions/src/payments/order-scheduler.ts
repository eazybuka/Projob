// =============================================================================
// ORDER DEADLINES (spec 0009, order lifecycle): one scheduler for every
// marketplace order deadline, so buyer money never waits on someone who has
// gone quiet. advanceProductOrders runs every 15 minutes:
//
//   order_placed past acceptBy          → cancelled, refunded, a seller miss
//   confirmed past shipBy + grace       → cancelled, refunded, a seller miss
//   confirmed past cancelRespondBy      → the buyer's cancellation request is approved
//   delivery_claimed past autoCompleteAt → delivered (return window opens), or paid with returns off
//   delivered past returnWindowEndsAt   → completed, escrow released to the seller
//   return_requested past returnRespondBy → the return is accepted
//   return_accepted past returnSendBy   → the return lapses, escrow released to the seller
//   return_shipped past returnReceiveBy → returned, the buyer refunded
//   any order past reminderAt           → its reminder (or soft deadline) fires
//
// Each order is handled in its own transaction that re-checks the order, so a
// re-run, an overlap, or an admin's extension in between never double-acts.
// refreshSellerStats (daily) keeps seller_stats/{uid} and alerts admins about
// sellers below the thresholds (alert only, decided 2026-11-25).
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {naira, sendUserEmail} from "../shared/email.js";
import {raiseAlert} from "./alerts.js";
import {verifyAdminAuth} from "./guards.js";
import {historyEntry, refundUndeliveredOrder} from "./order-refunds.js";
import {
  DAY, OrderSettings, ReminderKind, TIMER_STATUS, acceptedDeadlines, asFields, dispatchedDeadlines, lateCancelAt, loadOrderSettings,
  nextTimer, placedFields, sellerPerformance, sellerShortfalls,
} from "./order-rules.js";
import {labelOf, ms, startCardRefundIfAny, tell, tellCancelled, when} from "./order-lifecycle.js";
import {loadReturnSettings} from "./return-rules.js";

const ORDERS = "product_orders";
const BATCH = 100;

/** What one run did. */
export type AdvanceCounts = Record<"acceptMissed" | "lateShip" | "requestsApproved" | "autoCompleted" | "windowClosed" |
  "returnsAccepted" | "returnsLapsed" | "returnsRefunded" | "reminders" | "failed", number>;

/**
 * Handle every order past one of its deadlines. Safe to run at any time and again.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {number} nowMs Now (tests pass their own).
 * @return {Promise<AdvanceCounts>} What was done.
 */
export async function advanceOrders(db: FirebaseFirestore.Firestore, nowMs = Date.now()): Promise<AdvanceCounts> {
  const settings = await loadOrderSettings(db);
  const counts: AdvanceCounts = {
    acceptMissed: 0, lateShip: 0, requestsApproved: 0, autoCompleted: 0, windowClosed: 0,
    returnsAccepted: 0, returnsLapsed: 0, returnsRefunded: 0, reminders: 0, failed: 0,
  };
  const at = (t: number) => admin.firestore.Timestamp.fromMillis(t);
  const orders = db.collection(ORDERS);
  const each = async (q: FirebaseFirestore.Query, key: keyof AdvanceCounts, fn: (id: string) => Promise<boolean>) => {
    const snap = await q.limit(BATCH).get();
    for (const d of snap.docs) {
      try {
        if (await fn(d.id)) counts[key]++;
      } catch (e) {
        counts.failed++;
        logger.error(`❌ advanceProductOrders: ${key} on ${d.id} failed:`, e);
      }
    }
  };

  // 1. The seller never accepted.
  await each(orders.where("deliveryStatus", "==", "order_placed").where("acceptBy", "<=", at(nowMs)), "acceptMissed", async (id) => {
    const r = await refundUndeliveredOrder(id, {
      reason: "accept_missed", by: "system", sellerMiss: "accept", allowed: ["order_placed"],
      note: "The seller didn't confirm in time",
      check: (o) => {
        if ((ms(o.acceptBy) ?? Infinity) > nowMs) throw new Error("extended");
      },
    }).catch((e) => (e?.message === "extended" ? null : Promise.reject(e)));
    if (!r || r.skipped) return false;
    await startCardRefundIfAny(id, r);
    await tellCancelled(id, r, "The seller didn't confirm your order in time, so we cancelled it",
      `Order #${labelOf(r.order || {}, id)} was cancelled because it wasn't accepted in time. Missed orders lower your store's rating.`);
    return true;
  });

  // 2. Accepted but never shipped, even after the grace days.
  const lateBefore = nowMs - settings.lateShipGraceDays * DAY;
  for (const status of ["confirmed", "processing"]) {
    await each(orders.where("deliveryStatus", "==", status).where("shipBy", "<=", at(lateBefore)), "lateShip", async (id) => {
      const r = await refundUndeliveredOrder(id, {
        reason: "late_ship", by: "system", sellerMiss: "ship", allowed: ["confirmed", "processing"],
        note: "The seller didn't ship in time",
        check: (o) => {
          if (lateCancelAt(ms(o.shipBy) ?? Infinity, settings) > nowMs) throw new Error("extended");
        },
      }).catch((e) => (e?.message === "extended" ? null : Promise.reject(e)));
      if (!r || r.skipped) return false;
      await startCardRefundIfAny(id, r);
      await tellCancelled(id, r, "The seller didn't ship your order in time, so we cancelled it",
        `Order #${labelOf(r.order || {}, id)} was cancelled because it wasn't shipped in time.`);
      return true;
    });
  }

  // 3. A cancellation request the seller didn't answer: approved.
  await each(orders.where("deliveryStatus", "==", "confirmed").where("cancelRespondBy", "<=", at(nowMs)), "requestsApproved", async (id) => {
    const r = await refundUndeliveredOrder(id, {
      reason: "buyer_request_auto_approved", by: "buyer", allowed: ["confirmed", "processing"],
      note: "The seller didn't answer the cancellation request in time",
      check: (o) => {
        if (o.cancellationRequest?.status !== "pending" || (ms(o.cancelRespondBy) ?? Infinity) > nowMs) throw new Error("extended");
      },
      extra: {"cancellationRequest.status": "approved", "cancellationRequest.answeredAt": at(nowMs)},
    }).catch((e) => (e?.message === "extended" ? null : Promise.reject(e)));
    if (!r || r.skipped) return false;
    await startCardRefundIfAny(id, r);
    await tellCancelled(id, r, "The seller didn't answer your cancellation request in time, so we cancelled the order",
      `Order #${labelOf(r.order || {}, id)} was cancelled: you didn't answer the buyer's request within the time allowed.`);
    return true;
  });

  // 4. Delivered (the seller says) and the buyer stayed silent: delivered (the return window opens), or paid with returns off.
  const returns = await loadReturnSettings(db);
  await each(orders.where("deliveryStatus", "==", "delivery_claimed").where("autoCompleteAt", "<=", at(nowMs)), "autoCompleted", async (id) => {
    const {stageOrderDelivered} = await import("./marketplace.js");
    const ref = db.collection(ORDERS).doc(id);
    let done: Awaited<ReturnType<typeof stageOrderDelivered>> | null = null;
    let order: FirebaseFirestore.DocumentData = {};
    await db.runTransaction(async (t) => {
      const o = (await t.get(ref)).data();
      if (!o || o.deliveryStatus !== "delivery_claimed" || o.paymentStatus !== "escrow_held" || (ms(o.autoCompleteAt) ?? Infinity) > nowMs) return;
      order = o;
      done = await stageOrderDelivered(t, ref, o, "auto_completed", returns);
    });
    if (!done) return false;
    const d = done as Awaited<ReturnType<typeof stageOrderDelivered>>;
    const label = labelOf(order, id);
    if (d.released) {
      await tell(String(order.buyerId), id, "✅ Order complete", `Order #${label} completed automatically. Enjoy it, and leave a review to help other buyers.`,
        "buyer", "marketplace_order_completed");
      await tell(String(order.providerId), id, "💰 Marketplace payout credited", `${naira(d.payout)} for order #${label} is in your wallet (held for 48 hours).`,
        "seller", "wallet_payout");
    } else {
      await tell(String(order.buyerId), id, "✅ Order delivered",
        `Order #${label} is marked delivered. Something wrong? You can return it until ${when(d.windowEndsAt as number)}.`,
        "buyer", "marketplace_order_delivered");
      await tell(String(order.providerId), id, "📦 Order delivered",
        `Order #${label} is complete on the buyer's side. Your payment is released on ${when(d.windowEndsAt as number)}, when the return window closes.`,
        "seller", "marketplace_order_delivered");
    }
    return true;
  });

  // 5–8. The returns window (spec 0009 Phase 3), each step in its own re-checking transaction.
  const r = await import("./order-returns.js");
  await each(orders.where("deliveryStatus", "==", "delivered").where("returnWindowEndsAt", "<=", at(nowMs)), "windowClosed",
    (id) => r.releaseAfterDeadline(id, "return_window_closed", nowMs));
  await each(orders.where("deliveryStatus", "==", "return_requested").where("returnRespondBy", "<=", at(nowMs)), "returnsAccepted",
    (id) => r.autoAcceptReturn(id, nowMs, returns));
  await each(orders.where("deliveryStatus", "==", "return_accepted").where("returnSendBy", "<=", at(nowMs)), "returnsLapsed",
    (id) => r.releaseAfterDeadline(id, "return_lapsed", nowMs));
  await each(orders.where("deliveryStatus", "==", "return_shipped").where("returnReceiveBy", "<=", at(nowMs)), "returnsRefunded",
    (id) => r.autoRefundReturn(id, nowMs));

  // 9. Reminders and soft deadlines.
  await each(orders.where("reminderAt", "<=", at(nowMs)), "reminders", (id) => fireReminder(db, id, nowMs, settings));

  return counts;
}

/**
 * Fire one order's timer: move it on (in a transaction), then send the message.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {string} id The order.
 * @param {number} nowMs Now.
 * @param {OrderSettings} settings The timings.
 * @return {Promise<boolean>} Whether it fired.
 */
async function fireReminder(db: FirebaseFirestore.Firestore, id: string, nowMs: number, settings: OrderSettings): Promise<boolean> {
  const ref = db.collection(ORDERS).doc(id);
  let fired: ReminderKind | null = null;
  let o: FirebaseFirestore.DocumentData = {};
  await db.runTransaction(async (t) => {
    const order = (await t.get(ref)).data();
    if (!order) return;
    const kind = order.reminderKind as ReminderKind | null;
    const due = ms(order.reminderAt);
    if (due === null || due > nowMs) return;
    if (!kind || TIMER_STATUS[kind] !== order.deliveryStatus || order.paymentStatus !== "escrow_held") {
      // Left over from an earlier state: clear it.
      t.update(ref, {reminderAt: null, reminderKind: null});
      return;
    }
    fired = kind;
    o = order;
    const next = nextTimer(kind, {acceptBy: ms(order.acceptBy) ?? undefined, pickupBy: ms(order.pickupBy) ?? undefined, readyAt: ms(order.readyAt) ?? undefined});
    t.update(ref, {
      ...asFields(next),
      ...(kind === "late_ship" ? {shipLate: true} : {}),
      ...(kind === "not_received" ? {deliveryOverdue: true} : {}),
      ...(kind === "pickup_expired" ? {needsAdmin: {reason: "pickup_expired", at: admin.firestore.Timestamp.fromMillis(nowMs)}} : {}),
      ...(kind === "pickup_expired" ? {history: historyEntry("pickup_expired", "system", "Not collected in time; EazyBuka support will follow up")} : {}),
    });
  });
  if (!fired) return false;
  const kind = fired as ReminderKind;
  const label = labelOf(o, id);
  const buyer = String(o.buyerId);
  const seller = String(o.providerId);
  switch (kind) {
  case "accept_12h":
  case "accept_2h":
    await tell(seller, id, kind === "accept_2h" ? "⏰ 2 hours left to accept" : "⏰ Order waiting for you",
      `Accept or decline order #${label} by ${when(ms(o.acceptBy) as number)}, or it's cancelled and the buyer refunded.`,
      "seller", "marketplace_accept_reminder");
    if (kind === "accept_12h") {
      await sendUserEmail(seller, {
        subject: `Accept order #${label} by ${when(ms(o.acceptBy) as number)}`,
        title: "An order is waiting for you",
        emoji: "",
        paragraphs: [`Order #${label} (${naira(Number(o.totalAmount) || 0)}) is paid and waiting for you to accept it.`,
          `If you don't accept or decline it by ${when(ms(o.acceptBy) as number)}, it's cancelled and the buyer refunded.`],
        cta: {label: "Open your orders", path: "/marketplace/orders", app: "provider"},
      });
    }
    break;
  case "late_ship":
    await tell(buyer, id, "Your order hasn't shipped yet",
      `${o.providerName || "The seller"} was due to ship order #${label} by ${when(ms(o.shipBy) as number)}. ` +
      "You can cancel now for a full refund, or keep waiting.", "buyer", "marketplace_late_ship");
    await tell(seller, id, "⚠️ You're late shipping an order",
      `Order #${label} was due to ship by ${when(ms(o.shipBy) as number)}. The buyer can now cancel, and it's cancelled automatically on ` +
      `${when(lateCancelAt(ms(o.shipBy) as number, settings))} if it hasn't shipped.`, "seller", "marketplace_late_ship");
    break;
  case "not_received":
    await tell(buyer, id, "Has your order arrived?",
      `Order #${label} should have arrived by now. If it hasn't, tap "Not received" on the order and EazyBuka support will step in. Your payment stays held.`,
      "buyer", "marketplace_not_received");
    await tell(seller, id, "Order past its arrival date",
      `Order #${label} is past its expected arrival. Mark it delivered once it's handed over, or contact the buyer.`, "seller", "marketplace_not_received");
    break;
  case "auto_complete_24h":
    await tell(buyer, id, "Your order completes tomorrow",
      `Order #${label} completes on ${when(ms(o.autoCompleteAt) as number)} and the seller is paid. If something's wrong, report it before then.`,
      "buyer", "marketplace_auto_complete_reminder");
    break;
  case "pickup_d3":
  case "pickup_d6":
    await tell(buyer, id, "📦 Your order is waiting to be collected",
      `Collect order #${label} from ${o.providerName || "the seller"} by ${when(ms(o.pickupBy) as number)}.`, "buyer", "marketplace_pickup_reminder");
    break;
  case "return_window_1d":
    await tell(buyer, id, "Return window closes tomorrow",
      `You can return order #${label} until ${when(ms(o.returnWindowEndsAt) as number)}. After that the seller is paid. ` +
      "Happy with it? Tap \"Keep item\" or leave a review.", "buyer", "marketplace_return_window_reminder");
    break;
  case "pickup_expired":
    await tell(seller, id, "Order not collected", `The buyer didn't collect order #${label} in time. EazyBuka support will contact you both.`,
      "seller", "marketplace_pickup_expired");
    await raiseAlert(db, {
      kind: "order_stuck", key: id, subject: `Pickup not collected: order ${label}`,
      message: `Order ${id} (${naira(Number(o.totalAmount) || 0)}, seller ${o.providerName || seller}) wasn't collected by its pickup date. ` +
        "Contact the seller and buyer, then cancel and refund or extend it from Marketplace → Stuck orders.",
      details: {orderId: id},
    }).catch((e) => logger.warn("Pickup alert failed:", e));
    break;
  }
  return true;
}

/** Every 15 minutes: act on every marketplace order past a deadline. */
export const advanceProductOrders = onSchedule(
  {schedule: "every 15 minutes", timeZone: "Africa/Lagos", region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], maxInstances: 1, timeoutSeconds: 540},
  async () => {
    const counts = await advanceOrders(admin.firestore());
    if (Object.values(counts).some((n) => n > 0)) logger.log("📦 Order deadlines:", counts);
  }
);

/**
 * Give open orders placed before the lifecycle shipped their deadlines, counted
 * from now (not from when they were placed), so nothing is cancelled the moment
 * it deploys. Orders that already have a deadline are left alone; safe to re-run.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {number} nowMs Now.
 * @return {Promise<Record<string, number>>} Orders updated per state.
 */
export async function backfillOrderDeadlines(db: FirebaseFirestore.Firestore, nowMs = Date.now()): Promise<Record<string, number>> {
  const settings = await loadOrderSettings(db);
  const out: Record<string, number> = {order_placed: 0, confirmed: 0, dispatched: 0};
  const snap = await db.collection(ORDERS).where("deliveryStatus", "in", ["order_placed", "confirmed", "processing", "dispatched"]).get();
  let batch = db.batch();
  let n = 0;
  for (const d of snap.docs) {
    const o = d.data();
    if (o.paymentStatus !== "escrow_held") continue;
    let patch: Record<string, unknown> | null = null;
    if (o.deliveryStatus === "order_placed" && !o.acceptBy) {
      patch = placedFields(nowMs, settings);
      out.order_placed++;
    } else if ((o.deliveryStatus === "confirmed" || o.deliveryStatus === "processing") && !o.shipBy) {
      patch = asFields(acceptedDeadlines(nowMs, settings.defaultHandlingDays));
      out.confirmed++;
    } else if (o.deliveryStatus === "dispatched" && !o.deliverBy) {
      patch = asFields(dispatchedDeadlines(nowMs, o.shippingQuote?.etaMaxDays, settings));
      out.dispatched++;
    }
    if (!patch) continue;
    batch.update(d.ref, {...patch, lifecycleBackfilledAt: admin.firestore.Timestamp.fromMillis(nowMs)});
    if (++n % 400 === 0) {
      await batch.commit();
      batch = db.batch();
    }
  }
  if (n % 400 !== 0) await batch.commit();
  return out;
}

/** Admin: run the deadline backfill once after deploying the lifecycle. */
export const runOrderDeadlineBackfill = onCall({region: "us-central1", cors: true, timeoutSeconds: 540}, async (request) => {
  if (!(await verifyAdminAuth(request))) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");
  const result = await backfillOrderDeadlines(admin.firestore());
  logger.log(`🧾 Order deadline backfill by ${request.auth?.uid}:`, result);
  return result;
});

export const SELLER_STATS = "seller_stats";
const WINDOW_DAYS = 90;

/**
 * Rebuild seller_stats/{uid} from the last 90 days of orders and alert admins
 * about sellers below the thresholds (no automatic pause).
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {number} nowMs Now.
 * @return {Promise<{sellers: number, alerts: number}>} Sellers updated and alerts raised.
 */
export async function rebuildSellerStats(db: FirebaseFirestore.Firestore, nowMs = Date.now()): Promise<{sellers: number; alerts: number}> {
  const settings = await loadOrderSettings(db);
  const since = admin.firestore.Timestamp.fromMillis(nowMs - WINDOW_DAYS * DAY);
  const snap = await db.collection(ORDERS).where("createdAt", ">=", since).get();
  const bySeller = new Map<string, Parameters<typeof sellerPerformance>[0]>();
  for (const d of snap.docs) {
    const o = d.data();
    // Only orders a seller was asked to act on: paid, and past any team wait.
    if (!o.providerId || ["awaiting_payment", "payment_failed", "unpaid"].includes(o.paymentStatus)) continue;
    if (o.deliveryStatus === "awaiting_team" || o.cancelReason === "team_not_filled") continue;
    const placedAt = ms(o.placedAt) ?? ms(o.teamCompletedAt) ?? ms(o.paidAt) ?? ms(o.createdAt);
    const list = bySeller.get(o.providerId) || [];
    list.push({
      placedAt,
      acceptedAt: ms(o.acceptedAt),
      declined: String(o.cancelReason || "").startsWith("declined:"),
      missed: o.sellerMiss === "accept" || o.sellerMiss === "ship" ? o.sellerMiss : null,
      dispatchedAt: ms(o.dispatchedAt),
      shipBy: ms(o.shipBy),
      sellerCancelled: o.cancelledBy === "seller" || !!o.sellerMiss,
    });
    bySeller.set(o.providerId, list);
  }
  // All-time items sold and rating across the seller's listings, for the product page's seller card.
  // A projection keeps the read small; reviews are rated per product, weighted by review count here.
  const listings = await db.collection("products").select("providerId", "soldCount", "rating", "reviewCount").get();
  const shop = new Map<string, {itemsSold: number; ratingSum: number; ratingCount: number}>();
  for (const d of listings.docs) {
    const p = d.data();
    if (!p.providerId) continue;
    const s = shop.get(p.providerId) || {itemsSold: 0, ratingSum: 0, ratingCount: 0};
    s.itemsSold += Math.max(0, Number(p.soldCount) || 0);
    const count = Math.max(0, Number(p.reviewCount) || 0);
    if (count > 0 && Number(p.rating) > 0) {
      s.ratingSum += Number(p.rating) * count;
      s.ratingCount += count;
    }
    shop.set(p.providerId, s);
  }

  let alerts = 0;
  for (const uid of new Set([...bySeller.keys(), ...shop.keys()])) {
    const perf = sellerPerformance(bySeller.get(uid) || []);
    const s = shop.get(uid) || {itemsSold: 0, ratingSum: 0, ratingCount: 0};
    await db.collection(SELLER_STATS).doc(uid).set({
      ...perf,
      itemsSold: s.itemsSold,
      rating: s.ratingCount ? Math.round((s.ratingSum / s.ratingCount) * 10) / 10 : null,
      ratingCount: s.ratingCount,
      windowDays: WINDOW_DAYS,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    const short = sellerShortfalls(perf, settings);
    if (short.length) {
      const made = await raiseAlert(db, {
        kind: "seller_performance", key: uid, subject: "Seller below the order standards",
        message: `Seller ${uid} over the last ${WINDOW_DAYS} days (${perf.orders} orders): ${short.join("; ")}. ` +
          "Review them in the admin; nothing was paused automatically.",
        details: {sellerId: uid, ...perf},
      }, nowMs).catch(() => false);
      if (made) alerts++;
    }
  }
  return {sellers: new Set([...bySeller.keys(), ...shop.keys()]).size, alerts};
}

/** Daily: seller performance for store and product pages, and alerts for admins. */
export const refreshSellerStats = onSchedule(
  {schedule: "every day 03:30", timeZone: "Africa/Lagos", region: "us-central1", maxInstances: 1, timeoutSeconds: 540},
  async () => {
    const r = await rebuildSellerStats(admin.firestore());
    logger.log(`📊 Seller stats: ${r.sellers} sellers, ${r.alerts} alerts`);
  }
);
