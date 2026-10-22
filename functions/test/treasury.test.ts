// Treasury, reconciliation and two-person adjustment tests, with a fake
// Paystack. Run with `npm run test:ledger` (Firestore emulator only).
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {Firestore, Timestamp, getFirestore} from "firebase-admin/firestore";
import {PLATFORM_ACCOUNTS, getAccountBalanceKobo, providerPendingAccount, userWalletAccount} from "../src/payments/ledger/index.js";
import {EntryBuilder, moveMoney} from "../src/payments/wallets.js";
import {
  LEDGER_EXCEPTIONS,
  PaystackCharge,
  PaystackTransferRecord,
  getAccountLedger,
  getTreasurySummary,
  setPaystackLedgerApi,
} from "../src/payments/treasury.js";
import {resolveException, runLedgerReconciliation} from "../src/payments/reconciliation.js";
import {LEDGER_ADJUSTMENTS, approveAdjustment, proposeAdjustment, rejectAdjustment} from "../src/payments/adjustments.js";

const PROJECT_ID = "demo-easybuka-treasury";
const {paystackClearing, paystackFees, commissionRevenue} = PLATFORM_ACCOUNTS;
let db: Firestore;

// The fake Paystack.
let liveBalanceKobo = 0;
let charges: PaystackCharge[] = [];
let transfers: PaystackTransferRecord[] = [];

/**
 * Book a card top-up the way the wallet top-up handler does.
 * @param {string} uid The wallet owner.
 * @param {string} reference The Paystack reference.
 * @param {number} naira The amount charged.
 * @param {number} feeKobo Paystack's fee.
 */
async function topUp(uid: string, reference: string, naira: number, feeKobo = 0) {
  await db.runTransaction((t) => moveMoney(db, t, {
    journalId: `paystack:charge:${reference}`,
    type: "wallet_topup",
    description: `Top-up ${reference}`,
    entries: new EntryBuilder()
      .debit(paystackClearing.accountId, naira * 100).credit(userWalletAccount(uid), naira * 100)
      .debit(paystackFees.accountId, feeKobo).credit(paystackClearing.accountId, feeKobo).entries,
    actor: {type: "system", id: "test"},
    refs: {paystackReference: reference, userId: uid},
    wallets: [{uid, balanceDelta: naira, record: {type: "top_up", title: "Wallet Top-up"}}],
  }));
}

/**
 * @param {string} id The exception id.
 * @return {Promise<FirebaseFirestore.DocumentData | undefined>} The exception.
 */
async function exception(id: string) {
  return (await db.collection(LEDGER_EXCEPTIONS).doc(id).get()).data();
}

before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  initializeApp({projectId: PROJECT_ID});
  db = getFirestore();
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {method: "DELETE"});
  setPaystackLedgerApi({
    balanceKobo: async () => liveBalanceKobo,
    listSuccessfulCharges: async () => charges,
    listTransfers: async () => transfers,
  });
});

after(async () => {
  await db?.terminate();
});

describe("treasury summary and ledger viewer", () => {
  it("reports platform balances, wallets and the gap to Paystack's live balance", async () => {
    await topUp("tre1", "ref_tre1", 10_000, 15_000);
    await db.collection("withdrawals").doc("wth_wait").set({userId: "pro1", amount: 2_500, status: "pending"});
    liveBalanceKobo = 900_000;

    const s = await getTreasurySummary(db);
    assert.equal(s.trialBalance.balanced, true);
    assert.equal(s.platform.paystackClearing, 1_000_000 - 15_000);
    assert.equal(s.platform.paystackFees, 15_000);
    assert.equal(s.userWalletsKobo, 1_000_000);
    assert.equal(s.paystack.liveBalanceKobo, 900_000);
    assert.equal(s.paystack.differenceKobo, 985_000 - 900_000);
    assert.deepEqual(s.withdrawalsAwaitingAdmin, {count: 1, amountNaira: 2_500});
  });

  it("pages a user's entries newest first", async () => {
    await topUp("tre2", "ref_tre2a", 100);
    await topUp("tre2", "ref_tre2b", 200);
    await topUp("tre2", "ref_tre2c", 300);

    const first = await getAccountLedger(db, {ownerId: "tre2", limit: 2});
    assert.equal(first.balances[userWalletAccount("tre2")], 60_000);
    assert.equal(first.balances[providerPendingAccount("tre2")], 0);
    assert.deepEqual(first.entries.map((e) => e.journalId), ["paystack:charge:ref_tre2c", "paystack:charge:ref_tre2b"]);
    assert.ok(first.nextCursor);

    const second = await getAccountLedger(db, {ownerId: "tre2", limit: 2, startAfter: first.nextCursor as string});
    assert.deepEqual(second.entries.map((e) => e.journalId), ["paystack:charge:ref_tre2a"]);
    assert.equal(second.nextCursor, null);

    await assert.rejects(getAccountLedger(db, {}), /exactly one/);
  });
});

