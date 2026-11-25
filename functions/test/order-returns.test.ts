// Returns window end to end on the emulator (spec 0009, Phase 3 item 11): delivery keeps the
// seller's money in escrow for the window, a return is refunded from it once the item is back
// (faults in full, change of mind without the delivery fee), and advanceOrders runs every
// returns deadline exactly once.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import {getFirestore, Firestore, Timestamp} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {computeTrialBalance} from "../src/payments/ledger/index.js";
import {DAY, HOUR} from "../src/payments/order-rules.js";
import {advanceOrders} from "../src/payments/order-scheduler.js";

const fft = functionsTest();
let db: Firestore;

const BUYER = "rt_buyer";
const SELLER = "rt_seller";
const ADMIN = "rt_admin";
const PRODUCT = "rt_drill";
const address = {fullName: "Ada Buyer", phone: "08000000000", street: "1 Lagos Rd", city: "Lagos", state: "Lagos"};

/**
 * @param {unknown} fn The exported callable.
 * @param {string} uid The caller.
 * @param {object} data The request data.
 * @return {Promise<Record<string, unknown>>} The result.
 */
function call(fn: unknown, uid: string, data: object): Promise<Record<string, unknown>> {
  return fft.wrap(fn as never)({data, auth: {uid, token: uid === ADMIN ? {admin: true} : {}}} as never) as Promise<Record<string, unknown>>;
}
const order = async (id: unknown) => (await db.collection("product_orders").doc(String(id)).get()).data() || {};
const wallet = async (uid: string) => (await db.collection("wallets").doc(uid).get()).data() || {};
const product = async () => (await db.collection("products").doc(PRODUCT).get()).data() || {};
const ms = (v: unknown) => (v as Timestamp).toMillis();
const photo = (id: string, uid: string) => `https://firebasestorage.googleapis.com/v0/b/demo/o/product_returns%2F${id}%2F${uid}%2Fp.jpg?alt=media`;
const realPost = axios.post;

/**
 * Two drills (₦24,000) from the wallet, accepted by the seller, then delivered: the buyer confirms.
 * @param {object} opts withFee: make it a delivery with a ₦2,000 delivery fee inside the total.
 * @return {Promise<string>} The order id.
 */
async function delivered(opts: {withFee?: boolean} = {}): Promise<string> {
  const r = await call(fns.placeProductOrder, BUYER, {
    items: [{productId: PRODUCT, variantId: null, quantity: 2}], couponCode: null, deliveryOption: "pickup",
    shippingAddress: address, paymentMethod: "wallet",
  });
  const id = String(r.orderId);
  if (opts.withFee) await db.collection("product_orders").doc(id).update({deliveryOption: "standard_delivery", shippingFee: 2000});
  await call(fns.acceptProductOrder, SELLER, {orderId: id});
  await call(fns.confirmProductOrderReceived, BUYER, {orderId: id});
  return id;
}

/**
 * Take a delivered order through an accepted return to "return_shipped".
 * @param {string} id The order.
 * @param {string} reason The return reason.
 */
