// =============================================================================
// TIMED FLASH SALES (spec 0009, Phase 2 item 5)
//
// A seller puts a number of units of one product on sale at a lower price
// between a start and an end time. flash_sales/{id} is the sale and its sold
// counter; products/{id}.flashSale is a copy of the terms so product cards can
// show the price and countdown without another read. Only this module writes
// either (firestore.rules), and a product's price can't change while it has a
// sale, so the "was" price is honest.
//
// Checkout (placeProductOrder) decides the price on the server: the sale price
// only while the sale is live and has units left, taken off the sale's counter
// in the checkout transaction so it can never oversell. A card checkout that
// is never paid gives its units back (releaseFlashSaleUnits).
//
// No fake urgency: a sale can't be extended or restarted once it has begun,
// only cancelled, and endFlashSales closes it when its time is up.
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {cached} from "../shared/cache.js";
import {verifyAdminAuth} from "./guards.js";

export const FLASH_SALES = "flash_sales";
const HOUR = 60 * 60 * 1000;

export const DEFAULT_FLASH_SALE_SETTINGS = {
  enabled: true,
  /** The sale price must be at least this much below the regular price. */
  minDiscountPercent: 10,
  /** Longest a sale may run. */
  maxDurationHours: 72,
  /** Shortest a sale may run. */
  minDurationHours: 1,
  /** Furthest ahead a sale may be scheduled. */
  maxDaysAhead: 30,
  /** Most units one sale may offer. */
  maxQuantity: 1000,
};
export type FlashSaleSettings = typeof DEFAULT_FLASH_SALE_SETTINGS;

/**
 * The admin's settings over the defaults; anything out of range falls back.
 * @param {Record<string, unknown>} raw platform_settings/flash_sales.
 * @return {FlashSaleSettings} Usable settings.
 */
export function parseFlashSaleSettings(raw: Record<string, unknown>): FlashSaleSettings {
  const d = DEFAULT_FLASH_SALE_SETTINGS;
  const pick = (key: keyof FlashSaleSettings, min: number, max: number): number => {
    const n = Number(raw[key]);
    return Number.isInteger(n) && n >= min && n <= max ? n : d[key] as number;
  };
  const minDurationHours = pick("minDurationHours", 1, 168);
  return {
    enabled: raw.enabled !== false,
    minDiscountPercent: pick("minDiscountPercent", 1, 90),
    minDurationHours,
    maxDurationHours: Math.max(minDurationHours, pick("maxDurationHours", 1, 720)),
    maxDaysAhead: pick("maxDaysAhead", 0, 180),
    maxQuantity: pick("maxQuantity", 1, 100_000),
  };
}

/**
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @return {Promise<FlashSaleSettings>} platform_settings/flash_sales, cached for a minute.
 */
export async function loadFlashSaleSettings(db: FirebaseFirestore.Firestore = admin.firestore()): Promise<FlashSaleSettings> {
  const raw = await cached("platform_settings/flash_sales", 60_000,
    async () => (await db.collection("platform_settings").doc("flash_sales").get()).data() || {});
  return parseFlashSaleSettings(raw);
}

export interface SaleTermsInput {
  salePrice: number;
  quantity: number;
  startsAtMs: number;
  endsAtMs: number;
}

/**
 * Check a seller's sale against the product and the admin's limits.
 * @param {unknown} raw What the seller sent: salePrice, quantity, startsAt, endsAt (ISO or ms).
 * @param {FirebaseFirestore.DocumentData} product The product.
 * @param {FlashSaleSettings} settings The admin's limits.
 * @param {number} nowMs The time now.
 * @return {SaleTermsInput} The checked terms.
 */
export function checkSaleTerms(raw: unknown, product: FirebaseFirestore.DocumentData, settings: FlashSaleSettings, nowMs: number): SaleTermsInput {
  const r = (raw || {}) as Record<string, unknown>;
  const regular = Number(product.price) || 0;
  const salePrice = Number(r.salePrice);
  const quantity = Number(r.quantity);
  const toMs = (v: unknown) => (typeof v === "number" ? v : Date.parse(String(v || "")));
  const startsAtMs = toMs(r.startsAt);
  const endsAtMs = toMs(r.endsAt);
  const bad = (m: string) => new HttpsError("invalid-argument", m);

  if (product.hasVariants) throw bad("Flash sales are for products without options (sizes, colours) for now.");
  if (!(regular > 0)) throw bad("Give the product a price before putting it on sale.");
  if (!Number.isInteger(salePrice) || salePrice < 1) throw bad("The sale price must be a whole naira amount.");
  const maxSalePrice = Math.floor(regular * (100 - settings.minDiscountPercent) / 100);
  if (salePrice > maxSalePrice) {
    throw bad(`A flash sale must be at least ${settings.minDiscountPercent}% off: ₦${maxSalePrice.toLocaleString("en-NG")} or less for this product.`);
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > settings.maxQuantity) {
    throw bad(`Offer between 1 and ${settings.maxQuantity.toLocaleString("en-NG")} units.`);
  }
  const stock = Number(product.stock);
  if (!Number.isNaN(stock) && quantity > stock) throw bad(`You only have ${Math.max(0, stock)} in stock.`);
  if (!Number.isFinite(startsAtMs) || !Number.isFinite(endsAtMs)) throw bad("Choose when the sale starts and ends.");
  // A few minutes' grace for a start time picked as "now" on a slow phone.
  if (startsAtMs < nowMs - 5 * 60_000) throw bad("The sale can't start in the past.");
  if (startsAtMs > nowMs + settings.maxDaysAhead * 24 * HOUR) throw bad(`Schedule the sale at most ${settings.maxDaysAhead} days ahead.`);
  const hours = (endsAtMs - startsAtMs) / HOUR;
  if (hours < settings.minDurationHours || hours > settings.maxDurationHours) {
    throw bad(`A sale runs between ${settings.minDurationHours} and ${settings.maxDurationHours} hours.`);
  }
  return {salePrice, quantity, startsAtMs: Math.max(startsAtMs, nowMs), endsAtMs};
}

