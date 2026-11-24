// =============================================================================
// PAID BOOSTS (spec 0009, Phase 2 item 6)
//
// A seller pays from their wallet to have a product shown first, labelled
// "Sponsored", in search and category pages for 7 or 30 days. Buying again
// before it ends adds the days on after the current end.
//
// products/{id}.boostedUntil is the only thing the apps read (written only
// here; firestore.rules locks it). product_boosts/{id} is the receipt.
// On the ledger: seller's wallet → advertising revenue, plus 7.5% VAT to VAT
// payable, like EazyBuka's other fees. Boosts aren't refundable from the app;
// support can refund one with a ledger adjustment.
//
// Prices and limits live in platform_settings/boosts (admin → Marketplace → Boosts).
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {PLATFORM_ACCOUNTS, userWalletAccount} from "./ledger/index.js";
import {EntryBuilder, moveMoney, toKobo} from "./wallets.js";
import {guardMoneyCall} from "./guards.js";
import {cached} from "../shared/cache.js";

export const PRODUCT_BOOSTS = "product_boosts";
export const BOOST_VAT = 0.075;
const DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_BOOST_SETTINGS = {
  enabled: true,
  /** Price before VAT, in naira. */
  price7: 2000,
  price30: 6000,
  /** Most sponsored products shown at the top of one results page. */
  maxSponsoredPerPage: 4,
  /** Longest a product can be boosted ahead, by buying again. */
  maxDaysAhead: 90,
};
export type BoostSettings = typeof DEFAULT_BOOST_SETTINGS;

/**
 * The admin's settings over the defaults; anything out of range falls back.
 * @param {Record<string, unknown>} raw platform_settings/boosts.
 * @return {BoostSettings} Usable settings.
 */
export function parseBoostSettings(raw: Record<string, unknown>): BoostSettings {
  const d = DEFAULT_BOOST_SETTINGS;
  const pick = (key: keyof BoostSettings, min: number, max: number): number => {
    const n = Number(raw[key]);
    return Number.isInteger(n) && n >= min && n <= max ? n : d[key] as number;
  };
  return {
    enabled: raw.enabled !== false,
    price7: pick("price7", 100, 10_000_000),
    price30: pick("price30", 100, 10_000_000),
    maxSponsoredPerPage: pick("maxSponsoredPerPage", 0, 20),
    maxDaysAhead: pick("maxDaysAhead", 30, 365),
  };
}

/**
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @return {Promise<BoostSettings>} platform_settings/boosts, cached for a minute.
 */
export async function loadBoostSettings(db: FirebaseFirestore.Firestore = admin.firestore()): Promise<BoostSettings> {
  const raw = await cached("platform_settings/boosts", 60_000,
    async () => (await db.collection("platform_settings").doc("boosts").get()).data() || {});
  return parseBoostSettings(raw);
}

export interface BoostQuote {
  days: 7 | 30;
  price: number;
  vat: number;
  total: number;
}

/**
 * What a boost costs: the admin's price plus VAT, in naira.
 * @param {unknown} days 7 or 30.
 * @param {BoostSettings} settings The admin's prices.
 * @return {BoostQuote} The parts.
 */
export function boostQuote(days: unknown, settings: BoostSettings): BoostQuote {
  const n = Number(days);
  if (n !== 7 && n !== 30) throw new HttpsError("invalid-argument", "Choose a 7-day or 30-day boost");
  const price = n === 7 ? settings.price7 : settings.price30;
  const vat = Math.round(price * BOOST_VAT);
  return {days: n, price, vat, total: price + vat};
}

/**
 * When a new boost starts and ends: now, or after the current boost if one is still running.
 * @param {number} currentEndMs The product's boostedUntil (0 if none).
 * @param {number} days The boost's length.
 * @param {number} nowMs The time now.
 * @return {{startsAtMs: number, endsAtMs: number}} The new boost's window.
 */