async function returnedAndSent(id: string, reason: string): Promise<void> {
  await call(fns.requestOrderReturn, BUYER, {orderId: id, reason, details: "The chuck is cracked", images: [photo(id, BUYER)]});
  await call(fns.respondToReturn, SELLER, {orderId: id, accept: true, note: "Send it to 2 Ikeja Way"});
  await call(fns.markReturnSent, BUYER, {orderId: id, courierName: "GIG", trackingNumber: "GIG-R1"});
}

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  await db.collection("platform_settings").doc("marketplace").set({minOrderAmount: 0}, {merge: true});
  await db.collection("platform_settings").doc("orders").delete();
  await db.collection("platform_settings").doc("returns").set({windowDays: 7});
  await db.collection("users").doc(BUYER).set({firstName: "Ada", lastName: "B", email: "ada@example.com", role: "client"});
  await db.collection("users").doc(SELLER).set({firstName: "Sola", lastName: "S", email: "sola@example.com", role: "provider"});
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = async () => ({data: {status: true, data: {access_code: "ac", authorization_url: "https://checkout.paystack.test/x"}}});
});
beforeEach(async () => {
  await db.collection("wallets").doc(BUYER).set({userId: BUYER, balance: 500000, totalSpending: 0});
  await db.collection("products").doc(PRODUCT).set({
    providerId: SELLER, providerName: "Sola Tools", title: "Drill", price: 12000, stock: 20, soldCount: 0, status: "active", categoryId: "cat_tools",
  });
  const counters = await db.collection("rate_limits").get();
  await Promise.all(counters.docs.map((d) => d.ref.delete()));
  // Park earlier tests' open orders so a run of the scheduler only acts on this test's own.
  const open = await db.collection("product_orders").where("providerId", "==", SELLER).get();
  await Promise.all(open.docs.filter((d) => !["completed", "cancelled", "returned", "disputed"].includes(d.data().deliveryStatus))
    .map((d) => d.ref.update({deliveryStatus: "test_parked", reminderAt: null})));
});
after(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = realPost;
  await db.collection("platform_settings").doc("returns").delete();
  fft.cleanup();
});

describe("delivery", () => {
  it("opens the return window and keeps the money in escrow", async () => {
    const heldBefore = Number((await wallet(SELLER)).heldEarnings) || 0;
    const t0 = Date.now();
    const id = await delivered();
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.paymentStatus, o.deliveredBy], ["delivered", "escrow_held", "buyer_confirmed"]);
    assert.ok(ms(o.returnWindowEndsAt) >= t0 + 7 * DAY && ms(o.returnWindowEndsAt) <= Date.now() + 7 * DAY);
    assert.equal(o.reminderKind, "return_window_1d");
    assert.equal(ms(o.reminderAt), ms(o.returnWindowEndsAt) - DAY);
    assert.equal(o.items[0].returnable, true, "the line keeps whether it can be returned");
    assert.equal(Number((await wallet(SELLER)).heldEarnings) || 0, heldBefore, "the seller isn't paid yet");
    await assert.rejects(call(fns.confirmProductOrderReceived, BUYER, {orderId: id}), /already delivered/);
  });

  it("reminds the buyer a day before the window closes", async () => {
    const id = await delivered();
    const o = await order(id);
    assert.ok((await advanceOrders(db, ms(o.reminderAt) + 1000)).reminders >= 1);
    const after = await order(id);
    assert.deepEqual([after.deliveryStatus, after.reminderKind], ["delivered", null]);
  });
});

describe("keeping it", () => {
  it("pays the seller at once when the buyer keeps it, held 48h from delivery", async () => {
    const id = await delivered();
    await assert.rejects(call(fns.keepOrderItem, SELLER, {orderId: id}), /not your order/);
    await call(fns.keepOrderItem, BUYER, {orderId: id});
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.paymentStatus, o.escrowReleasedBy], ["completed", "escrow_released", "buyer_kept"]);
    const hold = (await db.collection("earning_holds").doc(String(o.settlementJournalId)).get()).data() || {};
    assert.ok(Math.abs(ms(hold.releaseAt) - (ms(o.deliveredAt) + 48 * HOUR)) < 5000, "48 hours from delivery");
  });

  it("pays the seller when the window closes, with no further hold", async () => {
    const id = await delivered();
    assert.equal((await advanceOrders(db)).windowClosed, 0, "not yet");
    // A real week on: the hold is measured on the real clock, so move the delivery back instead of the clock on.
    const now = Date.now();
    await db.collection("product_orders").doc(id).update({
      deliveredAt: Timestamp.fromMillis(now - 7 * DAY), returnWindowEndsAt: Timestamp.fromMillis(now - 1000),
    });
    assert.ok((await advanceOrders(db)).windowClosed >= 1);
    const done = await order(id);
    assert.deepEqual([done.deliveryStatus, done.escrowReleasedBy], ["completed", "return_window_closed"]);
    const hold = (await db.collection("earning_holds").doc(String(done.settlementJournalId)).get()).data() || {};
    assert.ok(ms(hold.releaseAt) <= Date.now() + 1000, "available at the next hold sweep");
  });

  it("pays the seller after a 4-star review, but not after a 2-star one", async () => {
    const good = await delivered();
    const r = await call(fns.submitProductReview, BUYER, {orderId: good, productId: PRODUCT, rating: 4, title: "", comment: "Works", images: []});
    assert.equal(r.released, true);
    assert.equal((await order(good)).escrowReleasedBy, "buyer_reviewed");

    const bad = await delivered();
    const r2 = await call(fns.submitProductReview, BUYER, {orderId: bad, productId: PRODUCT, rating: 2, title: "", comment: "Meh", images: []});
    assert.equal(r2.released, false);
    assert.equal((await order(bad)).deliveryStatus, "delivered", "an unhappy buyer can still return it");
  });
});

