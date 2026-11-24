// =============================================================================
// INVITE-A-FRIEND REWARDS (spec 0009, Phase 2 item 4)
//
// Every user gets their own code (referral_codes/{CODE} → uid, created by
// getMyReferralCode). A friend who signs up with it gets referrals/{friendUid}.
// When the friend's first qualifying marketplace order is delivered (its escrow
// released), both get EazyBuka credit, and the inviter gets a milestone bonus
// at each step an admin sets. Nothing pays at sign-up.
//
// EazyBuka credit (reward_credits/{uid}) is spendable at marketplace checkout
// and never withdrawable: it isn't in the cash wallet at all. On the ledger,
// awarding it moves money from marketing expense into platform:customer_credit
// (what EazyBuka owes in credit); a delivered order that used credit draws the
// seller's share from there (stageProductEscrowRelease).
//
// Every amount and limit lives in platform_settings/referrals (admin app); the
// defaults below are placeholders, and nothing pays until `enabled` is true.
// =============================================================================

import * as crypto from "crypto";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {onDocumentUpdated} from "firebase-functions/v2/firestore";
import {PLATFORM_ACCOUNTS, postJournal} from "./payments/ledger/index.js";
import {EntryBuilder, toKobo} from "./payments/wallets.js";
import {cached} from "./shared/cache.js";
import {sendInAppNotificationAndPush} from "./shared/notifications.js";

export const REFERRAL_CODES = "referral_codes";
export const REFERRAL_PROFILES = "referral_profiles";
export const REFERRALS = "referrals";
export const REWARD_CREDITS = "reward_credits";

export interface Milestone {
  friends: number;
  bonus: number;
}

export const DEFAULT_REFERRAL_SETTINGS = {
  enabled: false,
  /** Credit for the friend, in naira, when their first order is delivered. */
  friendReward: 500,
  /** Credit for the inviter, in naira, for each friend whose first order is delivered. */
  inviterReward: 500,
  /** The friend's order must be worth at least this (goods after discounts, before delivery). */
  minOrderAmount: 5000,
  /** An inviter is rewarded for at most this many friends. */
  maxRewardedFriends: 20,
  /** Credit may pay at most this share of a checkout. */
  maxCreditPercent: 50,
  milestones: [{friends: 3, bonus: 1000}, {friends: 10, bonus: 5000}] as Milestone[],
};
export type ReferralSettings = typeof DEFAULT_REFERRAL_SETTINGS;

/**
 * The admin's settings over the defaults; anything missing or out of range falls back.
 * @param {Record<string, unknown>} raw platform_settings/referrals.
 * @return {ReferralSettings} Usable settings.
 */
export function parseReferralSettings(raw: Record<string, unknown>): ReferralSettings {
  const d = DEFAULT_REFERRAL_SETTINGS;
  const pick = (key: keyof ReferralSettings, min: number, max: number): number => {
    const n = Number(raw[key]);
    return Number.isInteger(n) && n >= min && n <= max ? n : d[key] as number;
  };
  const milestones = Array.isArray(raw.milestones) ?
    raw.milestones
      .map((m) => ({friends: Number((m as Milestone)?.friends), bonus: Number((m as Milestone)?.bonus)}))
      .filter((m) => Number.isInteger(m.friends) && m.friends >= 1 && m.friends <= 1000 &&
        Number.isInteger(m.bonus) && m.bonus >= 0 && m.bonus <= 1_000_000)
      .sort((a, b) => a.friends - b.friends) :
    d.milestones;
  return {
    enabled: raw.enabled === true,
    friendReward: pick("friendReward", 0, 100_000),
    inviterReward: pick("inviterReward", 0, 100_000),
    minOrderAmount: pick("minOrderAmount", 0, 10_000_000),
    maxRewardedFriends: pick("maxRewardedFriends", 0, 10_000),
    maxCreditPercent: pick("maxCreditPercent", 0, 100),
    milestones: [...new Map(milestones.map((m) => [m.friends, m])).values()],
  };
}

/**
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @return {Promise<ReferralSettings>} platform_settings/referrals, cached for a minute.
 */
export async function loadReferralSettings(db: FirebaseFirestore.Firestore = admin.firestore()): Promise<ReferralSettings> {
  const raw = await cached("platform_settings/referrals", 60_000,
    async () => (await db.collection("platform_settings").doc("referrals").get()).data() || {});
  return parseReferralSettings(raw);
}

// ---------------------------------------------------------------------------
// Codes
// ---------------------------------------------------------------------------

