// =============================================================================
// GROUP BUYING, "TEAM UP" (spec 0009, Phase 2 item 7)
//
// A seller sets a team price and size on a product (setTeamBuy). A buyer starts
// a team by paying the team price (placeProductOrder with team: {mode: "start"})
// and shares the link; others join (team: {mode: "join", groupId}) within the
// window (default 24h). Each member's order waits in deliveryStatus
// "awaiting_team": the seller can't ship it and delivery can't be confirmed.
//
//   - When the last place is paid for, every member's order moves to
//     "order_placed" and the seller ships as usual.
//   - If the window ends first, expireTeamBuys refunds every member who paid
//     (the way they paid, through refundUndeliveredOrder), gives back
//     credit and stock, and cancels unpaid card checkouts. Decision 2026-11-24:
//     refund, never charge the solo price later.
//
// group_buys/{id} is public (counts, leader's first name, deadline);
// group_buys/{id}/members/{uid} is backend-only. A place is held while a card
// payment is pending and given back if it isn't paid (cancelUnpaidOrder).
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {cached} from "../shared/cache.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {naira} from "../shared/email.js";

export const GROUP_BUYS = "group_buys";
export const AWAITING_TEAM = "awaiting_team";
const HOUR = 60 * 60 * 1000;

export const DEFAULT_TEAM_BUY_SETTINGS = {
  enabled: true,
  /** Biggest team a seller may ask for. */
  maxTeamSize: 3,
  /** The team price must be at least this much below the regular price. */
  minDiscountPercent: 10,
  /** How long a team has to fill. */
  windowHours: 24,
};
export type TeamBuySettings = typeof DEFAULT_TEAM_BUY_SETTINGS;

/**
 * The admin's settings over the defaults; anything out of range falls back.
 * @param {Record<string, unknown>} raw platform_settings/team_buys.
 * @return {TeamBuySettings} Usable settings.
 */
export function parseTeamBuySettings(raw: Record<string, unknown>): TeamBuySettings {
  const d = DEFAULT_TEAM_BUY_SETTINGS;
  const pick = (key: keyof TeamBuySettings, min: number, max: number): number => {
    const n = Number(raw[key]);
    return Number.isInteger(n) && n >= min && n <= max ? n : d[key] as number;
  };
  return {
    enabled: raw.enabled !== false,
    maxTeamSize: pick("maxTeamSize", 2, 10),
    minDiscountPercent: pick("minDiscountPercent", 1, 90),
    windowHours: pick("windowHours", 1, 72),
  };
}

/**
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @return {Promise<TeamBuySettings>} platform_settings/team_buys, cached for a minute.
 */
export async function loadTeamBuySettings(db: FirebaseFirestore.Firestore = admin.firestore()): Promise<TeamBuySettings> {
  const raw = await cached("platform_settings/team_buys", 60_000,
    async () => (await db.collection("platform_settings").doc("team_buys").get()).data() || {});
  return parseTeamBuySettings(raw);
}

/**
 * The most a team price may be for this regular price.
 * @param {number} regularPrice The product's price.
 * @param {number} minDiscountPercent The admin's minimum discount.
 * @return {number} Whole naira.
 */
export function maxTeamPrice(regularPrice: number, minDiscountPercent: number): number {
  return Math.floor((regularPrice * (100 - minDiscountPercent)) / 100);
}

/**
 * Check a seller's team offer.
 * @param {unknown} raw {teamPrice, teamSize}.
 * @param {FirebaseFirestore.DocumentData} product The product.
 * @param {TeamBuySettings} settings The admin's limits.
 * @return {{price: number, size: number}} The offer.
 */
export function checkTeamTerms(raw: unknown, product: FirebaseFirestore.DocumentData, settings: TeamBuySettings): {price: number; size: number} {
  const r = (raw || {}) as Record<string, unknown>;
  const price = Number(r.teamPrice);
  const size = Number(r.teamSize);
  const bad = (m: string) => new HttpsError("invalid-argument", m);
  if (product.hasVariants) throw bad("Team prices are for products without options (sizes, colours) for now.");
  const regular = Number(product.price) || 0;
  if (!(regular > 0)) throw bad("Give the product a price first.");
  if (!Number.isInteger(price) || price < 1) throw bad("The team price must be a whole naira amount.");
  const max = maxTeamPrice(regular, settings.minDiscountPercent);
  if (price > max) throw bad(`A team price must be at least ${settings.minDiscountPercent}% off: ₦${max.toLocaleString("en-NG")} or less.`);
  if (!Number.isInteger(size) || size < 2 || size > settings.maxTeamSize) throw bad(`A team is 2 to ${settings.maxTeamSize} people.`);
  return {price, size};
}

