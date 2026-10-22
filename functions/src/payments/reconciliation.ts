// =============================================================================
// RECONCILIATION — the daily proof that the ledger, the wallets the apps show
// and Paystack all agree. Every mismatch becomes a `ledger_exceptions` record
// for an admin; nothing here moves money.
//
// Checks, each run:
//   trial balance      all debit-normal balances = all credit-normal balances
//   stored balances    each account touched in the window = the sum of its entries
//   wallet drift       wallets/{uid}.balance = the ledger wallet (ledgerOpened wallets)
//   charges            every successful Paystack charge has its paystack:charge journal, same amount
//   transfers          every successful Paystack transfer has its withdrawal:…:paid journal;
//                      transfers with no withdrawal record were made outside the app
//   stuck withdrawals  processing for more than a day
//
// Exception ids are deterministic (`<kind>:<key>`), so a rerun updates the
// record it already made, and one an admin resolved stays resolved.
// =============================================================================

import {FieldValue, Firestore, Timestamp, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {
  LEDGER_COLLECTIONS,
  PLATFORM_ACCOUNTS,
  computeTrialBalance,
  describeAccount,
  recomputeAccountBalanceKobo,
  userWalletAccount,
} from "./ledger/index.js";
import {raiseAlert} from "./alerts.js";
import {WITHDRAWALS} from "./payouts.js";
import {LEDGER_EXCEPTIONS, getPaystackLedgerApi} from "./treasury.js";
import {WALLETS, toKobo} from "./wallets.js";

export const RECONCILIATION_RUNS = "ledger_reconciliation_runs";

export type ExceptionKind =
  | "trial_balance"
  | "stored_balance"
  | "wallet_drift"
  | "charge_missing_journal"
  | "charge_amount_mismatch"
  | "transfer_missing_journal"
  | "transfer_unknown"
  | "withdrawal_stuck"
  | "paystack_unreachable";

export interface ExceptionInput {
  kind: ExceptionKind;
  /** What the exception is about; with kind, makes the record's id. */
  key: string;
  message: string;
  details?: Record<string, unknown>;
}

/**
 * Record (or refresh) an exception. A resolved one is left resolved.
 * @param {Firestore} db The Firestore instance.
 * @param {ExceptionInput} input The mismatch.
 * @return {Promise<boolean>} True when this is a new open exception.
 */
export async function recordException(db: Firestore, input: ExceptionInput): Promise<boolean> {
  const ref = db.collection(LEDGER_EXCEPTIONS).doc(`${input.kind}:${input.key}`.replace(/\//g, "_").slice(0, 1400));
  return db.runTransaction(async (t) => {
    const snap = await t.get(ref);
    const now = FieldValue.serverTimestamp();
    if (snap.exists) {
      const refresh = snap.data()?.status === "open" ? {message: input.message, details: input.details || {}} : {};
      t.update(ref, {lastSeenAt: now, seenCount: FieldValue.increment(1), ...refresh});
      return false;
    }
    t.create(ref, {
      kind: input.kind,
      key: input.key,
      message: input.message,
      details: input.details || {},
      status: "open",
      firstSeenAt: now,
      lastSeenAt: now,
      seenCount: 1,
      resolvedBy: null,
      resolvedAt: null,
      resolution: null,
    });
    return true;
  });
}

/**
 * Mark an exception handled, with what was done about it.
 * @param {Firestore} db The Firestore instance.
 * @param {string} exceptionId The exception.
 * @param {string} adminUid Who resolved it.
 * @param {string} resolution What was done (required).
 */
export async function resolveException(db: Firestore, exceptionId: string, adminUid: string, resolution: string): Promise<void> {
  const note = String(resolution || "").trim();
  if (note.length < 5) throw new Error("Say what was done about this exception");
  const ref = db.collection(LEDGER_EXCEPTIONS).doc(exceptionId);
  await db.runTransaction(async (t) => {
    const snap = await t.get(ref);
    if (!snap.exists) throw new Error("Exception not found");
    if (snap.data()?.status !== "open") throw new Error("This exception is already resolved");
    t.update(ref, {status: "resolved", resolvedBy: adminUid, resolvedAt: FieldValue.serverTimestamp(), resolution: note});
  });
}

export interface ReconciliationOptions {
  /** End of the window (defaults to now). */
  now?: Date;
  /** How far back to match Paystack and check balances. */
  windowHours?: number;
  /** Leave the most recent minutes alone: webhooks and the payment reconciler may still be catching up. */
  settleMinutes?: number;
}

export interface ReconciliationReport {
  runId: string;
  from: string;
  to: string;
  checked: Record<string, number>;
  exceptions: Record<string, number>;
  newExceptions: number;
}

/**
 * Sum the Paystack clearing debits in a charge journal: the gross charge.
 * @param {FirebaseFirestore.DocumentData} journal The journal document.
 * @return {number} Kobo.
 */
function chargeGrossKobo(journal: FirebaseFirestore.DocumentData): number {
  const clearing = PLATFORM_ACCOUNTS.paystackClearing.accountId;
  return ((journal.entries || []) as {accountId: string; direction: string; amountKobo: number}[])
    .filter((e) => e.accountId === clearing && e.direction === "debit")
    .reduce((sum, e) => sum + (Number(e.amountKobo) || 0), 0);
}

/**
 * Run every check once and record what doesn't match.
 * @param {Firestore} db The Firestore instance.
 * @param {ReconciliationOptions} options The window.
 * @return {Promise<ReconciliationReport>} What was checked and found.
 */
export async function runLedgerReconciliation(db: Firestore, options: ReconciliationOptions = {}): Promise<ReconciliationReport> {
  const to = new Date((options.now || new Date()).getTime() - (options.settleMinutes ?? 60) * 60_000);
  const from = new Date(to.getTime() - (options.windowHours ?? 48) * 3600_000);
  const checked: Record<string, number> = {};
  const exceptions: Record<string, number> = {};
  let newExceptions = 0;
  const count = (check: string) => {
    checked[check] = (checked[check] || 0) + 1;
  };
  const flag = async (input: ExceptionInput) => {
    exceptions[input.kind] = (exceptions[input.kind] || 0) + 1;
    if (await recordException(db, input)) newExceptions++;
  };
  const day = to.toISOString().slice(0, 10);

  // 1. Trial balance.
  const trial = await computeTrialBalance(db);
  count("trialBalance");
  if (!trial.balanced) {
    await flag({
      kind: "trial_balance",
      key: day,
      message: `Ledger out of balance by ${trial.debitNormalKobo - trial.creditNormalKobo} kobo`,
      details: {debitNormalKobo: trial.debitNormalKobo, creditNormalKobo: trial.creditNormalKobo},
    });
  }

  // 2. Stored balance = sum of entries, for single-document accounts touched in the window.
  const touched = await db.collection(LEDGER_COLLECTIONS.accounts).where("updatedAt", ">=", Timestamp.fromDate(from)).get();
  for (const doc of touched.docs) {
    if (describeAccount(doc.id).sharded) continue;
    count("storedBalances");
    const stored = Number(doc.data().balanceKobo) || 0;
    const recomputed = await recomputeAccountBalanceKobo(db, doc.id);
    if (stored !== recomputed) {
      await flag({
        kind: "stored_balance",
        key: doc.id,
        message: `${doc.id} stores ${stored} kobo but its entries add up to ${recomputed}`,
        details: {accountId: doc.id, storedKobo: stored, entriesKobo: recomputed},
      });
    }
  }

  // 3. Displayed wallet balance = ledger wallet, once a wallet is on the ledger.
  const wallets = await db.collection(WALLETS).where("ledgerOpened", "==", true).get();
  const ledgerWallets = wallets.empty ? [] : await db.getAll(
    ...wallets.docs.map((w) => db.collection(LEDGER_COLLECTIONS.accounts).doc(userWalletAccount(w.id)))
  );
  for (let i = 0; i < wallets.docs.length; i++) {
    const w = wallets.docs[i];
    count("wallets");
    const shownKobo = toKobo(w.data().balance);
    const ledgerKobo = Number(ledgerWallets[i].data()?.balanceKobo) || 0;
    if (shownKobo !== ledgerKobo) {
      await flag({
        kind: "wallet_drift",
        key: w.id,
        message: `Wallet ${w.id} shows ₦${shownKobo / 100} but the ledger holds ₦${ledgerKobo / 100}`,
        details: {uid: w.id, shownKobo, ledgerKobo},
      });
    }
  }

  // 4 & 5. Paystack, one charge and one transfer at a time.
  const paystack = getPaystackLedgerApi();
  try {
    const charges = await paystack.listSuccessfulCharges(from, to);
    const journals = charges.length ? await db.getAll(
      ...charges.map((c) => db.collection(LEDGER_COLLECTIONS.journals).doc(`paystack:charge:${c.reference}`))
    ) : [];
    for (let i = 0; i < charges.length; i++) {
      const charge = charges[i];
      count("charges");
      const journal = journals[i].data();
      if (!journal) {
        await flag({
          kind: "charge_missing_journal",
          key: charge.reference,
          message: `Paystack charge ${charge.reference} (₦${charge.amountKobo / 100}) succeeded but is not in the ledger`,
          details: {...charge},
        });
      } else if (chargeGrossKobo(journal) !== charge.amountKobo) {
        await flag({
          kind: "charge_amount_mismatch",
          key: charge.reference,
          message: `Paystack charged ${charge.amountKobo} kobo for ${charge.reference}; the ledger booked ${chargeGrossKobo(journal)}`,
          details: {...charge, ledgerKobo: chargeGrossKobo(journal)},
        });
      }
    }

    const transfers = await paystack.listTransfers(from, to);
    const refs = transfers.flatMap((tr) => [
      db.collection(WITHDRAWALS).doc(tr.reference),
      db.collection(LEDGER_COLLECTIONS.journals).doc(`withdrawal:${tr.reference}:paid`),
    ]);
    const snaps = refs.length ? await db.getAll(...refs) : [];
    for (let i = 0; i < transfers.length; i++) {
      const transfer = transfers[i];
      count("transfers");
      const [withdrawal, paid] = [snaps[2 * i], snaps[2 * i + 1]];
      if (!withdrawal.exists) {
        await flag({
          kind: "transfer_unknown",
          key: transfer.reference,
          message: `Paystack transfer ${transfer.reference} (₦${transfer.amountKobo / 100}, ${transfer.status}) has no withdrawal in the app`,
          details: {...transfer},
        });
      } else if (transfer.status === "success" && !paid.exists) {
        await flag({
          kind: "transfer_missing_journal",
          key: transfer.reference,
          message: `Transfer ${transfer.reference} succeeded at Paystack but the withdrawal is not marked paid in the ledger`,
          details: {...transfer, withdrawalStatus: withdrawal.data()?.status || null},
        });
      }
    }
  } catch (err) {
    const message = String((err as {response?: {data?: {message?: string}}})?.response?.data?.message || (err as Error)?.message || err);
    logger.error("❌ Reconciliation could not read Paystack:", message);
    await flag({kind: "paystack_unreachable", key: day, message: `Could not read Paystack: ${message}`});
  }

  // 6. Withdrawals stuck at Paystack for more than a day.
  const processing = await db.collection(WITHDRAWALS).where("status", "==", "processing").get();
  const dayAgo = to.getTime() - 24 * 3600_000;
  for (const doc of processing.docs) {
    count("processingWithdrawals");
    const started = (doc.data().transferStartedAt as Timestamp | undefined)?.toMillis();
    if (started && started < dayAgo) {
      await flag({
        kind: "withdrawal_stuck",
        key: doc.id,
        message: `Withdrawal ${doc.id} (₦${Number(doc.data().amount) || 0}) has been processing since ${new Date(started).toISOString()}`,
        details: {withdrawalId: doc.id, userId: doc.data().userId || null},
      });
    }
  }

  const runId = `${day}_${Date.now()}`;
  const report: ReconciliationReport = {runId, from: from.toISOString(), to: to.toISOString(), checked, exceptions, newExceptions};
  await db.collection(RECONCILIATION_RUNS).doc(runId).set({...report, createdAt: FieldValue.serverTimestamp()});

  // Only new mismatches are news; ones already open were reported when first found.
  if (newExceptions > 0) {
    const kinds = Object.entries(exceptions).map(([kind, n]) => `${kind.replace(/_/g, " ")}: ${n}`).join(", ");
    await raiseAlert(db, {
      kind: "reconciliation",
      key: day,
      subject: `Reconciliation found ${newExceptions} new mismatch${newExceptions === 1 ? "" : "es"}`,
      message: `The ledger check (${runId}) found ${newExceptions} new mismatch${newExceptions === 1 ? "" : "es"} (${kinds}). Review them in Admin → Treasury → Exceptions.`,
      details: {runId, exceptions},
    }).catch((err) => logger.error("❌ Could not raise reconciliation alert:", err));
  }
  return report;
}

/** Daily at 03:00 Lagos time, over the last 48 hours. */
export const reconcileLedgerDaily = onSchedule(
  {schedule: "0 3 * * *", timeZone: "Africa/Lagos", region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], timeoutSeconds: 540, maxInstances: 1},
  async () => {
    const report = await runLedgerReconciliation(getFirestore());
    const total = Object.values(report.exceptions).reduce((a, b) => a + b, 0);
    if (total > 0) {
      logger.warn(`⚠️ Ledger reconciliation ${report.runId}: ${total} mismatch(es), ${report.newExceptions} new`, report.exceptions);
    } else {
      logger.log(`✅ Ledger reconciliation ${report.runId}: all checks passed`, report.checked);
    }
  }
);
