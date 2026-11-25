// Marketplace orders end to end on the emulator.
// LED-04: the delivery PIN releases the seller's money, so only the right PIN, from the order's own
// seller, for an order still in escrow, works, and only once. Wrong guesses are counted and lock
// the order. Runs last in `test:ledger` with its own accounts; every order it pays is released or
// left locked, and the trial balance is checked at the end.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import {FieldValue, getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {computeTrialBalance} from "../src/payments/ledger/index.js";
import {fulfillPayment} from "../src/payments/fulfillment.js";
import {toPaystackTransaction} from "../src/payments/paystack/client.js";

const fft = functionsTest();
let db: Firestore;

/**
 * Call a v2 callable as a signed-in user.
 * @param {unknown} fn The exported callable.
 * @param {string} uid The caller.
 * @param {object} data The request data.
 * @return {Promise<Record<string, unknown>>} The result.
 */
function call(fn: unknown, uid: string, data: object): Promise<Record<string, unknown>> {
  return fft.wrap(fn as never)({data, auth: {uid, token: {}}} as never) as Promise<Record<string, unknown>>;
}

const address = {fullName: "Dele Buyer", phone: "08000000000", street: "1 Lagos Rd", city: "Lagos", state: "Lagos"};

/** A wallet-paid order for one item from the PIN test seller; returns its id and PIN. */
async function paidOrder(): Promise<{orderId: string; pin: string}> {
  const res = await call(fns.placeProductOrder, "pin_buyer", {
    items: [{productId: "pin_p1", variantId: null, quantity: 1}],
    couponCode: null, deliveryOption: "pickup", shippingAddress: address, paymentMethod: "wallet",
  });
  const orderId = String(res.orderId);
  const order = (await db.collection("product_orders").doc(orderId).get()).data();
  assert.equal(order?.paymentStatus, "escrow_held");
  const pin = String((await db.collection("productOrderSecrets").doc(orderId).get()).data()?.deliveryPin || order?.deliveryPin);
  assert.match(pin, /^\d{4}$/);
  return {orderId, pin};
}
const status = async (orderId: string) => (await db.collection("product_orders").doc(orderId).get()).data() || {};

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  // These tests buy cheap items; the minimum checkout has its own tests.
  await db.collection("platform_settings").doc("marketplace").set({minOrderAmount: 0}, {merge: true});
  // These tests pay the seller on delivery; the returns window has its own (order-returns.test.ts).
  await db.collection("platform_settings").doc("returns").set({windowDays: 0});
  await db.collection("users").doc("pin_buyer").set({firstName: "Dele", lastName: "Buyer", email: "dele@example.com", role: "client"});
  await db.collection("users").doc("pin_seller").set({firstName: "Funmi", lastName: "Seller", email: "funmi@example.com", role: "provider"});
  await db.collection("users").doc("pin_other").set({firstName: "Tobi", lastName: "Other", email: "tobi@example.com", role: "provider"});
  await db.collection("wallets").doc("pin_buyer").set({userId: "pin_buyer", balance: 50000, totalSpending: 0});
  await db.collection("products").doc("pin_p1").set({
    providerId: "pin_seller", providerName: "Funmi Store", title: "Spanner", price: 2000, stock: 50, status: "active",
  });
});
beforeEach(async () => {
  const counters = await db.collection("rate_limits").get();
  await Promise.all(counters.docs.map((d) => d.ref.delete()));
});
after(async () => {
  fft.cleanup();
});

describe("minimum checkout (spec 0009)", () => {
  const settings = () => db.collection("platform_settings").doc("marketplace");
  const order = (quantity: number) => call(fns.placeProductOrder, "pin_buyer", {
    items: [{productId: "pin_p1", variantId: null, quantity}],
    couponCode: null, deliveryOption: "pickup", shippingAddress: address, paymentMethod: "wallet",
  });

  it("refuses a cart under ₦10,000 without charging anything, and takes one of exactly ₦10,000", async () => {
    await settings().set({minOrderAmount: 10000}, {merge: true});
    try {
      const before = (await db.collection("wallets").doc("pin_buyer").get()).data()?.balance;
      const ordersBefore = (await db.collection("product_orders").where("buyerId", "==", "pin_buyer").get()).size;
      await assert.rejects(order(2), /The minimum order is ₦10,000\. Add ₦6,000 more/);
      assert.equal((await db.collection("wallets").doc("pin_buyer").get()).data()?.balance, before);
      assert.equal((await db.collection("product_orders").where("buyerId", "==", "pin_buyer").get()).size, ordersBefore);

      const res = await order(5); // 5 × ₦2,000
      assert.equal((await status(String(res.orderId))).paymentStatus, "escrow_held");
    } finally {
      await settings().set({minOrderAmount: 0}, {merge: true});
    }
  });

  it("uses ₦10,000 when the admin hasn't set a minimum", async () => {
    await settings().update({minOrderAmount: FieldValue.delete()});
    try {
      await assert.rejects(order(1), /The minimum order is ₦10,000\. Add ₦8,000 more/);
    } finally {
      await settings().set({minOrderAmount: 0}, {merge: true});
    }
  });
});

