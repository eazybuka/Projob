// Team buying ("Team up") end to end on the emulator (spec 0009): start and join a team, the
// orders wait until it is full, card members hold a place until they pay, a team that
// doesn't fill in time is refunded (once), and nothing ships before the team is full.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import {getFirestore, Firestore, Timestamp} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {computeTrialBalance} from "../src/payments/ledger/index.js";
import {fulfillPayment} from "../src/payments/fulfillment.js";
import {toPaystackTransaction} from "../src/payments/paystack/client.js";
import {GROUP_BUYS, expireDueTeams} from "../src/payments/team-buys.js";
import {cancelUnpaidOrder, refundTeamOrder} from "../src/payments/marketplace.js";
import {startProductCardRefund} from "../src/payments/marketplace-card-refunds.js";
import {setPaystackRefundApi} from "../src/payments/event-refunds.js";
import {PLATFORM_ACCOUNTS, getAccountBalanceKobo} from "../src/payments/ledger/index.js";

const fft = functionsTest();
let db: Firestore;

/**
 * @param {unknown} fn The exported callable.
 * @param {string} uid The caller.
 * @param {object} data The request data.
 * @return {Promise<Record<string, unknown>>} The result.
 */
function call(fn: unknown, uid: string, data: object): Promise<Record<string, unknown>> {
  return fft.wrap(fn as never)({data, auth: {uid, token: {}}} as never) as Promise<Record<string, unknown>>;
}
const address = {fullName: "Team Buyer", phone: "08000000000", street: "1 Lagos Rd", city: "Lagos", state: "Lagos"};
const teamBuy = (buyer: string, team: object, extra: object = {}) => call(fns.placeProductOrder, buyer, {
  items: [{productId: "tb_blender", variantId: null, quantity: 1}],
  couponCode: null, deliveryOption: "pickup", shippingAddress: address, paymentMethod: "wallet", team, ...extra,
});
const order = async (id: unknown) => (await db.collection("product_orders").doc(String(id)).get()).data() || {};
const group = async (id: unknown) => (await db.collection(GROUP_BUYS).doc(String(id)).get()).data() || {};
const wallet = async (uid: string) => Number((await db.collection("wallets").doc(uid).get()).data()?.balance) || 0;
const stock = async () => Number((await db.collection("products").doc("tb_blender").get()).data()?.stock);
const paid = (amountKobo: number) => async (reference: string) =>
  toPaystackTransaction({reference, status: "success", amount: amountKobo, currency: "NGN", fees: 0});
const realPost = axios.post;

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  // The ₦10,000 minimum stays on: team orders (₦8,000 here) are exempt from it.
  await db.collection("platform_settings").doc("marketplace").set({minOrderAmount: 10000}, {merge: true});
  // These tests pay the seller on delivery; the returns window has its own (order-returns.test.ts).
  await db.collection("platform_settings").doc("returns").set({windowDays: 0});
  for (const uid of ["tb_seller", "tb_a", "tb_b", "tb_c", "tb_d"]) {
    await db.collection("users").doc(uid).set({firstName: uid.toUpperCase(), lastName: "T", email: `${uid}@example.com`, role: uid === "tb_seller" ? "provider" : "client"});
    await db.collection("wallets").doc(uid).set({userId: uid, balance: 100000, totalSpending: 0});
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = async () => ({data: {status: true, data: {access_code: "ac", authorization_url: "https://checkout.paystack.test/x"}}});
});
beforeEach(async () => {
  await db.collection("products").doc("tb_blender").set({
    providerId: "tb_seller", providerName: "Seller", title: "Blender", price: 10000, stock: 50, status: "active", hasVariants: false,
  });
  await call(fns.setTeamBuy, "tb_seller", {productId: "tb_blender", teamPrice: 8000, teamSize: 2});
  const counters = await db.collection("rate_limits").get();
  await Promise.all(counters.docs.map((d) => d.ref.delete()));
});
after(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = realPost;
  fft.cleanup();
});

