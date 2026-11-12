import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {onCall} from "firebase-functions/https";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {HttpsError} from "firebase-functions/v2/https";
import {PROMO_CODES} from "../payments/promo-codes.js";
import {guardMoneyCall} from "../payments/guards.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {PROMOTERS, PromoterSettings, loadPromoterSettings} from "./profiles.js";
import {sendUserEmail} from "../shared/email.js";
import {HOT_OPTIONS} from "../options.js";
import {
  PROMOTER_LINK, PROVIDER_PROMOTERS_LINK, campaignChanges, campaignStatusMessage, notify, notifyCampaignMembers,
} from "./notifications.js";

// =============================================================================
// PROMO CAMPAIGNS (spec 0007 §4.2–4.3, §5, build step 4)
//
// promo_campaigns/{id}: a provider's offer to promoters, e.g. "10% commission
// on these products, buyers get 5% off". Written only here, after the §5
// limits are checked, so the provider is always left with something.
//
// A promoter joins an open campaign, or accepts an invite
// (promo_invites/{campaignId}_{promoterId}), and gets one code for it:
// promo_codes/{HANDLE-SUFFIX} (kind "promoter") plus
// promo_campaigns/{id}/members/{promoterId}. Checkout honours promoter codes
// from build step 5, when attribution and commission are added.
// =============================================================================

const db = () => admin.firestore();

export const PROMO_CAMPAIGNS = "promo_campaigns";
const PROMO_INVITES = "promo_invites";
export const PROMO_CLICKS = "promo_clicks";
const MAX_SCOPED_PRODUCTS = 100;
// Discount + commission may take at most this share of the cheapest product.
const MAX_TAKE_SHARE = 0.9;

type CampaignStatus = "draft" | "active" | "paused" | "ended";
type Amount = {type: "percentage" | "fixed"; value: number; maxAmount: number | null};
type Discount = Amount | {type: "none"; value: 0; maxAmount: null};

export interface CampaignTerms {
  title: string;
  productScope: {type: "all"} | {type: "products"; productIds: string[]};
  buyerDiscount: Discount;
  commission: Amount;
  minOrderAmount: number;
  joinMode: "open" | "invite_only";
  startsAt: number;
  endsAt: number | null;
  budgetCap: number | null;
  afterBudget: "reject" | "discount_only";
  /** Most paid orders one buyer may place with any of the campaign's codes. */
  perBuyerLimit: number | null;
}

const ts = (ms: number | null) => (ms == null ? null : admin.firestore.Timestamp.fromMillis(ms));
const isWholeNaira = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

/**
 * @param {any} raw What the provider sent.
 * @param {string} label What to call it in errors.
 * @param {number} maxPercent The highest percentage allowed.
 * @param {boolean} allowNone Whether "none" is allowed.
 * @return {Discount} The cleaned amount.
 */
function cleanAmount(raw: any, label: string, maxPercent: number, allowNone: boolean): Discount {
  const type = raw?.type;
  if (allowNone && (type === "none" || !type)) return {type: "none", value: 0, maxAmount: null};
  const value = Number(raw?.value);
  const maxAmount = raw?.maxAmount == null || raw.maxAmount === "" || Number(raw.maxAmount) === 0 ? null : Number(raw.maxAmount);
  if (maxAmount != null && (!isWholeNaira(maxAmount) || maxAmount < 1)) throw new HttpsError("invalid-argument", `${label}: the cap must be whole naira`);
  if (type === "percentage") {
    if (!Number.isInteger(value) || value < 1 || value > maxPercent) {
      throw new HttpsError("invalid-argument", `${label} must be a whole percentage from 1 to ${maxPercent}`);
    }
    return {type, value, maxAmount};
  }
  if (type === "fixed") {
    if (!isWholeNaira(value) || value < 1) throw new HttpsError("invalid-argument", `${label} must be whole naira`);
    return {type, value, maxAmount: null};
  }
  throw new HttpsError("invalid-argument", `${label}: choose a percentage or a fixed amount`);
}

