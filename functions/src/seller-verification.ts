import {getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onDocumentUpdated} from "firebase-functions/v2/firestore";

// =============================================================================
// MARKETPLACE SELLER BADGE
//
// A product shows "Verified" only when its seller passed an EazyBuka check:
// users/{uid}.verified, which only an admin sets (service-provider or
// field-expert approval, or the admin "certify" toggle). firestore.rules stops
// a seller writing providerVerified: true unless that flag is set; this keeps
// existing listings in step when an admin grants or removes it.
// =============================================================================

const db = () => getFirestore();
const BATCH_LIMIT = 400;

/**
 * Set providerVerified on every product the seller owns.
 * @param {string} uid The seller.
 * @param {boolean} verified Their current status.
 * @return {Promise<number>} How many products changed.
 */
export async function syncProductsVerified(uid: string, verified: boolean): Promise<number> {
  const snap = await db().collection("products").where("providerId", "==", uid).get();
  const stale = snap.docs.filter((d) => d.get("providerVerified") !== verified);
  for (let i = 0; i < stale.length; i += BATCH_LIMIT) {
    const batch = db().batch();
    for (const d of stale.slice(i, i + BATCH_LIMIT)) batch.update(d.ref, {providerVerified: verified});
    await batch.commit();
  }
  return stale.length;
}

export const syncSellerVerification = onDocumentUpdated(
  {document: "users/{userId}", region: "us-central1"},
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after) return;
    const wasVerified = before.verified === true;
    const isVerified = after.verified === true;
    if (wasVerified === isVerified) return;
    try {
      const changed = await syncProductsVerified(event.params.userId, isVerified);
      if (changed) logger.log(`syncSellerVerification: ${event.params.userId} -> ${isVerified} on ${changed} product(s)`);
    } catch (err) {
      logger.error("❌ syncSellerVerification error:", err);
    }
  }
);
