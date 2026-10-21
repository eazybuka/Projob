// Wallet movement + earnings hold tests. Run with `npm run test:ledger`
// (Firestore emulator only).
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {Firestore, Timestamp, getFirestore} from "firebase-admin/firestore";
import {
  LEDGER_COLLECTIONS,
  LedgerError,
  PLATFORM_ACCOUNTS,
  computeTrialBalance,
  getAccountBalanceKobo,
  postJournal,
  providerPendingAccount,
  userWalletAccount,
} from "../src/payments/ledger/index.js";
import {EntryBuilder, MoneyMovement, historyRowId, moveMoney} from "../src/payments/wallets.js";
import {EARNING_HOLDS, recordEarningsHold, releaseDueHolds} from "../src/payments/holds.js";

const PROJECT_ID = "demo-easybuka-wallets";
const {escrow, paystackClearing, commissionRevenue} = PLATFORM_ACCOUNTS;
let db: Firestore;

/**
 * Run one movement in its own transaction.
 * @param {MoneyMovement} movement The movement.
 * @return {Promise<unknown>} The movement result.
 */
function move(movement: MoneyMovement) {
  return db.runTransaction((t) => moveMoney(db, t, movement), {maxAttempts: 50});
}

/**
 * Pay `naira` from a wallet into escrow.
 * @param {string} uid The payer.
 * @param {number} naira The amount.
 * @param {string} id A unique suffix for the journal id.
 * @return {MoneyMovement} The movement.
 */
function payToEscrow(uid: string, naira: number, id: string): MoneyMovement {
  return {
    journalId: `test:${id}:wallet_payment`,
    type: "wallet_payment",
    description: "Test wallet payment",
    actor: {type: "user", id: uid},
    entries: new EntryBuilder().debit(userWalletAccount(uid), naira * 100).credit(escrow.accountId, naira * 100).entries,
    wallets: [{uid, balanceDelta: -naira, counters: {totalSpending: naira}, record: {type: "test_payment", title: "Test"}}],
  };
}

before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  initializeApp({projectId: PROJECT_ID});
  db = getFirestore();
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {method: "DELETE"});
});

after(async () => {
  await db?.terminate();
});