/**
 * The team price a product offers now, or null when it has none (or the
 * seller has since lowered the regular price so it's no longer a discount).
 * @param {FirebaseFirestore.DocumentData} product The product.
 * @param {TeamBuySettings} settings The admin's limits.
 * @return {{price: number, size: number} | null} The live offer.
 */
export function liveTeamOffer(product: FirebaseFirestore.DocumentData, settings: TeamBuySettings): {price: number; size: number} | null {
  const t = product.teamBuy;
  if (!settings.enabled || !t || product.hasVariants) return null;
  const price = Number(t.price);
  const size = Number(t.size);
  if (!(price > 0) || !(size >= 2) || price > maxTeamPrice(Number(product.price) || 0, settings.minDiscountPercent)) return null;
  return {price, size};
}

/** Seller: set or remove a product's team price. */
export const setTeamBuy = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const db = admin.firestore();
    const productId = String(request.data?.productId || "");
    const productRef = db.collection("products").doc(productId);
    const product = productId ? (await productRef.get()).data() : null;
    if (!product) throw new HttpsError("not-found", "Product not found");
    if (product.providerId !== request.auth.uid) throw new HttpsError("permission-denied", "You can only change your own products");
    if (request.data?.off === true) {
      // Teams already forming keep their price; new teams can't start.
      await productRef.update({teamBuy: admin.firestore.FieldValue.delete(), updatedAt: admin.firestore.FieldValue.serverTimestamp()});
      return {success: true, teamBuy: null};
    }
    const settings = await loadTeamBuySettings(db);
    if (!settings.enabled) throw new HttpsError("failed-precondition", "Team buying is paused right now.");
    const teamBuy = checkTeamTerms(request.data, product, settings);
    await productRef.update({teamBuy, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
    return {success: true, teamBuy};
  }
);

/** What placeProductOrder needs to do for a team checkout, worked out from its reads. */
export interface TeamPlan {
  mode: "start" | "join";
  groupRef: FirebaseFirestore.DocumentReference;
  memberRef: FirebaseFirestore.DocumentReference;
  price: number;
  size: number;
  /** This payment fills the team (only when paid now). */
  completes: boolean;
  /** The other members' orders, when this payment completes the team. */
  otherOrderIds: string[];
  group: FirebaseFirestore.DocumentData | null;
}

/**
 * Read and check a team checkout inside placeProductOrder's transaction (reads only).
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {unknown} raw The request's `team`: {mode: "start"} or {mode: "join", groupId}.
 * @param {string} buyerId The buyer.
 * @param {string} productId The one product in the checkout.
 * @param {FirebaseFirestore.DocumentData} product It.
 * @param {TeamBuySettings} settings The admin's limits.
 * @param {number} nowMs The time now.
 * @return {Promise<TeamPlan>} What to write; call finishTeamPlan once it's known whether the order is paid now.
 */
export async function planTeamCheckout(
  db: FirebaseFirestore.Firestore, t: FirebaseFirestore.Transaction, raw: unknown, buyerId: string, productId: string,
  product: FirebaseFirestore.DocumentData, settings: TeamBuySettings, nowMs: number
): Promise<TeamPlan> {
  const r = (raw || {}) as {mode?: unknown; groupId?: unknown};
  if (r.mode === "start") {
    const offer = liveTeamOffer(product, settings);
    if (!offer) throw new HttpsError("failed-precondition", "This product doesn't have a team price right now.");
    const groupRef = db.collection(GROUP_BUYS).doc();
    return {
      mode: "start", groupRef, memberRef: groupRef.collection("members").doc(buyerId), price: offer.price, size: offer.size,
      completes: false, otherOrderIds: [], group: null,
    };
  }
  if (r.mode !== "join" || typeof r.groupId !== "string" || !r.groupId) throw new HttpsError("invalid-argument", "Unknown team");
  const groupRef = db.collection(GROUP_BUYS).doc(r.groupId);
  const memberRef = groupRef.collection("members").doc(buyerId);
  const [groupSnap, memberSnap] = await Promise.all([t.get(groupRef), t.get(memberRef)]);
  const group = groupSnap.data();
  if (!group || group.productId !== productId) throw new HttpsError("not-found", "This team doesn't exist");
  if (group.status !== "forming" || (group.expiresAt?.toMillis?.() || 0) <= nowMs) {
    throw new HttpsError("failed-precondition", "This team has closed. You can start a new one.");
  }
  if (memberSnap.exists) throw new HttpsError("failed-precondition", "You're already in this team");
  if ((Number(group.reserved) || 0) >= Number(group.size)) {
    throw new HttpsError("failed-precondition", "This team is full (someone may still be paying). You can start a new one.");
  }
  return {
    mode: "join", groupRef, memberRef, price: Number(group.teamPrice), size: Number(group.size),
    completes: false, otherOrderIds: [], group,
  };
}

