// Invite rewards and EazyBuka credit end to end on the emulator (spec 0009):
// codes, linking at sign-up, rewards on the friend's first delivered order,
// abuse limits, spending credit at checkout and getting it back on refunds.
// Runs in `test:ledger` with its own accounts; the trial balance is checked at the end.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {PLATFORM_ACCOUNTS, computeTrialBalance, getAccountBalanceKobo} from "../src/payments/ledger/index.js";
import {fulfillPayment} from "../src/payments/fulfillment.js";
import {toPaystackTransaction} from "../src/payments/paystack/client.js";
import {REWARD_CREDITS, attachReferral, rewardReferralForOrder} from "../src/referrals.js";

const fft = functionsTest();
let db: Firestore;

/**
 * @param {unknown} fn The exported callable.
 * @param {string} uid The caller.
 * @param {object} data The request data.
 * @param {boolean} isAdmin Call as an admin.
 * @return {Promise<Record<string, unknown>>} The result.
 */
function call(fn: unknown, uid: string, data: object, isAdmin = false): Promise<Record<string, unknown>> {
  return fft.wrap(fn as never)({data, auth: {uid, token: isAdmin ? {admin: true} : {}}} as never) as Promise<Record<string, unknown>>;
}

const address = {fullName: "Ref Buyer", phone: "08000000000", street: "1 Lagos Rd", city: "Lagos", state: "Lagos"};
const SETTINGS = {
  enabled: true, friendReward: 500, inviterReward: 700, minOrderAmount: 1000, maxRewardedFriends: 2,
  maxCreditPercent: 50, milestones: [{friends: 2, bonus: 300}],
};
const credit = async (uid: string) => Number((await db.collection(REWARD_CREDITS).doc(uid).get()).data()?.balance) || 0;
const order = async (id: string) => (await db.collection("product_orders").doc(id).get()).data() || {};
const customerCredit = () => getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.customerCredit.accountId);

/**
 * Buy one item.
 * @param {string} buyer The buyer.
 * @param {string} productId The product.
 * @param {object} extra paymentMethod, useCredit, quantity.
 * @return {Promise<Record<string, unknown>>} placeProductOrder's result.
 */
function buy(buyer: string, productId: string, extra: {paymentMethod?: string; useCredit?: boolean; quantity?: number} = {}) {
  return call(fns.placeProductOrder, buyer, {
    items: [{productId, variantId: null, quantity: extra.quantity || 1}],
    couponCode: null, deliveryOption: "pickup", shippingAddress: address,
    paymentMethod: extra.paymentMethod || "wallet", useCredit: extra.useCredit === true,
  });
}

/** Deliver an order (buyer confirms) and run the referral reward the trigger would. */
async function deliver(orderId: string, buyer: string) {
  await call(fns.confirmProductOrderReceived, buyer, {orderId});
  return rewardReferralForOrder(db, orderId);
}

const realPost = axios.post;

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  // These tests buy cheap items; the minimum checkout has its own tests.
  await db.collection("platform_settings").doc("marketplace").set({minOrderAmount: 0}, {merge: true});
  // These tests pay the seller on delivery; the returns window has its own (order-returns.test.ts).
  await db.collection("platform_settings").doc("returns").set({windowDays: 0});
  for (const uid of ["ref_inviter", "ref_friend", "ref_friend2", "ref_friend3", "ref_seller"]) {
    await db.collection("users").doc(uid).set({firstName: uid, lastName: "Test", email: `${uid}@example.com`, role: uid === "ref_seller" ? "provider" : "client"});
    await db.collection("wallets").doc(uid).set({userId: uid, balance: 100000, totalSpending: 0});
  }
  await db.collection("products").doc("ref_p_big").set({providerId: "ref_seller", providerName: "Seller", title: "Kettle", price: 2000, stock: 500, status: "active"});
  await db.collection("products").doc("ref_p_small").set({providerId: "ref_seller", providerName: "Seller", title: "Spoon", price: 300, stock: 500, status: "active"});
  await db.collection("products").doc("ref_p_inviter").set({providerId: "ref_inviter", providerName: "Inviter", title: "Pan", price: 5000, stock: 500, status: "active"});
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = async () => ({data: {status: true, data: {access_code: "ac", authorization_url: "https://checkout.paystack.test/x"}}});
});
beforeEach(async () => {
  await db.collection("platform_settings").doc("referrals").set(SETTINGS);
  const counters = await db.collection("rate_limits").get();
  await Promise.all(counters.docs.map((d) => d.ref.delete()));
});
after(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = realPost;
  await db.collection("platform_settings").doc("referrals").delete();
  fft.cleanup();
});

