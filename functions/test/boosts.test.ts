// Paid boosts end to end on the emulator (spec 0009): the seller pays from their wallet,
// the money goes to advertising revenue and VAT, the product is boosted, and boosts stack.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {PLATFORM_ACCOUNTS, computeTrialBalance, getAccountBalanceKobo} from "../src/payments/ledger/index.js";
import {PRODUCT_BOOSTS} from "../src/payments/boosts.js";

const fft = functionsTest();
let db: Firestore;
const DAY = 24 * 60 * 60 * 1000;

/**
 * @param {string} uid The caller.
 * @param {object} data The request data.
 * @return {Promise<Record<string, unknown>>} purchaseBoost's result.
 */
function boost(uid: string, data: object): Promise<Record<string, unknown>> {
  return fft.wrap(fns.purchaseBoost as never)({data, auth: {uid, token: {}}} as never) as Promise<Record<string, unknown>>;
}
const wallet = async (uid: string) => Number((await db.collection("wallets").doc(uid).get()).data()?.balance) || 0;
const boostedUntil = async (id: string) => (await db.collection("products").doc(id).get()).data()?.boostedUntil?.toMillis?.() || 0;

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  await db.collection("users").doc("bs_seller").set({firstName: "B", lastName: "Seller", role: "provider"});
  await db.collection("users").doc("bs_other").set({firstName: "O", lastName: "Other", role: "provider"});
  await db.collection("products").doc("bs_p1").set({providerId: "bs_seller", title: "Fan", price: 30000, stock: 5, status: "active"});
  await db.collection("products").doc("bs_draft").set({providerId: "bs_seller", title: "Draft", price: 30000, stock: 5, status: "draft"});
});
beforeEach(async () => {
  const counters = await db.collection("rate_limits").get();
  await Promise.all(counters.docs.map((d) => d.ref.delete()));
});
after(() => fft.cleanup());

describe("buying a boost", () => {
  it("takes price + VAT from the seller's wallet and books it as advertising revenue and VAT", async () => {
    await db.collection("wallets").doc("bs_seller").set({userId: "bs_seller", balance: 10000});
    const revBefore = await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.advertisingRevenue.accountId);
    const vatBefore = await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.vatPayable.accountId);
    const before = Date.now();
    const res = await boost("bs_seller", {productId: "bs_p1", days: 7});
    assert.equal(res.total, 2150);
    assert.equal(await wallet("bs_seller"), 10000 - 2150);
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.advertisingRevenue.accountId) - revBefore, 200_000);
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.vatPayable.accountId) - vatBefore, 15_000);
    const until = await boostedUntil("bs_p1");
    assert.ok(until >= before + 7 * DAY && until <= Date.now() + 7 * DAY);
    const receipt = (await db.collection(PRODUCT_BOOSTS).doc(String(res.boostId)).get()).data();
    assert.equal(receipt?.providerId, "bs_seller");
    assert.equal(receipt?.days, 7);
  });

  it("adds the days after a boost that is still running", async () => {
    const first = await boostedUntil("bs_p1");
    await boost("bs_seller", {productId: "bs_p1", days: 7});
    assert.equal(await boostedUntil("bs_p1"), first + 7 * DAY);
  });

  it("refuses someone else's product, a hidden product, odd lengths and too little money", async () => {
    await db.collection("wallets").doc("bs_other").set({userId: "bs_other", balance: 50000});
    await assert.rejects(boost("bs_other", {productId: "bs_p1", days: 7}), /your own products/);
    await assert.rejects(boost("bs_seller", {productId: "bs_draft", days: 7}), /on sale in your store/);
    await assert.rejects(boost("bs_seller", {productId: "bs_p1", days: 14}), /7-day or 30-day/);
    await assert.rejects(boost("bs_seller", {productId: "bs_p1", days: 30}), /costs ₦6,450.*has ₦5,700/);
    assert.equal(await wallet("bs_seller"), 10000 - 2 * 2150);
  });

  it("stops at the furthest a product can be boosted ahead", async () => {
    await db.collection("wallets").doc("bs_seller").set({userId: "bs_seller", balance: 100000}, {merge: true});
    await db.collection("platform_settings").doc("boosts").set({maxDaysAhead: 30});
    try {
      await assert.rejects(boost("bs_seller", {productId: "bs_p1", days: 30}), /at most 30 days ahead/);
    } finally {
      await db.collection("platform_settings").doc("boosts").delete();
    }
  });
});

describe("books", () => {
  it("the trial balance still balances", async () => {
    assert.equal((await computeTrialBalance(db)).balanced, true);
  });
});