/**
 * Once it's known whether this order is paid now: does it fill the team? If so,
 * read the other members' orders (still a read, so before any write).
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {TeamPlan} plan From planTeamCheckout.
 * @param {boolean} paidNow The order is paid in this transaction.
 * @return {Promise<void>} Fills plan.completes and plan.otherOrderIds.
 */
export async function finishTeamPlan(t: FirebaseFirestore.Transaction, plan: TeamPlan, paidNow: boolean): Promise<void> {
  if (plan.mode !== "join" || !paidNow || !plan.group) return;
  plan.completes = (Number(plan.group.paid) || 0) + 1 >= plan.size;
  if (plan.completes) {
    plan.otherOrderIds = (await t.get(plan.groupRef.collection("members"))).docs.map((d) => String(d.data().orderId));
  }
}

/**
 * A team member's card payment arrived (in the fulfilment transaction): read
 * the team (reads only) and say what to write. The team must still be forming.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string} groupId The team.
 * @param {string} buyerId The member.
 * @return {Promise<{completes: boolean, otherOrderIds: string[]}>} Whether this payment fills it.
 */
export async function planTeamPayment(
  db: FirebaseFirestore.Firestore, t: FirebaseFirestore.Transaction, groupId: string, buyerId: string
): Promise<{completes: boolean; otherOrderIds: string[]} | {closed: true}> {
  const groupRef = db.collection(GROUP_BUYS).doc(groupId);
  const [groupSnap, memberSnap] = await Promise.all([t.get(groupRef), t.get(groupRef.collection("members").doc(buyerId))]);
  const group = groupSnap.data();
  if (!group || group.status !== "forming" || !memberSnap.exists) return {closed: true};
  const completes = (Number(group.paid) || 0) + 1 >= Number(group.size);
  const otherOrderIds = completes ?
    (await t.get(groupRef.collection("members"))).docs.map((d) => String(d.data().orderId)) :
    [];
  return {completes, otherOrderIds};
}

/**
 * Write a member's card payment (writes only).
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string} groupId The team.
 * @param {string} buyerId The member.
 * @param {boolean} completes This payment fills the team.
 * @param {string[]} otherOrderIds The other members' orders (when it does).
 * @param {Record<string, unknown>} placed The order-lifecycle fields for orders released now (placedFields).
 */
export function stageTeamPayment(
  t: FirebaseFirestore.Transaction, groupId: string, buyerId: string, completes: boolean, otherOrderIds: string[], placed: Record<string, unknown> = {}
): void {
  const groupRef = admin.firestore().collection(GROUP_BUYS).doc(groupId);
  const now = admin.firestore.FieldValue.serverTimestamp();
  t.update(groupRef.collection("members").doc(buyerId), {paid: true, paidAt: now});
  t.update(groupRef, {paid: admin.firestore.FieldValue.increment(1), ...(completes ? {status: "complete", completedAt: now} : {}), updatedAt: now});
  if (completes) releaseTeamOrders(t, otherOrderIds, placed);
}

/**
 * An unpaid member's place is given back (writes only).
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string} groupId The team.
 * @param {string} buyerId The member.
 */
