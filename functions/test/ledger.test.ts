// Ledger invariant tests. Run with `npm run test:ledger` (starts the Firestore
// emulator; never touches a real project).
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import {
  JournalInput,
  LEDGER_COLLECTIONS,
  LedgerError,
  PLATFORM_ACCOUNTS,
  computeTrialBalance,
  getAccountBalanceKobo,
  nairaToKobo,
  postJournal,
  providerAvailableAccount,
  providerPendingAccount,
  recomputeAccountBalanceKobo,
  reverseJournal,
  userWalletAccount,
  validateJournal,
} from "../src/payments/ledger/index.js";

const PROJECT_ID = "demo-easybuka-ledger";
const {paystackClearing, escrow, commissionRevenue, vatPayable, payoutsInTransit} = PLATFORM_ACCOUNTS;
const SYSTEM = {type: "system", id: "test"} as const;

let db: Firestore;

/**
 * Post one journal in its own transaction.
 * @param {JournalInput} input The journal.
 * @return {Promise<{journalId: string, alreadyPosted: boolean}>} The posting result.
 */
function post(input: JournalInput) {
  return db.runTransaction((t) => postJournal(db, t, input), {maxAttempts: 50});
}

/**
 * A wallet top-up journal paid through Paystack.
 * @param {string} uid The customer.
 * @param {number} kobo The amount.
 * @param {string} ref The Paystack reference.
 * @return {JournalInput} The journal.
 */
function topUp(uid: string, kobo: number, ref: string): JournalInput {
  return {
    journalId: `paystack:charge:${ref}`,
    type: "wallet_topup",
    description: "Wallet top-up",
    actor: SYSTEM,
    entries: [
      {accountId: paystackClearing.accountId, direction: "debit", amountKobo: kobo},
      {accountId: userWalletAccount(uid), direction: "credit", amountKobo: kobo},
    ],
  };
}

/**
 * Pay an order from a customer wallet into escrow.
 * @param {string} uid The customer.
 * @param {number} kobo The amount.
 * @param {string} orderId The order.
 * @return {JournalInput} The journal.
 */
function walletPay(uid: string, kobo: number, orderId: string): JournalInput {
  return {
    journalId: `order:${orderId}:wallet_payment`,
    type: "wallet_payment",
    description: `Wallet payment for order ${orderId}`,
    actor: {type: "user", id: uid},
    entries: [
      {accountId: userWalletAccount(uid), direction: "debit", amountKobo: kobo},
      {accountId: escrow.accountId, direction: "credit", amountKobo: kobo},
    ],
  };
}

/**
 * Assert that a promise rejects with a LedgerError of the given code.
 * @param {Promise<unknown>} promise The operation.
 * @param {string} code The expected LedgerError code.
 */
async function rejectsWith(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (err: unknown) => err instanceof LedgerError && err.code === code);
}

before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run ledger tests against a real project");
  initializeApp({projectId: PROJECT_ID});
  db = getFirestore();
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {method: "DELETE"});
});

after(async () => {
  await db?.terminate();
});

describe("validateJournal", () => {
  const base = topUp("alice", 1000, "v1");

  it("accepts a balanced journal and returns its total", () => {
    assert.deepEqual(validateJournal(base), {totalKobo: 1000});
  });

  it("rejects unbalanced journals", () => {
    const bad = {...base, entries: [base.entries[0], {...base.entries[1], amountKobo: 999}]};
    assert.throws(() => validateJournal(bad), (e: unknown) => e instanceof LedgerError && e.code === "unbalanced");
  });

  it("rejects unknown accounts, fractional kobo, single entries and bad ids", () => {
    const cases: JournalInput[] = [
      {...base, entries: [base.entries[0], {...base.entries[1], accountId: "platform:petty_cash"}]},
      {...base, entries: [{...base.entries[0], amountKobo: 10.5}, {...base.entries[1], amountKobo: 10.5}]},
      {...base, entries: [base.entries[0]]},
      {...base, journalId: "bad/id"},
      {...base, entries: [{...base.entries[0], amountKobo: 0}, {...base.entries[1], amountKobo: 0}]},
    ];
    for (const c of cases) {
      assert.throws(() => validateJournal(c), (e: unknown) => e instanceof LedgerError && e.code === "invalid_journal");
    }
  });

  it("requires a reason on admin journals", () => {
    const adminJournal = {...base, actor: {type: "admin" as const, id: "admin1"}};
    assert.throws(() => validateJournal(adminJournal), (e: unknown) => e instanceof LedgerError && e.code === "invalid_journal");
    assert.doesNotThrow(() => validateJournal({...adminJournal, reason: "Goodwill credit, ticket #42"}));
  });

  it("converts naira to kobo exactly and refuses sub-kobo amounts", () => {
    assert.equal(nairaToKobo(1234.56), 123456);
    assert.equal(nairaToKobo(0.1 + 0.2), 30);
    assert.throws(() => nairaToKobo(10.005));
  });
});

