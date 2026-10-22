// =============================================================================
// JOURNAL POSTING — the only code allowed to move money in the ledger.
//
// A journal is one business event (a charge, a settlement, a withdrawal) as a
// set of debit and credit entries that must add up to the same total. Journals
// are never edited: a mistake is undone by posting its reversal.
//
// Idempotency: the journal id is derived from the event itself (for example
// `paystack:charge:<reference>` or `order:<id>:settle`), so the same event can
// never post twice — a retried webhook or a double-clicked button finds the
// journal already there and does nothing.
// =============================================================================

import {createHash} from "crypto";
import {FieldValue, Firestore, Transaction} from "firebase-admin/firestore";
import {Direction, PLATFORM_ACCOUNT_SHARDS, describeAccount} from "./chart.js";
import {assertPositiveKobo} from "./money.js";
import {raiseAlert} from "../alerts.js";

export const LEDGER_COLLECTIONS = {
  accounts: "ledger_accounts",
  journals: "ledger_journals",
  entries: "ledger_entries",
  shards: "shards",
} as const;

export interface JournalEntry {
  accountId: string;
  direction: Direction;
  amountKobo: number;
}

export interface JournalActor {
  type: "system" | "user" | "admin";
  id: string;
}

export interface JournalInput {
  /** Deterministic id for the business event; doubles as the idempotency key. */
  journalId: string;
  /** Machine-readable event type, e.g. "card_payment", "order_settlement". */
  type: string;
  /** One line a human reads in the admin ledger viewer. */
  description: string;
  entries: JournalEntry[];
  actor: JournalActor;
  /** Ids of the things this journal is about (orderId, paystackReference, ...). */
  refs?: Record<string, string>;
  /** Why it happened, required for admin adjustments. */
  reason?: string;
  /** Set only by reverseJournal. */
  reversalOf?: string;
}

export interface PostedJournal {
  journalId: string;
  /** True when this exact journal was already in the ledger (a safe replay). */
  alreadyPosted: boolean;
}

export type LedgerErrorCode =
  | "invalid_journal"
  | "unbalanced"
  | "insufficient_funds"
  | "journal_conflict"
  | "not_found";

/** A ledger rule was broken. Nothing is written when this is thrown. */
export class LedgerError extends Error {
  /**
   * @param {LedgerErrorCode} code Machine-readable reason.
   * @param {string} message Human-readable detail.
   */
  constructor(public readonly code: LedgerErrorCode, message: string) {
    super(message);
    this.name = "LedgerError";
  }
}

const JOURNAL_ID_PATTERN = /^[A-Za-z0-9:_.-]{3,250}$/;

/**
 * Check a journal against every ledger rule without touching Firestore.
 * @param {JournalInput} input The journal to check.
 * @return {{totalKobo: number}} The journal's total (sum of debits = sum of credits).
 */
export function validateJournal(input: JournalInput): {totalKobo: number} {
  const fail = (message: string): never => {
    throw new LedgerError("invalid_journal", message);
  };

  if (!JOURNAL_ID_PATTERN.test(input.journalId) || /^__.*__$/.test(input.journalId)) {
    fail(`Invalid journal id '${input.journalId}'`);
  }
  if (!input.type || typeof input.type !== "string") fail("Journal type is required");
  if (typeof input.description !== "string") fail("Journal description is required");
  if (!input.actor || !["system", "user", "admin"].includes(input.actor.type) || !input.actor.id) {
    fail("Journal actor {type, id} is required");
  }
  if (input.actor.type === "admin" && !input.reason?.trim()) {
    fail("Admin journals must say why (reason)");
  }
  if (!Array.isArray(input.entries) || input.entries.length < 2) {
    fail("A journal needs at least two entries");
  }

  let debits = 0;
  let credits = 0;
  input.entries.forEach((entry, i) => {
    try {
      describeAccount(entry.accountId);
      assertPositiveKobo(entry.amountKobo, `entry ${i} amount`);
    } catch (err) {
      fail((err as Error).message);
    }
    if (entry.direction === "debit") debits += entry.amountKobo;
    else if (entry.direction === "credit") credits += entry.amountKobo;
    else fail(`Entry ${i} direction must be "debit" or "credit"`);
  });

  if (debits !== credits) {
    throw new LedgerError("unbalanced", `Journal ${input.journalId} is unbalanced: debits ${debits} ≠ credits ${credits} kobo`);
  }
  return {totalKobo: debits};
}

