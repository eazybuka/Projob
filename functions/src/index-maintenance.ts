// =============================================================================
// INDEX MAINTENANCE (scaling phase 2)
//
// Keeps the query-only fields from src/shared/indexing.ts up to date, so
// matching and search read only documents that can match:
//   field-experts.expertiseKeys  ← onFieldExpertIndexed
//   users.locationGeohash        ← onProviderLocationIndexed (providers only)
//   products.searchTerms, stateKey, priceBand, ratingStars ← onProductIndexed
// Each trigger writes only when the value actually changes, so its own write
// (which fires the trigger again) is a no-op.
//
// public_stats/expertDirectory  ← refreshExpertDirectoryStats (hourly): the
// expert directory's per-field counts and ratings, so that page reads one
// document instead of every expert.
//
// runIndexBackfill (admin callable) fills all of the above for existing
// documents, and builds publicProfiles/{uid} (src/public-profile.ts); run it
// once after deploying, and any time to rebuild.
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {onDocumentWritten} from "firebase-functions/v2/firestore";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {onCall, HttpsError} from "firebase-functions/v2/https";
import {expertiseKeys, geohashOf, productFacets, productSearchTerms, sameList} from "./shared/indexing.js";
import {verifyAdminAuth} from "./payments/guards.js";
import {hasPrivateFields, moveExpertPrivateFields} from "./shared/expert-private.js";
import {backfillPublicProfiles} from "./public-profile.js";
import {backfillEventAccess} from "./event-access.js";

const db = () => admin.firestore();
const del = () => admin.firestore.FieldValue.delete();

export const EXPERT_DIRECTORY_STATS = "public_stats/expertDirectory";

/**
 * The fields to update on an expert, or null if already right.
 * @param {FirebaseFirestore.DocumentData} expert The field-experts doc.
 * @return {object | null} The update.
 */
export function expertIndexUpdate(expert: FirebaseFirestore.DocumentData): Record<string, unknown> | null {
  const keys = expertiseKeys(expert.expertise);
  return sameList(expert.expertiseKeys, keys) ? null : {expertiseKeys: keys};
}

/**
 * The fields to update on a user, or null if already right. Only providers get a geohash.
 * @param {FirebaseFirestore.DocumentData} user The users doc.
 * @return {object | null} The update (a null hash means "remove it").
 */
export function userIndexUpdate(user: FirebaseFirestore.DocumentData): {locationGeohash: string | null} | null {
  const hash = user.role === "provider" ? geohashOf(user.location) : null;
  return (user.locationGeohash ?? null) === hash ? null : {locationGeohash: hash};
}

/**
 * The fields to update on a product, or null if already right.
 * @param {FirebaseFirestore.DocumentData} product The products doc.
 * @return {object | null} The update.
 */
export function productIndexUpdate(product: FirebaseFirestore.DocumentData): Record<string, unknown> | null {
  const update: Record<string, unknown> = {};
  const terms = productSearchTerms(product);
  if (!sameList(product.searchTerms, terms)) update.searchTerms = terms;
  for (const [key, value] of Object.entries(productFacets(product))) {
    if (product[key] !== value) update[key] = value;
  }
  return Object.keys(update).length ? update : null;
}

export const onFieldExpertIndexed = onDocumentWritten(
  {document: "field-experts/{expertId}", region: "us-central1"},
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    const data = after.data() || {};
    // Private fields (client bookings, the expert's phone...) never stay on
    // the public profile: move them to field-experts/{uid}/private/profile.
    if (hasPrivateFields(data)) {
      try {
        await moveExpertPrivateFields(after.id);
      } catch (e) {
        logger.error(`❌ Moving private fields off field-experts/${after.id} failed:`, e);
      }
    }
    const update = expertIndexUpdate(data);
    if (update) await after.ref.update(update);
  }
);

export const onProviderLocationIndexed = onDocumentWritten(
  {document: "users/{userId}", region: "us-central1"},
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    const data = after.data() || {};
    // Most user writes aren't providers moving; return before any work.
    if (data.role !== "provider" && data.locationGeohash == null) return;
    const update = userIndexUpdate(data);
    if (update) await after.ref.update({locationGeohash: update.locationGeohash ?? del()});
  }
);

export const onProductIndexed = onDocumentWritten(
  {document: "products/{productId}", region: "us-central1"},
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    const update = productIndexUpdate(after.data() || {});
    if (update) await after.ref.update(update);
  }
);

export interface FieldStats {
  count: number;
  ratingSum: number;
  ratingCount: number;
}

/**
 * Per catalog field: how many verified experts list it and their rating totals.
 * An expert lists a field by catalog id or by name (case-insensitive), as the
 * directory page always matched them.
 * @param {object[]} catalog services-catalog docs ({id, serviceName}).
 * @param {FirebaseFirestore.DocumentData[]} experts Verified field-experts docs.
 * @return {object} {total, byField}: the stats.
 */
export function expertDirectoryStats(
  catalog: Array<{id: string; serviceName?: string}>, experts: FirebaseFirestore.DocumentData[]
): {total: number; byField: Record<string, FieldStats>} {
  const byField: Record<string, FieldStats> = {};
  for (const field of catalog) {
    const name = String(field.serviceName || "").toLowerCase();
    const inField = experts.filter((e) => Array.isArray(e.expertise) && e.expertise.some((x: {id?: string; name?: string}) =>
      x?.id === field.id || (!!name && String(x?.name || "").toLowerCase() === name)));
    byField[field.id] = {
      count: inField.length,
      ratingSum: inField.reduce((s, e) => s + (Number(e.ratingSum) || 0), 0),
      ratingCount: inField.reduce((s, e) => s + (Number(e.ratingCount) || 0), 0),
    };
  }
  return {total: experts.length, byField};
}