/** The copy kept on products/{id}.flashSale. */
export interface ProductFlashSale {
  id: string;
  salePrice: number;
  regularPrice: number;
  quantity: number;
  startsAt: FirebaseFirestore.Timestamp;
  endsAt: FirebaseFirestore.Timestamp;
}

const ms = (t: unknown): number => {
  const v = t as {toMillis?: () => number} | null;
  return typeof v?.toMillis === "function" ? v.toMillis() : Number(t) || 0;
};

/**
 * Whether a sale is on now: started, not ended, not cancelled.
 * @param {FirebaseFirestore.DocumentData | null | undefined} sale The sale (flash_sales doc or the product's copy).
 * @param {number} nowMs The time now.
 * @return {boolean} True while it is live.
 */
export function isSaleLive(sale: FirebaseFirestore.DocumentData | null | undefined, nowMs: number): boolean {
  if (!sale || (sale.status && sale.status !== "active")) return false;
  return ms(sale.startsAt) <= nowMs && nowMs < ms(sale.endsAt);
}

export interface LinePrice {
  unitPrice: number;
  flashSaleId: string | null;
}

/**
 * The price checkout charges for a product line, and the sale units it takes.
 * @param {FirebaseFirestore.DocumentData} product The product.
 * @param {FirebaseFirestore.DocumentData | null} sale Its flash_sales doc, if it has one.
 * @param {number} wantedFromSale Units of this product in the whole checkout.
 * @param {number} nowMs The time now.
 * @return {LinePrice} The price, and the sale it came from.
 */
export function saleUnitPrice(
  product: FirebaseFirestore.DocumentData, sale: FirebaseFirestore.DocumentData | null, wantedFromSale: number, nowMs: number
): LinePrice {
  const regular = Number(product.price) || 0;
  if (!sale || !isSaleLive(sale, nowMs) || product.hasVariants) return {unitPrice: regular, flashSaleId: null};
  const left = (Number(sale.quantity) || 0) - (Number(sale.sold) || 0);
  if (wantedFromSale > left) {
    throw new HttpsError("failed-precondition", left > 0 ?
      `Only ${left} of "${product.title || "this product"}" ${left === 1 ? "is" : "are"} left at the flash sale price.` :
      `The flash sale for "${product.title || "this product"}" has sold out. Refresh to see its regular price.`);
  }
  return {unitPrice: Number(sale.salePrice), flashSaleId: String(sale.id || product.flashSale?.id || "")};
}

/**
 * Give back the sale units an unpaid order held. Writes only (increment).
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {FirebaseFirestore.Transaction} t The running transaction.
 * @param {FirebaseFirestore.DocumentData} order The product order.
 */
export function releaseFlashSaleUnits(db: FirebaseFirestore.Firestore, t: FirebaseFirestore.Transaction, order: FirebaseFirestore.DocumentData): void {
  const bySale = new Map<string, number>();
  for (const item of order.items || []) {
    if (item?.flashSaleId) bySale.set(item.flashSaleId, (bySale.get(item.flashSaleId) || 0) + (Number(item.quantity) || 0));
  }
  for (const [id, qty] of bySale) {
    if (qty > 0) t.update(db.collection(FLASH_SALES).doc(id), {sold: admin.firestore.FieldValue.increment(-qty)});
  }
}

/**
 * Seller: put a product on flash sale. One sale per product at a time.
 */