/**
 * Change to an account's balance (in its normal direction) caused by one entry.
 * @param {JournalEntry} entry The entry.
 * @return {number} Signed kobo: positive grows the account, negative shrinks it.
 */
function signedDelta(entry: JournalEntry): number {
  const {normalSide} = describeAccount(entry.accountId);
  return entry.direction === normalSide ? entry.amountKobo : -entry.amountKobo;
}

/**
 * Pick the shard a journal writes a platform account to. Deterministic, so a
 * retried transaction touches the same shard.
 * @param {string} journalId The journal id.
 * @param {string} accountId The platform account id.
 * @return {number} A shard index in [0, PLATFORM_ACCOUNT_SHARDS).
 */
function shardFor(journalId: string, accountId: string): number {
  const digest = createHash("sha1").update(`${journalId}|${accountId}`).digest();
  return digest.readUInt32BE(0) % PLATFORM_ACCOUNT_SHARDS;
}

/**
 * Canonical form of a journal's substance, used to tell a safe replay from a
 * conflicting reuse of the same journal id.
 * @param {{type: string, entries: JournalEntry[]}} journal The journal.
 * @return {string} The fingerprint.
 */
function fingerprint(journal: {type: string; entries: JournalEntry[]}): string {
  return JSON.stringify({
    type: journal.type,
    entries: journal.entries.map((e) => [e.accountId, e.direction, e.amountKobo]),
  });
}

/**
 * Post a journal inside a Firestore transaction.
 *
 * Firestore requires every read in a transaction to come before any write:
 * call this after your own reads and before your own writes, and post at
 * most one journal per transaction (a second call would read after the
 * first one's writes). Put every leg of one event in a single journal.
 *
 * @param {Firestore} db The Firestore instance.
 * @param {Transaction} t The running transaction.
 * @param {JournalInput} input The journal to post.
 * @return {Promise<PostedJournal>} The journal id and whether it was already posted.
 */