/**
 * Rebuild public_stats/expertDirectory from the catalog and verified experts.
 * @return {Promise<number>} How many experts were counted.
 */
async function rebuildExpertDirectoryStats(): Promise<number> {
  const [catalogSnap, expertsSnap] = await Promise.all([
    db().collection("services-catalog").get(),
    db().collection("field-experts").where("verified", "==", true)
      .select("expertise", "ratingSum", "ratingCount").get(),
  ]);
  const stats = expertDirectoryStats(
    catalogSnap.docs.map((d) => ({id: d.id, serviceName: d.data().serviceName})),
    expertsSnap.docs.map((d) => d.data()),
  );
  await db().doc(EXPERT_DIRECTORY_STATS).set({...stats, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
  return stats.total;
}

export const refreshExpertDirectoryStats = onSchedule(
  {schedule: "every 60 minutes", timeZone: "Africa/Lagos", region: "us-central1", maxInstances: 1},
  async () => {
    const total = await rebuildExpertDirectoryStats();
    logger.log(`📊 Expert directory stats rebuilt (${total} verified experts)`);
  }
);

const BACKFILL_PAGE = 300;

/**
 * Apply an index update to every document of a collection, a page at a time.
 * @param {string} collection The collection.
 * @param {Function} updateFor Computes the update for one document (null = already right).
 * @return {Promise<{scanned: number, updated: number}>} What was done.
 */
async function backfill(
  collection: string, updateFor: (d: FirebaseFirestore.DocumentData) => Record<string, unknown> | null
): Promise<{scanned: number; updated: number}> {
  let scanned = 0;
  let updated = 0;
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  const writer = db().bulkWriter();
  for (;;) {
    let q = db().collection(collection).orderBy(admin.firestore.FieldPath.documentId()).limit(BACKFILL_PAGE);
    if (last) q = q.startAfter(last);
    const page = await q.get();
    if (page.empty) break;
    for (const doc of page.docs) {
      scanned++;
      const update = updateFor(doc.data());
      if (!update) continue;
      updated++;
      const fields = Object.fromEntries(Object.entries(update).map(([k, v]) => [k, v === null ? del() : v]));
      writer.update(doc.ref, fields).catch((e) => logger.error(`Backfill ${collection}/${doc.id} failed:`, e));
    }
    last = page.docs[page.docs.length - 1];
    if (page.size < BACKFILL_PAGE) break;
  }
  await writer.close();
  return {scanned, updated};
}

/**
 * Move private fields off every existing expert profile.
 * @return {Promise<{scanned: number, moved: number}>} What was done.
 */
async function backfillExpertPrivate(): Promise<{scanned: number; moved: number}> {
  let scanned = 0;
  let moved = 0;
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  for (;;) {
    let q = db().collection("field-experts").orderBy(admin.firestore.FieldPath.documentId()).limit(BACKFILL_PAGE);
    if (last) q = q.startAfter(last);
    const page = await q.get();
    if (page.empty) break;
    for (const doc of page.docs) {
      scanned++;
      if (!hasPrivateFields(doc.data())) continue;
      try {
        if (await moveExpertPrivateFields(doc.id)) moved++;
      } catch (e) {
        logger.error(`Backfill expertPrivate field-experts/${doc.id} failed:`, e);
      }
    }
    last = page.docs[page.docs.length - 1];
    if (page.size < BACKFILL_PAGE) break;
  }
  return {scanned, moved};
}

/**
 * Admin: fill expertiseKeys, locationGeohash and searchTerms on existing
 * documents and rebuild the expert directory stats. Safe to run again.
 * Pass {only: "experts" | "providers" | "products" | "stats" | "expertPrivate" | "publicProfiles" | "eventAccess"} to do one part.
 * expertPrivate moves private fields off public expert profiles; publicProfiles
 * builds every provider's publicProfiles/{uid} record; eventAccess moves online
 * meeting links off public events into events/{id}/private/access.
 */
export const runIndexBackfill = onCall(
  {region: "us-central1", timeoutSeconds: 540, memory: "512MiB", maxInstances: 1},
  async (request) => {
    if (!(await verifyAdminAuth(request))) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");
    const only = request.data?.only as string | undefined;
    const result: Record<string, unknown> = {};
    if (!only || only === "experts") result.experts = await backfill("field-experts", expertIndexUpdate);
    if (!only || only === "providers") {
      // Providers only, but users without a role field are scanned too: cheap, and clears stray hashes.
      result.providers = await backfill("users", (u) => {
        const update = userIndexUpdate(u);
        return update ? {locationGeohash: update.locationGeohash} : null;
      });
    }
    if (!only || only === "products") result.products = await backfill("products", productIndexUpdate);
    if (!only || only === "stats") result.expertDirectoryTotal = await rebuildExpertDirectoryStats();
    if (!only || only === "expertPrivate") result.expertPrivate = await backfillExpertPrivate();
    if (!only || only === "publicProfiles") result.publicProfiles = await backfillPublicProfiles();
    if (!only || only === "eventAccess") result.eventAccess = await backfillEventAccess();
    logger.log("🧭 Index backfill done:", result);
    return {success: true, ...result};
  }
);