/**
 * @param {Discount} a An amount.
 * @param {number} base What it's a share of.
 * @return {number} The naira it comes to.
 */
function amountOn(a: Discount, base: number): number {
  if (a.type === "none") return 0;
  let n = a.type === "percentage" ? Math.round((base * a.value) / 100) : a.value;
  if (a.maxAmount) n = Math.min(n, a.maxAmount);
  return Math.min(n, base);
}

/**
 * Check a provider's campaign against the §5 limits. The worst case is the
 * cheapest product in scope: there, the buyer's discount plus the commission
 * (worked out after the discount) must leave the provider at least 10%.
 * @param {any} raw What the provider sent.
 * @param {PromoterSettings} settings The admin's limits.
 * @param {number} cheapestPrice The cheapest in-scope product's price.
 * @return {CampaignTerms} The cleaned terms.
 */
export function checkCampaignTerms(raw: any, settings: PromoterSettings, cheapestPrice: number): CampaignTerms {
  const title = String(raw?.title || "").trim();
  if (title.length < 3 || title.length > 60) throw new HttpsError("invalid-argument", "Titles are 3–60 characters");

  const commission = cleanAmount(raw?.commission, "Commission", settings.maxCommissionPercent, false) as Amount;
  const buyerDiscount = cleanAmount(raw?.buyerDiscount, "Buyer discount", 90, true);
  if (commission.type === "percentage" && buyerDiscount.type === "percentage" &&
    commission.value + buyerDiscount.value > MAX_TAKE_SHARE * 100) {
    throw new HttpsError("invalid-argument", "Buyer discount and commission together can be at most 90%");
  }
  const discount = amountOn(buyerDiscount, cheapestPrice);
  const take = discount + amountOn(commission, cheapestPrice - discount);
  if (take > MAX_TAKE_SHARE * cheapestPrice) {
    throw new HttpsError("invalid-argument",
      `On your cheapest product (₦${cheapestPrice.toLocaleString("en-NG")}) the discount and commission would take ₦${take.toLocaleString("en-NG")}. ` +
      "Keep them under 90% of its price.");
  }

  const minOrderAmount = raw?.minOrderAmount == null || raw.minOrderAmount === "" ? 0 : Number(raw.minOrderAmount);
  if (!isWholeNaira(minOrderAmount)) throw new HttpsError("invalid-argument", "Minimum order must be whole naira");
  const joinMode = raw?.joinMode === "open" ? "open" : "invite_only";
  const startsAt = raw?.startsAt == null ? Date.now() : Number(raw.startsAt);
  const endsAt = raw?.endsAt == null || raw.endsAt === "" ? null : Number(raw.endsAt);
  if (!Number.isFinite(startsAt) || (endsAt != null && (!Number.isFinite(endsAt) || endsAt <= startsAt))) {
    throw new HttpsError("invalid-argument", "The end date must be after the start date");
  }
  const budgetCap = raw?.budgetCap == null || raw.budgetCap === "" || Number(raw.budgetCap) === 0 ? null : Number(raw.budgetCap);
  if (budgetCap != null && (!isWholeNaira(budgetCap) || budgetCap < 1000)) {
    throw new HttpsError("invalid-argument", "A commission budget must be at least ₦1,000");
  }
  const afterBudget = raw?.afterBudget === "discount_only" ? "discount_only" : "reject";
  const perBuyerLimit = raw?.perBuyerLimit == null || raw.perBuyerLimit === "" || Number(raw.perBuyerLimit) === 0 ? null : Number(raw.perBuyerLimit);
  if (perBuyerLimit != null && (!Number.isInteger(perBuyerLimit) || perBuyerLimit < 1 || perBuyerLimit > 100)) {
    throw new HttpsError("invalid-argument", "Uses per buyer must be a whole number from 1 to 100");
  }

  return {
    title,
    productScope: raw?.productScope?.type === "products" ?
      {type: "products", productIds: [...new Set((raw.productScope.productIds || []).map(String))] as string[]} :
      {type: "all"},
    buyerDiscount, commission, minOrderAmount, joinMode, startsAt, endsAt, budgetCap, afterBudget, perBuyerLimit,
  };
}

