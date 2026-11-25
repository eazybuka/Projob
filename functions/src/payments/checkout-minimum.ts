// Minimum marketplace checkout (spec 0009, stakeholder decision 2026-11-25).
//
// A cart checkout's items total must reach the admin's minimum:
// platform_settings/marketplace.minOrderAmount, ₦10,000 unless an admin sets
// otherwise (0 turns it off). The items total is what the items cost at
// today's prices, flash-sale prices included, before coupons, EazyBuka credit
// and delivery, so a coupon never pushes a full cart back under the minimum.
// "Team up" orders are exempt: each member buys one product at the team price.
import * as admin from "firebase-admin";
import {HttpsError} from "firebase-functions/v2/https";
import {cached} from "../shared/cache.js";

export const DEFAULT_MIN_ORDER_AMOUNT = 10000;
/** The highest minimum an admin may set; anything above is treated as a typo. */
export const MAX_MIN_ORDER_AMOUNT = 1_000_000;

/**
 * The admin's minimum, or the default when it's missing or out of range.
 * @param {Record<string, unknown>} raw platform_settings/marketplace.
 * @return {number} Whole naira; 0 means no minimum.
 */
export function parseMinOrderAmount(raw: Record<string, unknown>): number {
  const n = raw.minOrderAmount;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_MIN_ORDER_AMOUNT ? n : DEFAULT_MIN_ORDER_AMOUNT;
}

/**
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @return {Promise<number>} The minimum items total, cached for a minute.
 */
export async function loadMinOrderAmount(db: FirebaseFirestore.Firestore = admin.firestore()): Promise<number> {
  const raw = await cached("platform_settings/marketplace:minOrder", 60_000,
    async () => (await db.collection("platform_settings").doc("marketplace").get()).data() || {});
  return parseMinOrderAmount(raw);
}

/**
 * Refuse a checkout whose items total is under the minimum.
 * @param {number} itemsTotal Items at today's prices, before coupons, credit and delivery.
 * @param {number} minimum The minimum (0 = none).
 */
export function assertMinOrder(itemsTotal: number, minimum: number): void {
  if (minimum <= 0 || itemsTotal >= minimum) return;
  const short = minimum - itemsTotal;
  throw new HttpsError("failed-precondition",
    `The minimum order is ₦${minimum.toLocaleString("en-NG")}. ` +
    `Add ₦${short.toLocaleString("en-NG")} more to your cart to check out.`);
}