describe("postJournal", () => {
  it("runs a full order lifecycle and keeps the books balanced", async () => {
    const buyer = "lifecycleBuyer";
    const seller = "lifecycleSeller";
    // ₦10,000 card payment → escrow; settle to provider ₦8,000, commission ₦1,250, VAT ₦750.
    await post({
      journalId: "paystack:charge:life-1",
      type: "card_payment",
      description: "Card payment for order life-1",
      actor: SYSTEM,
      refs: {orderId: "life-1", customerId: buyer},
      entries: [
        {accountId: paystackClearing.accountId, direction: "debit", amountKobo: 1_000_000},
        {accountId: escrow.accountId, direction: "credit", amountKobo: 1_000_000},
      ],
    });
    await post({
      journalId: "order:life-1:settle",
      type: "order_settlement",
      description: "Order life-1 approved",
      actor: SYSTEM,
      entries: [
        {accountId: escrow.accountId, direction: "debit", amountKobo: 1_000_000},
        {accountId: providerPendingAccount(seller), direction: "credit", amountKobo: 800_000},
        {accountId: commissionRevenue.accountId, direction: "credit", amountKobo: 125_000},
        {accountId: vatPayable.accountId, direction: "credit", amountKobo: 75_000},
      ],
    });
    await post({
      journalId: "order:life-1:release",
      type: "hold_release",
      description: "48h hold ended",
      actor: SYSTEM,
      entries: [
        {accountId: providerPendingAccount(seller), direction: "debit", amountKobo: 800_000},
        {accountId: providerAvailableAccount(seller), direction: "credit", amountKobo: 800_000},
      ],
    });
    await post({
      journalId: "withdrawal:w-1:request",
      type: "withdrawal_request",
      description: "Withdrawal to bank",
      actor: {type: "user", id: seller},
      entries: [
        {accountId: providerAvailableAccount(seller), direction: "debit", amountKobo: 800_000},
        {accountId: payoutsInTransit.accountId, direction: "credit", amountKobo: 800_000},
      ],
    });
    await post({
      journalId: "paystack:transfer:w-1",
      type: "transfer_success",
      description: "Paystack confirmed transfer",
      actor: SYSTEM,
      entries: [
        {accountId: payoutsInTransit.accountId, direction: "debit", amountKobo: 800_000},
        {accountId: paystackClearing.accountId, direction: "credit", amountKobo: 800_000},
      ],
    });

    assert.equal(await getAccountBalanceKobo(db, providerPendingAccount(seller)), 0);
    assert.equal(await getAccountBalanceKobo(db, providerAvailableAccount(seller)), 0);
    assert.equal(await getAccountBalanceKobo(db, commissionRevenue.accountId), 125_000);
    assert.equal(await getAccountBalanceKobo(db, vatPayable.accountId), 75_000);

    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });

  it("treats a replay of the same event as a no-op", async () => {
    const first = await post(topUp("replayUser", 50_000, "replay-1"));
    const second = await post(topUp("replayUser", 50_000, "replay-1"));
    assert.equal(first.alreadyPosted, false);
    assert.equal(second.alreadyPosted, true);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("replayUser")), 50_000);
  });

  it("refuses to reuse a journal id with different entries", async () => {
    await post(topUp("conflictUser", 10_000, "conflict-1"));
    await rejectsWith(post(topUp("conflictUser", 99_999, "conflict-1")), "journal_conflict");
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("conflictUser")), 10_000);
  });

  it("never lets a customer wallet go negative, and writes nothing when it refuses", async () => {
    await post(topUp("poorUser", 5_000, "poor-1"));
    await rejectsWith(post(walletPay("poorUser", 6_000, "too-big")), "insufficient_funds");
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("poorUser")), 5_000);
    const journal = await db.collection(LEDGER_COLLECTIONS.journals).doc("order:too-big:wallet_payment").get();
    assert.equal(journal.exists, false);
  });

  it("keeps per-entry running balances that match the account", async () => {
    await post(topUp("historyUser", 20_000, "hist-1"));
    await post(walletPay("historyUser", 7_500, "hist-order"));
    const entries = await db.collection(LEDGER_COLLECTIONS.entries)
      .where("accountId", "==", userWalletAccount("historyUser")).get();
    const afters = entries.docs.map((d) => d.data().balanceAfterKobo).sort((a, b) => b - a);
    assert.deepEqual(afters, [20_000, 12_500]);
    assert.equal(await recomputeAccountBalanceKobo(db, userWalletAccount("historyUser")), 12_500);
  });

  it("stays correct under concurrent credits to one wallet", async () => {
    const uid = "busyUser";
    await Promise.all(Array.from({length: 15}, (_, i) => post(topUp(uid, 1_000, `busy-${i}`))));
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount(uid)), 15_000);
  });

  it("lets exactly as many concurrent spends through as the balance covers", async () => {
    const uid = "raceUser";
    await post(topUp(uid, 5_000, "race-fund"));
    const results = await Promise.allSettled(
      Array.from({length: 10}, (_, i) => post(walletPay(uid, 1_000, `race-${i}`)))
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const refused = results.filter((r) => r.status === "rejected" &&
      r.reason instanceof LedgerError && r.reason.code === "insufficient_funds").length;
    assert.equal(ok, 5);
    assert.equal(refused, 5);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount(uid)), 0);
  });

  it("sums sharded platform balances correctly under load", async () => {
    const before = await getAccountBalanceKobo(db, paystackClearing.accountId);
    await Promise.all(Array.from({length: 25}, (_, i) => post(topUp(`shardUser${i}`, 2_000, `shard-${i}`))));
    assert.equal(await getAccountBalanceKobo(db, paystackClearing.accountId), before + 50_000);
  });
});

