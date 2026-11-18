// Payout (Paystack Transfers) and event settlement tests, with a fake Paystack.
// Run with `npm run test:ledger` (Firestore emulator only).
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {Firestore, getFirestore} from "firebase-admin/firestore";
import {
  PLATFORM_ACCOUNTS,
  computeTrialBalance,
  getAccountBalanceKobo,
  postJournal,
  providerPendingAccount,
  userWalletAccount,
} from "../src/payments/ledger/index.js";
import {EntryBuilder, historyRowId, moveMoney, vatOnRetainedKobo} from "../src/payments/wallets.js";
import {
  DEFAULT_PAYOUT_POLICY,
  TransferState,
  decidePayoutApproval,
  ensureTransferRecipient,
  setPaystackTransferApi,
  settleTransfer,
  startTransfer,
} from "../src/payments/payouts.js";
import {settleEventOrder} from "../src/payments/event-payouts.js";

const PROJECT_ID = "demo-easybuka-payouts";
const {payoutsInTransit, paystackClearing, paystackFees, escrow, vatPayable, commissionRevenue} = PLATFORM_ACCOUNTS;
let db: Firestore;

// The fake Paystack: what initiate returns, and what verify reports.
let initiateResult: TransferState | Error = {status: "pending", transferCode: "TRF_1", feeKobo: 0};
let verifyResult: TransferState = {status: "pending", transferCode: "TRF_1", feeKobo: 0};
let initiateCalls = 0;
let recipientCalls = 0;

/**
 * Request a withdrawal the way requestWithdrawal does: wallet → in transit.
 * @param {string} id The withdrawal id.
 * @param {string} uid The provider.
 * @param {number} naira The amount.
 * @param {string} status The record's starting status.
 */
async function requestWithdrawal(id: string, uid: string, naira: number, status = "approved") {
  const journalId = `withdrawal:${id}:request`;
  await db.runTransaction(async (t) => {
    await moveMoney(db, t, {
      journalId,
      type: "withdrawal_request",
      description: "Test withdrawal",
      actor: {type: "user", id: uid},
      entries: new EntryBuilder().debit(userWalletAccount(uid), naira * 100).credit(payoutsInTransit.accountId, naira * 100).entries,
      wallets: [{uid, balanceDelta: -naira, counters: {pendingBalance: naira},
        record: {type: "withdrawal", title: "Withdrawal Request", status: "pending"}}],
    });
    t.set(db.collection("withdrawals").doc(id), {
      id, userId: uid, amount: naira, status, recipientCode: "RCP_test",
      ledgerJournalId: journalId, historyRowId: historyRowId(journalId, uid),
    });
  });
}

/**
 * @param {string} uid The wallet owner.
 * @return {Promise<FirebaseFirestore.DocumentData>} The wallet.
 */
async function wallet(uid: string) {
  return (await db.collection("wallets").doc(uid).get()).data() || {};
}

/**
 * @param {string} id The withdrawal id.
 * @return {Promise<string>} Its status.
 */
async function statusOf(id: string) {
  return (await db.collection("withdrawals").doc(id).get()).data()?.status;
}

before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  initializeApp({projectId: PROJECT_ID});
  db = getFirestore();
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {method: "DELETE"});
  setPaystackTransferApi({
    createRecipient: async () => `RCP_${++recipientCalls}`,
    initiateTransfer: async () => {
      initiateCalls++;
      if (initiateResult instanceof Error) throw initiateResult;
      return initiateResult;
    },
    verifyTransfer: async () => verifyResult,
  });
});

beforeEach(() => {
  initiateResult = {status: "pending", transferCode: "TRF_1", feeKobo: 0};
  verifyResult = {status: "pending", transferCode: "TRF_1", feeKobo: 0};
});

after(async () => {
  await db?.terminate();
});