export function boostWindow(currentEndMs: number, days: number, nowMs: number): {startsAtMs: number; endsAtMs: number} {
  const startsAtMs = Math.max(nowMs, currentEndMs || 0);
  return {startsAtMs, endsAtMs: startsAtMs + days * DAY};
}

/** Seller: pay from the wallet to boost one of their products for 7 or 30 days. */
export const purchaseBoost = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "payment_init");
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const uid = request.auth.uid;
    const db = admin.firestore();
    const settings = await loadBoostSettings(db);
    if (!settings.enabled) throw new HttpsError("failed-precondition", "Boosts are paused right now.");
    const quote = boostQuote(request.data?.days, settings);
    const productId = String(request.data?.productId || "");
    if (!productId) throw new HttpsError("invalid-argument", "Choose a product");

    const productRef = db.collection("products").doc(productId);
    const walletRef = db.collection("wallets").doc(uid);
    const boostRef = db.collection(PRODUCT_BOOSTS).doc();
    const journalId = `boost:${boostRef.id}`;

    const result = await db.runTransaction(async (t) => {
      // ---- reads ----
      const [productSnap, walletSnap] = await Promise.all([t.get(productRef), t.get(walletRef)]);
      const product = productSnap.data();
      if (!product) throw new HttpsError("not-found", "Product not found");
      if (product.providerId !== uid) throw new HttpsError("permission-denied", "You can only boost your own products");
      if (!["active", "out_of_stock"].includes(String(product.status))) {
        throw new HttpsError("failed-precondition", "Only products on sale in your store can be boosted");
      }
      const nowMs = Date.now();
      const currentEnd = product.boostedUntil?.toMillis?.() || 0;
      const window = boostWindow(currentEnd, quote.days, nowMs);
      if (window.endsAtMs > nowMs + settings.maxDaysAhead * DAY) {
        throw new HttpsError("failed-precondition", `A product can be boosted at most ${settings.maxDaysAhead} days ahead.`);
      }
      const balance = Number(walletSnap.data()?.balance) || 0;
      if (balance < quote.total) {
        throw new HttpsError("failed-precondition",
          `This boost costs ₦${quote.total.toLocaleString("en-NG")} (with VAT). Your wallet has ₦${balance.toLocaleString("en-NG")}.`);
      }

      await moveMoney(db, t, {
        journalId,
        type: "boost_purchase",
        description: `${quote.days}-day boost for product ${productId}`,
        entries: new EntryBuilder()
          .debit(userWalletAccount(uid), toKobo(quote.total))
          .credit(PLATFORM_ACCOUNTS.advertisingRevenue.accountId, toKobo(quote.price))
          .credit(PLATFORM_ACCOUNTS.vatPayable.accountId, toKobo(quote.vat))
          .entries,
        actor: {type: "user", id: uid},
        refs: {productId, boostId: boostRef.id},
        wallets: [{
          uid,
          balanceDelta: -quote.total,
          counters: {totalSpending: quote.total},
          record: {
            type: "boost_purchase",
            title: `Boost: ${String(product.title || "product").slice(0, 60)}`,
            description: `${quote.days} days of sponsored placement (₦${quote.price.toLocaleString("en-NG")} + ₦${quote.vat.toLocaleString("en-NG")} VAT)`,
            reference: boostRef.id,
          },
        }],
      });

      // ---- writes ----
      const startsAt = admin.firestore.Timestamp.fromMillis(window.startsAtMs);
      const endsAt = admin.firestore.Timestamp.fromMillis(window.endsAtMs);
      t.create(boostRef, {
        id: boostRef.id, productId, providerId: uid, productTitle: product.title || "",
        days: quote.days, price: quote.price, vat: quote.vat, total: quote.total,
        startsAt, endsAt, journalId, createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      t.update(productRef, {boostedUntil: endsAt, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
      return {boostId: boostRef.id, boostedUntil: window.endsAtMs, ...quote};
    });
    logger.log(`📣 Boost ${result.boostId}: ${productId} by ${uid} for ${quote.days} days (₦${quote.total})`);
    return {success: true, ...result};
  }
);
