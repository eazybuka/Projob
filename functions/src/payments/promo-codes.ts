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
//
// Promoter codes (kind "promoter") take their terms from their campaign
// (promo_campaigns): always one seller, the campaign's products, its buyer
// discount (possibly none) and the commission the seller pays the promoter.
// =============================================================================

export const PROMO_CODES = "promo_codes";
const LEGACY_COUPONS = "marketplace_coupons";
const CODE_PATTERN = /^[A-Z0-9_-]{3,30}$/;

export interface PromoterTerms {
  promoterId: string;
  campaignId: string;
  commission: {type: "percentage" | "fixed"; value: number; maxAmount: number | null};
  budgetCap: number | null;
  afterBudget: "reject" | "discount_only";
}

export interface PromoCode {
  code: string;
  kind: "platform" | "promoter";
  title: string;
  /** "none": a promoter code that gives no discount but still earns commission. */
  discountType: "percentage" | "fixed" | "none";
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number;
  providerId: string | null;
  productIds: string[] | null;
  promoter: PromoterTerms | null;
  /** Whether the code has a promo_codes document (old marketplace_coupons codes don't). */
  inPromoCodes: boolean;
  /** Most paid checkouts the code may ever be used on; refunds don't give a use back. */
  usageLimit: number | null;
  /** Most paid, unrefunded checkouts one buyer may use it on (for a promoter code: the whole campaign). */
  perBuyerLimit: number | null;
}

const limit = (n: unknown) => (Number.isInteger(Number(n)) && Number(n) > 0 ? Number(n) : null);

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
  /** Each seller's covered items, before the discount. */
  eligibleByProvider: Map<string, number>;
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
    promoter: null,
    inPromoCodes: false,
    usageLimit: limit(c.usageLimit),
    perBuyerLimit: limit(c.perBuyerLimit),
  };
}

/**
 * Check a promoter code against its campaign, promoter and membership, and
 * build it from the campaign's terms.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {string} code The upper-case code.
 * @param {FirebaseFirestore.DocumentData} c The promo_codes document.
 * @param {string | null} buyerId Who is checking out.
 * @return {Promise<PromoCode>} The code.
 */
async function loadPromoterCode(
  db: FirebaseFirestore.Firestore, code: string, c: FirebaseFirestore.DocumentData, buyerId: string | null
): Promise<PromoCode> {
  const invalid = () => new HttpsError("invalid-argument", `Invalid promo code: "${code}"`);
  if (c.isActive !== true || !c.campaignId || !c.promoterId) throw invalid();
  const campaignRef = db.collection("promo_campaigns").doc(String(c.campaignId));
  const [campaignSnap, promoterSnap, memberSnap] = await Promise.all([
    campaignRef.get(), db.collection("promoters").doc(String(c.promoterId)).get(),
    campaignRef.collection("members").doc(String(c.promoterId)).get(),
  ]);
  const campaign = campaignSnap.data();
  if (!campaign || promoterSnap.data()?.status !== "active" || memberSnap.data()?.status !== "active") throw invalid();
  const nowMs = Date.now();
  if (campaign.status !== "active" || (campaign.startsAt?.toMillis && campaign.startsAt.toMillis() > nowMs)) {
    throw new HttpsError("failed-precondition", `Coupon "${code}" isn't running right now`);
  }
  if (campaign.endsAt?.toMillis && campaign.endsAt.toMillis() < nowMs) {
    throw new HttpsError("failed-precondition", `Coupon "${code}" has expired`);
  }
  // A promoter can't earn on their own purchase. (Buyers can't buy their
  // own products, so the seller is ruled out by placeProductOrder.)
  if (buyerId && (buyerId === c.promoterId || buyerId === campaign.providerId)) {
    throw new HttpsError("failed-precondition", "You can't use your own promo code");
  }
  const d = campaign.buyerDiscount || {type: "none"};
  return {
    code,
    kind: "promoter",
    title: String(campaign.title || ""),
    discountType: d.type === "percentage" || d.type === "fixed" ? d.type : "none",
    discountValue: Number(d.value) || 0,
    minOrderAmount: Number(campaign.minOrderAmount) || 0,
    maxDiscountAmount: Number(d.maxAmount) || 0,
    providerId: String(campaign.providerId),
    productIds: campaign.productScope?.type === "products" ? (campaign.productScope.productIds || []).map(String) : null,
    promoter: {
      promoterId: String(c.promoterId),
      campaignId: campaignRef.id,
      commission: campaign.commission,
      budgetCap: Number(campaign.budgetCap) || null,
      afterBudget: campaign.afterBudget === "discount_only" ? "discount_only" : "reject",
    },
    inPromoCodes: true,
    usageLimit: limit(c.usageLimit),
    perBuyerLimit: limit(campaign.perBuyerLimit),
  };
}

