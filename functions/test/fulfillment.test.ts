// Paystack webhook signature + fulfilment tests. Run with `npm run test:ledger`
// (Firestore emulator only). Paystack's API is replaced by a fake fetcher.
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "crypto";
import {initializeApp} from "firebase-admin/app";
import {FieldValue, Firestore, getFirestore} from "firebase-admin/firestore";
import {fulfillPayment, registerPurposeHandler} from "../src/payments/fulfillment.js";
import {makeWalletTopUpHandler} from "../src/payments/handlers/wallet-topup.js";
import {PaystackTransaction, TransactionFetcher, toPaystackTransaction} from "../src/payments/paystack/client.js";
import {isValidPaystackSignature} from "../src/payments/paystack/signature.js";
import {
  LEDGER_COLLECTIONS,
  PLATFORM_ACCOUNTS,
  computeTrialBalance,
  getAccountBalanceKobo,
  userWalletAccount,
} from "../src/payments/ledger/index.js";

const PROJECT_ID = "demo-easybuka-fulfillment";
let db: Firestore;
const credited: string[] = [];

/**
 * A fake Paystack that reports one transaction for every reference.
 * @param {Partial<PaystackTransaction>} over Fields to override on the charge.
 * @param {Function} onCall Called on every lookup.
 * @return {TransactionFetcher} The fetcher.
 */
function paystackSays(over: Partial<PaystackTransaction>, onCall: () => void = () => undefined): TransactionFetcher {
  return async (reference) => {
    onCall();
    return {
      ...toPaystackTransaction({reference, status: "success", amount: 0, currency: "NGN", fees: 0}),
      ...over,
      reference: over.reference || reference,
    };
  };
}

/**
 * Create a pending top-up payment record like initializeWalletTopUp does.
 * @param {string} reference The reference.
 * @param {string} userId The payer.
 * @param {number} naira The amount.
 */
async function pendingTopUp(reference: string, userId: string, naira: number) {
  await db.collection("payments").doc(reference).set({
    reference, userId, amount: naira, amountKobo: naira * 100,
    type: "wallet_topup", paymentType: "wallet_topup", purpose: "wallet_topup",
    status: "pending", createdAt: FieldValue.serverTimestamp(),
  });
}

before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  initializeApp({projectId: PROJECT_ID});
  db = getFirestore();
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {method: "DELETE"});
  registerPurposeHandler("wallet_topup", makeWalletTopUpHandler({
    onCredited: async (_uid, _amount, _balance, reference) => {
      credited.push(reference);
    },
  }));
});

after(async () => {
  await db?.terminate();
});

describe("Paystack webhook signature", () => {
  const secret = "sk_test_secret";
  const body = Buffer.from(JSON.stringify({event: "charge.success", data: {reference: "abc", amount: 500000}}));
  const sign = (b: Buffer, key = secret) => createHmac("sha512", key).update(b).digest("hex");

  it("accepts Paystack's signature over the exact body", () => {
    assert.equal(isValidPaystackSignature(body, sign(body), secret), true);
  });

  it("rejects a missing, wrong-key or tampered signature", () => {
    const tampered = Buffer.from(body.toString().replace("500000", "900000"));
    assert.equal(isValidPaystackSignature(body, undefined, secret), false);
    assert.equal(isValidPaystackSignature(body, sign(body, "sk_test_other"), secret), false);
    assert.equal(isValidPaystackSignature(tampered, sign(body), secret), false);
    assert.equal(isValidPaystackSignature(body, "deadbeef", secret), false);
  });
});