describe("daily reconciliation", () => {
  it("flags each kind of mismatch once, and leaves resolved ones resolved", async () => {
    await topUp("rec1", "ref_ok", 5_000);
    await topUp("rec1", "ref_short", 1_000);
    // A wallet edited outside moveMoney.
    await db.collection("wallets").doc("rec1").update({balance: 6_500});
    // A withdrawal stuck at Paystack for two days.
    await db.collection("withdrawals").doc("wth_stuck").set({
      userId: "pro2", amount: 700, status: "processing",
      transferStartedAt: Timestamp.fromMillis(Date.now() - 2 * 86_400_000),
    });
    await db.collection("withdrawals").doc("wth_paid_missing").set({userId: "pro2", amount: 300, status: "processing"});

    charges = [
      {reference: "ref_ok", amountKobo: 500_000, paidAt: null},
      {reference: "ref_short", amountKobo: 120_000, paidAt: null},
      {reference: "ref_lost", amountKobo: 50_000, paidAt: null},
    ];
    transfers = [
      {reference: "wth_paid_missing", amountKobo: 30_000, status: "success", createdAt: null},
      {reference: "trf_dashboard", amountKobo: 10_000, status: "success", createdAt: null},
    ];

    const report = await runLedgerReconciliation(db);
    assert.deepEqual(report.exceptions, {
      wallet_drift: 1,
      charge_missing_journal: 1,
      charge_amount_mismatch: 1,
      transfer_unknown: 1,
      transfer_missing_journal: 1,
      withdrawal_stuck: 1,
    });
    assert.equal(report.newExceptions, 6);
    assert.equal(report.checked.charges, 3);
    assert.equal((await exception("wallet_drift:rec1"))?.details.ledgerKobo, 600_000);
    assert.equal((await exception("charge_missing_journal:ref_lost"))?.status, "open");

    await resolveException(db, "charge_missing_journal:ref_lost", "admin1", "Refunded on the Paystack dashboard");
    const rerun = await runLedgerReconciliation(db);
    assert.equal(rerun.newExceptions, 0);
    const lost = await exception("charge_missing_journal:ref_lost");
    assert.equal(lost?.status, "resolved");
    assert.equal(lost?.seenCount, 2);
    await assert.rejects(resolveException(db, "charge_missing_journal:ref_lost", "admin1", "again"), /already resolved/);
  });

  it("records Paystack being unreachable instead of failing the run", async () => {
    setPaystackLedgerApi({
      balanceKobo: async () => 0,
      listSuccessfulCharges: async () => {
        throw new Error("network down");
      },
      listTransfers: async () => [],
    });
    try {
      const report = await runLedgerReconciliation(db);
      assert.equal(report.exceptions.paystack_unreachable, 1);
    } finally {
      setPaystackLedgerApi({
        balanceKobo: async () => liveBalanceKobo,
        listSuccessfulCharges: async () => charges,
        listTransfers: async () => transfers,
      });
    }
  });
});