let inviterCode = "";

describe("invite codes", () => {
  it("are created once per user and stay the same", async () => {
    const first = await call(fns.getMyReferralCode, "ref_inviter", {});
    const again = await call(fns.getMyReferralCode, "ref_inviter", {});
    inviterCode = String(first.code);
    assert.match(inviterCode, /^EB-[A-Z2-9]{6}$/);
    assert.equal(again.code, inviterCode);
    assert.equal((await db.collection("referral_codes").doc(inviterCode).get()).data()?.uid, "ref_inviter");
  });

  it("link a new account to its inviter once, ignoring own, unknown and repeat codes", async () => {
    assert.equal(await attachReferral(db, "ref_inviter", inviterCode), null); // own code
    assert.equal(await attachReferral(db, "ref_friend", "EB-ZZZZZZ"), null); // unknown
    assert.equal(await attachReferral(db, "ref_friend", inviterCode.toLowerCase().replace("-", "")), "ref_inviter");
    assert.equal(await attachReferral(db, "ref_friend", inviterCode), null); // already linked
    assert.equal(await attachReferral(db, "ref_friend2", inviterCode), "ref_inviter");
    assert.equal(await attachReferral(db, "ref_friend3", inviterCode), "ref_inviter");
    const stats = await call(fns.getMyReferralCode, "ref_inviter", {});
    assert.equal(stats.invited, 3);
  });
});

describe("rewards", () => {
  it("pay nothing at sign-up, nor for a small order or one bought from the inviter", async () => {
    assert.equal(await credit("ref_friend"), 0);
    const small = await buy("ref_friend", "ref_p_small");
    assert.equal((await deliver(String(small.orderId), "ref_friend")).outcome, "not_qualifying");
    const fromInviter = await buy("ref_friend", "ref_p_inviter");
    assert.equal((await deliver(String(fromInviter.orderId), "ref_friend")).outcome, "not_qualifying");
    assert.equal(await credit("ref_friend"), 0);
    assert.equal((await db.collection("referrals").doc("ref_friend").get()).data()?.status, "signed_up");
  });

  it("wait while the programme is switched off", async () => {
    await db.collection("platform_settings").doc("referrals").set({...SETTINGS, enabled: false});
    const res = await buy("ref_friend", "ref_p_big");
    assert.equal((await deliver(String(res.orderId), "ref_friend")).outcome, "disabled");
    assert.equal((await db.collection("referrals").doc("ref_friend").get()).data()?.status, "signed_up");
  });

  it("credit both people when the friend's first qualifying order is delivered, once", async () => {
    const before = await customerCredit();
    const res = await buy("ref_friend", "ref_p_big");
    const r = await deliver(String(res.orderId), "ref_friend");
    assert.equal(r.outcome, "rewarded");
    assert.equal(await credit("ref_friend"), 500);
    assert.equal(await credit("ref_inviter"), 700);
    assert.equal(await customerCredit() - before, 120_000);
    assert.equal((await rewardReferralForOrder(db, String(res.orderId))).outcome, "already_done");
    assert.equal(await credit("ref_inviter"), 700);
  });

  it("add the milestone bonus at its step, and stop at the inviter's cap", async () => {
    const second = await buy("ref_friend2", "ref_p_big");
    assert.equal((await deliver(String(second.orderId), "ref_friend2")).outcome, "rewarded");
    assert.equal(await credit("ref_inviter"), 700 + 700 + 300);
    const profile = (await db.collection("referral_profiles").doc("ref_inviter").get()).data();
    assert.deepEqual(profile?.milestonesPaid, [2]);
    assert.equal(profile?.rewarded, 2);

    const third = await buy("ref_friend3", "ref_p_big");
    assert.equal((await deliver(String(third.orderId), "ref_friend3")).outcome, "cap_reached");
    assert.equal(await credit("ref_friend3"), 0);
    assert.equal(await credit("ref_inviter"), 1700);
  });
});

