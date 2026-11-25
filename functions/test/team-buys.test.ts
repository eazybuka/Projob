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
    assert.ok(await expireDueTeams(db, refundTeamOrder, cancelUnpaidOrder) >= 1);
    assert.equal((await group(a.groupId)).status, "failed");
    assert.equal(await wallet("tb_d"), before);
    assert.equal(await stock(), stockBefore);
    assert.equal((await order(a.orderId)).paymentStatus, "refunded");
    assert.equal((await order(a.orderId)).refundReason, "team_not_filled");
    assert.equal((await order(b.orderId)).paymentStatus, "payment_failed");

    // Running again changes nothing.
    await expireDueTeams(db, refundTeamOrder, cancelUnpaidOrder);
    assert.equal(await wallet("tb_d"), before);

    // A card payment that lands after the team closed is flagged for a refund, not fulfilled.
    const late = await fulfillPayment(db, String(b.reference), "webhook", paid(800_000));
    assert.equal(late.status, "flagged");
  });
});

describe("books", () => {
  it("the trial balance still balances", async () => {
    assert.equal((await computeTrialBalance(db)).balanced, true);
  });
});