export function stageTeamPlaceReleased(t: FirebaseFirestore.Transaction, groupId: string, buyerId: string): void {
  const groupRef = admin.firestore().collection(GROUP_BUYS).doc(groupId);
  t.delete(groupRef.collection("members").doc(buyerId));
  t.update(groupRef, {reserved: admin.firestore.FieldValue.increment(-1), updatedAt: admin.firestore.FieldValue.serverTimestamp()});
}

/**
 * Write a planned team checkout (writes only).
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {TeamPlan} plan From planTeamCheckout.
 * @param {object} o The order: id, buyer, product, whether it's paid now.
 * @param {TeamBuySettings} settings The admin's window.
 * @param {number} nowMs The time now.
 * @param {Record<string, unknown>} placed The order-lifecycle fields for orders released now (placedFields).
 */
export function stageTeamCheckout(
  t: FirebaseFirestore.Transaction, plan: TeamPlan,
  o: {orderId: string; buyerId: string; buyerFirstName: string; productId: string; product: FirebaseFirestore.DocumentData; paid: boolean},
  settings: TeamBuySettings, nowMs: number, placed: Record<string, unknown> = {}
): void {
  const now = admin.firestore.FieldValue.serverTimestamp();
  t.set(plan.memberRef, {uid: o.buyerId, orderId: o.orderId, paid: o.paid, joinedAt: now});
  if (plan.mode === "start") {
    t.create(plan.groupRef, {
      id: plan.groupRef.id,
      productId: o.productId,
      providerId: o.product.providerId,
      productTitle: o.product.title || "",
      thumbnailUrl: o.product.thumbnailUrl || "",
      teamPrice: plan.price,
      regularPrice: Number(o.product.price) || 0,
      size: plan.size,
      reserved: 1,
      paid: o.paid ? 1 : 0,
      leaderName: o.buyerFirstName,
      status: "forming",
      expiresAt: admin.firestore.Timestamp.fromMillis(nowMs + settings.windowHours * HOUR),
      createdAt: now,
      updatedAt: now,
    });
    return;
  }
  const inc = admin.firestore.FieldValue.increment;
  t.update(plan.groupRef, {
    reserved: inc(1), ...(o.paid ? {paid: inc(1)} : {}),
    ...(plan.completes ? {status: "complete", completedAt: now} : {}),
    updatedAt: now,
  });
  if (plan.completes) releaseTeamOrders(t, plan.otherOrderIds, placed);
}

/**
 * Move team orders from awaiting_team to order_placed (the team is full). Writes only.
 * The seller's clock starts now, not when each member paid (spec 0009, use case 12).
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string[]} orderIds The orders.
 * @param {Record<string, unknown>} placed The order-lifecycle fields (placedFields).
 */