describe("a return", () => {
  it("for a fault: photos required, then refunded in full once it's back, and not put back on sale", async () => {
    const walletBefore = Number((await wallet(BUYER)).balance);
    const id = await delivered();
    await assert.rejects(call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "damaged", details: "The chuck is cracked"}), /at least one photo/);
    await assert.rejects(call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "damaged", details: "The chuck is cracked",
      images: ["https://evil.example/x.jpg"]}), /Upload the photos/);
    await call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "damaged", details: "The chuck is cracked", images: [photo(id, BUYER)]});
    let o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.returnRequest.status, o.returnRequest.shippedBy, o.returnRequest.fault], ["return_requested", "pending", "seller", true]);
    assert.ok(o.returnRespondBy);
    await assert.rejects(call(fns.submitProductReview, BUYER, {orderId: id, productId: PRODUCT, rating: 1, title: "", comment: "x", images: []}),
      /once it has been delivered/, "no review while a return is open");

    await assert.rejects(call(fns.respondToReturn, BUYER, {orderId: id, accept: true}), /not your order/);
    await call(fns.respondToReturn, SELLER, {orderId: id, accept: true, note: "Send it to 2 Ikeja Way"});
    o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.returnRequest.instructions, o.returnRespondBy], ["return_accepted", "Send it to 2 Ikeja Way", null]);
    await assert.rejects(call(fns.markReturnSent, BUYER, {orderId: id}), /tracking number/);
    await call(fns.markReturnSent, BUYER, {orderId: id, courierName: "GIG", trackingNumber: "GIG-R1"});
    assert.equal((await order(id)).deliveryStatus, "return_shipped");

    await call(fns.confirmReturnReceived, SELLER, {orderId: id});
    o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.paymentStatus, o.cancelReason, o.refundAmount, o.returnRequest.status],
      ["returned", "refunded", "returned:damaged", 24000, "refunded"]);
    assert.equal(Number((await wallet(BUYER)).balance), walletBefore, "every naira back");
    const p = await product();
    assert.deepEqual([p.stock, p.soldCount], [18, 0], "a damaged item isn't sold again, but doesn't count as sold");
  });

  it("for a change of mind: the seller answers nothing and confirms nothing, the buyer gets the items back, the seller keeps the delivery fee", async () => {
    const walletBefore = Number((await wallet(BUYER)).balance);
    const heldBefore = Number((await wallet(SELLER)).heldEarnings) || 0;
    const id = await delivered({withFee: true});
    await call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "changed_mind"});
    let o = await order(id);
    assert.equal(o.returnRequest.shippedBy, "buyer");

    assert.ok((await advanceOrders(db, ms(o.returnRespondBy) + 1000)).returnsAccepted >= 1);
    o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.returnRequest.acceptedBy], ["return_accepted", "system"]);
    await call(fns.markReturnSent, BUYER, {orderId: id, note: "Dropped at the shop"});
    o = await order(id);

    assert.equal((await advanceOrders(db)).returnsRefunded, 0, "not yet");
    assert.ok((await advanceOrders(db, ms(o.returnReceiveBy) + 1000)).returnsRefunded >= 1);
    o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.refundAmount, o.sellerKeptFee], ["returned", 22000, 2000]);
    assert.equal(Number((await wallet(BUYER)).balance), walletBefore - 2000);
    assert.equal((Number((await wallet(SELLER)).heldEarnings) || 0) - heldBefore, 2000);
    assert.equal((await product()).stock, 20, "back on sale");
  });

  it("can't be for a change of mind on a non-returnable item, but can for a fault", async () => {
    await db.collection("products").doc(PRODUCT).update({returnable: false});
    const id = await delivered();
    assert.equal((await order(id)).items[0].returnable, false);
    await assert.rejects(call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "changed_mind"}), /can't be returned for a change of mind/);
    await call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "wrong_item", details: "It's the 12V, not the 18V", images: [photo(id, BUYER)]});
    assert.equal((await order(id)).deliveryStatus, "return_requested");
  });

  it("can't be asked for after the window", async () => {
    const id = await delivered();
    await db.collection("product_orders").doc(id).update({returnWindowEndsAt: Timestamp.fromMillis(Date.now() - 1000)});
    await assert.rejects(call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "changed_mind"}), /window closed/);
  });

  it("lapses when the buyer never sends it back, and the seller is paid", async () => {
    const id = await delivered();
    await call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "changed_mind"});
    await call(fns.respondToReturn, SELLER, {orderId: id, accept: true});
    const o = await order(id);
    assert.ok((await advanceOrders(db, ms(o.returnSendBy) + 1000)).returnsLapsed >= 1);
    const done = await order(id);
    assert.deepEqual([done.deliveryStatus, done.escrowReleasedBy, done.returnRequest.status], ["completed", "return_lapsed", "lapsed"]);
  });

  it("is withdrawn when the buyer keeps the item after all", async () => {
    const id = await delivered();
    await call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "changed_mind"});
    await call(fns.keepOrderItem, BUYER, {orderId: id});
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.returnRequest.status], ["completed", "withdrawn"]);
  });

  it("goes to support when the seller refuses; support can refund from there", async () => {
    const walletBefore = Number((await wallet(BUYER)).balance);
    const id = await delivered();
    await call(fns.requestOrderReturn, BUYER, {orderId: id, reason: "not_as_described", details: "It doesn't turn on", images: [photo(id, BUYER)]});
    await assert.rejects(call(fns.respondToReturn, SELLER, {orderId: id, accept: false}), /Say why/);
    await call(fns.respondToReturn, SELLER, {orderId: id, accept: false, note: "It worked when I tested it on dispatch"});
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.disputedFrom, o.disputeCategory], ["disputed", "return_requested", "return_refused"]);
    assert.equal(o.disputeEvidenceImages.length, 1, "the buyer's photos go to support");
    await call(fns.adminSettleProductOrder, ADMIN, {orderId: id, resolution: "refund", notes: "Faulty on video"});
    assert.equal(Number((await wallet(BUYER)).balance), walletBefore);
  });

  it("goes to support when what came back is wrong", async () => {
    const id = await delivered();
    await returnedAndSent(id, "damaged");
    await assert.rejects(call(fns.confirmReturnReceived, BUYER, {orderId: id}), /not your order/);
    await call(fns.reportReturnProblem, SELLER, {orderId: id, note: "The box came back empty"});
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.disputedFrom, o.disputeCategory, o.returnReceiveBy], ["disputed", "return_shipped", "return_problem", null]);
    await call(fns.adminSettleProductOrder, ADMIN, {orderId: id, resolution: "release", notes: "Seller's video shows an empty box"});
    assert.equal((await order(id)).paymentStatus, "escrow_released");
  });
});

describe("with returns off", () => {
  it("pays the seller on delivery as before", async () => {
    await db.collection("platform_settings").doc("returns").set({windowDays: 0});
    try {
      const id = await delivered();
      const o = await order(id);
      assert.deepEqual([o.deliveryStatus, o.paymentStatus, o.escrowReleasedBy], ["completed", "escrow_released", "buyer_confirmed"]);
    } finally {
      await db.collection("platform_settings").doc("returns").set({windowDays: 7});
    }
  });
});

describe("the books", () => {
  it("still balance", async () => {
    assert.equal((await computeTrialBalance(db)).balanced, true);
  });
});
