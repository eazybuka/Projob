// =============================================================================
// TREASURY — what the admin Treasury pages read. Every figure comes from the
// ledger; Paystack's live balance is fetched beside it for comparison.
//
// Paystack settles our balance to the bank on its own schedule, and those
// settlements are not posted to the ledger yet. So the ledger's Paystack
// clearing balance minus Paystack's live balance = money settled to the bank
// (or unexplained). The daily reconciliation matches charges and transfers
// one by one, which is where real gaps show up.
// =============================================================================

import axios from "axios";
import {Firestore, Timestamp} from "firebase-admin/firestore";
import {
  LEDGER_COLLECTIONS,
  PLATFORM_ACCOUNTS,
  computeTrialBalance,
  describeAccount,
  providerPendingAccount,
  promoterPendingAccount,
  userWalletAccount,
} from "./ledger/index.js";
import {WITHDRAWALS} from "./payouts.js";

export const LEDGER_EXCEPTIONS = "ledger_exceptions";

// ---------------------------------------------------------------------------
// Paystack reads (replaceable in tests)
// ---------------------------------------------------------------------------

export interface PaystackCharge {
  reference: string;
  amountKobo: number;
  paidAt: string | null;
}

export interface PaystackTransferRecord {
  reference: string;
  amountKobo: number;
  status: string;
  createdAt: string | null;
}

export interface PaystackLedgerApi {
  /** Our NGN balance at Paystack, in kobo. */
  balanceKobo(): Promise<number>;
  /** Successful charges paid between `from` and `to`. */
  listSuccessfulCharges(from: Date, to: Date): Promise<PaystackCharge[]>;
  /** Transfers created between `from` and `to`, any status. */
  listTransfers(from: Date, to: Date): Promise<PaystackTransferRecord[]>;
}

/** @return {Record<string, string>} Paystack auth headers. */
function paystackHeaders(): Record<string, string> {
  const secret = process.env.PAYSTACK_SECRET_KEY || "";
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not configured");
  return {Authorization: `Bearer ${secret}`};
}

/**
 * Read every page of a Paystack list endpoint.
 * @param {string} path e.g. "/transaction".
 * @param {Record<string, string>} params Query parameters besides paging.
 * @return {Promise<any[]>} All rows.
 */
async function listAllPages(path: string, params: Record<string, string>): Promise<any[]> {
  const rows: any[] = [];
  for (let page = 1; page <= 50; page++) {
    const res = await axios.get(`https://api.paystack.co${path}`, {
      headers: paystackHeaders(),
      params: {...params, perPage: "100", page: String(page)},
      timeout: 20000,
    });
    const data = Array.isArray(res.data?.data) ? res.data.data : [];
    rows.push(...data);
    const pageCount = Number(res.data?.meta?.pageCount) || 1;
    if (data.length === 0 || page >= pageCount) break;
  }
  return rows;
}

let paystackLedgerApi: PaystackLedgerApi = {
  async balanceKobo() {
    const res = await axios.get("https://api.paystack.co/balance", {headers: paystackHeaders(), timeout: 15000});
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    const ngn = rows.find((r: any) => String(r?.currency || "NGN") === "NGN");
    return Number(ngn?.balance) || 0;
  },
  async listSuccessfulCharges(from, to) {
    const rows = await listAllPages("/transaction", {status: "success", from: from.toISOString(), to: to.toISOString()});
    return rows.map((r) => ({
      reference: String(r?.reference || ""),
      amountKobo: Number(r?.amount) || 0,
      paidAt: r?.paid_at || r?.paidAt || null,
    })).filter((c) => c.reference);
  },
  async listTransfers(from, to) {
    const rows = await listAllPages("/transfer", {from: from.toISOString(), to: to.toISOString()});
    return rows.map((r) => ({
      reference: String(r?.reference || ""),
      amountKobo: Number(r?.amount) || 0,
      status: String(r?.status || "unknown"),
      createdAt: r?.createdAt || r?.created_at || null,
    })).filter((tr) => {
      // Not every Paystack list honours from/to: filter again here.
      const at = tr.createdAt ? Date.parse(tr.createdAt) : NaN;
      return tr.reference && (Number.isNaN(at) || (at >= from.getTime() && at <= to.getTime()));
    });
  },
};

/**
 * Replace the Paystack read client (tests only).
 * @param {PaystackLedgerApi} api The replacement.
 */
export function setPaystackLedgerApi(api: PaystackLedgerApi): void {
  paystackLedgerApi = api;
}

