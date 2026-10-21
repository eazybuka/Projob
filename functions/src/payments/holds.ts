// =============================================================================
// EARNINGS HOLD — provider earnings wait 48 hours before they can be withdrawn.
//
// Settlement credits `provider:{uid}:pending` and the wallet's displayed
// `heldEarnings`, and records an `earning_holds` document. Every 30 minutes
// releaseProviderEarnings moves each matured hold into the provider's wallet.
// The window covers chargebacks and late disputes.
// =============================================================================

import {FieldValue, Firestore, Timestamp, Transaction, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {providerPendingAccount, userWalletAccount} from "./ledger/index.js";
import {EntryBuilder, moveMoney, toKobo} from "./wallets.js";

export const PROVIDER_EARNINGS_HOLD_MS = 48 * 60 * 60 * 1000;
export const EARNING_HOLDS = "earning_holds";

export interface HoldInput {
  /** The settlement journal that credited the pending account; also the hold's id. */
  journalId: string;
  providerId: string;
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
  t.set(db.collection(EARNING_HOLDS).doc(hold.journalId), {
    providerId: hold.providerId,
    amount: hold.amountNaira,
    amountKobo: toKobo(hold.amountNaira),
    orderId: hold.orderId || null,
    description: hold.description,
    sourceJournalId: hold.journalId,
    status: "held",
    releaseAt: Timestamp.fromMillis(Date.now() + PROVIDER_EARNINGS_HOLD_MS),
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
    const entries = new EntryBuilder()
      .debit(providerPendingAccount(hold.providerId), amountKobo)
      .credit(userWalletAccount(hold.providerId), amountKobo)
      .entries;
    await moveMoney(db, t, {
      journalId: `hold:${holdId}:release`,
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
          title: "Earnings now available",
          description: `${hold.description} — available to withdraw`,
          ...(hold.orderId ? {orderId: String(hold.orderId)} : {}),
        },
      }],
    });
    t.update(holdRef, {status: "released", releasedAt: FieldValue.serverTimestamp()});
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
  for (const doc of due.docs) {
    try {
      if (await releaseHold(db, doc.id)) released++;
    } catch (err) {
      logger.error(`❌ Could not release earnings hold ${doc.id}:`, err);
    }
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
