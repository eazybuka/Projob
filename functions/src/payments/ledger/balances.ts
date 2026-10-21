// Reading balances back out of the ledger, and the checks that prove the
// books still balance. These are plain reads (not transactional): use them
// for dashboards, reconciliation and audits, never to decide whether money
// may move — postJournal does that inside its transaction.

import {Firestore} from "firebase-admin/firestore";
import {Direction, describeAccount} from "./chart.js";
import {LEDGER_COLLECTIONS} from "./journal.js";

/**
 * Current balance of one account, in kobo, in its normal direction.
 * @param {Firestore} db The Firestore instance.
 * @param {string} accountId The account.
 * @return {Promise<number>} The balance (0 for an account never posted to).
 */
export async function getAccountBalanceKobo(db: Firestore, accountId: string): Promise<number> {
  const info = describeAccount(accountId);
  const accountRef = db.collection(LEDGER_COLLECTIONS.accounts).doc(accountId);
  if (!info.sharded) {
    const snap = await accountRef.get();
    return Number(snap.data()?.balanceKobo) || 0;
  }
  const shards = await accountRef.collection(LEDGER_COLLECTIONS.shards).get();
  return shards.docs.reduce((sum, d) => sum + (Number(d.data().balanceKobo) || 0), 0);
}

/**
 * Rebuild an account's balance from its entry history. If this ever differs
 * from getAccountBalanceKobo, something wrote a balance outside postJournal.
 * @param {Firestore} db The Firestore instance.
 * @param {string} accountId The account.
 * @return {Promise<number>} The balance implied by the entries, in kobo.
 */
export async function recomputeAccountBalanceKobo(db: Firestore, accountId: string): Promise<number> {
  describeAccount(accountId);
  const entries = await db.collection(LEDGER_COLLECTIONS.entries).where("accountId", "==", accountId).get();
  return entries.docs.reduce((sum, d) => sum + (Number(d.data().deltaKobo) || 0), 0);
}

export interface TrialBalance {
  /** Sum of all debit-normal balances (assets, expenses). */
  debitNormalKobo: number;
  /** Sum of all credit-normal balances (liabilities, revenue, equity). */
  creditNormalKobo: number;
  /** True when the two sides match: every journal kept debits = credits. */
  balanced: boolean;
  accounts: {accountId: string; normalSide: Direction; balanceKobo: number}[];
}

/**
 * Sum every account. In a healthy ledger the debit-normal side equals the
 * credit-normal side exactly; any gap means money appeared or vanished.
 * @param {Firestore} db The Firestore instance.
 * @return {Promise<TrialBalance>} Both totals, whether they match, and each account.
 */
export async function computeTrialBalance(db: Firestore): Promise<TrialBalance> {
  const balances = new Map<string, number>();

  const accountDocs = await db.collection(LEDGER_COLLECTIONS.accounts).get();
  for (const doc of accountDocs.docs) {
    if (describeAccount(doc.id).sharded) continue;
    balances.set(doc.id, Number(doc.data().balanceKobo) || 0);
  }

  // Platform balances live only in shard documents (the parent may not exist).
  const shardDocs = await db.collectionGroup(LEDGER_COLLECTIONS.shards).get();
  for (const doc of shardDocs.docs) {
    const accountRef = doc.ref.parent.parent;
    if (!accountRef || accountRef.parent.id !== LEDGER_COLLECTIONS.accounts) continue;
    balances.set(accountRef.id, (balances.get(accountRef.id) || 0) + (Number(doc.data().balanceKobo) || 0));
  }

  let debitNormalKobo = 0;
  let creditNormalKobo = 0;
  const accounts = [...balances.entries()].map(([accountId, balanceKobo]) => {
    const {normalSide} = describeAccount(accountId);
    if (normalSide === "debit") debitNormalKobo += balanceKobo;
    else creditNormalKobo += balanceKobo;
    return {accountId, normalSide, balanceKobo};
  });
  accounts.sort((a, b) => a.accountId.localeCompare(b.accountId));

  return {debitNormalKobo, creditNormalKobo, balanced: debitNormalKobo === creditNormalKobo, accounts};
}