describe("reverseJournal", () => {
  it("undoes a journal without editing it, once", async () => {
    await post(topUp("refundUser", 30_000, "rev-1"));
    const reverse = () => db.runTransaction(
      (t) => reverseJournal(db, t, "paystack:charge:rev-1", {type: "admin", id: "admin1"}, "Charge disputed by bank"),
      {maxAttempts: 50}
    );
    const first = await reverse();
    const again = await reverse();
    assert.equal(first.alreadyPosted, false);
    assert.equal(again.alreadyPosted, true);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("refundUser")), 0);

    const original = await db.collection(LEDGER_COLLECTIONS.journals).doc("paystack:charge:rev-1").get();
    assert.equal(original.data()?.totalKobo, 30_000);
  });

  it("refuses to reverse a reversal or a missing journal", async () => {
    const actor = {type: "admin" as const, id: "admin1"};
    await rejectsWith(
      db.runTransaction((t) => reverseJournal(db, t, "reversal:paystack:charge:rev-1", actor, "oops")),
      "invalid_journal"
    );
    await rejectsWith(
      db.runTransaction((t) => reverseJournal(db, t, "paystack:charge:does-not-exist", actor, "oops")),
      "not_found"
    );
  });

  it("refuses a reversal that would overdraw the wallet", async () => {
    await post(topUp("spentUser", 10_000, "spent-1"));
    await post(walletPay("spentUser", 10_000, "spent-order"));
    await rejectsWith(
      db.runTransaction((t) => reverseJournal(db, t, "paystack:charge:spent-1", {type: "admin", id: "admin1"}, "Chargeback")),
      "insufficient_funds"
    );
  });
});

describe("trial balance", () => {
  it("still balances after every test above", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
    assert.ok(tb.accounts.length > 10);
  });
});
