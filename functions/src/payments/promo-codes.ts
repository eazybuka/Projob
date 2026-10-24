import * as logger from "firebase-functions/logger";
import {HttpsError} from "firebase-functions/v2/https";

// =============================================================================
// PROMO CODES (spec 0007)
//
// promo_codes/{CODE}: the document ID is the upper-case code, so codes are
// unique. Only the backend and admins write them, and buyers never read them
// directly: checkout previews a code through validatePromoCode, and
// placeProductOrder re-checks it. During rollout a code with no promo_codes
// document is still looked up in the old marketplace_coupons collection.
//
// A code can be limited to one seller (providerId) and to some of their
// products (productIds). Its discount then applies only to those items, so a
// code never discounts another seller's order.
// =============================================================================

export const PROMO_CODES = "promo_codes";
const LEGACY_COUPONS = "marketplace_coupons";
const CODE_PATTERN = /^[A-Z0-9_-]{3,30}$/;

export interface PromoCode {
  code: string;
  kind: "platform" | "promoter";
  title: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number;
  providerId: string | null;
  productIds: string[] | null;
}

/** One cart line, as far as a discount is concerned. */
export interface PromoLine {
  providerId: string;
  productId: string;
  totalPrice: number;
}

export interface PromoDiscount {
  eligibleSubtotal: number;
  total: number;
  byProvider: Map<string, number>;
}

/**
 * @param {unknown} raw What the buyer typed.
 * @return {string} The code as stored: trimmed and upper case.
 */
export function normaliseCode(raw: unknown): string {
  return String(raw || "").trim().toUpperCase();
}

/**
 * Turn a promo_codes or legacy coupon document into a usable code, or refuse it.
 * @param {string} code The upper-case code.
 * @param {FirebaseFirestore.DocumentData} c The document's data.
 * @param {"platform" | "promoter"} kind Which kind the document is.
 * @return {PromoCode} The code.
 */
function toPromoCode(code: string, c: FirebaseFirestore.DocumentData, kind: "platform" | "promoter"): PromoCode {
  if (c.isActive !== true) throw new HttpsError("invalid-argument", `Invalid promo code: "${code}"`);
  const validUntil = c.validUntil?.toMillis ? c.validUntil.toMillis() : null;
  if (validUntil && validUntil < Date.now()) throw new HttpsError("failed-precondition", `Coupon "${code}" has expired`);
  const discountValue = Number(c.discountValue) || 0;
  const usable = (c.discountType === "percentage" && discountValue > 0 && discountValue <= 100) ||
    (c.discountType === "fixed" && discountValue > 0);
  if (!usable) {
    logger.error(`❌ Promo code ${code} is misconfigured (${c.discountType} ${c.discountValue}); refusing it`);
    throw new HttpsError("failed-precondition", `Coupon "${code}" can't be used right now`);
  }
  return {
    code,
    kind,
    title: String(c.title || ""),
    discountType: c.discountType,
    discountValue,
    minOrderAmount: Number(c.minOrderAmount) || 0,
    maxDiscountAmount: Number(c.maxDiscountAmount) || 0,
    providerId: c.providerId ? String(c.providerId) : null,
    productIds: Array.isArray(c.productIds) && c.productIds.length ? c.productIds.map(String) : null,
  };
}

/**
 * Look up a code a buyer entered and check it can be used.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {unknown} rawCode What the buyer typed.
 * @return {Promise<PromoCode>} The code; throws an HttpsError the buyer can read otherwise.
 */
export async function loadPromoCode(db: FirebaseFirestore.Firestore, rawCode: unknown): Promise<PromoCode> {
  const code = normaliseCode(rawCode);
  if (!CODE_PATTERN.test(code)) throw new HttpsError("invalid-argument", `Invalid promo code: "${code}"`);

  const snap = await db.collection(PROMO_CODES).doc(code).get();
  if (snap.exists) {
    const c = snap.data() || {};
    // Promoter codes need their campaign checks and commission, which come
    // with attribution at checkout (spec 0007 build step 5).
    if (c.kind !== "platform") throw new HttpsError("invalid-argument", `Invalid promo code: "${code}"`);
    return toPromoCode(code, c, "platform");
  }

  const legacy = await db.collection(LEGACY_COUPONS).where("code", "==", code).where("isActive", "==", true).limit(1).get();
  if (legacy.empty) throw new HttpsError("invalid-argument", `Invalid promo code: "${code}"`);
  return toPromoCode(code, legacy.docs[0].data(), "platform");
}

/**
 * Work out a code's discount and which seller's order each naira of it comes
 * off. Only the lines the code covers count, for the minimum order too. A
 * discount shared by several sellers is split by their eligible subtotal, and
 * the last seller takes the rounding.
 * @param {PromoCode} promo The code.
 * @param {PromoLine[]} lines The cart.
 * @return {PromoDiscount} The discount.
 */
export function allocatePromoDiscount(promo: PromoCode, lines: PromoLine[]): PromoDiscount {
  const eligible = lines.filter((l) =>
    (!promo.providerId || l.providerId === promo.providerId) &&
    (!promo.productIds || promo.productIds.includes(l.productId)));
  const bySeller = new Map<string, number>();
  for (const l of eligible) bySeller.set(l.providerId, (bySeller.get(l.providerId) || 0) + l.totalPrice);
  const eligibleSubtotal = eligible.reduce((sum, l) => sum + l.totalPrice, 0);

  if (eligibleSubtotal <= 0) {
    throw new HttpsError("failed-precondition", `Coupon "${promo.code}" doesn't apply to any item in your cart`);
  }
  if (promo.minOrderAmount && eligibleSubtotal < promo.minOrderAmount) {
    throw new HttpsError("failed-precondition", `Minimum order of ₦${promo.minOrderAmount.toLocaleString("en-NG")} required for this coupon`);
  }

  let total = promo.discountType === "percentage" ?
    Math.round((eligibleSubtotal * promo.discountValue) / 100) :
    Math.round(promo.discountValue);
  if (promo.maxDiscountAmount) total = Math.min(total, promo.maxDiscountAmount);
  total = Math.min(Math.max(0, total), eligibleSubtotal);

  const byProvider = new Map<string, number>();
  const sellers = Array.from(bySeller.entries());
  let left = total;
  sellers.forEach(([providerId, subtotal], i) => {
    const share = i === sellers.length - 1 ? left : Math.round((total * subtotal) / eligibleSubtotal);
    byProvider.set(providerId, share);
    left -= share;
  });
  return {eligibleSubtotal, total, byProvider};
}