/**
 * The caller must be a provider. Returns their display name for promoters.
 * @param {string} uid The caller.
 * @return {Promise<string>} The provider's name.
 */
async function requireProvider(uid: string): Promise<string> {
  const user = (await db().collection("users").doc(uid).get()).data() || {};
  if (user.role !== "provider") throw new HttpsError("permission-denied", "Only providers can run promoter campaigns");
  return user.businessName || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.userName || "Provider";
}

/**
 * After a provider's edit: tell active members if the campaign was paused,
 * resumed or ended, or if its terms changed while it's running.
 * @param {string} campaignId The campaign.
 * @param {FirebaseFirestore.DocumentData} before The campaign before the edit.
 * @param {FirebaseFirestore.DocumentData} after The new terms and status.
 * @param {string} seller The provider's name.
 */
async function tellMembersAboutEdit(
  campaignId: string, before: FirebaseFirestore.DocumentData, after: FirebaseFirestore.DocumentData, seller: string
): Promise<void> {
  const title = String(after.title || before.title || "your campaign");
  const statusMsg = campaignStatusMessage(before.status, after.status, title, seller);
  if (statusMsg) {
    const ended = after.status === "ended";
    await notifyCampaignMembers(campaignId, statusMsg, `promo_campaign_${after.status}`,
      ended ? {subject: `Campaign ended: ${title}`, emoji: "🏁"} : undefined);
    return;
  }
  if (after.status !== "active" && after.status !== "paused") return;
  const changes = campaignChanges(before, after);
  if (changes.length === 0) return;
  await notifyCampaignMembers(campaignId, {
    title: "Campaign terms changed",
    body: `${seller} updated "${title}". ${changes.join(". ")}.`,
  }, "promo_campaign_updated");
}

/**
 * Provider: create or edit a campaign. Ended campaigns can't be changed.
 */