describe("fulfillPayment (wallet top-up)", () => {
  it("credits once when the webhook and the callback race", async () => {
    await pendingTopUp("topup_race", "raceUser", 5000);
    const fake = paystackSays({amountKobo: 500_000, feesKobo: 8_500});

    const results = await Promise.all([
      fulfillPayment(db, "topup_race", "webhook", fake),
      fulfillPayment(db, "topup_race", "callback", fake),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), ["already_fulfilled", "fulfilled"]);

    const wallet = (await db.collection("wallets").doc("raceUser").get()).data();
    assert.equal(wallet?.balance, 5000);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("raceUser")), 500_000);
    assert.deepEqual(credited.filter((r) => r === "topup_race"), ["topup_race"]);

    // A third, later call (e.g. the reconciler) changes nothing.
    const again = await fulfillPayment(db, "topup_race", "reconcile", fake);
    assert.equal(again.status, "already_fulfilled");
    assert.equal((await db.collection("wallets").doc("raceUser").get()).data()?.balance, 5000);

    const payment = (await db.collection("payments").doc("topup_race").get()).data();
    assert.equal(payment?.status, "success");
    assert.equal(payment?.paystackFeesKobo, 8_500);
  });

  it("books Paystack's fee as an expense out of clearing", async () => {
    const journal = (await db.collection(LEDGER_COLLECTIONS.journals).doc("paystack:charge:topup_race").get()).data();
    assert.equal(journal?.totalKobo, 508_500);
    assert.ok(journal?.entries.some((e: {accountId: string; direction: string; amountKobo: number}) =>
      e.accountId === PLATFORM_ACCOUNTS.paystackFees.accountId && e.direction === "debit" && e.amountKobo === 8_500));
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced);
  });

  it("flags, and does not credit, a charge for the wrong amount", async () => {
    await pendingTopUp("topup_short", "shortUser", 5000);
    const result = await fulfillPayment(db, "topup_short", "webhook", paystackSays({amountKobo: 100}));
    assert.equal(result.status, "flagged");
    const payment = (await db.collection("payments").doc("topup_short").get()).data();
    assert.equal(payment?.status, "flagged");
    assert.match(payment?.flaggedReason, /expected 500000/);
    assert.equal((await db.collection("wallets").doc("shortUser").get()).exists, false);

    // Once flagged, later deliveries leave it for a human.
    const later = await fulfillPayment(db, "topup_short", "callback", paystackSays({amountKobo: 500_000}));
    assert.equal(later.status, "flagged");
  });

  it("flags a charge in the wrong currency", async () => {
    await pendingTopUp("topup_usd", "usdUser", 5000);
    const result = await fulfillPayment(db, "topup_usd", "webhook", paystackSays({amountKobo: 500_000, currency: "USD"}));
    assert.equal(result.status, "flagged");
  });

  // PAY-10: a charge Paystack still reports as pending (or ongoing) isn't paid: nothing is
  // granted and the payment stays pending for the reconciler, which credits it once when Paystack
  // later reports success.
  it("leaves a pending charge pending, then credits it once when it succeeds", async () => {
    await pendingTopUp("topup_pending", "waitUser", 2500);
    for (const status of ["pending", "ongoing"]) {
      const result = await fulfillPayment(db, "topup_pending", "reconcile", paystackSays({status, amountKobo: 250_000}));
      assert.equal(result.status, "not_paid");
      assert.equal((await db.collection("payments").doc("topup_pending").get()).data()?.status, "pending");
      assert.equal((await db.collection("wallets").doc("waitUser").get()).exists, false);
    }
    const paid = await fulfillPayment(db, "topup_pending", "reconcile", paystackSays({amountKobo: 250_000}));
    assert.equal(paid.status, "fulfilled");
    const again = await fulfillPayment(db, "topup_pending", "reconcile", paystackSays({amountKobo: 250_000}));
    assert.equal(again.status, "already_fulfilled");
    assert.equal((await db.collection("wallets").doc("waitUser").get()).data()?.balance, 2500);
  });

  it("marks abandoned charges and grants nothing", async () => {
    await pendingTopUp("topup_abandoned", "quitUser", 2000);
    const result = await fulfillPayment(db, "topup_abandoned", "reconcile", paystackSays({status: "abandoned"}));
    assert.equal(result.status, "not_paid");
    assert.equal((await db.collection("payments").doc("topup_abandoned").get()).data()?.status, "abandoned");
    assert.equal((await db.collection("wallets").doc("quitUser").get()).exists, false);
  });

  it("does not credit twice a top-up the old flow already credited", async () => {
    await pendingTopUp("topup_legacy", "legacyUser", 3000);
    await db.collection("wallets").doc("legacyUser").set({balance: 3000});
    await db.collection("wallets").doc("legacyUser").collection("transactions").doc("topup_legacy").set({amount: 3000});
    const result = await fulfillPayment(db, "topup_legacy", "webhook", paystackSays({amountKobo: 300_000}));
    assert.equal(result.status, "fulfilled");
    assert.equal(result.result?.legacy, true);
    assert.equal((await db.collection("wallets").doc("legacyUser").get()).data()?.balance, 3000);
    assert.equal((await db.collection(LEDGER_COLLECTIONS.journals).doc("paystack:charge:topup_legacy").get()).exists, false);
  });

  it("flags an order payment the old top-up loophole already credited to a wallet", async () => {
    let granted = 0;
    registerPurposeHandler("test_order", async () => {
      granted++;
      return {result: {ok: true}};
    });
    await db.collection("payments").doc("svc_spent").set({userId: "spender", amount: 1000, purpose: "test_order", status: "pending"});
    await db.collection("wallets").doc("spender").collection("transactions").doc("svc_spent").set({amount: 1000});
    const result = await fulfillPayment(db, "svc_spent", "webhook", paystackSays({amountKobo: 100_000}));
    assert.equal(result.status, "flagged");
    assert.equal(granted, 0);
  });

  it("runs a purpose's onNotPaid hook once when the charge is abandoned", async () => {
    const cancelled: string[] = [];
    registerPurposeHandler("test_checkout", async () => ({result: {}}), {
      onNotPaid: async (_db, reference) => {
        cancelled.push(reference);
      },
    });
    await db.collection("payments").doc("mkt_gone").set({userId: "u2", amount: 500, purpose: "test_checkout", status: "pending"});
    await fulfillPayment(db, "mkt_gone", "reconcile", paystackSays({status: "abandoned"}));
    await fulfillPayment(db, "mkt_gone", "reconcile", paystackSays({status: "abandoned"}));
    assert.deepEqual(cancelled, ["mkt_gone"]);
  });

  it("ignores unknown references and purposes without a handler", async () => {
    assert.equal((await fulfillPayment(db, "nope", "webhook", paystackSays({}))).status, "unknown_reference");
    await db.collection("payments").doc("course_x").set({userId: "u", amount: 100, paymentType: "course", status: "pending"});
    assert.equal((await fulfillPayment(db, "course_x", "webhook", paystackSays({}))).status, "unsupported");
  });
});