describe("setting a team price", () => {
  it("is for the product's seller only, and can be switched off", async () => {
    await assert.rejects(call(fns.setTeamBuy, "tb_a", {productId: "tb_blender", teamPrice: 8000, teamSize: 2}), /your own products/);
    await assert.rejects(call(fns.setTeamBuy, "tb_seller", {productId: "tb_blender", teamPrice: 9900, teamSize: 2}), /10% off/);
    await call(fns.setTeamBuy, "tb_seller", {productId: "tb_blender", off: true});
    await assert.rejects(teamBuy("tb_a", {mode: "start"}), /doesn't have a team price/);
  });
});

describe("a team of two paid from wallets", () => {
  it("waits for the second member, then both orders go ahead", async () => {
    const first = await teamBuy("tb_a", {mode: "start"});
    const gid = first.groupId;
    assert.equal((await order(first.orderId)).totalAmount, 8000);
    assert.equal((await order(first.orderId)).deliveryStatus, "awaiting_team");
    assert.deepEqual([(await group(gid)).reserved, (await group(gid)).paid, (await group(gid)).status], [1, 1, "forming"]);
    assert.equal((await group(gid)).leaderName, "TB_A");
    // Nothing can be delivered before the team is full.
    await assert.rejects(call(fns.confirmProductOrderReceived, "tb_a", {orderId: String(first.orderId)}), /hasn't gone ahead/);

    await assert.rejects(teamBuy("tb_a", {mode: "join", groupId: gid}), /already in this team/);
    const second = await teamBuy("tb_b", {mode: "join", groupId: gid});
    assert.equal((await group(gid)).status, "complete");
    assert.equal((await order(first.orderId)).deliveryStatus, "order_placed");
    assert.equal((await order(second.orderId)).deliveryStatus, "order_placed");
    await assert.rejects(teamBuy("tb_c", {mode: "join", groupId: gid}), /closed/);
    for (const [o, b] of [[first.orderId, "tb_a"], [second.orderId, "tb_b"]]) await call(fns.confirmProductOrderReceived, String(b), {orderId: String(o)});
  });

  it("refuses coupons and products with options", async () => {
    await assert.rejects(teamBuy("tb_a", {mode: "start"}, {couponCode: "SAVE10"}), /Coupons can't be used/);
    await assert.rejects(call(fns.placeProductOrder, "tb_a", {
      items: [{productId: "tb_blender", variantId: "v1", quantity: 1}], deliveryOption: "pickup", shippingAddress: address,
      paymentMethod: "wallet", team: {mode: "start"},
    }), /without options/);
  });

  it("is one unit per member", async () => {
    await assert.rejects(call(fns.placeProductOrder, "tb_a", {
      items: [{productId: "tb_blender", variantId: null, quantity: 5}], deliveryOption: "pickup", shippingAddress: address,
      paymentMethod: "wallet", team: {mode: "start"},
    }), /one unit; each team member buys their own/);
  });
});

describe("a team of three with a card member", () => {
  it("holds the card member's place, then fills when the card payment lands", async () => {
    await call(fns.setTeamBuy, "tb_seller", {productId: "tb_blender", teamPrice: 8000, teamSize: 3});
    const a = await teamBuy("tb_a", {mode: "start"});
    const gid = a.groupId;
    const b = await teamBuy("tb_b", {mode: "join", groupId: gid}, {paymentMethod: "paystack"});
    const c = await teamBuy("tb_c", {mode: "join", groupId: gid});
    assert.deepEqual([(await group(gid)).reserved, (await group(gid)).paid, (await group(gid)).status], [3, 2, "forming"]);
    await assert.rejects(teamBuy("tb_d", {mode: "join", groupId: gid}), /full/);

    await fulfillPayment(db, String(b.reference), "webhook", paid(800_000));
    assert.equal((await group(gid)).status, "complete");
    for (const o of [a, b, c]) assert.equal((await order(o.orderId)).deliveryStatus, "order_placed");
    for (const [o, buyer] of [[a, "tb_a"], [b, "tb_b"], [c, "tb_c"]] as const) {
      await call(fns.confirmProductOrderReceived, buyer, {orderId: String(o.orderId)});
    }
  });

  it("gives an abandoned card member's place back", async () => {
    await call(fns.setTeamBuy, "tb_seller", {productId: "tb_blender", teamPrice: 8000, teamSize: 3});
    const a = await teamBuy("tb_a", {mode: "start"});
    const b = await teamBuy("tb_b", {mode: "join", groupId: a.groupId}, {paymentMethod: "paystack"});
    assert.equal((await group(a.groupId)).reserved, 2);
    const abandoned = async (reference: string) => toPaystackTransaction({reference, status: "abandoned", amount: 800_000, currency: "NGN", fees: 0});
    await fulfillPayment(db, String(b.reference), "webhook", abandoned);
    assert.equal((await group(a.groupId)).reserved, 1);
    assert.equal((await order(b.orderId)).paymentStatus, "payment_failed");
    // Leave the team to expire in the next test's sweep.
  });
});

describe("a team that doesn't fill in time", () => {
  it("refunds members who paid (once), gives stock back and cancels unpaid checkouts", async () => {
    await call(fns.setTeamBuy, "tb_seller", {productId: "tb_blender", teamPrice: 8000, teamSize: 3});
    const before = await wallet("tb_d");
    const stockBefore = await stock();
    const a = await teamBuy("tb_d", {mode: "start"});
    const b = await teamBuy("tb_c", {mode: "join", groupId: a.groupId}, {paymentMethod: "paystack"});
    assert.equal(await wallet("tb_d"), before - 8000);
    assert.equal(await stock(), stockBefore - 1);

    await db.collection(GROUP_BUYS).doc(String(a.groupId)).update({expiresAt: Timestamp.fromMillis(Date.now() - 1000)});
    assert.ok(await expireDueTeams(db, refundTeamOrder, cancelUnpaidOrder, (id) => startProductCardRefund(db, id)) >= 1);
    assert.equal((await group(a.groupId)).status, "failed");
    assert.equal(await wallet("tb_d"), before);
    assert.equal(await stock(), stockBefore);
    assert.equal((await order(a.orderId)).paymentStatus, "refunded");
    assert.equal((await order(a.orderId)).refundReason, "team_not_filled");
    assert.equal((await order(b.orderId)).paymentStatus, "payment_failed");

    // Running again changes nothing.
    await expireDueTeams(db, refundTeamOrder, cancelUnpaidOrder, (id) => startProductCardRefund(db, id));
    assert.equal(await wallet("tb_d"), before);

    // A card payment that lands after the team closed is flagged for a refund, not fulfilled.
    const late = await fulfillPayment(db, String(b.reference), "webhook", paid(800_000));
    assert.equal(late.status, "flagged");
  });
});

describe("a card member of a team that doesn't fill", () => {
  it("is refunded to the card through Paystack, not the wallet", async () => {
    const refunds: {reference: string; amountKobo: number}[] = [];
    setPaystackRefundApi({
      createRefund: async ({reference, amountKobo}) => {
        refunds.push({reference, amountKobo});
        return {id: "rf_1", status: "pending"};
      },
      fetchRefund: async () => ({id: "rf_1", status: "processed"}),
    });
    await call(fns.setTeamBuy, "tb_seller", {productId: "tb_blender", teamPrice: 8000, teamSize: 2});
    const walletBefore = await wallet("tb_c");
    const a = await teamBuy("tb_c", {mode: "start"}, {paymentMethod: "paystack"});
    await fulfillPayment(db, String(a.reference), "webhook", paid(800_000));
    assert.equal((await order(a.orderId)).paymentStatus, "escrow_held");
    const inTransitBefore = await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.refundsInTransit.accountId);

    await db.collection(GROUP_BUYS).doc(String(a.groupId)).update({expiresAt: Timestamp.fromMillis(Date.now() - 1000)});
    await expireDueTeams(db, refundTeamOrder, cancelUnpaidOrder, (id) => startProductCardRefund(db, id));
    const o = await order(a.orderId);
    assert.equal(o.refundMethod, "card");
    assert.deepEqual(refunds, [{reference: String(a.reference), amountKobo: 800_000}]);
    assert.equal(o.cardRefund.status, "processing");
    assert.equal(await wallet("tb_c"), walletBefore); // nothing went to the wallet
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.refundsInTransit.accountId) - inTransitBefore, 800_000);

    // Paystack confirms (webhook or sweep): the money leaves "refunds in transit".
    const {settleProductCardRefund} = await import("../src/payments/marketplace-card-refunds.js");
    assert.equal(await settleProductCardRefund(db, String(a.orderId)), "refunded");
    assert.equal((await order(a.orderId)).cardRefund.status, "refunded");
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.refundsInTransit.accountId), inTransitBefore);
  });

  it("falls back to the wallet when the card can't be refunded after every retry", async () => {
    setPaystackRefundApi({
      createRefund: async () => {
        throw new Error("Transaction has been fully reversed");
      },
      fetchRefund: async () => ({id: null, status: "failed"}),
    });
    await call(fns.setTeamBuy, "tb_seller", {productId: "tb_blender", teamPrice: 8000, teamSize: 2});
    const walletBefore = await wallet("tb_d");
    const a = await teamBuy("tb_d", {mode: "start"}, {paymentMethod: "paystack"});
    await fulfillPayment(db, String(a.reference), "webhook", paid(800_000));
    await db.collection(GROUP_BUYS).doc(String(a.groupId)).update({expiresAt: Timestamp.fromMillis(Date.now() - 1000)});
    await expireDueTeams(db, refundTeamOrder, cancelUnpaidOrder, (id) => startProductCardRefund(db, id));
    for (let i = 0; i < 6; i++) await startProductCardRefund(db, String(a.orderId));
    const o = await order(a.orderId);
    assert.equal(o.cardRefund.status, "credited_to_wallet");
    assert.equal(await wallet("tb_d"), walletBefore + 8000);
  });
});

describe("books", () => {
  it("the trial balance still balances", async () => {
    assert.equal((await computeTrialBalance(db)).balanced, true);
  });
});
