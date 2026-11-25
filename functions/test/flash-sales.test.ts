// Flash sales end to end on the emulator (spec 0009): a seller creates one, checkout charges the
// sale price only while it is live and never sells more units than offered, unpaid card checkouts
// give units back, the buyer is never charged more than they saw, and sales end on time.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import {getFirestore, Firestore, Timestamp} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {computeTrialBalance} from "../src/payments/ledger/index.js";
import {fulfillPayment} from "../src/payments/fulfillment.js";
import {toPaystackTransaction} from "../src/payments/paystack/client.js";
import {FLASH_SALES, endDueFlashSales} from "../src/payments/flash-sales.js";

const fft = functionsTest();
let db: Firestore;
const H = 60 * 60 * 1000;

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
const address = {fullName: "Flash Buyer", phone: "08000000000", street: "1 Lagos Rd", city: "Lagos", state: "Lagos"};
const buy = (buyer: string, quantity: number, extra: object = {}) => call(fns.placeProductOrder, buyer, {
  items: [{productId: "fs_kettle", variantId: null, quantity}],
  couponCode: null, deliveryOption: "pickup", shippingAddress: address, paymentMethod: "wallet", ...extra,
});
const sale = async (id: string) => (await db.collection(FLASH_SALES).doc(id).get()).data() || {};
const product = async () => (await db.collection("products").doc("fs_kettle").get()).data() || {};
const order = async (id: string) => (await db.collection("product_orders").doc(id).get()).data() || {};

/** Start a live sale of `quantity` kettles at ₦8,000 (created as scheduled, then moved to now). */
async function liveSale(quantity = 3): Promise<string> {
  const res = await call(fns.createFlashSale, "fs_seller", {
    productId: "fs_kettle", salePrice: 8000, quantity, startsAt: Date.now() + H, endsAt: Date.now() + 3 * H,
  });
  const id = String(res.id);
  const startsAt = Timestamp.fromMillis(Date.now() - 60_000);
  await db.collection(FLASH_SALES).doc(id).update({startsAt});
  await db.collection("products").doc("fs_kettle").update({"flashSale.startsAt": startsAt});
  return id;
}
const realPost = axios.post;

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  // These tests buy cheap items; the minimum checkout has its own tests.
  await db.collection("platform_settings").doc("marketplace").set({minOrderAmount: 0}, {merge: true});
  // These tests pay the seller on delivery; the returns window has its own (order-returns.test.ts).
  await db.collection("platform_settings").doc("returns").set({windowDays: 0});
  for (const uid of ["fs_seller", "fs_a", "fs_b", "fs_other"]) {
    await db.collection("users").doc(uid).set({firstName: uid, lastName: "T", email: `${uid}@example.com`, role: uid.endsWith("seller") || uid === "fs_other" ? "provider" : "client"});
    await db.collection("wallets").doc(uid).set({userId: uid, balance: 200000, totalSpending: 0});
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = async () => ({data: {status: true, data: {access_code: "ac", authorization_url: "https://checkout.paystack.test/x"}}});
});
beforeEach(async () => {
  await db.collection("products").doc("fs_kettle").set({
    providerId: "fs_seller", providerName: "Seller", title: "Kettle", price: 10000, stock: 100, status: "active", hasVariants: false,
  });
  const counters = await db.collection("rate_limits").get();
  await Promise.all(counters.docs.map((d) => d.ref.delete()));
});
after(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = realPost;
  fft.cleanup();
});

describe("creating a flash sale", () => {
  it("records the sale and copies its terms onto the product", async () => {
    const res = await call(fns.createFlashSale, "fs_seller", {productId: "fs_kettle", salePrice: 8000, quantity: 5, startsAt: Date.now(), endsAt: Date.now() + 2 * H});
    const s = await sale(String(res.id));
    assert.equal(s.status, "active");
    assert.equal(s.regularPrice, 10000);
    assert.equal(s.sold, 0);
    assert.equal((await product()).flashSale?.id, res.id);
  });

  it("is only for the product's own seller, and one at a time", async () => {
    const terms = {productId: "fs_kettle", salePrice: 8000, quantity: 5, startsAt: Date.now(), endsAt: Date.now() + 2 * H};
    await assert.rejects(call(fns.createFlashSale, "fs_other", terms), /your own products/);
    await call(fns.createFlashSale, "fs_seller", terms);
    await assert.rejects(call(fns.createFlashSale, "fs_seller", terms), /already has a flash sale/);
  });
});