describe("spending credit", () => {
  it("takes up to the admin's share off a wallet checkout; the seller still gets full price", async () => {
    // ref_friend has 500 credit; the kettle is 2000, so up to 1000 may be credit.
    const walletBefore = Number((await db.collection("wallets").doc("ref_friend").get()).data()?.balance);
    const res = await buy("ref_friend", "ref_p_big", {useCredit: true});
    const o = await order(String(res.orderId));
    assert.equal(res.creditUsed, 500);
    assert.equal(o.creditAmount, 500);
    assert.equal(o.totalAmount, 1500);
    assert.equal(await credit("ref_friend"), 0);
    assert.equal(Number((await db.collection("wallets").doc("ref_friend").get()).data()?.balance), walletBefore - 1500);

    const before = await customerCredit();
    await call(fns.confirmProductOrderReceived, "ref_friend", {orderId: String(res.orderId)});
    const delivered = await order(String(res.orderId));
    assert.equal(delivered.payoutAmount, 2000 - Number(delivered.platformFee));
    assert.equal(before - await customerCredit(), 50_000);
  });

  it("can pay a whole checkout, with nothing charged", async () => {
    await db.collection("platform_settings").doc("referrals").set({...SETTINGS, maxCreditPercent: 100});
    // ref_inviter has 1700 credit; two spoons are 600.
    const res = await buy("ref_inviter", "ref_p_small", {paymentMethod: "paystack", useCredit: true, quantity: 2});
    assert.equal(res.totalAmount, 0);
    assert.equal(res.authorization_url, undefined);
    const o = await order(String(res.orderId));
    assert.equal(o.paymentStatus, "escrow_held");
    assert.equal(o.paymentMethod, "credit");
    assert.equal(await credit("ref_inviter"), 1100);
    await call(fns.confirmProductOrderReceived, "ref_inviter", {orderId: String(res.orderId)});
    assert.equal((await order(String(res.orderId))).paymentStatus, "escrow_released");
  });

  it("comes back when a card checkout is abandoned", async () => {
    const res = await buy("ref_inviter", "ref_p_big", {paymentMethod: "paystack", useCredit: true});
    assert.equal(res.creditUsed, 1000);
    assert.equal(await credit("ref_inviter"), 100);
    const notPaid = async (reference: string) => toPaystackTransaction({reference, status: "abandoned", amount: 100_000, currency: "NGN", fees: 0});
    await fulfillPayment(db, String(res.reference), "webhook", notPaid);
    assert.equal((await order(String(res.orderId))).paymentStatus, "payment_failed");
    assert.equal(await credit("ref_inviter"), 1100);
  });

  it("comes back when support refunds an order, before or after delivery", async () => {
    const a = await buy("ref_inviter", "ref_p_big", {useCredit: true});
    assert.equal(await credit("ref_inviter"), 100);
    await call(fns.adminSettleProductOrder, "ref_admin", {orderId: String(a.orderId), resolution: "refund", notes: "test"}, true);
    assert.equal(await credit("ref_inviter"), 1100);

    const b = await buy("ref_inviter", "ref_p_big", {useCredit: true});
    await call(fns.confirmProductOrderReceived, "ref_inviter", {orderId: String(b.orderId)});
    const before = await customerCredit();
    await call(fns.adminRefundDeliveredProductOrder, "ref_admin", {orderId: String(b.orderId), reason: "test"}, true);
    assert.equal(await credit("ref_inviter"), 1100);
    assert.equal(await customerCredit() - before, 100_000);
    assert.equal((await order(String(b.orderId))).paymentStatus, "refunded");
  });

  it("is never used unless asked for", async () => {
    const res = await buy("ref_inviter", "ref_p_small");
    assert.equal((await order(String(res.orderId))).creditAmount, 0);
    assert.equal(await credit("ref_inviter"), 1100);
    await call(fns.confirmProductOrderReceived, "ref_inviter", {orderId: String(res.orderId)});
  });
});

describe("books", () => {
  it("the trial balance still balances", async () => {
    const tb = await computeTrialBalance(db);
    assert.equal(tb.balanced, true);
  });
});
