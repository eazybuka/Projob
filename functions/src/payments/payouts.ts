// =============================================================================
// PAYOUTS — provider withdrawals sent with Paystack Transfers.
//
// Request (index.ts requestWithdrawal): wallet → payouts in transit, and a
// withdrawal record that is either auto-approved or waits for an admin.
// startTransfer sends the transfer; only Paystack's confirmation (webhook,
// or the reconciler re-checking) marks it paid or returns the money:
//   success           → payouts in transit → out of Paystack clearing (+ fee)
//   failed / reversed  → back to the provider's wallet
// The withdrawal id is the Paystack transfer reference, so a retried start
// can never send the money twice.
// =============================================================================

import axios from "axios";
import {createHash} from "node:crypto";
import {FieldValue, Firestore, Timestamp, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {PLATFORM_ACCOUNTS, userWalletAccount} from "./ledger/index.js";
import {EntryBuilder, moveMoney, toKobo} from "./wallets.js";
import {cached} from "../shared/cache.js";

export const WITHDRAWALS = "withdrawals";
export const PAYOUT_RECIPIENTS = "payout_recipients";

// ---------------------------------------------------------------------------
// Policy
// ---------------------------------------------------------------------------

/** Tunable without a deploy: edit the `config/payouts` document. */
export interface PayoutPolicy {
  /** Kill switch for automatic transfers; false sends everything to an admin. */
  autoEnabled: boolean;
  /** Largest withdrawal sent without an admin, in naira. */
  autoApproveLimitNaira: number;
  /** Most a provider can withdraw per day (Africa/Lagos), in naira. */
  dailyLimitNaira: number;
  /** A bank account must be on file this long before an automatic payout to it. */
  newAccountCooldownHours: number;
  /** A provider's first-ever withdrawal always goes to an admin. */
  firstWithdrawalManual: boolean;
}

export const DEFAULT_PAYOUT_POLICY: PayoutPolicy = {
  autoEnabled: true,
  autoApproveLimitNaira: 100_000,
  dailyLimitNaira: 500_000,
  newAccountCooldownHours: 24,
  firstWithdrawalManual: true,
};

/**
 * Read the payout policy, falling back to the defaults field by field.
 * @param {Firestore} db The Firestore instance.
 * @return {Promise<PayoutPolicy>} The policy in force.
 */
export async function loadPayoutPolicy(db: Firestore): Promise<PayoutPolicy> {
  // Cached for 30 seconds only: an admin tightening auto-approval should bite almost at once.
  const doc = await cached("config/payouts", 30_000, async () => (await db.collection("config").doc("payouts").get()).data() || {});
  return {
    autoEnabled: typeof doc.autoEnabled === "boolean" ? doc.autoEnabled : DEFAULT_PAYOUT_POLICY.autoEnabled,
    autoApproveLimitNaira: Number(doc.autoApproveLimitNaira) || DEFAULT_PAYOUT_POLICY.autoApproveLimitNaira,
    dailyLimitNaira: Number(doc.dailyLimitNaira) || DEFAULT_PAYOUT_POLICY.dailyLimitNaira,
    newAccountCooldownHours: Number(doc.newAccountCooldownHours) || DEFAULT_PAYOUT_POLICY.newAccountCooldownHours,
    firstWithdrawalManual: typeof doc.firstWithdrawalManual === "boolean" ?
      doc.firstWithdrawalManual : DEFAULT_PAYOUT_POLICY.firstWithdrawalManual,
  };
}

export interface ApprovalContext {
  amountNaira: number;
  /** When this bank account was first used for a payout (ms). */
  recipientFirstSeenAt: number;
  /** Whether the provider has ever had a withdrawal paid. */
  hasPaidWithdrawal: boolean;
  /** Already requested today, excluding this one (naira). */
  requestedTodayNaira: number;
  nowMs: number;
  /**
   * The bank account or payout name is also used by another EazyBuka account: one person
   * running several (e.g. promoter) accounts, or a hijacked account paying out to someone else.
   */
  sharedWithAnotherAccount?: boolean;
}

/**
 * Decide whether a withdrawal may be sent without an admin. Fails safe: any
 * doubt sends it to an admin; the daily limit refuses it outright.
 * @param {PayoutPolicy} policy The policy in force.
 * @param {ApprovalContext} ctx Facts about this withdrawal.
 * @return {{allowed: boolean, auto: boolean, reason: string}} The decision.
 */
export function decidePayoutApproval(policy: PayoutPolicy, ctx: ApprovalContext):
  {allowed: boolean; auto: boolean; reason: string} {
  if (ctx.requestedTodayNaira + ctx.amountNaira > policy.dailyLimitNaira) {
    return {
      allowed: false,
      auto: false,
      reason: `Daily withdrawal limit is ₦${policy.dailyLimitNaira.toLocaleString("en-NG")}; ` +
        `₦${ctx.requestedTodayNaira.toLocaleString("en-NG")} already requested today`,
    };
  }
  if (!policy.autoEnabled) return {allowed: true, auto: false, reason: "Automatic payouts are paused"};
  if (ctx.amountNaira > policy.autoApproveLimitNaira) {
    return {allowed: true, auto: false, reason: `Over the ₦${policy.autoApproveLimitNaira.toLocaleString("en-NG")} automatic limit`};
  }
  if (ctx.sharedWithAnotherAccount) {
    return {allowed: true, auto: false, reason: "This bank account or payout name is also used by another EazyBuka account"};
  }
  if (policy.firstWithdrawalManual && !ctx.hasPaidWithdrawal) {
    return {allowed: true, auto: false, reason: "First withdrawal is checked by an admin"};
  }
  if (ctx.nowMs - ctx.recipientFirstSeenAt < policy.newAccountCooldownHours * 3600_000) {
    return {allowed: true, auto: false, reason: `Bank account added less than ${policy.newAccountCooldownHours} hours ago`};
  }
  return {allowed: true, auto: true, reason: "Within automatic payout limits"};
}

// ---------------------------------------------------------------------------
// Paystack Transfers API (swappable in tests)
// ---------------------------------------------------------------------------

export interface TransferState {
  /** Paystack's status: success, pending, otp, received, failed, reversed, abandoned, blocked, rejected ... */
  status: string;
  transferCode: string | null;
  feeKobo: number;
}

export interface PaystackTransferApi {
  createRecipient(input: {name: string; accountNumber: string; bankCode: string}): Promise<string>;
  initiateTransfer(input: {amountKobo: number; recipientCode: string; reference: string; reason: string}): Promise<TransferState>;
  verifyTransfer(reference: string): Promise<TransferState>;
}

/**
 * @param {unknown} data A Paystack transfer object.
 * @return {TransferState} Its state.
 */
function toTransferState(data: unknown): TransferState {
  const d = (data || {}) as {status?: string; transfer_code?: string; fee_charged?: number; fees?: number};
  return {
    status: String(d.status || "unknown"),
    transferCode: d.transfer_code || null,
    feeKobo: Math.max(0, Math.round(Number(d.fee_charged ?? d.fees ?? 0) || 0)),
  };
}

/** @return {Record<string, string>} Paystack auth headers. */
function paystackHeaders(): Record<string, string> {
  const secret = process.env.PAYSTACK_SECRET_KEY || "";
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not configured");
  return {"Authorization": `Bearer ${secret}`, "Content-Type": "application/json"};
}

/**
 * Which Paystack account (and mode: test or live) the configured key belongs
 * to, without storing the key. Recipient codes only work on the account that
 * created them.
 * @return {string} A short fingerprint of the secret key.
 */
export function paystackAccountTag(): string {
  return createHash("sha256").update(process.env.PAYSTACK_SECRET_KEY || "").digest("hex").slice(0, 16);
}

/**
 * The message Paystack put on a failed request, if any.
 * @param {unknown} err The axios error.
 * @return {string} The message.
 */
function paystackError(err: unknown): string {
  const e = err as {response?: {data?: {message?: string}}; message?: string};
  return String(e.response?.data?.message || e.message || err);
}

let transferApi: PaystackTransferApi = {
  async createRecipient({name, accountNumber, bankCode}) {
    const res = await axios.post("https://api.paystack.co/transferrecipient",
      {type: "nuban", name, account_number: accountNumber, bank_code: bankCode, currency: "NGN"},
      {headers: paystackHeaders(), timeout: 15000});
    const code = res.data?.data?.recipient_code;
    if (!code) throw new Error(res.data?.message || "Paystack did not return a recipient");
    return code;
  },
  async initiateTransfer({amountKobo, recipientCode, reference, reason}) {
    try {
      const res = await axios.post("https://api.paystack.co/transfer",
        {source: "balance", amount: amountKobo, recipient: recipientCode, reference, reason},
        {headers: paystackHeaders(), timeout: 20000});
      return toTransferState(res.data?.data);
    } catch (err) {
      // A retry of a reference Paystack already has: ask for its real state.
      if (/duplicate|already/i.test(paystackError(err))) return transferApi.verifyTransfer(reference);
      throw err;
    }
  },
  async verifyTransfer(reference) {
    const res = await axios.get(`https://api.paystack.co/transfer/verify/${encodeURIComponent(reference)}`,
      {headers: paystackHeaders(), timeout: 15000});
    return toTransferState(res.data?.data);
  },
};

/**
 * Replace the Paystack transfer client (tests only).
 * @param {PaystackTransferApi} api The replacement.
 */
export function setPaystackTransferApi(api: PaystackTransferApi): void {
  transferApi = api;
}

// ---------------------------------------------------------------------------
// Recipients
// ---------------------------------------------------------------------------

/**
 * Get (or create once) the Paystack transfer recipient for a provider's bank
 * account, and when that account was first seen (drives the cooldown).
 * @param {Firestore} db The Firestore instance.
 * @param {string} uid The provider.
 * @param {{accountName: string, accountNumber: string, bankCode: string, bankName: string}} bank The verified account.
 * @return {Promise<{recipientCode: string, firstSeenAt: number}>} The recipient.
 */
export async function ensureTransferRecipient(
  db: Firestore,
  uid: string,
  bank: {accountName: string; accountNumber: string; bankCode: string; bankName: string}
): Promise<{recipientCode: string; firstSeenAt: number}> {
  const ref = db.collection(PAYOUT_RECIPIENTS).doc(`${uid}_${bank.bankCode}_${bank.accountNumber}`);
  const existing = (await ref.get()).data();
  const paystackAccount = paystackAccountTag();
  if (existing?.recipientCode && existing.paystackAccount === paystackAccount) {
    return {recipientCode: existing.recipientCode, firstSeenAt: (existing.firstSeenAt as Timestamp).toMillis()};
  }
  // New account, or a code made on another Paystack account or mode: register
  // it here, keeping firstSeenAt so the new-account cooldown doesn't restart.
  const recipientCode = await transferApi.createRecipient({
    name: bank.accountName, accountNumber: bank.accountNumber, bankCode: bank.bankCode,
  });
  const firstSeenAt = (existing?.firstSeenAt as Timestamp | undefined)?.toMillis() ?? Date.now();
  await ref.set({
    uid,
    recipientCode,
    paystackAccount,
    bankName: bank.bankName,
    bankCode: bank.bankCode,
    accountNumberLast4: bank.accountNumber.slice(-4),
    accountName: bank.accountName,
    firstSeenAt: Timestamp.fromMillis(firstSeenAt),
  });
  return {recipientCode, firstSeenAt};
}

// ---------------------------------------------------------------------------
// Transfers
// ---------------------------------------------------------------------------

export type PayoutOutcome = "paid" | "failed" | "reversed";
export type PayoutNotifier = (uid: string, outcome: PayoutOutcome, amountNaira: number, withdrawalId: string) => Promise<void>;
let notifier: PayoutNotifier = async () => undefined;

/**
 * Tell providers when their money lands or comes back.
 * @param {PayoutNotifier} fn The notifier.
 */
export function setPayoutNotifier(fn: PayoutNotifier): void {
  notifier = fn;
}

const FAILED_STATUSES = ["failed", "reversed", "abandoned", "blocked", "rejected"];

/**
 * Update a withdrawal's top-level record and the provider's copy.
 * @param {FirebaseFirestore.Transaction} t The running transaction.
 * @param {Firestore} db The Firestore instance.
 * @param {string} uid The provider.
 * @param {string} id The withdrawal id.
 * @param {Record<string, unknown>} fields The fields to set.
 */
function updateWithdrawal(
  t: FirebaseFirestore.Transaction, db: Firestore, uid: string, id: string, fields: Record<string, unknown>
): void {
  const stamped = {...fields, updatedAt: FieldValue.serverTimestamp()};
  t.set(db.collection(WITHDRAWALS).doc(id), stamped, {merge: true});
  t.set(db.collection("wallets").doc(uid).collection("withdrawal").doc(id), stamped, {merge: true});
}

/**
 * Send an approved withdrawal to the provider's bank. Safe to call again: the
 * withdrawal id is the Paystack reference.
 * @param {Firestore} db The Firestore instance.
 * @param {string} withdrawalId The withdrawal.
 * @return {Promise<string>} The withdrawal's status afterwards.
 */
export async function startTransfer(db: Firestore, withdrawalId: string): Promise<string> {
  const ref = db.collection(WITHDRAWALS).doc(withdrawalId);
  // Claim it, so two callers can't both start it.
  const claimed = await db.runTransaction(async (t) => {
    const w = (await t.get(ref)).data();
    if (!w || !["approved", "transfer_error"].includes(w.status) || !w.recipientCode) return null;
    updateWithdrawal(t, db, w.userId, withdrawalId, {status: "processing", transferStartedAt: FieldValue.serverTimestamp()});
    return w;
  });
  if (!claimed) return (await ref.get()).data()?.status || "unknown";

  let state: TransferState;
  try {
    state = await transferApi.initiateTransfer({
      amountKobo: toKobo(claimed.amount),
      recipientCode: claimed.recipientCode,
      reference: withdrawalId,
      reason: `EazyBuka payout ${withdrawalId}`,
    });
  } catch (err) {
    // Didn't reach Paystack, or Paystack refused. Money stays in transit; an admin can retry.
    const message = paystackError(err);
    logger.error(`❌ Transfer ${withdrawalId} could not start:`, message);
    await db.runTransaction(async (t) => {
      updateWithdrawal(t, db, claimed.userId, withdrawalId, {status: "transfer_error", transferError: message});
    });
    return "transfer_error";
  }

  if (state.status === "otp") {
    logger.error(`❌ Transfer ${withdrawalId} needs an OTP: turn off transfer OTP in the Paystack dashboard`);
    await db.runTransaction(async (t) => {
      updateWithdrawal(t, db, claimed.userId, withdrawalId, {status: "awaiting_otp", transferCode: state.transferCode});
    });
    return "awaiting_otp";
  }
  await db.runTransaction(async (t) => {
    updateWithdrawal(t, db, claimed.userId, withdrawalId, {transferCode: state.transferCode, paystackTransferStatus: state.status});
  });
  if (state.status === "success" || FAILED_STATUSES.includes(state.status)) {
    return settleTransfer(db, withdrawalId);
  }
  return "processing";
}

/**
 * Apply Paystack's confirmed result for a withdrawal's transfer. Called by the
 * transfer.* webhook and the reconciler; never trusts the caller's word.
 * @param {Firestore} db The Firestore instance.
 * @param {string} withdrawalId The withdrawal (= Paystack transfer reference).
 * @return {Promise<string>} The withdrawal's status afterwards.
 */
export async function settleTransfer(db: Firestore, withdrawalId: string): Promise<string> {
  const ref = db.collection(WITHDRAWALS).doc(withdrawalId);
  const before = (await ref.get()).data();
  if (!before) return "unknown";
  if (!["processing", "awaiting_otp", "transfer_error", "completed"].includes(before.status)) return before.status;

  const state = await transferApi.verifyTransfer(withdrawalId);
  const succeeded = state.status === "success";
  const failed = FAILED_STATUSES.includes(state.status);
  if (!succeeded && !failed) return before.status;

  let outcome: PayoutOutcome | null = null;
  await db.runTransaction(async (t) => {
    outcome = null;
    const w = (await t.get(ref)).data();
    if (!w) return;
    const uid = w.userId;
    const amount = Number(w.amount) || 0;
    const amountKobo = toKobo(amount);
    // Withdrawals requested before the ledger never reached payouts in transit.
    const transit = w.ledgerJournalId ?
      PLATFORM_ACCOUNTS.payoutsInTransit.accountId :
      PLATFORM_ACCOUNTS.openingBalanceEquity.accountId;
    const history = db.collection("wallets").doc(uid).collection("transactions").doc(w.historyRowId || withdrawalId);

    if (succeeded && w.status !== "completed") {
      const builder = new EntryBuilder()
        .debit(transit, amountKobo)
        .credit(PLATFORM_ACCOUNTS.paystackClearing.accountId, amountKobo);
      if (state.feeKobo > 0) {
        builder.debit(PLATFORM_ACCOUNTS.paystackFees.accountId, state.feeKobo)
          .credit(PLATFORM_ACCOUNTS.paystackClearing.accountId, state.feeKobo);
      }
      await moveMoney(db, t, {
        journalId: `withdrawal:${withdrawalId}:paid`,
        type: "withdrawal_paid",
        description: `Withdrawal ${withdrawalId} paid to the provider's bank`,
        entries: builder.entries,
        actor: {type: "system", id: "paystack:transfer"},
        refs: {withdrawalId, ...(state.transferCode ? {transferCode: state.transferCode} : {})},
        wallets: [{uid, counters: {pendingBalance: -amount, totalWithdrawn: amount}}],
      });
      updateWithdrawal(t, db, uid, withdrawalId, {
        status: "completed", paystackTransferStatus: state.status, transferFeeKobo: state.feeKobo,
        completedAt: FieldValue.serverTimestamp(),
      });
      t.set(history, {status: "completed", updatedAt: FieldValue.serverTimestamp()}, {merge: true});
      outcome = "paid";
    } else if (failed && w.status === "completed") {
      // Paid, then reversed by the bank: the money came back to our balance.
      await moveMoney(db, t, {
        journalId: `withdrawal:${withdrawalId}:reversed`,
        type: "withdrawal_reversed",
        description: `Transfer for withdrawal ${withdrawalId} was reversed`,
        entries: new EntryBuilder()
          .debit(PLATFORM_ACCOUNTS.paystackClearing.accountId, amountKobo)
          .credit(userWalletAccount(uid), amountKobo)
          .entries,
        actor: {type: "system", id: "paystack:transfer"},
        refs: {withdrawalId},
        wallets: [{
          uid,
          balanceDelta: amount,
          counters: {totalWithdrawn: -amount},
          record: {type: "withdrawal_reversed", title: "Withdrawal returned", description: "Your bank returned this transfer", reference: withdrawalId},
        }],
      });
      updateWithdrawal(t, db, uid, withdrawalId, {status: "reversed", paystackTransferStatus: state.status});
      outcome = "reversed";
    } else if (failed && w.status !== "completed" && w.status !== "failed" && w.status !== "reversed") {
      await moveMoney(db, t, {
        journalId: `withdrawal:${withdrawalId}:failed`,
        type: "withdrawal_failed",
        description: `Transfer for withdrawal ${withdrawalId} failed; funds returned`,
        entries: new EntryBuilder().debit(transit, amountKobo).credit(userWalletAccount(uid), amountKobo).entries,
        actor: {type: "system", id: "paystack:transfer"},
        refs: {withdrawalId},
        wallets: [{uid, balanceDelta: amount, counters: {pendingBalance: -amount}}],
      });
      updateWithdrawal(t, db, uid, withdrawalId, {status: "failed", paystackTransferStatus: state.status});
      t.set(history, {status: "cancelled", updatedAt: FieldValue.serverTimestamp()}, {merge: true});
      outcome = "failed";
    }
  });

  const done = outcome as PayoutOutcome | null;
  if (done) {
    logger.log(`🏦 Withdrawal ${withdrawalId}: ${done}`);
    await notifier(before.userId, done, Number(before.amount) || 0, withdrawalId)
      .catch((e) => logger.warn("Payout notification error:", e));
  }
  return (await ref.get()).data()?.status || "unknown";
}

/**
 * Re-check transfers Paystack hasn't reported back on (missed webhooks).
 * @param {Firestore} db The Firestore instance.
 * @return {Promise<number>} How many changed state.
 */
export async function reconcileTransfers(db: Firestore): Promise<number> {
  const open = await db.collection(WITHDRAWALS).where("status", "in", ["processing", "awaiting_otp"]).limit(200).get();
  let changed = 0;
  for (const doc of open.docs) {
    const startedAt = (doc.data().transferStartedAt as Timestamp | undefined)?.toMillis() || 0;
    if (Date.now() - startedAt < 10 * 60 * 1000) continue;
    try {
      if ((await settleTransfer(db, doc.id)) !== doc.data().status) changed++;
    } catch (err) {
      logger.warn(`⚠️ Could not re-check transfer ${doc.id}:`, err);
    }
  }
  return changed;
}

export const reconcilePayouts = onSchedule(
  {schedule: "every 30 minutes", timeZone: "Africa/Lagos", region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], maxInstances: 1},
  async () => {
    const changed = await reconcileTransfers(getFirestore());
    if (changed) logger.warn(`⚠️ Payout reconciler settled ${changed} transfer(s) the webhook missed`);
  }
);