export const createFlashSale = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const uid = request.auth.uid;
    const db = admin.firestore();
    const settings = await loadFlashSaleSettings(db);
    if (!settings.enabled) throw new HttpsError("failed-precondition", "Flash sales are paused right now.");
    const productId = String(request.data?.productId || "");
    if (!productId) throw new HttpsError("invalid-argument", "Choose a product");
    const productRef = db.collection("products").doc(productId);
    const saleRef = db.collection(FLASH_SALES).doc();

    const sale = await db.runTransaction(async (t) => {
      const product = (await t.get(productRef)).data();
      if (!product) throw new HttpsError("not-found", "Product not found");
      if (product.providerId !== uid) throw new HttpsError("permission-denied", "You can only put your own products on sale");
      if (!["active", "out_of_stock"].includes(String(product.status))) {
        throw new HttpsError("failed-precondition", "Only products on sale in your store can have a flash sale");
      }
      if (product.flashSale?.id) {
        const existing = (await t.get(db.collection(FLASH_SALES).doc(String(product.flashSale.id)))).data();
        if (existing?.status === "active" && ms(existing.endsAt) > Date.now()) {
          throw new HttpsError("failed-precondition", "This product already has a flash sale. Cancel it or wait for it to end.");
        }
      }
      const terms = checkSaleTerms(request.data, product, settings, Date.now());
      const startsAt = admin.firestore.Timestamp.fromMillis(terms.startsAtMs);
      const endsAt = admin.firestore.Timestamp.fromMillis(terms.endsAtMs);
      const doc = {
        id: saleRef.id,
        productId,
        providerId: uid,
        providerName: product.providerName || "",
        productTitle: product.title || "",
        thumbnailUrl: product.thumbnailUrl || (Array.isArray(product.images) ? product.images[0] : "") || "",
        regularPrice: Number(product.price),
        salePrice: terms.salePrice,
        quantity: terms.quantity,
        sold: 0,
        startsAt,
        endsAt,
        status: "active",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      t.create(saleRef, doc);
      const copy: ProductFlashSale = {
        id: saleRef.id, salePrice: terms.salePrice, regularPrice: Number(product.price), quantity: terms.quantity, startsAt, endsAt,
      };
      t.update(productRef, {flashSale: copy, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
      return doc;
    });
    logger.log(`⚡ Flash sale ${saleRef.id} on ${productId} by ${uid}: ₦${sale.salePrice} x${sale.quantity}`);
    return {success: true, id: saleRef.id};
  }
);

/**
 * End a sale now (seller cancels, admin cancels, or its time is up): mark it and
 * clear the product's copy if it still points at this sale.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {string} saleId The sale.
 * @param {"ended" | "cancelled"} status Why it stops.
 * @param {string | null} by Who cancelled it.
 * @return {Promise<boolean>} Whether it was still running.
 */
export async function stopFlashSale(db: FirebaseFirestore.Firestore, saleId: string, status: "ended" | "cancelled", by: string | null): Promise<boolean> {
  const saleRef = db.collection(FLASH_SALES).doc(saleId);
  return db.runTransaction(async (t) => {
    const sale = (await t.get(saleRef)).data();
    if (!sale || sale.status !== "active") return false;
    const productRef = db.collection("products").doc(String(sale.productId));
    const product = (await t.get(productRef)).data();
    t.update(saleRef, {
      status, ...(by ? {cancelledBy: by} : {}),
      endedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    if (product?.flashSale?.id === saleId) {
      t.update(productRef, {flashSale: admin.firestore.FieldValue.delete(), updatedAt: admin.firestore.FieldValue.serverTimestamp()});
    }
    return true;
  });
}

/** Seller (their own sale) or admin (any sale): cancel a flash sale. It can't be restarted. */
export const cancelFlashSale = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const db = admin.firestore();
    const saleId = String(request.data?.saleId || "");
    const sale = saleId ? (await db.collection(FLASH_SALES).doc(saleId).get()).data() : null;
    if (!sale) throw new HttpsError("not-found", "Flash sale not found");
    const isAdmin = sale.providerId !== request.auth.uid && await verifyAdminAuth(request);
    if (sale.providerId !== request.auth.uid && !isAdmin) throw new HttpsError("permission-denied", "This isn't your flash sale");
    const stopped = await stopFlashSale(db, saleId, "cancelled", isAdmin ? `admin:${request.auth.uid}` : request.auth.uid);
    return {success: true, stopped};
  }
);

/**
 * Close every sale whose time is up.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {number} nowMs The time now.
 * @return {Promise<number>} How many were closed.
 */
export async function endDueFlashSales(db: FirebaseFirestore.Firestore, nowMs = Date.now()): Promise<number> {
  const due = await db.collection(FLASH_SALES)
    .where("status", "==", "active")
    .where("endsAt", "<=", admin.firestore.Timestamp.fromMillis(nowMs))
    .limit(300)
    .get();
  let ended = 0;
  for (const d of due.docs) {
    try {
      if (await stopFlashSale(db, d.id, "ended", null)) ended++;
    } catch (e) {
      logger.error(`❌ Ending flash sale ${d.id} failed:`, e);
    }
  }
  return ended;
}

/** Every 5 minutes: close sales whose time is up (checkout already stops at endsAt). */
export const endFlashSales = onSchedule(
  {schedule: "every 5 minutes", timeZone: "Africa/Lagos", region: "us-central1"},
  async () => {
    const ended = await endDueFlashSales(admin.firestore());
    if (ended) logger.log(`⚡ Ended ${ended} flash sale(s)`);
  }
);