describe("moveMoney", () => {
  it("opens a pre-ledger wallet at its legacy balance the first time it moves", async () => {
    await db.collection("wallets").doc("oldUser").set({userId: "oldUser", balance: 5000, totalSpending: 100});
    await move(payToEscrow("oldUser", 2000, "open-1"));

    const wallet = (await db.collection("wallets").doc("oldUser").get()).data();
    assert.equal(wallet?.balance, 3000);
    assert.equal(wallet?.totalSpending, 2100);
    assert.equal(wallet?.ledgerOpened, true);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("oldUser")), 300_000);

    const journal = (await db.collection(LEDGER_COLLECTIONS.journals).doc("test:open-1:wallet_payment").get()).data();
    assert.equal(journal?.refs.openingKobo, "500000");

    // Second movement: no second opening.
    await move(payToEscrow("oldUser", 1000, "open-2"));
    const second = (await db.collection(LEDGER_COLLECTIONS.journals).doc("test:open-2:wallet_payment").get()).data();
    assert.equal(second?.refs.openingKobo, undefined);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("oldUser")), 200_000);
  });

  it("opens only the part the ledger doesn't already hold (shadow-mode top-ups)", async () => {
    // A Phase 2 top-up credited both the ledger and the legacy wallet.
    await db.runTransaction((t) => postJournal(db, t, {
      journalId: "paystack:charge:shadow-topup",
      type: "wallet_topup",
      description: "Top-up",
      actor: {type: "system", id: "test"},
      entries: [
        {accountId: paystackClearing.accountId, direction: "debit", amountKobo: 50_000},
        {accountId: userWalletAccount("shadowUser"), direction: "credit", amountKobo: 50_000},
      ],
    }));
    await db.collection("wallets").doc("shadowUser").set({balance: 1500});

    await move(payToEscrow("shadowUser", 1500, "shadow"));
    const journal = (await db.collection(LEDGER_COLLECTIONS.journals).doc("test:shadow:wallet_payment").get()).data();
    assert.equal(journal?.refs.openingKobo, "100000");
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("shadowUser")), 0);
    assert.equal((await db.collection("wallets").doc("shadowUser").get()).data()?.balance, 0);
  });

  it("refuses an overdraft and writes nothing", async () => {
    await db.collection("wallets").doc("thinUser").set({balance: 500});
    await assert.rejects(move(payToEscrow("thinUser", 600, "thin")),
      (e: unknown) => e instanceof LedgerError && e.code === "insufficient_funds" && /Available: ₦500/.test(e.message));
    const wallet = (await db.collection("wallets").doc("thinUser").get()).data();
    assert.equal(wallet?.balance, 500);
    assert.equal(wallet?.ledgerOpened, undefined);
    assert.equal((await db.collection(LEDGER_COLLECTIONS.journals).doc("test:thin:wallet_payment").get()).exists, false);
  });

  it("does nothing on a replay of the same journal", async () => {
    await db.collection("wallets").doc("replayUser").set({balance: 1000});
    await move(payToEscrow("replayUser", 400, "replay"));
    const again = await move(payToEscrow("replayUser", 400, "replay")) as {alreadyPosted: boolean};
    assert.equal(again.alreadyPosted, true);
    assert.equal((await db.collection("wallets").doc("replayUser").get()).data()?.balance, 600);
  });

  it("writes a history row whose status a record can override", async () => {
    await db.collection("wallets").doc("pendingUser").set({balance: 2000});
    await move({
      ...payToEscrow("pendingUser", 500, "pending"),
      wallets: [{uid: "pendingUser", balanceDelta: -500, counters: {pendingBalance: 500},
        record: {type: "withdrawal", title: "Withdrawal Request", status: "pending"}}],
    });
    const rowId = historyRowId("test:pending:wallet_payment", "pendingUser");
    const row = (await db.collection("wallets").doc("pendingUser").collection("transactions").doc(rowId).get()).data();
    assert.equal(row?.status, "pending");
    assert.equal(row?.direction, "debit");
    assert.equal(row?.balanceBefore, 2000);
    assert.equal(row?.balanceAfter, 1500);
    assert.equal((await db.collection("wallets").doc("pendingUser").get()).data()?.pendingBalance, 500);
  });
});

describe("earnings hold", () => {
  it("holds a settlement for the provider, then releases it once", async () => {
    const journalId = "test:order-h1:settle";
    await db.runTransaction(async (t) => {
      await moveMoney(db, t, {
        journalId,
        type: "order_settlement",
        description: "Order h1 approved",
        actor: {type: "system", id: "test"},
        entries: new EntryBuilder()
          .debit(PLATFORM_ACCOUNTS.openingBalanceEquity.accountId, 100_000)
          .credit(providerPendingAccount("proUser"), 90_000)
          .credit(commissionRevenue.accountId, 10_000).entries,
        wallets: [{uid: "proUser", counters: {heldEarnings: 900, totalEarnings: 900},
          record: {type: "service_payout", title: "Payout", amount: 900, direction: "credit"}}],
      });
      recordEarningsHold(db, t, {journalId, providerId: "proUser", amountNaira: 900, orderId: "h1", description: "Payout for order h1"});
    });

    let wallet = (await db.collection("wallets").doc("proUser").get()).data();
    assert.equal(wallet?.balance, 0);
    assert.equal(wallet?.heldEarnings, 900);
    assert.equal(await getAccountBalanceKobo(db, providerPendingAccount("proUser")), 90_000);

    // Not due yet: nothing released.
    assert.equal(await releaseDueHolds(db), 0);

    await db.collection(EARNING_HOLDS).doc(journalId).update({releaseAt: Timestamp.fromMillis(Date.now() - 1000)});
    assert.equal(await releaseDueHolds(db), 1);
    assert.equal(await releaseDueHolds(db), 0);

    wallet = (await db.collection("wallets").doc("proUser").get()).data();
    assert.equal(wallet?.balance, 900);
    assert.equal(wallet?.heldEarnings, 0);
    assert.equal(await getAccountBalanceKobo(db, providerPendingAccount("proUser")), 0);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("proUser")), 90_000);
    assert.equal((await db.collection(EARNING_HOLDS).doc(journalId).get()).data()?.status, "released");
  });

  it("keeps the books balanced through all of the above", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });
});
