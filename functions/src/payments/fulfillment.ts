// =============================================================================
// PAYMENT FULFILMENT — one path for every Paystack payment.
//
// The signed webhook, the browser's /payment/callback and the reconciliation
// job all call fulfillPayment(reference). Whichever arrives first does the
// work inside one transaction; the others find it done and return the same
// result. Money only moves after Paystack's own API confirms the charge and
// the amount matches what the server priced when the payment was created.
//
// The payment record is `payments/{reference}`, written when the payment is
// initialized: {userId, amount (naira), amountKobo?, purpose/paymentType, status}.
// =============================================================================

import {FieldValue, Firestore, Transaction} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {JournalEntry, PLATFORM_ACCOUNTS} from "./ledger/index.js";
import {PaystackTransaction, TransactionFetcher, fetchPaystackTransaction} from "./paystack/client.js";

export type FulfillmentSource = "webhook" | "callback" | "reconcile";

// The payment record is shared with older code that uses many ad-hoc fields.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PaymentRecord = Record<string, any>;

export interface HandlerContext {
  db: Firestore;
  reference: string;
  /** The payment record as read inside this transaction. */
  payment: PaymentRecord;
  /** The transaction as Paystack reports it (already checked: success, right amount). */
  transaction: PaystackTransaction;
  source: FulfillmentSource;
}

export interface HandlerOutcome {
  /** Returned to callers and stored on the payment, so replays return it too. */
  result: Record<string, unknown>;
  /** Extra fields to merge onto the payment record (e.g. orderId). */
  paymentFields?: Record<string, unknown>;
  /** Side effects (notifications, cleanup) run once, after the commit succeeds. */
  afterCommit?: () => Promise<void>;
}

/**
 * Grants what was paid for. Runs inside the fulfilment transaction: do every
 * read first, then postJournal, then writes. Never call external services here.
 */
export type PurposeHandler = (t: Transaction, ctx: HandlerContext) => Promise<HandlerOutcome>;

/** Throw from a handler when the payment must not be fulfilled automatically. */
export class PaymentFlaggedError extends Error {
  /** @param {string} reason Shown to support staff on the payment record. */
  constructor(reason: string) {
    super(reason);
    this.name = "PaymentFlaggedError";
  }
}

export type FulfillmentStatus =
  | "fulfilled"
  | "already_fulfilled"
  | "not_paid"
  | "flagged"
  | "unsupported"
  | "unknown_reference";

export interface FulfillmentResult {
  status: FulfillmentStatus;
  reference: string;
  purpose: string | null;
  result?: Record<string, unknown>;
  /** Paystack's status when not paid, or why the payment was flagged. */
  reason?: string;
}

export interface PurposeOptions {
  /**
   * Called once when Paystack reports the charge failed, was abandoned or was
   * reversed, e.g. to cancel orders created before payment. Must be idempotent.
   */
  onNotPaid?: (db: Firestore, reference: string, payment: PaymentRecord, paystackStatus: string) => Promise<void>;
}

const handlers = new Map<string, {handler: PurposeHandler; options: PurposeOptions}>();

/**
 * Register the handler that grants a payment purpose.
 * @param {string} purpose e.g. "wallet_topup", "service".
 * @param {PurposeHandler} handler The handler.
 * @param {PurposeOptions} options Optional lifecycle hooks.
 */
export function registerPurposeHandler(purpose: string, handler: PurposeHandler, options: PurposeOptions = {}): void {
  handlers.set(purpose, {handler, options});
}

/**
 * @param {string} purpose A payment purpose.
 * @return {boolean} Whether fulfillPayment handles it.
 */
export function isFulfillablePurpose(purpose: string | null): boolean {
  return !!purpose && handlers.has(purpose);
}

/**
 * Work out what a payment record pays for. Older records predate `purpose`.
 * @param {PaymentRecord} payment The payment record.
 * @return {string | null} The purpose, or null when unknown.
 */
export function purposeOf(payment: PaymentRecord): string | null {
  const purpose = payment.purpose || payment.paymentType || payment.type;
  if (purpose) return String(purpose);
  return payment.requestId ? "service" : null;
}

/**
 * What Paystack must have charged, in kobo.
 * @param {PaymentRecord} payment The payment record.
 * @return {number} The expected amount (0 if the record has none).
 */
export function expectedKoboOf(payment: PaymentRecord): number {
  if (Number.isSafeInteger(payment.amountKobo) && payment.amountKobo > 0) return payment.amountKobo;
  return Math.round((Number(payment.amount) || 0) * 100);
}

/**
 * Ledger entries for a successful card charge: the gross amount lands in our
 * Paystack balance and is owed to `creditAccountId`; Paystack's fee is our
 * expense and leaves the clearing balance.
 * @param {PaystackTransaction} tx The charge.
 * @param {string} creditAccountId Who the money is held for (a wallet, or escrow).
 * @return {JournalEntry[]} Balanced entries.
 */
export function chargeLedgerEntries(tx: PaystackTransaction, creditAccountId: string): JournalEntry[] {
  const entries: JournalEntry[] = [
    {accountId: PLATFORM_ACCOUNTS.paystackClearing.accountId, direction: "debit", amountKobo: tx.amountKobo},
    {accountId: creditAccountId, direction: "credit", amountKobo: tx.amountKobo},
  ];
  if (tx.feesKobo > 0 && tx.feesKobo < tx.amountKobo) {
    entries.push(
      {accountId: PLATFORM_ACCOUNTS.paystackFees.accountId, direction: "debit", amountKobo: tx.feesKobo},
      {accountId: PLATFORM_ACCOUNTS.paystackClearing.accountId, direction: "credit", amountKobo: tx.feesKobo},
    );
  }
  return entries;
}

