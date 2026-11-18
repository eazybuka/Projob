import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {onCall} from "firebase-functions/https";
import {HttpsError} from "firebase-functions/v2/https";
import {verifyAdminAuth} from "../payments/guards.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {sendUserEmail} from "../shared/email.js";
import {cached} from "../shared/cache.js";
import {RateLimitError, enforceRateLimit} from "../payments/rate-limit.js";

// =============================================================================
// PROMOTER PROFILES (spec 0007 §4.1, build step 3)
//
// promoters/{uid}: anyone with an EazyBuka login can apply; being a promoter
// is an add-on to the account, not a users.role value, so customers and
// providers can promote too. An admin approves each one (unless
// platform_settings/promoters.autoApprovePromoters is on). Only this backend
// writes promoters; the owner reads their own profile.
//
// promoter_handles/{HANDLE} reserves each handle, the prefix of the
// promoter's codes (e.g. TOLU in TOLU-AMAKA), so two promoters never share one.
// =============================================================================

const db = () => admin.firestore();

export const PROMOTERS = "promoters";
const PROMOTER_HANDLES = "promoter_handles";
// Codes are HANDLE-SUFFIX and at most 30 characters, so handles stay short.
const HANDLE_PATTERN = /^[A-Z0-9]{3,15}$/;
const MAX_SOCIALS = 5;

export type PromoterStatus = "pending" | "active" | "suspended";

/** Every promoter limit lives in platform_settings/promoters; these apply until an admin sets them. */
export const DEFAULT_PROMOTER_SETTINGS = {
  maxCommissionPercent: 30,
  holdHours: 48,
  minWithdrawal: 1000,
  attributionWindowDays: 7,
  autoApprovePromoters: false,
};
export type PromoterSettings = typeof DEFAULT_PROMOTER_SETTINGS;

/**
 * @param {FirebaseFirestore.Firestore} firestore Firestore.
 * @return {Promise<PromoterSettings>} The admin's settings over the defaults.
 */
export async function loadPromoterSettings(firestore: FirebaseFirestore.Firestore): Promise<PromoterSettings> {
  // Cached for a minute per instance: read on every campaign edit, join and withdrawal.
  const raw = await cached("platform_settings/promoters", 60_000,
    async () => (await firestore.collection("platform_settings").doc("promoters").get()).data() || {});
  // A missing or nonsensical value falls back to the default rather than breaking payouts.
  const pick = (key: keyof PromoterSettings, min: number, max: number) => {
    const n = Number(raw[key]);
    return Number.isInteger(n) && n >= min && n <= max ? n : DEFAULT_PROMOTER_SETTINGS[key] as number;
  };
  return {
    maxCommissionPercent: pick("maxCommissionPercent", 1, 50),
    holdHours: pick("holdHours", 0, 720),
    minWithdrawal: pick("minWithdrawal", 1000, 1_000_000),
    attributionWindowDays: pick("attributionWindowDays", 1, 90),
    autoApprovePromoters: raw.autoApprovePromoters === true,
  };
}

/**
 * @param {unknown} raw The socials the applicant sent.
 * @return {{platform: string, url: string}[]} Cleaned socials; throws if any is invalid.
 */
function cleanSocials(raw: unknown): {platform: string; url: string}[] {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_SOCIALS) {
    throw new HttpsError("invalid-argument", `Add at most ${MAX_SOCIALS} social links`);
  }
  return raw.map((s) => {
    const platform = String(s?.platform || "").trim().slice(0, 20);
    const url = String(s?.url || "").trim();
    if (!platform || !/^https:\/\/\S{3,200}$/.test(url)) {
      throw new HttpsError("invalid-argument", "Each social link needs a platform and an https:// address");
    }
    return {platform, url};
  });
}

/**
 * Apply to be a promoter: creates promoters/{uid} as pending (or active when
 * auto-approval is on) and reserves the handle.
 */