describe("payout policy", () => {
  const base = {amountNaira: 50_000, recipientFirstSeenAt: 0, hasPaidWithdrawal: true, requestedTodayNaira: 0, nowMs: 3 * 86400_000};

  // One person, several accounts (e.g. instantly approved promoters) paying out to one bank.
  it("sends a bank account or payout name shared with another account to an admin", () => {
    const d = decidePayoutApproval(DEFAULT_PAYOUT_POLICY, {...base, sharedWithAnotherAccount: true});
    assert.deepEqual([d.allowed, d.auto], [true, false]);
    assert.match(d.reason, /also used by another EazyBuka account/);
  });

  it("sends small, routine payouts automatically", () => {
    assert.equal(decidePayoutApproval(DEFAULT_PAYOUT_POLICY, base).auto, true);
  });

  it("sends anything unusual to an admin", () => {
    const policy = DEFAULT_PAYOUT_POLICY;
    assert.equal(decidePayoutApproval(policy, {...base, amountNaira: 100_001}).auto, false);
    assert.equal(decidePayoutApproval(policy, {...base, hasPaidWithdrawal: false}).auto, false);
    assert.equal(decidePayoutApproval(policy, {...base, recipientFirstSeenAt: base.nowMs - 3600_000}).auto, false);
    assert.equal(decidePayoutApproval({...policy, autoEnabled: false}, base).auto, false);
  });

  it("refuses withdrawals over the daily limit", () => {
    const decision = decidePayoutApproval(DEFAULT_PAYOUT_POLICY, {...base, requestedTodayNaira: 480_000});
    assert.equal(decision.allowed, false);
  });

  it("keeps VAT on the part of a payment that was not refunded", () => {
    assert.equal(vatOnRetainedKobo(750, 10_750, 0, 10_000), 750);
    assert.equal(vatOnRetainedKobo(750, 10_750, 10_750, 0), 0);
    assert.equal(vatOnRetainedKobo(750, 10_000, 7_500, 2_500), 188);
    assert.equal(vatOnRetainedKobo(750, 10_000, 0, 100), 100);
  });
});

describe("transfer recipients", () => {
  const bank = {accountName: "Ada Obi", accountNumber: "0123456789", bankCode: "058", bankName: "GTBank"};

  it("reuses a recipient on the same Paystack account, and re-registers it after a switch", async () => {
    const savedKey = process.env.PAYSTACK_SECRET_KEY;
    try {
      process.env.PAYSTACK_SECRET_KEY = "sk_test_old_account";
      const first = await ensureTransferRecipient(db, "rcp1", bank);
      const again = await ensureTransferRecipient(db, "rcp1", bank);
      assert.equal(again.recipientCode, first.recipientCode);

      process.env.PAYSTACK_SECRET_KEY = "sk_test_new_account";
      const switched = await ensureTransferRecipient(db, "rcp1", bank);
      assert.notEqual(switched.recipientCode, first.recipientCode);
      assert.equal(switched.firstSeenAt, first.firstSeenAt); // cooldown doesn't restart
      assert.equal((await ensureTransferRecipient(db, "rcp1", bank)).recipientCode, switched.recipientCode);
    } finally {
      if (savedKey === undefined) delete process.env.PAYSTACK_SECRET_KEY;
      else process.env.PAYSTACK_SECRET_KEY = savedKey;
    }
  });
});