const NOT_PAID_FINAL = ["failed", "abandoned", "reversed"];

/**
 * Fulfil a Paystack payment exactly once.
 * @param {Firestore} db The Firestore instance.
 * @param {string} reference The payment reference.
 * @param {FulfillmentSource} source Who is asking (for the audit trail).
 * @param {TransactionFetcher} fetchTransaction How to ask Paystack (swapped in tests).
 * @return {Promise<FulfillmentResult>} What happened.
 */
export async function fulfillPayment(
  db: Firestore,
  reference: string,
  source: FulfillmentSource,
  fetchTransaction: TransactionFetcher = fetchPaystackTransaction
): Promise<FulfillmentResult> {
  const paymentRef = db.collection("payments").doc(reference);
  const snap = await paymentRef.get();
  if (!snap.exists) return {status: "unknown_reference", reference, purpose: null};

  const payment = snap.data() as PaymentRecord;
  const purpose = purposeOf(payment);
  const registered = purpose ? handlers.get(purpose) : undefined;
  if (!registered) return {status: "unsupported", reference, purpose};
  const {handler, options} = registered;
  if (payment.fulfillment?.result) {
    return {status: "already_fulfilled", reference, purpose, result: payment.fulfillment.result};
  }
  if (payment.status === "flagged") {
    return {status: "flagged", reference, purpose, reason: payment.flaggedReason || "Flagged for review"};
  }

  const tx = await fetchTransaction(reference);

  if (tx.status !== "success") {
    if (NOT_PAID_FINAL.includes(tx.status) && payment.status === "pending") {
      await paymentRef.update({status: tx.status, paystackStatus: tx.status, updatedAt: FieldValue.serverTimestamp()});
      if (options.onNotPaid) {
        await options.onNotPaid(db, reference, payment, tx.status)
          .catch((e) => logger.warn(`⚠️ onNotPaid for ${reference} failed:`, e));
      }
    }
    return {status: "not_paid", reference, purpose, reason: tx.status};
  }

  const expectedKobo = expectedKoboOf(payment);
  const mismatch =
    tx.reference !== reference ? `Paystack returned reference ${tx.reference}` :
      tx.currency !== "NGN" ? `Paid in ${tx.currency}, expected NGN` :
        tx.amountKobo !== expectedKobo ? `Paid ${tx.amountKobo} kobo, expected ${expectedKobo}` :
          null;
  if (mismatch) return flag(paymentRef, reference, purpose, mismatch, tx);

  let outcome: HandlerOutcome | null = null;
  let previous: Record<string, unknown> | null = null;
  try {
    await db.runTransaction(async (t) => {
      outcome = null;
      previous = null;
      const fresh = (await t.get(paymentRef)).data() as PaymentRecord;
      if (fresh.fulfillment?.result) {
        previous = fresh.fulfillment.result;
        return;
      }
      // Before Phase 0, verifyWalletTopUp credited any reference to a wallet,
      // including order payments. Such a charge was already spent once.
      if (purpose !== "wallet_topup" && fresh.userId) {
        const legacyCredit = await t.get(
          db.collection("wallets").doc(String(fresh.userId)).collection("transactions").doc(reference)
        );
        if (legacyCredit.exists) {
          throw new PaymentFlaggedError("This payment was already credited to a wallet by the old top-up flow");
        }
      }
      const handled = await handler(t, {db, reference, payment: fresh, transaction: tx, source});
      t.update(paymentRef, {
        ...(handled.paymentFields || {}),
        status: "success",
        purpose,
        amountKobo: expectedKobo,
        paystackFeesKobo: tx.feesKobo,
        verifiedAt: FieldValue.serverTimestamp(),
        paystackResponse: tx.raw,
        fulfillment: {result: handled.result, source, at: FieldValue.serverTimestamp()},
      });
      outcome = handled;
    });
  } catch (err) {
    if (err instanceof PaymentFlaggedError) return flag(paymentRef, reference, purpose, err.message, tx);
    throw err;
  }

  if (previous) return {status: "already_fulfilled", reference, purpose, result: previous};

  const done = outcome as HandlerOutcome | null;
  if (!done) throw new Error(`Fulfilment of ${reference} produced no outcome`);
  logger.log(`✅ Fulfilled ${purpose} payment ${reference} via ${source}`);
  if (done.afterCommit) {
    await done.afterCommit().catch((e) => logger.warn(`⚠️ Post-fulfilment step failed for ${reference}:`, e));
  }
  return {status: "fulfilled", reference, purpose, result: done.result};
}

/**
 * Park a payment for a human: it was charged but must not be granted automatically.
 * @param {FirebaseFirestore.DocumentReference} paymentRef The payment record.
 * @param {string} reference The payment reference.
 * @param {string | null} purpose The payment purpose.
 * @param {string} reason Why.
 * @param {PaystackTransaction} tx What Paystack reported.
 * @return {Promise<FulfillmentResult>} A "flagged" result.
 */
async function flag(
  paymentRef: FirebaseFirestore.DocumentReference,
  reference: string,
  purpose: string | null,
  reason: string,
  tx: PaystackTransaction
): Promise<FulfillmentResult> {
  logger.error(`🚩 Payment ${reference} flagged: ${reason}`);
  await paymentRef.update({
    status: "flagged",
    flaggedReason: reason,
    flaggedAt: FieldValue.serverTimestamp(),
    paystackResponse: tx.raw,
  });
  return {status: "flagged", reference, purpose, reason};
}