/**
 * What a promoter earns on one seller order: the campaign's commission on
 * the eligible items after the buyer's discount, never on delivery.
 * @param {PromoterTerms} terms The campaign's terms.
 * @param {number} eligibleSubtotal The covered items, before discount.
 * @param {number} discount The buyer's discount on them.
 * @return {number} The commission, in whole naira.
 */
export function commissionFor(terms: PromoterTerms, eligibleSubtotal: number, discount: number): number {
  const base = Math.max(0, eligibleSubtotal - discount);
  let n = terms.commission.type === "percentage" ?
    Math.round((base * terms.commission.value) / 100) :
    Math.round(terms.commission.value);
  if (terms.commission.maxAmount) n = Math.min(n, terms.commission.maxAmount);
  return Math.min(Math.max(0, n), base);
}

/**
 * Refuse a code this buyer has already used as often as allowed. Only paid
 * checkouts that weren't refunded count: for a platform code, the buyer's
 * orders with it; for a promoter code, their orders in the whole campaign
 * (whichever promoter's code they used).
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {PromoCode} promo The code.
 * @param {string} buyerId The buyer.
 */
export async function assertBuyerUnderLimit(db: FirebaseFirestore.Firestore, promo: PromoCode, buyerId: string): Promise<void> {
  if (!promo.perBuyerLimit) return;
  let used: number;
  if (promo.promoter) {
    const snap = await db.collection("promo_attributions")
      .where("buyerId", "==", buyerId).where("campaignId", "==", promo.promoter.campaignId).get();
    used = new Set(snap.docs.filter((d) => ["pending", "held", "paid"].includes(d.data().status)).map((d) => d.data().checkoutId)).size;
  } else {
    const snap = await db.collection("product_orders").where("buyerId", "==", buyerId).where("couponCode", "==", promo.code).get();
    used = new Set(snap.docs.filter((d) => ["escrow_held", "escrow_released"].includes(d.data().paymentStatus)).map((d) => d.data().checkoutId)).size;
  }
  if (used >= promo.perBuyerLimit) {
    throw new HttpsError("failed-precondition", promo.perBuyerLimit === 1 ?
      `You've already used "${promo.code}"` :
      `You've already used "${promo.code}" ${used} times, the most allowed`);
  }
}

/**
 * Look up a code a buyer entered and check it can be used.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {unknown} rawCode What the buyer typed.
 * @param {string | null} buyerId Who is checking out, to refuse their own promoter code.
 * @return {Promise<PromoCode>} The code; throws an HttpsError the buyer can read otherwise.
 */
export async function loadPromoCode(db: FirebaseFirestore.Firestore, rawCode: unknown, buyerId: string | null = null): Promise<PromoCode> {
  const code = normaliseCode(rawCode);
  if (!CODE_PATTERN.test(code)) throw new HttpsError("invalid-argument", `Invalid promo code: "${code}"`);

  const snap = await db.collection(PROMO_CODES).doc(code).get();
  if (snap.exists) {
    const c = snap.data() || {};
    if (c.kind !== "promoter" && c.kind !== "platform") throw new HttpsError("invalid-argument", `Invalid promo code: "${code}"`);
    const promo = c.kind === "promoter" ? await loadPromoterCode(db, code, c, buyerId) : {...toPromoCode(code, c, "platform"), inPromoCodes: true};
    // Checked again, for certain, in the checkout transaction.
    if (promo.usageLimit && (Number(c.usedCount) || 0) >= promo.usageLimit) {
      throw new HttpsError("failed-precondition", `Coupon "${code}" has been used up`);
    }
    if (buyerId) await assertBuyerUnderLimit(db, promo, buyerId);
    return promo;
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

  let total = promo.discountType === "none" ? 0 : promo.discountType === "percentage" ?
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
  return {eligibleSubtotal, total, byProvider, eligibleByProvider: bySeller};
}
