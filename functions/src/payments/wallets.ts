// =============================================================================
// WALLET MOVEMENTS — every change to a wallet balance goes through moveMoney.
//
// The apps still read `wallets/{uid}` (balance, heldEarnings, history rows).
// moveMoney posts the ledger journal and updates those documents in the same
// transaction, so the two can never drift apart again.
//
// Opening balances: money that sat in a wallet before the ledger existed is
// not in the ledger. The first time moveMoney touches a wallet it adds the
// difference (legacy balance − ledger balance) to the journal against
// `platform:opening_balance_equity`, then marks the wallet `ledgerOpened`.
// From then on the ledger wallet and the displayed balance are identical.
// =============================================================================

import {FieldValue, Firestore, Transaction} from "firebase-admin/firestore";
import {
  Direction,
  JournalEntry,
  JournalInput,
  LEDGER_COLLECTIONS,
  LedgerError,
  PLATFORM_ACCOUNTS,
  postJournal,
  userWalletAccount,
} from "./ledger/index.js";

export const WALLETS = "wallets";

/**
 * Naira (possibly fractional from older pricing maths) to whole kobo.
 * @param {number} naira The amount in naira.
 * @return {number} The amount in kobo, rounded to the nearest kobo.
 */
export function toKobo(naira: unknown): number {
  return Math.round((Number(naira) || 0) * 100);
}

/** Builds balanced journal entries; a negative amount flips the side, zero is dropped. */
export class EntryBuilder {
  readonly entries: JournalEntry[] = [];

  /**
   * @param {string} accountId The account.
   * @param {number} kobo Amount in kobo (negative = credit instead).
   * @return {EntryBuilder} This builder.
   */
  debit(accountId: string, kobo: number): this {
    return this.add(accountId, "debit", kobo);
  }

  /**
   * @param {string} accountId The account.
   * @param {number} kobo Amount in kobo (negative = debit instead).
   * @return {EntryBuilder} This builder.
   */
  credit(accountId: string, kobo: number): this {
    return this.add(accountId, "credit", kobo);
  }

  /**
   * @param {string} accountId The account.
   * @param {Direction} direction Debit or credit.
   * @param {number} kobo Signed amount in kobo.
   * @return {EntryBuilder} This builder.
   */
  private add(accountId: string, direction: Direction, kobo: number): this {
    const amount = Math.round(kobo);
    if (amount === 0) return this;
    const flipped: Direction = direction === "debit" ? "credit" : "debit";
    this.entries.push({accountId, direction: amount > 0 ? direction : flipped, amountKobo: Math.abs(amount)});
    return this;
  }
}

/** One user's side of a movement, as the apps see it. */
/**
 * Id of the wallet history row moveMoney writes for a user's leg of a journal.
 * @param {string} journalId The journal.
 * @param {string} uid The wallet owner.
 * @param {number} n Index among that user's legs with a record (0 for the first).
 * @return {string} The row id under wallets/{uid}/transactions.
 */
export function historyRowId(journalId: string, uid: string, n = 0): string {
  return `${journalId}__${uid}${n ? `__${n}` : ""}`;
}

export interface WalletLeg {
  uid: string;
  /** Change to the spendable `balance`, in naira (+ credit, − debit). Mirrors the ledger wallet. */
  balanceDelta?: number;
  /** Other displayed counters to move, e.g. {heldEarnings: 500, totalEarnings: 500}. */
  counters?: Record<string, number>;
  /** History row shown on the wallet screen. */
  record?: {
    type: string;
    title: string;
    description?: string;
    orderId?: string;
    reference?: string;
    /** Defaults to |balanceDelta|. */
    amount?: number;
    /** Defaults to the sign of balanceDelta. */
    direction?: Direction;
    [field: string]: unknown;
  };
}

export interface MoneyMovement extends JournalInput {
  wallets?: WalletLeg[];
}

export interface MovementResult {
  journalId: string;
  alreadyPosted: boolean;
  /** Displayed balance (naira) before and after, per wallet touched. */
  balances: Record<string, {before: number; after: number}>;
}

/**
 * Move money: post the journal and update the wallets the apps display, in
 * the caller's transaction. Same rule as postJournal: call it after your own
 * reads and before your own writes, at most once per transaction.
 * @param {Firestore} db The Firestore instance.
 * @param {Transaction} t The running transaction.
 * @param {MoneyMovement} movement The journal plus each wallet's displayed change.
 * @return {Promise<MovementResult>} Whether it was already posted, and the new balances.
 */