export const registerPromoter = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const uid = request.auth.uid;
    // Promoters may be approved instantly (autoApprovePromoters), so sign-ups are limited per
    // internet connection; payouts are protected separately (first withdrawal reviewed, payout
    // name, duplicate bank accounts sent to an admin).
    const ip = String(request.rawRequest?.ip || "").replace(/[^0-9a-fA-F.:]/g, "");
    try {
      await enforceRateLimit(db(), "promoter_signup", ip ? `ip_${ip}` : `uid_${uid}`);
    } catch (err) {
      if (err instanceof RateLimitError) throw new HttpsError("resource-exhausted", "Too many promoter sign-ups from this connection today. Please try again tomorrow.");
      logger.error("❌ Promoter sign-up rate limiter failed; allowing:", err);
    }
    const handle = String(request.data?.handle || "").trim().toUpperCase();
    if (!HANDLE_PATTERN.test(handle)) {
      throw new HttpsError("invalid-argument", "Handles are 3–15 letters or numbers, e.g. TOLU");
    }
    const socials = cleanSocials(request.data?.socials);

    const user = (await db().collection("users").doc(uid).get()).data() || {};
    const displayName = String(request.data?.displayName || "").trim().slice(0, 60) ||
      user.fullName || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.displayName || "";
    if (!displayName) throw new HttpsError("invalid-argument", "Add your name");
    const settings = await loadPromoterSettings(db());
    const status: PromoterStatus = settings.autoApprovePromoters ? "active" : "pending";

    const promoterRef = db().collection(PROMOTERS).doc(uid);
    const handleRef = db().collection(PROMOTER_HANDLES).doc(handle);
    await db().runTransaction(async (t) => {
      const [existing, taken] = await Promise.all([t.get(promoterRef), t.get(handleRef)]);
      if (existing.exists) {
        throw new HttpsError("already-exists", `You've already applied (status: ${existing.data()?.status})`);
      }
      if (taken.exists && taken.data()?.uid !== uid) {
        throw new HttpsError("already-exists", `The handle ${handle} is taken. Try another.`);
      }
      t.set(handleRef, {uid, createdAt: admin.firestore.FieldValue.serverTimestamp()});
      t.set(promoterRef, {
        uid,
        displayName,
        phone: user.phoneNumber || user.phone || request.auth?.token?.phone_number || "",
        email: String(user.email || request.auth?.token?.email || "").toLowerCase(),
        status,
        handle,
        socials,
        payout: null,
        stats: {clicks: 0, orders: 0, deliveredOrders: 0, earned: 0, pending: 0},
        ...(status === "active" ? {approvedBy: "auto", approvedAt: admin.firestore.FieldValue.serverTimestamp()} : {}),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });

    logger.log(`📣 Promoter application from ${uid} as ${handle} (${status})`);
    return {success: true, status, handle};
  }
);

/**
 * Admin: approve, suspend or reinstate a promoter. A pending application can
 * be approved or turned down (suspended); an active promoter can be
 * suspended, and a suspended one reinstated.
 */
export const setPromoterStatus = onCall(
  {region: "us-central1", cors: true, secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    if (!(await verifyAdminAuth(request))) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");
    const adminId = request.auth?.uid || "";
    const promoterId = String(request.data?.promoterId || "");
    const status = request.data?.status as PromoterStatus;
    const reason = String(request.data?.reason || "").trim().slice(0, 300);
    if (!promoterId) throw new HttpsError("invalid-argument", "promoterId is required");
    if (status !== "active" && status !== "suspended") throw new HttpsError("invalid-argument", "status must be active or suspended");
    if (status === "suspended" && !reason) throw new HttpsError("invalid-argument", "Give a reason; the promoter sees it");

    const ref = db().collection(PROMOTERS).doc(promoterId);
    let previous: PromoterStatus = "pending";
    await db().runTransaction(async (t) => {
      const snap = await t.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "Promoter not found");
      previous = snap.data()?.status;
      if (previous === status) throw new HttpsError("failed-precondition", `This promoter is already ${status}`);
      t.update(ref, {
        status,
        ...(status === "active" ?
          {approvedBy: adminId, approvedAt: admin.firestore.FieldValue.serverTimestamp(), suspendedReason: null} :
          {suspendedBy: adminId, suspendedAt: admin.firestore.FieldValue.serverTimestamp(), suspendedReason: reason}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });

    const message = status === "active" ?
      {title: previous === "pending" ? "You're a promoter!" : "Promoter account reinstated",
        body: "You can now join campaigns and share your codes."} :
      {title: previous === "pending" ? "Promoter application not approved" : "Promoter account suspended",
        body: reason};
    await sendInAppNotificationAndPush(promoterId, {...message, category: "system", type: "promoter_status", link: "/promote/join"});
    await sendUserEmail(promoterId, {
      subject: message.title,
      title: message.title,
      emoji: status === "active" ? "🎉" : "📣",
      paragraphs: status === "active" ? [message.body] : [
        previous === "pending" ? "Your application to become an EazyBuka promoter wasn't approved." :
          "Your EazyBuka promoter account has been suspended, so your codes no longer work.",
        `Reason: ${reason}`,
      ],
      cta: {label: "Open promoter dashboard", path: "/promote/join", app: "user"},
    });

    logger.log(`📣 Promoter ${promoterId}: ${previous} → ${status} by admin ${adminId}`);
    return {success: true, status};
  }
);