export function releaseTeamOrders(t: FirebaseFirestore.Transaction, orderIds: string[], placed: Record<string, unknown> = {}): void {
  const db = admin.firestore();
  for (const id of orderIds) {
    t.update(db.collection("product_orders").doc(id), {
      ...placed,
      deliveryStatus: "order_placed", teamCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
}

/**
 * Tell a full team's members and the seller. Never throws.
 * @param {string} groupId The team.
 */
export async function tellTeamComplete(groupId: string): Promise<void> {
  try {
    const db = admin.firestore();
    const group = (await db.collection(GROUP_BUYS).doc(groupId).get()).data();
    if (!group) return;
    const members = await db.collection(GROUP_BUYS).doc(groupId).collection("members").get();
    await Promise.all(members.docs.map((m) => sendInAppNotificationAndPush(String(m.data().uid), {
      title: "🎉 Your team is full",
      body: `Your ${group.productTitle} order at the team price is going ahead. The seller will prepare it now.`,
      category: "order", type: "team_buy_complete", link: `/order/product/${m.data().orderId}`,
      data: {type: "team_buy_complete", orderId: String(m.data().orderId)},
    }).catch((e) => logger.warn("Team member notification error:", e))));
    await sendInAppNotificationAndPush(String(group.providerId), {
      title: "New team order",
      body: `A team of ${group.size} bought ${group.productTitle} at ${naira(group.teamPrice)} each. Please prepare ${group.size} orders.`,
      category: "order", type: "team_buy_complete", link: "/marketplace/orders",
      data: {type: "team_buy_complete", groupId},
    }).catch((e) => logger.warn("Team seller notification error:", e));
  } catch (e) {
    logger.warn(`Team ${groupId} completion notices failed:`, e);
  }
}

/** Refund one team order if it was paid: how much and where (card or wallet), or null if it was never paid. */
export type RefundTeamOrder = (orderId: string) => Promise<{amount: number; to: "card" | "wallet"} | null>;
/** Ask Paystack to start a queued card refund now (else the 15-minute sweep does). */
export type StartCardRefund = (orderId: string) => Promise<unknown>;
export type CancelUnpaid = (orderId: string, reason: string) => Promise<void>;

/**
 * Close every team whose window has ended without filling: refund members who
 * paid, cancel unpaid card checkouts. Each order is handled in its own
 * transaction and only once (by its status), so a retry is safe.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {RefundTeamOrder} refund Refunds one paid order (marketplace.ts).
 * @param {CancelUnpaid} cancelUnpaid Cancels one unpaid order (marketplace.ts).
 * @param {StartCardRefund} startCardRefund Starts a card refund (marketplace-card-refunds.ts).
 * @param {number} nowMs The time now.
 * @return {Promise<number>} Teams closed.
 */
export async function expireDueTeams(
  db: FirebaseFirestore.Firestore, refund: RefundTeamOrder, cancelUnpaid: CancelUnpaid, startCardRefund: StartCardRefund, nowMs = Date.now()
): Promise<number> {
  // "failing": closed but not every member handled yet (a run stopped part-way); picked up again.
  const due = await db.collection(GROUP_BUYS)
    .where("status", "in", ["forming", "failing"])
    .where("expiresAt", "<=", admin.firestore.Timestamp.fromMillis(nowMs))
    .limit(100)
    .get();
  let closed = 0;
  for (const g of due.docs) {
    try {
      const closing = await db.runTransaction(async (t) => {
        const group = (await t.get(g.ref)).data();
        if (group?.status === "failing") return true;
        if (group?.status !== "forming") return false;
        t.update(g.ref, {status: "failing", failedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp()});
        return true;
      });
      if (!closing) continue;
      const members = await g.ref.collection("members").get();
      let allDone = true;
      for (const m of members.docs) {
        const orderId = String(m.data().orderId);
        const uid = String(m.data().uid);
        try {
          const refunded = await refund(orderId);
          if (refunded === null) {
            await cancelUnpaid(orderId, "team_expired");
          } else if (refunded.amount > 0) {
            if (refunded.to === "card") {
              // Best effort now; processProductCardRefundsJob retries.
              await startCardRefund(orderId).catch((e) => logger.warn(`Card refund for ${orderId} will be retried:`, e));
            }
            await sendInAppNotificationAndPush(uid, {
              title: "Your team didn't fill",
              body: refunded.to === "card" ?
                `Not enough people joined in time, so we're refunding ${naira(refunded.amount)} to your card. Your bank may take a few days to show it.` :
                `Not enough people joined in time, so we've refunded ${naira(refunded.amount)} to your EazyBuka wallet.`,
              category: "wallet", type: "team_buy_failed", link: `/order/product/${orderId}`,
              data: {type: "team_buy_failed", orderId},
            }).catch((e) => logger.warn("Team refund notification error:", e));
          }
        } catch (e) {
          allDone = false;
          logger.error(`❌ Closing team ${g.id}: order ${orderId} failed:`, e);
        }
      }
      if (allDone) {
        await g.ref.update({status: "failed", updatedAt: admin.firestore.FieldValue.serverTimestamp()});
        closed++;
      }
    } catch (e) {
      logger.error(`❌ Closing team ${g.id} failed:`, e);
    }
  }
  return closed;
}

/** Every 5 minutes: close teams whose window ended, refunding their members. */
export const expireTeamBuys = onSchedule(
  {schedule: "every 5 minutes", timeZone: "Africa/Lagos", region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"]},
  async () => {
    // Imported here: marketplace.ts imports this module.
    const {refundTeamOrder, cancelUnpaidOrder} = await import("./marketplace.js");
    const {startProductCardRefund} = await import("./marketplace-card-refunds.js");
    const db = admin.firestore();
    const closed = await expireDueTeams(db, refundTeamOrder, cancelUnpaidOrder, (id) => startProductCardRefund(db, id));
    if (closed) logger.log(`👥 Closed ${closed} team(s) that didn't fill`);
  }
);