describe("two-person adjustments", () => {
  const proposal = (uid: string, kobo: number) => ({
    description: "Goodwill credit",
    reason: "Customer was double-charged on a cancelled order",
    entries: [
      {accountId: commissionRevenue.accountId, direction: "debit" as const, amountKobo: kobo},
      {accountId: userWalletAccount(uid), direction: "credit" as const, amountKobo: kobo},
    ],
  });

  it("posts only when a different admin approves, moving the displayed wallet too", async () => {
    await db.collection("wallets").doc("adj1").set({balance: 0});
    const id = await proposeAdjustment(db, "adminA", proposal("adj1", 250_000));
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("adj1")), 0);

    await assert.rejects(approveAdjustment(db, "adminA", id), /different admin/);
    const journalId = await approveAdjustment(db, "adminB", id);
    assert.equal(journalId, `adjustment:${id}`);

    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("adj1")), 250_000);
    assert.equal((await db.collection("wallets").doc("adj1").get()).data()?.balance, 2_500);
    const journal = (await db.collection("ledger_journals").doc(journalId).get()).data();
    assert.deepEqual(journal?.actor, {type: "admin", id: "adminB"});
    assert.equal(journal?.refs.proposedBy, "adminA");
    assert.equal((await db.collection(LEDGER_ADJUSTMENTS).doc(id).get()).data()?.status, "approved");
    await assert.rejects(approveAdjustment(db, "adminC", id), /already approved/);
  });

  it("refuses bad proposals and lets a proposal be rejected", async () => {
    await assert.rejects(proposeAdjustment(db, "adminA", {...proposal("adj2", 100), reason: "oops"}), /reason/);
    await assert.rejects(proposeAdjustment(db, "adminA", {
      ...proposal("adj2", 100),
      entries: [
        {accountId: commissionRevenue.accountId, direction: "debit", amountKobo: 100},
        {accountId: userWalletAccount("adj2"), direction: "credit", amountKobo: 90},
      ],
    }));
    await assert.rejects(proposeAdjustment(db, "adminA", {
      ...proposal("adj2", 100),
      entries: [
        {accountId: commissionRevenue.accountId, direction: "debit", amountKobo: 100},
        {accountId: providerPendingAccount("adj2"), direction: "credit", amountKobo: 100},
      ],
    }), /held earnings/);

    const id = await proposeAdjustment(db, "adminA", proposal("adj2", 100));
    await rejectAdjustment(db, "adminB", id, "Not needed");
    await assert.rejects(approveAdjustment(db, "adminB", id), /already rejected/);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("adj2")), 0);
  });

  it("repairs drift with ledger-only adjustments, leaving the displayed balance alone", async () => {
    // On the ledger at ₦1,155, then older code credits ₦594 straight onto the wallet.
    await topUp("rep1", "ref_rep1", 1_155);
    await db.collection("wallets").doc("rep1").update({balance: 1_749});
    await runLedgerReconciliation(db);
    assert.equal((await exception("wallet_drift:rep1"))?.seenCount, 1);

    const charge = await proposeAdjustment(db, "adminA", {
      mode: "ledger_only",
      description: "Book top-up made while old code was live",
      reason: "Paystack charge was credited to the wallet without a journal",
      entries: [
        {accountId: paystackClearing.accountId, direction: "debit", amountKobo: 50_000},
        {accountId: userWalletAccount("rep1"), direction: "credit", amountKobo: 50_000},
      ],
    });
    const rest = await proposeAdjustment(db, "adminA", {
      mode: "ledger_only",
      description: "Book other activity from the same window",
      reason: "Wallet activity under old code that skipped the ledger",
      entries: [
        {accountId: PLATFORM_ACCOUNTS.openingBalanceEquity.accountId, direction: "debit", amountKobo: 9_400},
        {accountId: userWalletAccount("rep1"), direction: "credit", amountKobo: 9_400},
      ],
    });
    await approveAdjustment(db, "adminB", charge);
    await approveAdjustment(db, "adminB", rest);

    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("rep1")), 174_900);
    assert.equal((await db.collection("wallets").doc("rep1").get()).data()?.balance, 1_749);
    await runLedgerReconciliation(db);
    assert.equal((await exception("wallet_drift:rep1"))?.seenCount, 1); // not seen again

    await assert.rejects(proposeAdjustment(db, "adminA", {...proposal("rep1", 100), mode: "sideways" as never}), /Unknown adjustment mode/);
  });

  it("can't take a wallet below zero", async () => {
    const id = await proposeAdjustment(db, "adminA", {
      description: "Claw back",
      reason: "Duplicate credit from a test payment",
      entries: [
        {accountId: userWalletAccount("adj3"), direction: "debit", amountKobo: 100},
        {accountId: commissionRevenue.accountId, direction: "credit", amountKobo: 100},
      ],
    });
    await assert.rejects(approveAdjustment(db, "adminB", id));
    assert.equal((await db.collection(LEDGER_ADJUSTMENTS).doc(id).get()).data()?.status, "proposed");
  });
});