// No 0/O, 1/I/L: codes are read out and typed on phones.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** @return {string} A fresh code like EB-7KQ2MX. */
function newCode(): string {
  const bytes = crypto.randomBytes(6);
  return "EB-" + [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

/**
 * A typed code in canonical form: upper case, no spaces, "EB7KQ2MX" → "EB-7KQ2MX".
 * @param {unknown} raw What was typed or came from a ?ref= link.
 * @return {string} The code, or "" when it can't be one.
 */
export function normaliseReferralCode(raw: unknown): string {
  const s = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^EB[A-Z0-9]{6}$/.test(s)) return "";
  return `EB-${s.slice(2)}`;
}

/**
 * The user's own code, created on first use.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {string} uid The user.
 * @return {Promise<string>} Their code.
 */
export async function ensureReferralCode(db: FirebaseFirestore.Firestore, uid: string): Promise<string> {
  const profileRef = db.collection(REFERRAL_PROFILES).doc(uid);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode();
    const result = await db.runTransaction(async (t) => {
      const profile = await t.get(profileRef);
      const existing = profile.data()?.code;
      if (existing) return String(existing);
      const codeRef = db.collection(REFERRAL_CODES).doc(code);
      if ((await t.get(codeRef)).exists) return null; // taken: try another
      t.create(codeRef, {uid, createdAt: admin.firestore.FieldValue.serverTimestamp()});
      t.set(profileRef, {
        code, invited: 0, rewarded: 0, earned: 0, milestonesPaid: [],
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, {merge: true});
      return code;
    });
    if (result) return result;
  }
  throw new HttpsError("internal", "Could not create your invite code. Please try again.");
}

/**
 * Link a new account to whoever invited it. Called once, right after the
 * account's profile is created; a bad, unknown or own code is ignored. Never
 * throws: sign-up must not fail over a referral.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {string} friendUid The new account.
 * @param {unknown} typed The code typed at sign-up (or from a ?ref= link).
 * @return {Promise<string | null>} The inviter's uid, when linked.
 */
export async function attachReferral(db: FirebaseFirestore.Firestore, friendUid: string, typed: unknown): Promise<string | null> {
  const code = normaliseReferralCode(typed);
  if (!code) return null;
  try {
    const codeSnap = await db.collection(REFERRAL_CODES).doc(code).get();
    const inviterUid = String(codeSnap.data()?.uid || "");
    if (!inviterUid || inviterUid === friendUid) return null;
    const referralRef = db.collection(REFERRALS).doc(friendUid);
    const linked = await db.runTransaction(async (t) => {
      if ((await t.get(referralRef)).exists) return false;
      t.create(referralRef, {
        friendUid, inviterUid, code, status: "signed_up",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      t.set(db.collection(REFERRAL_PROFILES).doc(inviterUid), {
        invited: admin.firestore.FieldValue.increment(1),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, {merge: true});
      return true;
    });
    return linked ? inviterUid : null;
  } catch (e) {
    logger.error(`❌ Linking ${friendUid} to referral code ${code} failed:`, e);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Credit
// ---------------------------------------------------------------------------

/**
 * Split credit over a checkout's seller orders in proportion to their totals,
 * in whole naira, never more than an order's total.
 * @param {number[]} totals Each order's total, in naira.
 * @param {number} credit The credit to spend, in whole naira (at most the sum of totals).
 * @return {number[]} The credit for each order.
 */
export function allocateCredit(totals: number[], credit: number): number[] {
  const sum = totals.reduce((a, b) => a + b, 0);
  const use = Math.max(0, Math.min(Math.floor(credit), Math.floor(sum)));
  if (use === 0 || sum <= 0) return totals.map(() => 0);
  const shares = totals.map((t) => Math.min(Math.floor(t), Math.floor((use * t) / sum)));
  let left = use - shares.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0 && i < shares.length; i++) {
    const room = Math.floor(totals[i]) - shares[i];
    const add = Math.min(room, left);
    shares[i] += add;
    left -= add;
  }
  return shares;
}

/**
 * How much credit a checkout may use.
 * @param {number} balance The buyer's credit, in naira.
 * @param {number} checkoutTotal The checkout's total, in naira.
 * @param {number} maxPercent The admin's limit, as a percentage of the checkout.
 * @return {number} Whole naira.
 */
export function creditToUse(balance: number, checkoutTotal: number, maxPercent: number): number {
  return Math.max(0, Math.floor(Math.min(Number(balance) || 0, (checkoutTotal * maxPercent) / 100)));
}

/**
 * Give credit back (a cancelled or refunded order that used it). Writes only,
 * so it can follow any transaction's reads.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {FirebaseFirestore.Transaction} t The running transaction.
 * @param {string} uid The buyer.
 * @param {number} amount In naira.
 * @param {string} orderId The order it came back from.
 * @param {string} description Shown in the credit history.
 */
export function stageCreditRestore(
  db: FirebaseFirestore.Firestore, t: FirebaseFirestore.Transaction, uid: string, amount: number, orderId: string, description: string
): void {
  if (!(amount > 0)) return;
  const ref = db.collection(REWARD_CREDITS).doc(uid);
  t.set(ref, {
    balance: admin.firestore.FieldValue.increment(amount),
    lifetimeSpent: admin.firestore.FieldValue.increment(-amount),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, {merge: true});
  t.set(ref.collection("history").doc(`restore_${orderId}`), {
    type: "restored", amount, orderId, description, createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

// ---------------------------------------------------------------------------
// Rewards
// ---------------------------------------------------------------------------

/**
 * Goods value of an order for the minimum: items after discounts, before delivery.
 * @param {FirebaseFirestore.DocumentData} order A product order.
 * @return {number} In naira.
 */
export function qualifyingValue(order: FirebaseFirestore.DocumentData): number {
  return Math.max(0, (Number(order.subtotal) || 0) - (Number(order.discountAmount) || 0));
}

/**
 * The milestone bonuses due when an inviter's rewarded friends reach `count`.
 * @param {Milestone[]} milestones The admin's steps.
 * @param {number} count Rewarded friends, including this one.
 * @param {number[]} alreadyPaid Steps (friend counts) already paid.
 * @return {Milestone[]} Steps to pay now.
 */
export function milestonesDue(milestones: Milestone[], count: number, alreadyPaid: number[]): Milestone[] {
  const paid = new Set(alreadyPaid);
  return milestones.filter((m) => m.friends <= count && !paid.has(m.friends) && m.bonus > 0);
}

export type RewardOutcome = "rewarded" | "no_referral" | "already_done" | "disabled" | "not_qualifying" | "cap_reached";

export interface RewardResult {
  outcome: RewardOutcome;
  inviterUid?: string;
  friendUid?: string;
  friendCredit?: number;
  inviterCredit?: number;
}

/**
 * Reward a referral when the friend's order is delivered. Idempotent: the
 * referral is rewarded once, and the journal id is fixed per friend.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {string} orderId The delivered product order.
 * @return {Promise<RewardResult>} What happened.
 */
export async function rewardReferralForOrder(db: FirebaseFirestore.Firestore, orderId: string): Promise<RewardResult> {
  const settings = await loadReferralSettings(db);
  const orderRef = db.collection("product_orders").doc(orderId);

  return db.runTransaction(async (t) => {
    const order = (await t.get(orderRef)).data();
    if (!order || order.paymentStatus !== "escrow_released") return {outcome: "not_qualifying" as const};
    const friendUid = String(order.buyerId || "");
    const referralRef = db.collection(REFERRALS).doc(friendUid);
    const referral = (await t.get(referralRef)).data();
    if (!referral) return {outcome: "no_referral" as const};
    if (referral.status !== "signed_up") return {outcome: "already_done" as const};
    if (!settings.enabled) return {outcome: "disabled" as const};
    const inviterUid = String(referral.inviterUid);
    // Buying from the inviter would let them pay themselves a reward.
    if (order.providerId === inviterUid || qualifyingValue(order) < settings.minOrderAmount) {
      return {outcome: "not_qualifying" as const};
    }

    const inviterProfileRef = db.collection(REFERRAL_PROFILES).doc(inviterUid);
    const profile = (await t.get(inviterProfileRef)).data() || {};
    const rewardedBefore = Number(profile.rewarded) || 0;
    const now = admin.firestore.FieldValue.serverTimestamp();
    if (rewardedBefore >= settings.maxRewardedFriends) {
      t.update(referralRef, {status: "cap_reached", orderId, updatedAt: now});
      return {outcome: "cap_reached" as const, inviterUid, friendUid};
    }

    const due = milestonesDue(settings.milestones, rewardedBefore + 1, (profile.milestonesPaid || []).map(Number));
    const bonus = due.reduce((s, m) => s + m.bonus, 0);
    const friendCredit = settings.friendReward;
    const inviterCredit = settings.inviterReward + bonus;
    const total = friendCredit + inviterCredit;

    const journalId = `referral:${friendUid}:reward`;
    if (total > 0) {
      await postJournal(db, t, {
        journalId,
        type: "referral_reward",
        description: `Invite reward: ${friendUid} invited by ${inviterUid}` + (bonus ? `, with a ₦${bonus} milestone bonus` : ""),
        entries: new EntryBuilder()
          .debit(PLATFORM_ACCOUNTS.marketingExpense.accountId, toKobo(total))
          .credit(PLATFORM_ACCOUNTS.customerCredit.accountId, toKobo(total))
          .entries,
        actor: {type: "system", id: "referral_reward"},
        refs: {orderId, friendUid, inviterUid},
      });
    }

    // ---- writes ----
    const credit = (uid: string, amount: number, rows: {id: string; description: string; amount: number}[]) => {
      if (amount <= 0) return;
      const ref = db.collection(REWARD_CREDITS).doc(uid);
      t.set(ref, {
        balance: admin.firestore.FieldValue.increment(amount),
        lifetimeEarned: admin.firestore.FieldValue.increment(amount),
        updatedAt: now,
      }, {merge: true});
      for (const row of rows) {
        if (row.amount > 0) {
          t.set(ref.collection("history").doc(row.id), {
            type: "earned", amount: row.amount, description: row.description, orderId, journalId, createdAt: now,
          });
        }
      }
    };
    credit(friendUid, friendCredit, [{id: `referral_${friendUid}_friend`, amount: friendCredit, description: "Welcome reward for your first order"}]);
    credit(inviterUid, inviterCredit, [
      {id: `referral_${friendUid}_inviter`, amount: settings.inviterReward, description: "A friend you invited received their first order"},
      ...due.map((m) => ({id: `milestone_${inviterUid}_${m.friends}`, amount: m.bonus, description: `Bonus: ${m.friends} friends invited`})),
    ]);
    t.update(referralRef, {status: "rewarded", orderId, friendCredit, inviterCredit, rewardedAt: now, updatedAt: now});
    t.set(inviterProfileRef, {
      rewarded: admin.firestore.FieldValue.increment(1),
      earned: admin.firestore.FieldValue.increment(inviterCredit),
      ...(due.length ? {milestonesPaid: admin.firestore.FieldValue.arrayUnion(...due.map((m) => m.friends))} : {}),
      updatedAt: now,
    }, {merge: true});
    return {outcome: "rewarded" as const, inviterUid, friendUid, friendCredit, inviterCredit};
  });
}

/** Reward the referral when a friend's marketplace order is delivered (escrow released). */
export const onProductOrderDeliveredReferral = onDocumentUpdated(
  {document: "product_orders/{orderId}", region: "us-central1"},
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after || before?.paymentStatus === "escrow_released" || after.paymentStatus !== "escrow_released") return;
    try {
      const r = await rewardReferralForOrder(admin.firestore(), event.params.orderId);
      if (r.outcome !== "rewarded") return;
      logger.log(`🎁 Referral rewarded: ${r.friendUid} (₦${r.friendCredit}) invited by ${r.inviterUid} (₦${r.inviterCredit})`);
      const tell = (uid: string, title: string, body: string) => sendInAppNotificationAndPush(uid, {
        title, body, category: "wallet", type: "referral_reward", link: "/settings?tab=refer",
        data: {type: "referral_reward"},
      }).catch((e) => logger.warn("Referral notification error:", e));
      if (r.friendCredit) await tell(r.friendUid!, "🎁 You earned EazyBuka credit", `₦${r.friendCredit.toLocaleString("en-NG")} credit for your first order. Use it at checkout.`);
      if (r.inviterCredit) await tell(r.inviterUid!, "🎁 Your invite paid off", `A friend you invited got their first order. ₦${r.inviterCredit.toLocaleString("en-NG")} credit is yours to spend.`);
    } catch (e) {
      logger.error(`❌ Referral reward for order ${event.params.orderId} failed:`, e);
    }
  }
);

/**
 * The signed-in user's code, invite stats, credit and the programme's terms
 * (for the Refer & Earn tab). Creates their code on first call.
 */
export const getMyReferralCode = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
    const db = admin.firestore();
    const uid = request.auth.uid;
    try {
      const code = await ensureReferralCode(db, uid);
      const [profile, credit, settings] = await Promise.all([
        db.collection(REFERRAL_PROFILES).doc(uid).get(),
        db.collection(REWARD_CREDITS).doc(uid).get(),
        loadReferralSettings(db),
      ]);
      const p = profile.data() || {};
      return {
        code,
        invited: Number(p.invited) || 0,
        rewarded: Number(p.rewarded) || 0,
        earned: Number(p.earned) || 0,
        milestonesPaid: Array.isArray(p.milestonesPaid) ? p.milestonesPaid : [],
        creditBalance: Number(credit.data()?.balance) || 0,
        terms: {
          enabled: settings.enabled,
          friendReward: settings.friendReward,
          inviterReward: settings.inviterReward,
          minOrderAmount: settings.minOrderAmount,
          maxRewardedFriends: settings.maxRewardedFriends,
          maxCreditPercent: settings.maxCreditPercent,
          milestones: settings.milestones,
        },
      };
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      logger.error("❌ getMyReferralCode error:", e);
      throw new HttpsError("internal", "Could not load your invite details. Please try again.");
    }
  }
);