export const upsertPromoCampaign = onCall(
  {region: "us-central1", cors: true, secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const providerId = request.auth.uid;
    const providerName = await requireProvider(providerId);
    const campaignId = request.data?.campaignId ? String(request.data.campaignId) : null;
    const status = request.data?.status as CampaignStatus;
    if (!["draft", "active", "paused", "ended"].includes(status)) throw new HttpsError("invalid-argument", "Unknown campaign status");

    // Every product in scope must be the provider's own and on sale; the
    // cheapest one sets how much discount and commission there's room for.
    const scope = request.data?.productScope;
    let products: FirebaseFirestore.DocumentData[];
    if (scope?.type === "products") {
      const ids = [...new Set((scope.productIds || []).map(String))] as string[];
      if (ids.length === 0 || ids.length > MAX_SCOPED_PRODUCTS) {
        throw new HttpsError("invalid-argument", `Choose between 1 and ${MAX_SCOPED_PRODUCTS} products`);
      }
      const snaps = await db().getAll(...ids.map((id) => db().collection("products").doc(id)));
      if (snaps.some((s) => !s.exists || s.data()?.providerId !== providerId)) {
        throw new HttpsError("permission-denied", "You can only promote your own products");
      }
      products = snaps.map((s) => s.data() || {});
    } else {
      products = (await db().collection("products").where("providerId", "==", providerId).get()).docs.map((d) => d.data());
    }
    const prices = products.filter((p) => !["draft", "suspended", "archived"].includes(p.status))
      .flatMap((p) => [Number(p.price) || 0, ...(Array.isArray(p.variants) ? p.variants.map((v: any) => Number(v.price) || 0) : [])])
      .filter((n) => n > 0);
    if (prices.length === 0) throw new HttpsError("failed-precondition", "Add products that are on sale before starting a campaign");

    const terms = checkCampaignTerms(request.data, await loadPromoterSettings(db()), Math.min(...prices));
    const ref = campaignId ? db().collection(PROMO_CAMPAIGNS).doc(campaignId) : db().collection(PROMO_CAMPAIGNS).doc();
    let before: FirebaseFirestore.DocumentData | null = null;
    await db().runTransaction(async (t) => {
      const existing = campaignId ? await t.get(ref) : null;
      before = existing?.data() || null;
      if (existing) {
        if (!existing.exists || existing.data()?.providerId !== providerId) throw new HttpsError("not-found", "Campaign not found");
        if (existing.data()?.status === "ended") throw new HttpsError("failed-precondition", "This campaign has ended and can't be changed");
      }
      const fields = {
        ...terms,
        startsAt: ts(terms.startsAt),
        endsAt: ts(terms.endsAt),
        status,
        providerId,
        providerName,
        ...(status === "ended" ? {endedAt: admin.firestore.FieldValue.serverTimestamp()} : {}),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (existing) {
        // A new end date gets its own "ends soon" warning.
        const endChanged = (existing.data()?.endsAt?.toMillis?.() ?? null) !== terms.endsAt;
        t.update(ref, endChanged ? {...fields, endingSoonNotifiedAt: null} : fields);
      } else {
        t.set(ref, {
          ...fields,
          stats: {promoters: 0, orders: 0, revenue: 0, commissionPaid: 0, commissionPending: 0},
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    });

    logger.log(`📣 Campaign ${ref.id} ${campaignId ? "updated" : "created"} by ${providerId} (${status})`);
    if (before) await tellMembersAboutEdit(ref.id, before, {...terms, status}, providerName);
    return {success: true, campaignId: ref.id};
  }
);

/**
 * @param {string} name The provider's name.
 * @return {string} Its first word as letters, for the end of a code (e.g. AMAKA).
 */
function codeSuffix(name: string): string {
  const word = name.toUpperCase().split(/\s+/).map((w) => w.replace(/[^A-Z0-9]/g, "")).find((w) => w.length >= 2);
  return (word || "SHOP").slice(0, 10);
}

/**
 * Add a promoter to a campaign inside a transaction: checks both sides, picks
 * a free code and writes the code, the member record and the campaign count.
 * @param {FirebaseFirestore.Transaction} t The transaction.
 * @param {string} campaignId The campaign.
 * @param {string} promoterId The promoter.
 * @param {"open" | "invite"} via How they joined; invites skip the open-campaign check.
 * @return {Promise<object>} The new code, and who to tell.
 */
async function stageJoin(
  t: FirebaseFirestore.Transaction, campaignId: string, promoterId: string, via: "open" | "invite"
): Promise<{code: string; providerId: string; title: string; handle: string}> {
  const campaignRef = db().collection(PROMO_CAMPAIGNS).doc(campaignId);
  const memberRef = campaignRef.collection("members").doc(promoterId);
  const [campaignSnap, promoterSnap, memberSnap] = await Promise.all([
    t.get(campaignRef), t.get(db().collection(PROMOTERS).doc(promoterId)), t.get(memberRef),
  ]);
  const c = campaignSnap.data();
  const p = promoterSnap.data();
  if (!c) throw new HttpsError("not-found", "Campaign not found");
  if (p?.status !== "active") throw new HttpsError("permission-denied", "Only approved promoters can join campaigns");
  if (c.providerId === promoterId) throw new HttpsError("failed-precondition", "You can't promote your own products");
  if (c.status !== "active" || (c.endsAt && c.endsAt.toMillis() < Date.now())) {
    throw new HttpsError("failed-precondition", "This campaign isn't running");
  }
  if (via === "open" && c.joinMode !== "open") throw new HttpsError("permission-denied", "This campaign is invite-only");
  if (memberSnap.exists) {
    throw new HttpsError("already-exists", memberSnap.data()?.status === "removed" ?
      "The provider removed you from this campaign" :
      `You're already in this campaign (code ${memberSnap.data()?.code})`);
  }

  const base = `${p.handle}-${codeSuffix(c.providerName || "")}`;
  let code = "";
  for (let n = 1; n <= 9 && !code; n++) {
    const candidate = n === 1 ? base : `${base}${n}`;
    if (!(await t.get(db().collection(PROMO_CODES).doc(candidate))).exists) code = candidate;
  }
  if (!code) throw new HttpsError("resource-exhausted", "Couldn't find a free code for this campaign. Contact support.");

  t.set(db().collection(PROMO_CODES).doc(code), {
    code,
    kind: "promoter",
    campaignId,
    providerId: c.providerId,
    promoterId,
    isActive: true,
    usedCount: 0,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  t.set(memberRef, {
    promoterId,
    handle: p.handle,
    displayName: p.displayName || "",
    code,
    status: "active",
    joinedVia: via,
    stats: {clicks: 0, orders: 0, revenue: 0, commissionOwed: 0, commissionPaid: 0},
    joinedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  t.update(campaignRef, {"stats.promoters": admin.firestore.FieldValue.increment(1)});
  return {code, providerId: c.providerId, title: c.title, handle: p.handle};
}

/**
 * Promoter: join an open campaign and get a code for it.
 */
export const joinPromoCampaign = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const uid = request.auth.uid;
    const campaignId = String(request.data?.campaignId || "");
    if (!campaignId) throw new HttpsError("invalid-argument", "campaignId is required");
    const joined = await db().runTransaction((t) => stageJoin(t, campaignId, uid, "open"));
    logger.log(`📣 ${uid} joined campaign ${campaignId} as ${joined.code}`);
    await notify(joined.providerId, {
      title: "New promoter joined",
      body: `${joined.handle} joined "${joined.title}" and is sharing code ${joined.code}.`,
    }, "promo_member_joined", PROVIDER_PROMOTERS_LINK);
    return {success: true, code: joined.code};
  }
);

/**
 * Provider: invite an approved promoter, found by handle, email or phone.
 */
export const invitePromoter = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const providerId = request.auth.uid;
    const campaignId = String(request.data?.campaignId || "");
    const who = String(request.data?.promoter || "").trim();
    if (!campaignId || !who) throw new HttpsError("invalid-argument", "Say which campaign and which promoter");

    const campaignSnap = await db().collection(PROMO_CAMPAIGNS).doc(campaignId).get();
    const c = campaignSnap.data();
    if (!c || c.providerId !== providerId) throw new HttpsError("not-found", "Campaign not found");
    if (c.status === "ended") throw new HttpsError("failed-precondition", "This campaign has ended");

    let promoterId = "";
    if (who.includes("@")) {
      const q = await db().collection(PROMOTERS).where("email", "==", who.toLowerCase()).limit(1).get();
      promoterId = q.docs[0]?.id || "";
    } else if (/^\+?\d[\d\s-]{6,}$/.test(who)) {
      const q = await db().collection(PROMOTERS).where("phone", "==", who.replace(/[\s-]/g, "")).limit(1).get();
      promoterId = q.docs[0]?.id || "";
    } else {
      promoterId = (await db().collection("promoter_handles").doc(who.toUpperCase()).get()).data()?.uid || "";
    }
    const promoter = promoterId ? (await db().collection(PROMOTERS).doc(promoterId).get()).data() : null;
    if (!promoter || promoter.status !== "active") throw new HttpsError("not-found", `No approved promoter found for "${who}"`);
    if (promoterId === providerId) throw new HttpsError("failed-precondition", "You can't promote your own products");

    const inviteRef = db().collection(PROMO_INVITES).doc(`${campaignId}_${promoterId}`);
    await db().runTransaction(async (t) => {
      const [invite, member] = await Promise.all([
        t.get(inviteRef), t.get(campaignSnap.ref.collection("members").doc(promoterId)),
      ]);
      if (member.exists) {
        throw new HttpsError("already-exists", member.data()?.status === "removed" ?
          `You removed ${promoter.handle} from this campaign` :
          `${promoter.handle} is already in this campaign`);
      }
      if (invite.data()?.status === "pending") throw new HttpsError("already-exists", `${promoter.handle} already has an invite waiting`);
      t.set(inviteRef, {
        campaignId,
        providerId,
        providerName: c.providerName || "",
        promoterId,
        promoterHandle: promoter.handle,
        // What the promoter needs to decide, as they can't read invite-only campaigns.
        campaignTitle: c.title,
        commission: c.commission,
        buyerDiscount: c.buyerDiscount,
        status: "pending",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });

    await sendInAppNotificationAndPush(promoterId, {
      title: "New campaign invite",
      body: `${c.providerName || "A provider"} invited you to promote "${c.title}".`,
      category: "system",
      type: "promo_invite",
      link: "/promote/join",
    });
    return {success: true, inviteId: inviteRef.id, handle: promoter.handle};
  }
);

/**
 * Promoter: accept (and join) or decline an invite.
 */
export const respondPromoInvite = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const uid = request.auth.uid;
    const inviteRef = db().collection(PROMO_INVITES).doc(String(request.data?.inviteId || "x"));
    const accept = request.data?.accept === true;

    let invite: FirebaseFirestore.DocumentData = {};
    const joined = await db().runTransaction(async (t) => {
      invite = (await t.get(inviteRef)).data() || {};
      if (!invite.promoterId || invite.promoterId !== uid) throw new HttpsError("not-found", "Invite not found");
      if (invite.status !== "pending") throw new HttpsError("failed-precondition", `This invite was already ${invite.status}`);
      const j = accept ? await stageJoin(t, invite.campaignId, uid, "invite") : null;
      t.update(inviteRef, {status: accept ? "accepted" : "declined", updatedAt: admin.firestore.FieldValue.serverTimestamp()});
      return j;
    });
    await notify(String(invite.providerId), joined ?
      {title: "Invite accepted", body: `${invite.promoterHandle} accepted your invite to "${invite.campaignTitle}" and is sharing code ${joined.code}.`} :
      {title: "Invite declined", body: `${invite.promoterHandle} declined your invite to "${invite.campaignTitle}".`},
    joined ? "promo_invite_accepted" : "promo_invite_declined", PROVIDER_PROMOTERS_LINK);
    return {success: true, code: joined?.code ?? null};
  }
);

/**
 * Provider: take a promoter off a campaign. Their code stops working; past
 * orders keep their attribution.
 */
export const removePromoterFromCampaign = onCall(
  {region: "us-central1", cors: true, secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const providerId = request.auth.uid;
    const campaignRef = db().collection(PROMO_CAMPAIGNS).doc(String(request.data?.campaignId || "x"));
    const promoterId = String(request.data?.promoterId || "x");
    const memberRef = campaignRef.collection("members").doc(promoterId);
    let c: FirebaseFirestore.DocumentData = {};
    await db().runTransaction(async (t) => {
      const [campaign, member] = await Promise.all([t.get(campaignRef), t.get(memberRef)]);
      c = campaign.data() || {};
      if (c.providerId !== providerId) throw new HttpsError("not-found", "Campaign not found");
      const m = member.data();
      if (!m || m.status !== "active") throw new HttpsError("failed-precondition", "That promoter isn't in this campaign");
      t.update(memberRef, {status: "removed", removedAt: admin.firestore.FieldValue.serverTimestamp()});
      t.update(db().collection(PROMO_CODES).doc(m.code), {isActive: false, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
      t.update(campaignRef, {"stats.promoters": admin.firestore.FieldValue.increment(-1)});
    });
    const m = {
      title: "Removed from a campaign",
      body: `${c.providerName || "The seller"} removed you from "${c.title}". Your code for it no longer works; ` +
        "commission on orders already placed is still paid.",
    };
    await notify(promoterId, m, "promo_member_removed", PROMOTER_LINK);
    await sendUserEmail(promoterId, {
      subject: `You were removed from "${c.title}"`, title: m.title, emoji: "📣", paragraphs: [m.body],
      cta: {label: "Find other campaigns", path: PROMOTER_LINK, app: "user"},
    });
    return {success: true};
  }
);

/**
 * Count a visit through a promoter's share link (spec 0007 §4.3). Anyone may
 * call it, signed in or not; it stores no buyer data, only adds one to the
 * code's campaign, membership and promoter. Rate-limited per account or IP,
 * and the app sends each code at most once per browser. Unknown or inactive
 * codes are ignored without saying so.
 */
export const trackPromoClick = onCall(
  {...HOT_OPTIONS, region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "promo_click");
    const code = String(request.data?.code || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return {success: true};
    const c = (await db().collection(PROMO_CODES).doc(code).get()).data();
    if (c?.kind !== "promoter" || c.isActive !== true || !c.campaignId || !c.promoterId) return {success: true};
    // One new doc per click: no two clicks write the same document, however
    // popular the link. rollupPromoClicks adds them to the totals every 5 minutes.
    await db().collection(PROMO_CLICKS).add({
      campaignId: String(c.campaignId),
      promoterId: String(c.promoterId),
      at: admin.firestore.FieldValue.serverTimestamp(),
    });
    return {success: true};
  }
);

const ENDING_SOON_MS = 24 * 60 * 60 * 1000;

/**
 * @param {FirebaseFirestore.DocumentData} c A campaign.
 * @param {number} nowMs Now.
 * @return {"end" | "warn" | null} What the scheduler should do with it.
 */
export function campaignDue(c: FirebaseFirestore.DocumentData, nowMs: number): "end" | "warn" | null {
  const endsAt = c.endsAt?.toMillis?.() ?? (typeof c.endsAt === "number" ? c.endsAt : null);
  if (endsAt == null || (c.status !== "active" && c.status !== "paused")) return null;
  if (endsAt <= nowMs) return "end";
  if (c.status === "active" && endsAt - nowMs <= ENDING_SOON_MS && !c.endingSoonNotifiedAt) return "warn";
  return null;
}

/**
 * Hourly: end campaigns whose end date has passed (codes already stop working
 * then; this makes the status say so and tells everyone), and warn members and
 * the provider a day before a running campaign ends.
 */
export const endExpiredPromoCampaigns = onSchedule(
  {schedule: "every 60 minutes", timeZone: "Africa/Lagos", region: "us-central1", secrets: ["EMAIL_PASSWORD"]},
  async () => {
    const nowMs = Date.now();
    const horizon = admin.firestore.Timestamp.fromMillis(nowMs + ENDING_SOON_MS);
    const snap = await db().collection(PROMO_CAMPAIGNS)
      .where("status", "in", ["active", "paused"]).where("endsAt", "<=", horizon).get();
    let ended = 0;
    let warned = 0;
    for (const doc of snap.docs) {
      try {
        const due = campaignDue(doc.data(), nowMs);
        if (!due) continue;
        // Claim it in a transaction so an overlapping run or a provider edit can't double-send.
        const c = await db().runTransaction(async (t) => {
          const fresh = await t.get(doc.ref);
          const data = fresh.data();
          if (!data || campaignDue(data, Date.now()) !== due) return null;
          t.update(doc.ref, due === "end" ?
            {status: "ended", endedAt: admin.firestore.FieldValue.serverTimestamp(), endedBy: "schedule",
              updatedAt: admin.firestore.FieldValue.serverTimestamp()} :
            {endingSoonNotifiedAt: admin.firestore.FieldValue.serverTimestamp()});
          return data;
        });
        if (!c) continue;
        const seller = c.providerName || "The seller";
        if (due === "end") {
          ended++;
          const m = campaignStatusMessage(c.status, "ended", c.title, seller, "schedule");
          if (m) {
            await notifyCampaignMembers(doc.id, m, "promo_campaign_ended",
              {subject: `Campaign ended: ${c.title}`, emoji: "🏁"});
          }
          await notify(c.providerId, {
            title: "Your campaign ended",
            body: `"${c.title}" reached its end date. Promoters' codes for it no longer work.`,
          }, "promo_campaign_ended", PROVIDER_PROMOTERS_LINK);
        } else {
          warned++;
          await notifyCampaignMembers(doc.id, {
            title: "Campaign ends soon",
            body: `"${c.title}" by ${seller} ends within 24 hours. Share your code while it still works.`,
          }, "promo_campaign_ending_soon");
          await notify(c.providerId, {
            title: "Campaign ends soon",
            body: `"${c.title}" ends within 24 hours. Edit its end date to keep it running.`,
          }, "promo_campaign_ending_soon", PROVIDER_PROMOTERS_LINK);
        }
      } catch (e) {
        logger.error(`❌ endExpiredPromoCampaigns: campaign ${doc.id} failed:`, e);
      }
    }
    if (ended || warned) logger.log(`📣 Campaign scheduler: ${ended} ended, ${warned} warned`);
  }
);

/**
 * Click counts per campaign, membership and promoter. Pure (unit-tested).
 * @param {object[]} clicks Click docs ({campaignId, promoterId}).
 * @return {object} Counts keyed by campaignId, `${campaignId}/${promoterId}` and promoterId.
 */
export function tallyClicks(clicks: Array<{campaignId?: unknown; promoterId?: unknown}>): {
  campaigns: Map<string, number>; members: Map<string, number>; promoters: Map<string, number>;
} {
  const campaigns = new Map<string, number>();
  const members = new Map<string, number>();
  const promoters = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) || 0) + 1);
  for (const c of clicks) {
    if (!c.campaignId || !c.promoterId) continue;
    const campaignId = String(c.campaignId);
    const promoterId = String(c.promoterId);
    bump(campaigns, campaignId);
    bump(members, `${campaignId}/${promoterId}`);
    bump(promoters, promoterId);
  }
  return {campaigns, members, promoters};
}

const CLICK_PAGE = 2000;

/**
 * Add queued clicks to their totals and delete them (see rollupPromoClicks).
 * @return {Promise<number>} How many clicks were rolled up.
 */
export async function rollUpClicks(): Promise<number> {
  let total = 0;
  for (let page = 0; page < 10; page++) {
    const snap = await db().collection(PROMO_CLICKS).orderBy("at").limit(CLICK_PAGE).get();
    if (snap.empty) break;
    const {campaigns, members, promoters} = tallyClicks(snap.docs.map((d) => d.data()));
    const inc = (n: number) => ({stats: {clicks: admin.firestore.FieldValue.increment(n)}});
    const totals = db().bulkWriter();
    for (const [id, n] of campaigns) totals.set(db().collection(PROMO_CAMPAIGNS).doc(id), inc(n), {merge: true});
    for (const [key, n] of members) {
      const [campaignId, promoterId] = key.split("/");
      totals.set(db().collection(PROMO_CAMPAIGNS).doc(campaignId).collection("members").doc(promoterId), inc(n), {merge: true});
    }
    for (const [id, n] of promoters) totals.set(db().collection(PROMOTERS).doc(id), inc(n), {merge: true});
    await totals.close();
    const deletes = db().bulkWriter();
    for (const d of snap.docs) deletes.delete(d.ref);
    await deletes.close();
    total += snap.size;
    if (snap.size < CLICK_PAGE) break;
  }
  return total;
}

/**
 * Every 5 minutes: add queued clicks to the campaign, membership and promoter
 * totals (one write per document, not per click), then delete them. A click is
 * deleted only after its totals are written; if a run dies in between, its
 * clicks are counted again next time (over-counts a page at worst, never loses).
 */
export const rollupPromoClicks = onSchedule(
  {schedule: "every 5 minutes", timeZone: "Africa/Lagos", region: "us-central1", maxInstances: 1, timeoutSeconds: 300},
  async () => {
    const total = await rollUpClicks();
    if (total) logger.log(`📣 Rolled up ${total} promo click(s)`);
  }
);