describe("delivery PIN (LED-04)", () => {
  it("only the order's own seller can use it", async () => {
    const {orderId, pin} = await paidOrder();
    await assert.rejects(call(fns.verifyProductDeliveryPin, "pin_buyer", {orderId, pin}), /not your order/);
    await assert.rejects(call(fns.verifyProductDeliveryPin, "pin_other", {orderId, pin}), /not your order/);
    assert.equal((await status(orderId)).paymentStatus, "escrow_held");
    await call(fns.verifyProductDeliveryPin, "pin_seller", {orderId, pin}); // release it (keeps escrow at zero)
  });

  it("refuses a wrong PIN and another order's PIN, counting each attempt", async () => {
    const a = await paidOrder();
    const b = await paidOrder();
    const wrong = a.pin === "0000" ? "1111" : "0000";
    await assert.rejects(call(fns.verifyProductDeliveryPin, "pin_seller", {orderId: a.orderId, pin: wrong}), /Incorrect Delivery PIN/);
    if (b.pin !== a.pin) {
      await assert.rejects(call(fns.verifyProductDeliveryPin, "pin_seller", {orderId: a.orderId, pin: b.pin}), /Incorrect Delivery PIN/);
    }
    const attempts = (await db.collection("productOrderSecrets").doc(a.orderId).get()).data()?.attempts;
    assert.equal(attempts, b.pin !== a.pin ? 2 : 1);
    assert.equal((await status(a.orderId)).paymentStatus, "escrow_held");
    // The right PIN still works, and releases the money once; using it again is refused.
    const res = await call(fns.verifyProductDeliveryPin, "pin_seller", {orderId: a.orderId, pin: a.pin});
    assert.equal(res.success, true);
    assert.ok(Number(res.payoutAmount) > 0);
    await assert.rejects(call(fns.verifyProductDeliveryPin, "pin_seller", {orderId: a.orderId, pin: a.pin}));
    await call(fns.verifyProductDeliveryPin, "pin_seller", {orderId: b.orderId, pin: b.pin});
  });

  it("locks the order after five wrong PINs, even against the right one", async () => {
    const {orderId, pin} = await paidOrder();
    const wrong = pin === "0000" ? "1111" : "0000";
    for (let i = 1; i <= 4; i++) {
      await assert.rejects(call(fns.verifyProductDeliveryPin, "pin_seller", {orderId, pin: wrong}), /Incorrect Delivery PIN/);
    }
    await assert.rejects(call(fns.verifyProductDeliveryPin, "pin_seller", {orderId, pin: wrong}), /Too many incorrect PINs/);
    await assert.rejects(call(fns.verifyProductDeliveryPin, "pin_seller", {orderId, pin}), /Too many incorrect PINs/);
    assert.equal((await status(orderId)).paymentStatus, "escrow_held"); // the buyer can still confirm, or support decides
    // Leave the books clean for later files: the buyer confirms receipt instead.
    await call(fns.confirmProductOrderReceived, "pin_buyer", {orderId});
  });

  // PAY-15: the last items sold while this buyer was on Paystack. The charge is flagged for a
  // refund; the order isn't paid, the stock isn't taken below zero and no money is moved.
  it("flags a card payment for items that sold out while the buyer was paying", async () => {
    await db.collection("products").doc("pin_p2").set({providerId: "pin_seller", title: "Last Spanner", price: 2000, stock: 1, status: "active"});
    await db.collection("product_orders").doc("pin_late_order").set({
      buyerId: "pin_buyer", providerId: "pin_seller", paymentStatus: "awaiting_payment", totalAmount: 4000,
      items: [{productId: "pin_p2", quantity: 2, price: 2000}],
    });
    await db.collection("payments").doc("mkt_pin_late").set({
      userId: "pin_buyer", orderIds: ["pin_late_order"], amount: 4000, amountKobo: 400_000, status: "pending",
      purpose: "marketplace", paymentType: "marketplace", reference: "mkt_pin_late",
    });
    const paid = async (reference: string) => toPaystackTransaction({reference, status: "success", amount: 400_000, currency: "NGN", fees: 0});
    const outcome = await fulfillPayment(db, "mkt_pin_late", "webhook", paid);
    assert.equal(outcome.status, "flagged");
    assert.match(outcome.reason || "", /sold out while this buyer was paying/);
    assert.equal((await status("pin_late_order")).paymentStatus, "awaiting_payment");
    assert.equal((await db.collection("products").doc("pin_p2").get()).data()?.stock, 1);
  });

  it("the trial balance still balances", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });
});