describe("checkout during a flash sale", () => {
  it("charges the sale price and counts the units", async () => {
    const id = await liveSale(3);
    const res = await buy("fs_a", 2);
    const o = await order(String(res.orderId));
    assert.equal(o.totalAmount, 16000);
    assert.equal(o.items[0].flashSaleId, id);
    assert.equal(o.items[0].regularPrice, 10000);
    assert.equal((await sale(id)).sold, 2);
    await call(fns.confirmProductOrderReceived, "fs_a", {orderId: String(res.orderId)});
  });

  it("never sells more units than offered, even when buyers check out at once", async () => {
    const id = await liveSale(3);
    const results = await Promise.allSettled([buy("fs_a", 2), buy("fs_b", 2)]);
    const won = results.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<Record<string, unknown>>[];
    assert.equal(won.length, 1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.match(String(lost.reason?.message), /Only 1 of "Kettle" is left at the flash sale price/);
    assert.equal((await sale(id)).sold, 2);
    const winner = String(won[0].value.orderId);
    await call(fns.confirmProductOrderReceived, String((await order(winner)).buyerId), {orderId: winner});
  });

  it("charges the regular price once the sale has ended", async () => {
    const id = await liveSale(3);
    const past = Timestamp.fromMillis(Date.now() - 1000);
    await db.collection(FLASH_SALES).doc(id).update({endsAt: past});
    await db.collection("products").doc("fs_kettle").update({"flashSale.endsAt": past});
    const res = await buy("fs_a", 1);
    assert.equal((await order(String(res.orderId))).totalAmount, 10000);
    assert.equal((await sale(id)).sold, 0);
    await call(fns.confirmProductOrderReceived, "fs_a", {orderId: String(res.orderId)});
  });

  it("never charges more than the buyer was shown", async () => {
    await liveSale(3);
    await assert.rejects(buy("fs_a", 1, {expectedTotal: 7000}), /The total is now ₦8,000, not the ₦7,000 you saw/);
    const ok = await buy("fs_a", 1, {expectedTotal: 8000});
    await call(fns.confirmProductOrderReceived, "fs_a", {orderId: String(ok.orderId)});
  });

  it("gives the units back when a card checkout isn't paid", async () => {
    const id = await liveSale(3);
    const res = await buy("fs_a", 3, {paymentMethod: "paystack"});
    assert.equal((await sale(id)).sold, 3);
    await assert.rejects(buy("fs_b", 1), /sold out/);
    const notPaid = async (reference: string) => toPaystackTransaction({reference, status: "failed", amount: 2_400_000, currency: "NGN", fees: 0});
    await fulfillPayment(db, String(res.reference), "webhook", notPaid);
    assert.equal((await order(String(res.orderId))).paymentStatus, "payment_failed");
    assert.equal((await sale(id)).sold, 0);
  });
});

describe("ending a flash sale", () => {
  it("the seller can cancel it (not restart it); the product goes back to normal", async () => {
    const id = await liveSale(3);
    await assert.rejects(call(fns.cancelFlashSale, "fs_other", {saleId: id}), /isn't your flash sale/);
    await call(fns.cancelFlashSale, "fs_seller", {saleId: id});
    assert.equal((await sale(id)).status, "cancelled");
    assert.equal((await product()).flashSale, undefined);
    const res = await buy("fs_a", 1);
    assert.equal((await order(String(res.orderId))).totalAmount, 10000);
    await call(fns.confirmProductOrderReceived, "fs_a", {orderId: String(res.orderId)});
  });

  it("an admin can cancel any sale", async () => {
    const id = await liveSale(3);
    await call(fns.cancelFlashSale, "fs_admin", {saleId: id}, true);
    assert.match(String((await sale(id)).cancelledBy), /^admin:/);
  });

  it("closes on time", async () => {
    const id = await liveSale(3);
    await db.collection(FLASH_SALES).doc(id).update({endsAt: Timestamp.fromMillis(Date.now() - 1000)});
    assert.ok(await endDueFlashSales(db) >= 1);
    assert.equal((await sale(id)).status, "ended");
    assert.equal((await product()).flashSale, undefined);
  });
});

describe("books", () => {
  it("the trial balance still balances", async () => {
    assert.equal((await computeTrialBalance(db)).balanced, true);
  });
});
