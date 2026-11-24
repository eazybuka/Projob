// Guards shared by the money callables: who is an admin, App Check plus the
// per-account rate limit (guardMoneyCall), and the admin-only wrapper.
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {HttpsError} from "firebase-functions/v2/https";
import {RateAction, RateLimitError, enforceRateLimit} from "./rate-limit.js";

// Firestore, resolved when called: index.ts initialises the app after these imports load.
const db = () => admin.firestore();

// The admin account that receives dispute alerts. Mirrors the isAdmin() uid in
// firestore.rules; keep the two in sync.
/**
 * The account that receives admin alerts (in-app notices, and its email for alert emails).
 * It grants NO access: admins are recognised only by the `admin` custom claim (set with
 * functions/scripts/grant-admin.cjs) or an admins/{uid} document.
 */
export const ALERT_RECIPIENT_UID = "hrYD5ThwGlR43wNRQtR9hG0Dsv13";

/**
 * Check if the caller has admin rights.
 * @param {any} request The onCall request, used for its auth context.
 * @return {Promise<boolean>} True if the caller is an admin.
 */
export async function verifyAdminAuth(request: any): Promise<boolean> {
  if (!request.auth) return false;
  const uid = request.auth.uid;
  if (request.auth.token?.admin === true) return true;
  try {
    const adminDoc = await db().collection("admins").doc(uid).get();
    return adminDoc.exists;
  } catch {
    return false;
  }
}

// `config/security.enforceAppCheck`, cached for a minute. Off (monitor mode):
// calls without a valid App Check token are logged and allowed. On: refused.
// Flip it once the App Check console shows nearly all requests verified.
let appCheckConfig = {enforce: false, loadedAt: 0};

/** @return {Promise<boolean>} Whether money callables must carry an App Check token. */
export async function appCheckEnforced(): Promise<boolean> {
  if (Date.now() - appCheckConfig.loadedAt < 60_000) return appCheckConfig.enforce;
  try {
    const doc = (await db().collection("config").doc("security").get()).data();
    appCheckConfig = {enforce: doc?.enforceAppCheck === true, loadedAt: Date.now()};
  } catch (err) {
    logger.error("❌ Could not read config/security; keeping the last App Check setting:", err);
  }
  return appCheckConfig.enforce;
}

export const DELETED_ACCOUNT_MESSAGE = "This account has been deleted. Please sign out.";

/**
 * Refuse a caller whose account an admin has deleted (users/{uid}.deleted, set by
 * account-deletion.ts). Deleting the sign-in account doesn't end sessions already open: their
 * login token stays valid for up to an hour, so without this a deleted account could still pay.
 * If the check itself fails, the call goes ahead, like the rate limiter.
 * @param {any} request The callable request.
 */
export async function refuseDeletedAccount(request: any): Promise<void> {
  const uid = request.auth?.uid;
  if (!uid) return;
  let deleted = false;
  try {
    deleted = (await db().collection("users").doc(uid).get()).data()?.deleted === true;
  } catch (err) {
    logger.error(`❌ Could not check whether ${uid} is deleted; allowing the call:`, err);
  }
  if (deleted) throw new HttpsError("unauthenticated", DELETED_ACCOUNT_MESSAGE);
}

/**
 * The first line of every money callable. Checks App Check (see above), then
 * counts the call against the caller's limit for `action` (the uid, or the IP
 * for calls without a login); a full window throws resource-exhausted. Runs
 * before a callable's own try/catch so the message reaches the app. If the
 * limiter itself fails, the call goes ahead: it must never block payments.
 * @param {any} request The callable request.
 * @param {RateAction} action Which limit.
 */
export async function guardMoneyCall(request: any, action: RateAction): Promise<void> {
  await refuseDeletedAccount(request);
  if (!request.app) {
    if (await appCheckEnforced()) {
      throw new HttpsError("failed-precondition", "This request didn't come from the EazyBuka app. Please refresh the page and try again.");
    }
    logger.warn(`🛡️ App Check: ${action} called without a valid token (uid ${request.auth?.uid || "none"}); allowed in monitor mode`);
  }
  const subject = request.auth?.uid || `ip_${String(request.rawRequest?.ip || "unknown").replace(/[^0-9a-fA-F.:]/g, "")}`;
  try {
    await enforceRateLimit(db(), action, subject);
  } catch (err) {
    if (err instanceof RateLimitError) throw new HttpsError("resource-exhausted", err.message);
    logger.error(`❌ Rate limiter failed for ${action}; allowing the call:`, err);
  }
}

/**
 * Throw unless the caller is an admin; return their uid.
 * @param {any} request The callable request.
 * @return {Promise<string>} The admin's uid.
 */
export async function requireAdmin(request: any): Promise<string> {
  if (!(await verifyAdminAuth(request))) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");
  return request.auth.uid;
}

/**
 * Turn a module error into a callable error the apps can show. A plain Error thrown from an
 * onCall reaches the client as "INTERNAL", hiding messages like "this expert is already booked".
 * @param {string} name The callable, for the log.
 * @param {unknown} err The error.
 * @return {HttpsError} The error to throw.
 */
export function treasuryError(name: string, err: unknown): HttpsError {
  if (err instanceof HttpsError) return err;
  logger.error(`❌ ${name} error:`, err);
  return new HttpsError("failed-precondition", (err as Error)?.message || `${name} failed`);
}
