// =============================================================================
// EARNINGS HOLD — provider earnings wait 48 hours before they can be withdrawn.
//
// Settlement credits `provider:{uid}:pending` and the wallet's displayed
// `heldEarnings`, and records an `earning_holds` document. Every 30 minutes
// releaseProviderEarnings moves each matured hold into the provider's wallet.
// The window covers chargebacks and late disputes.
//
// Promoter commission (spec 0007) is held the same way, from
// `promoter:{uid}:pending`: its hold has holderType "promoter" and its
// providerId is the promoter's uid (the owner of the money).
// =============================================================================

import {FieldValue, Firestore, Timestamp, Transaction, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {promoterPendingAccount, providerPendingAccount, userWalletAccount} from "./ledger/index.js";
import {stageAttributionPaidOut} from "../promoters/attribution.js";
import {EntryBuilder, moveMoney, toKobo} from "./wallets.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {naira, sendUserEmail} from "../shared/email.js";

export const PROVIDER_EARNINGS_HOLD_MS = 48 * 60 * 60 * 1000;
export const EARNING_HOLDS = "earning_holds";

export interface HoldInput {
  /** The settlement journal that credited the pending account; also the hold's id unless holdId is given. */
  journalId: string;
  /** Who the money belongs to: the provider, or the promoter for a promoter hold. */
  providerId: string;
  /** Defaults to "provider". */
  holderType?: "provider" | "promoter";
  /** A promoter hold's campaign, to update its totals on release. */
  campaignId?: string;
  /** Needed when one journal records two holds (seller and promoter). */
  holdId?: string;
  /** How long to hold, if not the standard 48 hours (promoters: platform_settings/promoters.holdHours). */
  holdMs?: number;
  amountNaira: number;
  orderId?: string;
  description: string;
}

/**
 * Record a hold on earnings just credited to `provider:{uid}:pending`.
 * A write only: call after moveMoney, inside the same transaction.
 * @param {Firestore} db The Firestore instance.
 * @param {Transaction} t The running transaction.
 * @param {HoldInput} hold What was held and why.
 */
export function recordEarningsHold(db: Firestore, t: Transaction, hold: HoldInput): void {
  t.set(db.collection(EARNING_HOLDS).doc(hold.holdId || hold.journalId), {
    providerId: hold.providerId,
    holderType: hold.holderType || "provider",
    campaignId: hold.campaignId || null,
    amount: hold.amountNaira,
    amountKobo: toKobo(hold.amountNaira),
    orderId: hold.orderId || null,
    description: hold.description,
    sourceJournalId: hold.journalId,
    status: "held",
    releaseAt: Timestamp.fromMillis(Date.now() + (hold.holdMs ?? PROVIDER_EARNINGS_HOLD_MS)),
    createdAt: FieldValue.serverTimestamp(),
  });
}

/**
 * Move one matured hold into the provider's wallet. Safe to call twice.
 * @param {Firestore} db The Firestore instance.
 * @param {string} holdId The hold document id.
 * @return {Promise<boolean>} Whether this call released it.
 */
export async function releaseHold(db: Firestore, holdId: string): Promise<boolean> {
  const holdRef = db.collection(EARNING_HOLDS).doc(holdId);
  return db.runTransaction(async (t) => {
    const hold = (await t.get(holdRef)).data();
    if (!hold || hold.status !== "held") return false;
    const amountKobo = Number(hold.amountKobo) || 0;
    const amountNaira = amountKobo / 100;
    const isPromoter = hold.holderType === "promoter";
    const journalId = `hold:${holdId}:release`;
    const entries = new EntryBuilder()
      .debit(isPromoter ? promoterPendingAccount(hold.providerId) : providerPendingAccount(hold.providerId), amountKobo)
      .credit(userWalletAccount(hold.providerId), amountKobo)
      .entries;
    await moveMoney(db, t, {
      journalId,
      type: "earnings_hold_release",
      description: `48-hour hold ended: ${hold.description}`,
      entries,
      actor: {type: "system", id: "releaseProviderEarnings"},
      refs: {holdId, ...(hold.orderId ? {orderId: String(hold.orderId)} : {})},
      wallets: [{
        uid: hold.providerId,
        balanceDelta: amountNaira,
        counters: {heldEarnings: -amountNaira},
        record: {
          type: "earnings_released",
          title: isPromoter ? "Commission now available" : "Earnings now available",
          description: `${hold.description} — available to withdraw`,
          ...(hold.orderId ? {orderId: String(hold.orderId)} : {}),
        },
      }],
    });
    t.update(holdRef, {status: "released", releasedAt: FieldValue.serverTimestamp()});
    if (isPromoter && hold.orderId) {
      stageAttributionPaidOut(t, String(hold.orderId), {promoterId: hold.providerId, campaignId: hold.campaignId}, amountNaira, journalId);
    }
    return true;
  });
}

/**
 * Release every hold whose 48 hours are up.
 * @param {Firestore} db The Firestore instance.
 * @param {number} limit Most holds to release in one run.
 * @return {Promise<number>} How many were released.
 */
export async function releaseDueHolds(db: Firestore, limit = 300): Promise<number> {
  const due = await db.collection(EARNING_HOLDS)
    .where("status", "==", "held")
    .where("releaseAt", "<=", Timestamp.now())
    .limit(limit)
    .get();
  let released = 0;
  // One "earnings available" notice per provider per run, not one per order.
  // (Promoter holds are told by the commission trigger when their attribution is paid.)
  const perProvider = new Map<string, {amount: number; count: number}>();
  for (const doc of due.docs) {
    try {
      if (await releaseHold(db, doc.id)) {
        released++;
        const h = doc.data();
        if (h.holderType !== "promoter" && h.providerId) {
          const sum = perProvider.get(h.providerId) || {amount: 0, count: 0};
          perProvider.set(h.providerId, {amount: sum.amount + (Number(h.amountKobo) || 0) / 100, count: sum.count + 1});
        }
      }
    } catch (err) {
      logger.error(`❌ Could not release earnings hold ${doc.id}:`, err);
    }
  }
  for (const [uid, {amount, count}] of perProvider) {
    await sendInAppNotificationAndPush(uid, {
      title: "💰 Earnings available",
      body: `₦${amount.toLocaleString("en-NG")} from ${count === 1 ? "an order" : `${count} orders`} cleared the 48-hour hold ` +
        "and is now in your wallet, ready to withdraw.",
      category: "wallet",
      type: "earnings_released",
      link: "/wallet",
      data: {type: "earnings_released", amount: String(amount)},
    }).catch((e) => logger.warn(`Earnings notice for ${uid} failed:`, e));
    await sendUserEmail(uid, {
      subject: `${naira(amount)} is now in your wallet`,
      title: "Your earnings are ready to withdraw",
      emoji: "",
      paragraphs: [
        `${naira(amount)} from ${count === 1 ? "an order" : `${count} orders`} has cleared the 48-hour hold and is now in your EazyBuka wallet.`,
        "You can withdraw it to your bank account any time.",
      ],
      details: [["Amount", naira(amount)], ["Orders", String(count)]],
      cta: {label: "Go to my wallet", path: "/wallet", app: "provider"},
    });
  }
  return released;
}

export const releaseProviderEarnings = onSchedule(
  {schedule: "every 30 minutes", timeZone: "Africa/Lagos", region: "us-central1", maxInstances: 1},
  async () => {
    const released = await releaseDueHolds(getFirestore());
    if (released) logger.log(`🔓 Released ${released} provider earnings hold(s)`);
  }
);