export async function postJournal(db: Firestore, t: Transaction, input: JournalInput): Promise<PostedJournal> {
  const {totalKobo} = validateJournal(input);

  const journalRef = db.collection(LEDGER_COLLECTIONS.journals).doc(input.journalId);
  const netByAccount = new Map<string, number>();
  for (const entry of input.entries) {
    netByAccount.set(entry.accountId, (netByAccount.get(entry.accountId) || 0) + signedDelta(entry));
  }
  const balanceAccountIds = [...netByAccount.keys()].filter((id) => !describeAccount(id).sharded);

  // ---- reads ----
  const [journalSnap, ...accountSnaps] = await Promise.all([
    t.get(journalRef),
    ...balanceAccountIds.map((id) => t.get(db.collection(LEDGER_COLLECTIONS.accounts).doc(id))),
  ]);

  if (journalSnap.exists) {
    const existing = journalSnap.data() as {type: string; entries: JournalEntry[]};
    if (fingerprint(existing) === fingerprint(input)) {
      return {journalId: input.journalId, alreadyPosted: true};
    }
    throw new LedgerError("journal_conflict", `Journal ${input.journalId} already exists with different entries`);
  }

  const balanceBefore = new Map<string, number>();
  for (let i = 0; i < balanceAccountIds.length; i++) {
    const id = balanceAccountIds[i];
    const before = Number(accountSnaps[i].data()?.balanceKobo) || 0;
    const after = before + (netByAccount.get(id) || 0);
    if (describeAccount(id).mustStayNonNegative && after < 0) {
      const message = `Account ${id} has ${before} kobo; journal ${input.journalId} needs ${before - after}`;
      // Callers check balances first, so reaching here means a race or a bug: tell an admin.
      await raiseAlert(db, {
        kind: "negative_balance",
        key: id,
        subject: "Blocked: a payment tried to push an account below zero",
        message: `${message}. The ledger refused it and nothing moved, but the app let it get this far.`,
        details: {accountId: id, journalId: input.journalId, type: input.type, balanceKobo: before, shortKobo: before - after},
      }).catch(() => undefined);
      throw new LedgerError("insufficient_funds", message);
    }
    balanceBefore.set(id, before);
  }

  // ---- writes ----
  const now = FieldValue.serverTimestamp();

  // create() (not set) so that even outside the read check above, a second
  // journal with this id can never overwrite the first.
  t.create(journalRef, {
    journalId: input.journalId,
    type: input.type,
    description: input.description,
    entries: input.entries.map((e) => ({accountId: e.accountId, direction: e.direction, amountKobo: e.amountKobo})),
    accountIds: [...netByAccount.keys()],
    totalKobo,
    currency: "NGN",
    refs: input.refs || {},
    actor: input.actor,
    reason: input.reason || null,
    reversalOf: input.reversalOf || null,
    createdAt: now,
  });

  balanceAccountIds.forEach((id, i) => {
    const info = describeAccount(id);
    const accountRef = db.collection(LEDGER_COLLECTIONS.accounts).doc(id);
    t.set(accountRef, {
      accountId: id,
      kind: info.kind,
      normalSide: info.normalSide,
      ownerId: info.ownerId || null,
      currency: "NGN",
      balanceKobo: (balanceBefore.get(id) || 0) + (netByAccount.get(id) || 0),
      version: FieldValue.increment(1),
      lastJournalId: input.journalId,
      updatedAt: now,
      ...(accountSnaps[i].exists ? {} : {createdAt: now}),
    }, {merge: true});
  });

  for (const [id, delta] of netByAccount) {
    if (!describeAccount(id).sharded || delta === 0) continue;
    const shardRef = db.collection(LEDGER_COLLECTIONS.accounts).doc(id)
      .collection(LEDGER_COLLECTIONS.shards).doc(String(shardFor(input.journalId, id)));
    t.set(shardRef, {accountId: id, balanceKobo: FieldValue.increment(delta), updatedAt: now}, {merge: true});
  }

  // One entry document per line: per-account history is a simple query on
  // accountId (or ownerId for "everything this user owns"), newest first.
  const running = new Map(balanceBefore);
  input.entries.forEach((entry, i) => {
    const info = describeAccount(entry.accountId);
    const delta = signedDelta(entry);
    let balanceAfterKobo: number | null = null;
    if (!info.sharded) {
      balanceAfterKobo = (running.get(entry.accountId) || 0) + delta;
      running.set(entry.accountId, balanceAfterKobo);
    }
    t.set(db.collection(LEDGER_COLLECTIONS.entries).doc(`${input.journalId}__${i}`), {
      journalId: input.journalId,
      index: i,
      type: input.type,
      description: input.description,
      accountId: entry.accountId,
      ownerId: info.ownerId || null,
      direction: entry.direction,
      amountKobo: entry.amountKobo,
      deltaKobo: delta,
      balanceAfterKobo,
      refs: input.refs || {},
      createdAt: now,
    });
  });

  return {journalId: input.journalId, alreadyPosted: false};
}

/**
 * Undo a posted journal by posting its mirror image. The original stays in
 * the ledger untouched; both show in every account's history.
 *
 * Same read-before-write rule as postJournal.
 *
 * @param {Firestore} db The Firestore instance.
 * @param {Transaction} t The running transaction.
 * @param {string} journalId The journal to reverse.
 * @param {JournalActor} actor Who is reversing it.
 * @param {string} reason Why (always required for reversals).
 * @return {Promise<PostedJournal>} The reversal journal.
 */
export async function reverseJournal(
  db: Firestore,
  t: Transaction,
  journalId: string,
  actor: JournalActor,
  reason: string
): Promise<PostedJournal> {
  if (!reason?.trim()) throw new LedgerError("invalid_journal", "A reversal needs a reason");
  const originalSnap = await t.get(db.collection(LEDGER_COLLECTIONS.journals).doc(journalId));
  if (!originalSnap.exists) throw new LedgerError("not_found", `Journal ${journalId} does not exist`);
  const original = originalSnap.data() as JournalInput & {reversalOf: string | null};
  if (original.reversalOf) {
    throw new LedgerError("invalid_journal", `Journal ${journalId} is itself a reversal; post a new journal instead`);
  }

  return postJournal(db, t, {
    journalId: `reversal:${journalId}`,
    type: "reversal",
    description: `Reversal of ${original.description}`,
    entries: original.entries.map((e) => ({
      accountId: e.accountId,
      direction: e.direction === "debit" ? "credit" : "debit",
      amountKobo: e.amountKobo,
    })),
    actor,
    refs: {...(original.refs || {}), reversalOf: journalId},
    reason,
    reversalOf: journalId,
  });
}