/** @return {PaystackLedgerApi} The Paystack read client in use. */
export function getPaystackLedgerApi(): PaystackLedgerApi {
  return paystackLedgerApi;
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

export interface TreasurySummary {
  generatedAt: string;
  trialBalance: {debitNormalKobo: number; creditNormalKobo: number; balanced: boolean};
  /** Each platform account's balance in kobo, keyed by its code (escrow, vatPayable, ...). */
  platform: Record<string, number>;
  /** Everything customers and providers can spend. */
  userWalletsKobo: number;
  /** Provider earnings still inside the 48-hour hold. */
  providerPendingKobo: number;
  promoterPendingKobo: number;
  paystack: {
    ledgerClearingKobo: number;
    /** Null when Paystack could not be reached. */
    liveBalanceKobo: number | null;
    /** ledger − live: settled to the bank, or unexplained. */
    differenceKobo: number | null;
    error: string | null;
  };
  openExceptions: number;
  withdrawalsAwaitingAdmin: {count: number; amountNaira: number};
}

/**
 * Everything the Treasury overview shows, read from the ledger.
 * @param {Firestore} db The Firestore instance.
 * @return {Promise<TreasurySummary>} The summary.
 */
export async function getTreasurySummary(db: Firestore): Promise<TreasurySummary> {
  const [trial, exceptions, waiting] = await Promise.all([
    computeTrialBalance(db),
    db.collection(LEDGER_EXCEPTIONS).where("status", "==", "open").count().get(),
    db.collection(WITHDRAWALS).where("status", "in", ["pending", "transfer_error", "awaiting_otp"]).get(),
  ]);

  const byId = new Map(trial.accounts.map((a) => [a.accountId, a.balanceKobo]));
  const platform: Record<string, number> = {};
  for (const [code, account] of Object.entries(PLATFORM_ACCOUNTS)) {
    platform[code] = byId.get(account.accountId) || 0;
  }
  let userWalletsKobo = 0;
  let providerPendingKobo = 0;
  let promoterPendingKobo = 0;
  for (const a of trial.accounts) {
    const kind = describeAccount(a.accountId).kind;
    if (kind === "user_wallet") userWalletsKobo += a.balanceKobo;
    else if (kind === "provider_pending") providerPendingKobo += a.balanceKobo;
    else if (kind === "promoter_pending") promoterPendingKobo += a.balanceKobo;
  }

  const ledgerClearingKobo = platform.paystackClearing;
  let liveBalanceKobo: number | null = null;
  let error: string | null = null;
  try {
    liveBalanceKobo = await paystackLedgerApi.balanceKobo();
  } catch (err) {
    error = String((err as {response?: {data?: {message?: string}}; message?: string})?.response?.data?.message ||
      (err as Error)?.message || err);
  }

  return {
    generatedAt: new Date().toISOString(),
    trialBalance: {debitNormalKobo: trial.debitNormalKobo, creditNormalKobo: trial.creditNormalKobo, balanced: trial.balanced},
    platform,
    userWalletsKobo,
    providerPendingKobo,
    promoterPendingKobo,
    paystack: {
      ledgerClearingKobo,
      liveBalanceKobo,
      differenceKobo: liveBalanceKobo === null ? null : ledgerClearingKobo - liveBalanceKobo,
      error,
    },
    openExceptions: exceptions.data().count,
    withdrawalsAwaitingAdmin: {
      count: waiting.size,
      amountNaira: waiting.docs.reduce((sum, d) => sum + (Number(d.data().amount) || 0), 0),
    },
  };
}

// ---------------------------------------------------------------------------
// Ledger viewer
// ---------------------------------------------------------------------------

export interface LedgerEntryRow {
  id: string;
  journalId: string;
  type: string;
  description: string;
  accountId: string;
  direction: string;
  amountKobo: number;
  deltaKobo: number;
  balanceAfterKobo: number | null;
  refs: Record<string, string>;
  createdAt: string | null;
}

export interface AccountLedgerPage {
  /** Current balance of each account shown, in kobo. */
  balances: Record<string, number>;
  entries: LedgerEntryRow[];
  /** Pass back as `startAfter` for the next page; null on the last page. */
  nextCursor: string | null;
}

/**
 * One account's entries (or every account a user owns), newest first.
 * @param {Firestore} db The Firestore instance.
 * @param {object} query Exactly one of accountId / ownerId, plus limit and startAfter (a previous page's nextCursor).
 * @return {Promise<AccountLedgerPage>} The page.
 */
export async function getAccountLedger(
  db: Firestore,
  query: {accountId?: string; ownerId?: string; limit?: number; startAfter?: string}
): Promise<AccountLedgerPage> {
  const {accountId, ownerId} = query;
  if (!accountId === !ownerId) throw new Error("Give exactly one of accountId or ownerId");
  if (accountId) describeAccount(accountId);
  const limit = Math.min(Math.max(Math.floor(Number(query.limit) || 50), 1), 200);

  let q = db.collection(LEDGER_COLLECTIONS.entries)
    .where(accountId ? "accountId" : "ownerId", "==", accountId || ownerId)
    .orderBy("createdAt", "desc")
    .orderBy("__name__", "desc")
    .limit(limit + 1);
  if (query.startAfter) {
    const cursor = await db.collection(LEDGER_COLLECTIONS.entries).doc(query.startAfter).get();
    if (cursor.exists) q = q.startAfter(cursor);
  }
  const snap = await q.get();
  const docs = snap.docs.slice(0, limit);

  const accountIds = accountId ? [accountId] :
    [userWalletAccount(ownerId as string), providerPendingAccount(ownerId as string), promoterPendingAccount(ownerId as string)];
  const accountSnaps = await db.getAll(...accountIds.map((id) => db.collection(LEDGER_COLLECTIONS.accounts).doc(id)));
  const balances: Record<string, number> = {};
  accountSnaps.forEach((s, i) => {
    balances[accountIds[i]] = Number(s.data()?.balanceKobo) || 0;
  });

  return {
    balances,
    entries: docs.map((d) => {
      const e = d.data();
      return {
        id: d.id,
        journalId: String(e.journalId || ""),
        type: String(e.type || ""),
        description: String(e.description || ""),
        accountId: String(e.accountId || ""),
        direction: String(e.direction || ""),
        amountKobo: Number(e.amountKobo) || 0,
        deltaKobo: Number(e.deltaKobo) || 0,
        balanceAfterKobo: typeof e.balanceAfterKobo === "number" ? e.balanceAfterKobo : null,
        refs: e.refs || {},
        createdAt: (e.createdAt as Timestamp | undefined)?.toDate().toISOString() || null,
      };
    }),
    nextCursor: snap.docs.length > limit ? docs[docs.length - 1].id : null,
  };
}