describe("Paystack transfers", () => {
  it("marks a withdrawal paid only when Paystack confirms, booking the fee", async () => {
    await db.collection("wallets").doc("pro1").set({balance: 80_000});
    await requestWithdrawal("wth_ok", "pro1", 50_000);
    const clearingBefore = await getAccountBalanceKobo(db, paystackClearing.accountId);

    assert.equal(await startTransfer(db, "wth_ok"), "processing");
    assert.equal(await statusOf("wth_ok"), "processing");
    assert.equal(await settleTransfer(db, "wth_ok"), "processing"); // Paystack still pending

    verifyResult = {status: "success", transferCode: "TRF_1", feeKobo: 5_375};
    assert.equal(await settleTransfer(db, "wth_ok"), "completed");
    assert.equal(await settleTransfer(db, "wth_ok"), "completed"); // replayed webhook: no-op

    const w = await wallet("pro1");
    assert.equal(w.balance, 30_000);
    assert.equal(w.pendingBalance, 0);
    assert.equal(w.totalWithdrawn, 50_000);
    assert.equal(await getAccountBalanceKobo(db, payoutsInTransit.accountId), 0);
    assert.equal(await getAccountBalanceKobo(db, paystackClearing.accountId), clearingBefore - 5_000_000 - 5_375);
    assert.equal(await getAccountBalanceKobo(db, paystackFees.accountId), 5_375);
  });

  it("returns the money when the transfer fails", async () => {
    await db.collection("wallets").doc("pro2").set({balance: 20_000});
    await requestWithdrawal("wth_fail", "pro2", 20_000);
    await startTransfer(db, "wth_fail");
    verifyResult = {status: "failed", transferCode: "TRF_1", feeKobo: 0};
    assert.equal(await settleTransfer(db, "wth_fail"), "failed");
    const w = await wallet("pro2");
    assert.equal(w.balance, 20_000);
    assert.equal(w.pendingBalance, 0);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("pro2")), 2_000_000);
  });

  it("returns the money when a paid transfer is later reversed", async () => {
    await db.collection("wallets").doc("pro3").set({balance: 10_000});
    await requestWithdrawal("wth_rev", "pro3", 10_000);
    await startTransfer(db, "wth_rev");
    verifyResult = {status: "success", transferCode: "TRF_1", feeKobo: 0};
    await settleTransfer(db, "wth_rev");
    verifyResult = {status: "reversed", transferCode: "TRF_1", feeKobo: 0};
    assert.equal(await settleTransfer(db, "wth_rev"), "reversed");
    const w = await wallet("pro3");
    assert.equal(w.balance, 10_000);
    assert.equal(w.totalWithdrawn, 0);
  });

  it("keeps the money in transit when Paystack can't be reached, and retries once", async () => {
    await db.collection("wallets").doc("pro4").set({balance: 5_000});
    await requestWithdrawal("wth_err", "pro4", 5_000);
    initiateResult = new Error("network down");
    assert.equal(await startTransfer(db, "wth_err"), "transfer_error");
    assert.equal((await wallet("pro4")).pendingBalance, 5_000);

    initiateResult = {status: "pending", transferCode: "TRF_2", feeKobo: 0};
    const calls = initiateCalls;
    assert.equal(await startTransfer(db, "wth_err"), "processing");
    assert.equal(await startTransfer(db, "wth_err"), "processing"); // already sent: not sent again
    assert.equal(initiateCalls, calls + 1);
  });

  it("parks transfers that need an OTP", async () => {
    await db.collection("wallets").doc("pro5").set({balance: 5_000});
    await requestWithdrawal("wth_otp", "pro5", 5_000);
    initiateResult = {status: "otp", transferCode: "TRF_3", feeKobo: 0};
    assert.equal(await startTransfer(db, "wth_otp"), "awaiting_otp");
  });

  it("never sends a withdrawal still waiting for an admin", async () => {
    await db.collection("wallets").doc("pro6").set({balance: 5_000});
    await requestWithdrawal("wth_wait", "pro6", 5_000, "pending");
    const calls = initiateCalls;
    assert.equal(await startTransfer(db, "wth_wait"), "pending");
    assert.equal(initiateCalls, calls);
  });

  it("settles a pre-ledger withdrawal against the opening balance", async () => {
    await db.collection("wallets").doc("pro7").set({balance: 0, pendingBalance: 4_000});
    await db.collection("withdrawals").doc("wth_old").set({id: "wth_old", userId: "pro7", amount: 4_000, status: "processing", recipientCode: "RCP_test"});
    verifyResult = {status: "success", transferCode: "TRF_4", feeKobo: 0};
    assert.equal(await settleTransfer(db, "wth_old"), "completed");
    assert.equal((await wallet("pro7")).pendingBalance, 0);
  });
});

describe("event organiser payouts", () => {
  it("pays the organiser the subtotal once the event is settled, once", async () => {
    // A ₦10,000 ticket: ₦500 platform fee, ₦787.50 VAT, ₦11,287.50 paid into escrow.
    await db.runTransaction((t) => postJournal(db, t, {
      journalId: "paystack:charge:ticket_1",
      type: "ticket_payment",
      description: "Ticket",
      actor: {type: "system", id: "test"},
      entries: [
        {accountId: paystackClearing.accountId, direction: "debit", amountKobo: 1_128_750},
        {accountId: escrow.accountId, direction: "credit", amountKobo: 1_128_750},
      ],
    }));
    await db.collection("eventOrders").doc("EVO_1").set({
      eventId: "ev1", eventTitle: "Tech Meetup", providerId: "organiser", paymentStatus: "paid",
      grandTotal: 11_287.5, subtotal: 10_000, platformFee: 500, vat: 787.5, totalQuantity: 1,
      ledgerJournalId: "paystack:charge:ticket_1",
    });
    const escrowBefore = await getAccountBalanceKobo(db, escrow.accountId);

    assert.equal(await settleEventOrder(db, "EVO_1"), true);
    assert.equal(await settleEventOrder(db, "EVO_1"), false);
    assert.equal((await wallet("organiser")).heldEarnings, 10_000);
    assert.equal(await getAccountBalanceKobo(db, providerPendingAccount("organiser")), 1_000_000);
    assert.equal(await getAccountBalanceKobo(db, escrow.accountId), escrowBefore - 1_128_750);
    assert.ok(await getAccountBalanceKobo(db, vatPayable.accountId) >= 78_750);
    assert.ok(await getAccountBalanceKobo(db, commissionRevenue.accountId) >= 50_000);
  });

  it("keeps the books balanced", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });
});