export async function moveMoney(db: Firestore, t: Transaction, movement: MoneyMovement): Promise<MovementResult> {
  const {wallets: legs = [], ...journal} = movement;
  const journalRef = db.collection(LEDGER_COLLECTIONS.journals).doc(journal.journalId);
  const uids = [...new Set(legs.map((l) => l.uid))];
  const walletRefs = uids.map((uid) => db.collection(WALLETS).doc(uid));
  const ledgerRefs = uids.map((uid) => db.collection(LEDGER_COLLECTIONS.accounts).doc(userWalletAccount(uid)));

  // ---- reads ----
  const [journalSnap, ...snaps] = await Promise.all([
    t.get(journalRef),
    ...walletRefs.map((r) => t.get(r)),
    ...ledgerRefs.map((r) => t.get(r)),
  ]);
  if (journalSnap.exists) return {journalId: journal.journalId, alreadyPosted: true, balances: {}};
  const walletSnaps = snaps.slice(0, uids.length);
  const ledgerSnaps = snaps.slice(uids.length);

  const builder = new EntryBuilder();
  builder.entries.push(...journal.entries);
  const balances: MovementResult["balances"] = {};
  let openingKoboTotal = 0;

  uids.forEach((uid, i) => {
    const wallet = walletSnaps[i].data() || {};
    if (!wallet.ledgerOpened) {
      const openingKobo = toKobo(wallet.balance) - (Number(ledgerSnaps[i].data()?.balanceKobo) || 0);
      builder
        .debit(PLATFORM_ACCOUNTS.openingBalanceEquity.accountId, openingKobo)
        .credit(userWalletAccount(uid), openingKobo);
      openingKoboTotal += openingKobo;
    }
    const before = Number(wallet.balance) || 0;
    const delta = legs.filter((l) => l.uid === uid).reduce((sum, l) => sum + (Number(l.balanceDelta) || 0), 0);
    const after = Math.round((before + delta) * 100) / 100;
    if (after < 0) {
      throw new LedgerError(
        "insufficient_funds",
        `Insufficient wallet balance. Available: ₦${before.toLocaleString("en-NG")}, needed: ₦${(-delta).toLocaleString("en-NG")}`
      );
    }
    balances[uid] = {before, after};
  });

  await postJournal(db, t, {
    ...journal,
    entries: builder.entries,
    refs: {...(journal.refs || {}), ...(openingKoboTotal !== 0 ? {openingKobo: String(openingKoboTotal)} : {})},
  });

  // ---- writes (the documents the apps display) ----
  const now = FieldValue.serverTimestamp();
  uids.forEach((uid, i) => {
    const snap = walletSnaps[i];
    const current = snap.data() || {};
    const update: Record<string, unknown> = {balance: balances[uid].after, ledgerOpened: true, updatedAt: now};
    for (const leg of legs.filter((l) => l.uid === uid)) {
      for (const [field, change] of Object.entries(leg.counters || {})) {
        const base = field in update ? Number(update[field]) : Number(current[field]) || 0;
        update[field] = Math.round((base + change) * 100) / 100;
      }
    }
    if (!snap.exists) {
      t.set(walletRefs[i], {
        userId: uid,
        pendingBalance: 0,
        heldEarnings: 0,
        totalEarnings: 0,
        totalSpending: 0,
        totalRefunded: 0,
        totalWithdrawn: 0,
        currency: "NGN",
        createdAt: now,
        ...update,
      });
    } else {
      t.update(walletRefs[i], update);
    }

    legs.filter((l) => l.uid === uid && l.record).forEach((leg, n) => {
      const {amount, direction, ...rest} = leg.record!;
      const delta = Number(leg.balanceDelta) || 0;
      const id = historyRowId(journal.journalId, uid, n);
      t.set(walletRefs[i].collection("transactions").doc(id), {
        currency: "NGN",
        status: "completed", // a record may override, e.g. "pending" for a withdrawal request
        ...rest,
        id,
        userId: uid,
        amount: amount ?? Math.abs(delta),
        direction: direction || (delta < 0 ? "debit" : "credit"),
        balanceBefore: balances[uid].before,
        balanceAfter: balances[uid].after,
        ledgerJournalId: journal.journalId,
        createdAt: now,
      });
    });
  });

  return {journalId: journal.journalId, alreadyPosted: false, balances};
}

/**
 * Where an order's held money sits on the ledger. Orders paid since the ledger
 * existed (card since the webhook, wallet since Phase 3) carry the journal id
 * of their payment and settle out of escrow. Older orders were never put into
 * ledger escrow, so they settle against the opening balance instead.
 * @param {Object} order The order (or product/ticket order) document data.
 * @return {string} The account to draw the order's money from.
 */
export function escrowAccountFor(order: {ledgerJournalId?: unknown} | null | undefined): string {
  return order?.ledgerJournalId ?
    PLATFORM_ACCOUNTS.escrow.accountId :
    PLATFORM_ACCOUNTS.openingBalanceEquity.accountId;
}

/**
 * VAT still owed when part of a payment is refunded: the VAT the customer paid
 * stays owed on the share of the payment that was not refunded, and comes out
 * of what the platform keeps.
 * @param {number} vatKobo VAT the customer paid on the whole order.
 * @param {number} totalKobo The whole order.
 * @param {number} refundKobo The part refunded to the customer.
 * @param {number} platformShareKobo What the platform keeps (VAT included).
 * @return {number} VAT payable, in kobo.
 */
export function vatOnRetainedKobo(vatKobo: number, totalKobo: number, refundKobo: number, platformShareKobo: number): number {
  if (totalKobo <= 0 || vatKobo <= 0) return 0;
  const owed = Math.round((vatKobo * (totalKobo - refundKobo)) / totalKobo);
  return Math.max(0, Math.min(owed, platformShareKobo));
}

/**
 * Record a confirmed card refund on the charge's payment record, so the customer's "Total Spending"
 * can leave it out (BUG-061). Refunds credited to a wallet are counted in the wallet's
 * `totalRefunded` counter instead, so each refund is counted once.
 * @param {Firestore} db Firestore.
 * @param {Transaction} t The settling transaction (all its reads done).
 * @param {unknown} reference The Paystack reference of the original charge.
 * @param {number} amountKobo The amount refunded to the card.
 */
export function recordCardRefund(db: Firestore, t: Transaction, reference: unknown, amountKobo: number): void {
  const ref = String(reference || "");
  if (!ref || !(amountKobo > 0)) return;
  t.set(db.collection("payments").doc(ref), {refundedAmountKobo: FieldValue.increment(amountKobo)}, {merge: true});
}
