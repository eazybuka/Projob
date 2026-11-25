// Order lifecycle end to end on the emulator (spec 0009, Phase 2 item 9): every order step is
// a server call with a deadline, every cancellation refunds the way the buyer paid with stock
// back, and advanceOrders acts on every deadline exactly once.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import {getFirestore, Firestore, Timestamp} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {PLATFORM_ACCOUNTS, computeTrialBalance, getAccountBalanceKobo} from "../src/payments/ledger/index.js";
import {fulfillPayment} from "../src/payments/fulfillment.js";
import {toPaystackTransaction} from "../src/payments/paystack/client.js";
import {setPaystackRefundApi} from "../src/payments/event-refunds.js";
import {DAY, HOUR} from "../src/payments/order-rules.js";
import {advanceOrders, backfillOrderDeadlines, rebuildSellerStats} from "../src/payments/order-scheduler.js";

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
const BUYER = "lc_buyer";
const SELLER = "lc_seller";
const PRODUCT = "lc_drill";
const address = {fullName: "Ada Buyer", phone: "08000000000", street: "1 Lagos Rd", city: "Lagos", state: "Lagos"};
const order = async (id: unknown) => (await db.collection("product_orders").doc(String(id)).get()).data() || {};
const wallet = async (uid: string) => Number((await db.collection("wallets").doc(uid).get()).data()?.balance) || 0;
const stock = async () => Number((await db.collection("products").doc(PRODUCT).get()).data()?.stock);
const ms = (v: unknown) => (v as Timestamp).toMillis();
const notes = async (uid: string, type: string) =>
  (await db.collection("users").doc(uid).collection("notifications").where("type", "==", type).get()).size;
const realPost = axios.post;

/**
 * Buy two drills (₦24,000), paid from the wallet, for pickup.
 * @param {object} extra Overrides for the request.
 * @return {Promise<string>} The order id.
 */
async function buy(extra: object = {}): Promise<string> {
  const r = await call(fns.placeProductOrder, BUYER, {
    items: [{productId: PRODUCT, variantId: null, quantity: 2}], couponCode: null, deliveryOption: "pickup",
    shippingAddress: address, paymentMethod: "wallet", ...extra,
  });
  return String(r.orderId);
}

/**
 * A delivery order, accepted: pickup checkouts are simplest to place, so turn it into a
 * delivery with a ₦2,000 delivery fee inside its total (the money in escrow is unchanged).
 * @return {Promise<string>} The order id.
 */
async function acceptedDelivery(): Promise<string> {
  const id = await buy();
  await db.collection("product_orders").doc(id).update({deliveryOption: "standard_delivery", shippingFee: 2000});
  await call(fns.acceptProductOrder, SELLER, {orderId: id});
  return id;
}
const tracking = {courierName: "GIG Logistics", trackingNumber: "GIG-1"};

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  await db.collection("platform_settings").doc("marketplace").set({minOrderAmount: 0}, {merge: true});
  // These tests pay the seller on delivery; the returns window has its own (order-returns.test.ts).
  await db.collection("platform_settings").doc("returns").set({windowDays: 0});
  await db.collection("platform_settings").doc("orders").delete();
  await db.collection("users").doc(BUYER).set({firstName: "Ada", lastName: "B", email: "ada@example.com", role: "client"});
  await db.collection("users").doc(SELLER).set({firstName: "Sola", lastName: "S", email: "sola@example.com", role: "provider"});
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = async () => ({data: {status: true, data: {access_code: "ac", authorization_url: "https://checkout.paystack.test/x"}}});
});
beforeEach(async () => {
  await db.collection("wallets").doc(BUYER).set({userId: BUYER, balance: 500000, totalSpending: 0});
  await db.collection("products").doc(PRODUCT).set({
    providerId: SELLER, providerName: "Sola Tools", title: "Drill", price: 12000, stock: 20, soldCount: 0, status: "active",
  });
  const counters = await db.collection("rate_limits").get();
  await Promise.all(counters.docs.map((d) => d.ref.delete()));
  // Park earlier tests' open orders so a run of the scheduler only acts on this test's own.
  const open = await db.collection("product_orders").where("providerId", "==", SELLER).get();
  await Promise.all(open.docs.filter((d) => ["order_placed", "confirmed", "dispatched", "delivery_claimed", "ready_for_pickup"].includes(d.data().deliveryStatus))
    .map((d) => d.ref.update({deliveryStatus: "test_parked", reminderAt: null})));
});
after(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = realPost;
  fft.cleanup();
});

describe("a paid order", () => {
  it("gives the seller 24h to accept, with a reminder, and records the step", async () => {
    const before = Date.now();
    const id = await buy();
    const o = await order(id);
    assert.equal(o.deliveryStatus, "order_placed");
    assert.ok(ms(o.acceptBy) >= before + 24 * HOUR && ms(o.acceptBy) <= Date.now() + 24 * HOUR);
    assert.equal(o.reminderKind, "accept_12h");
    assert.equal(ms(o.reminderAt), ms(o.acceptBy) - 12 * HOUR);
    assert.equal(o.history[0].status, "order_placed");
  });

  it("starts the clock when a card checkout is paid, not when it was placed", async () => {
    const r = await call(fns.placeProductOrder, BUYER, {
      items: [{productId: PRODUCT, variantId: null, quantity: 1}], couponCode: null, deliveryOption: "pickup",
      shippingAddress: address, paymentMethod: "paystack",
    });
    assert.equal((await order(r.orderId)).acceptBy, undefined);
    await fulfillPayment(db, String(r.reference), "webhook",
      async (reference) => toPaystackTransaction({reference, status: "success", amount: 1_200_000, currency: "NGN", fees: 0}));
    assert.ok((await order(r.orderId)).acceptBy);
  });
});

describe("the seller", () => {
  it("accepts: only their own paid order, once, with a ship-by date from their handling days", async () => {
    await db.collection("users").doc(SELLER).update({handlingDays: 3});
    const id = await buy();
    await assert.rejects(call(fns.acceptProductOrder, BUYER, {orderId: id}), /not your order/);
    const r = await call(fns.acceptProductOrder, SELLER, {orderId: id});
    const o = await order(id);
    assert.equal(o.deliveryStatus, "confirmed");
    assert.equal(ms(o.shipBy), r.shipBy);
    assert.ok(Math.abs(ms(o.shipBy) - ms(o.acceptedAt) - 3 * DAY) < 1000);
    assert.equal(o.reminderKind, "late_ship");
    assert.ok(await notes(BUYER, "marketplace_order_confirmed") >= 1);
    await assert.rejects(call(fns.acceptProductOrder, SELLER, {orderId: id}), /this order is confirmed/);
    await db.collection("users").doc(SELLER).update({handlingDays: 2});
  });

  it("declines as out of stock: the buyer is refunded and the product goes to 0", async () => {
    const before = await wallet(BUYER);
    const id = await buy();
    await assert.rejects(call(fns.declineProductOrder, SELLER, {orderId: id, reason: "bored"}), /Choose why/);
    await call(fns.declineProductOrder, SELLER, {orderId: id, reason: "out_of_stock"});
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.paymentStatus, o.cancelledBy, o.cancelReason], ["cancelled", "refunded", "seller", "declined:out_of_stock"]);
    assert.equal(await wallet(BUYER), before);
    assert.equal(await stock(), 0);
    assert.ok(await notes(BUYER, "marketplace_order_cancelled") >= 1);
  });

  it("declines for another reason: stock comes back", async () => {
    const id = await buy();
    assert.equal(await stock(), 18);
    await call(fns.declineProductOrder, SELLER, {orderId: id, reason: "price_error", note: "Listed at the wrong price"});
    assert.equal(await stock(), 20);
    assert.match((await order(id)).cancelNote, /Price error: Listed at the wrong price/);
  });

  it("ships with tracking, can edit it, and can't ship a pickup order", async () => {
    const pickup = await buy();
    await call(fns.acceptProductOrder, SELLER, {orderId: pickup});
    await assert.rejects(call(fns.markOrderDispatched, SELLER, {orderId: pickup, trackingInfo: tracking}), /pickup order/);

    const id = await acceptedDelivery();
    await assert.rejects(call(fns.markOrderDispatched, SELLER, {orderId: id, trackingInfo: {courierName: "GIG"}}), /phone number or a tracking number/);
    const r = await call(fns.markOrderDispatched, SELLER, {orderId: id, trackingInfo: tracking});
    let o = await order(id);
    assert.equal(o.deliveryStatus, "dispatched");
    assert.equal(ms(o.deliverBy), r.deliverBy);
    assert.equal(o.reminderKind, "not_received");
    assert.equal(o.trackingInfo.trackingNumber, "GIG-1");
    await call(fns.markOrderDispatched, SELLER, {orderId: id, trackingInfo: {...tracking, trackingNumber: "GIG-2"}});
    o = await order(id);
    assert.equal(o.trackingInfo.trackingNumber, "GIG-2");
    assert.equal(ms(o.deliverBy), r.deliverBy, "editing tracking doesn't move the deadline");
  });

  it("marks it delivered: the order completes 72h later unless the buyer acts", async () => {
    const id = await acceptedDelivery();
    await call(fns.markOrderDispatched, SELLER, {orderId: id, trackingInfo: tracking});
    await assert.rejects(call(fns.markOrderDeliveryClaimed, SELLER, {orderId: id, photoUrl: "https://evil.example/x.jpg"}), /Upload the delivery photo/);
    await call(fns.markOrderDeliveryClaimed, SELLER, {orderId: id, note: "Handed to the gateman"});
    const o = await order(id);
    assert.equal(o.deliveryStatus, "delivery_claimed");
    assert.ok(Math.abs(ms(o.autoCompleteAt) - ms(o.deliveryClaimedAt) - 72 * HOUR) < 1000);

    // Not yet due: nothing happens.
    assert.equal((await advanceOrders(db)).autoCompleted, 0);
    const counts = await advanceOrders(db, ms(o.autoCompleteAt) + 1000);
    assert.ok(counts.autoCompleted >= 1);
    const done = await order(id);
    assert.deepEqual([done.deliveryStatus, done.paymentStatus, done.escrowReleasedBy], ["completed", "escrow_released", "auto_completed"]);
    assert.equal(done.reminderAt, null);
  });

  it("records failed deliveries; the second cancels it and the seller keeps the delivery fee", async () => {
    const before = await wallet(BUYER);
    const id = await acceptedDelivery();
    await call(fns.markOrderDispatched, SELLER, {orderId: id, trackingInfo: tracking});
    await assert.rejects(call(fns.recordFailedDelivery, SELLER, {orderId: id}), /Say what happened/);
    const first = await call(fns.recordFailedDelivery, SELLER, {orderId: id, note: "Buyer didn't answer"});
    assert.deepEqual([first.attempts, first.cancelled], [1, false]);
    assert.equal((await order(id)).deliveryStatus, "dispatched");
    const second = await call(fns.recordFailedDelivery, SELLER, {orderId: id, note: "Gate locked"});
    assert.deepEqual([second.attempts, second.cancelled], [2, true]);
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.cancelReason, o.refundAmount, o.sellerKeptFee], ["cancelled", "failed_delivery", 22000, 2000]);
    assert.equal(await wallet(BUYER), before - 2000);
    const sellerWallet = (await db.collection("wallets").doc(SELLER).get()).data() || {};
    assert.ok(Number(sellerWallet.heldEarnings) >= 2000, "the fee is the seller's, held like a payout");
  });

  it("has pickup orders collected within 7 days, then hands them to support", async () => {
    const id = await buy();
    await call(fns.acceptProductOrder, SELLER, {orderId: id});
    await call(fns.markReadyForPickup, SELLER, {orderId: id, note: "Shop 4, Alaba"});
    const o = await order(id);
    assert.equal(o.deliveryStatus, "ready_for_pickup");
    assert.equal(o.reminderKind, "pickup_d3");
    await advanceOrders(db, ms(o.readyAt) + 3 * DAY + 1000);
    assert.equal((await order(id)).reminderKind, "pickup_d6");
    await advanceOrders(db, ms(o.readyAt) + 6 * DAY + 1000);
    assert.equal((await order(id)).reminderKind, "pickup_expired");
    await advanceOrders(db, ms(o.pickupBy) + 1000);
    const late = await order(id);
    assert.equal(late.needsAdmin.reason, "pickup_expired");
    assert.equal(late.reminderAt, null);
    assert.equal(late.deliveryStatus, "ready_for_pickup", "support decides, nothing is cancelled automatically");
    // The PIN still works at collection.
    const pin = (await db.collection("productOrderSecrets").doc(id).get()).data()?.deliveryPin;
    await call(fns.verifyProductDeliveryPin, SELLER, {orderId: id, pin});
    assert.equal((await order(id)).deliveryStatus, "completed");
  });
});

describe("the buyer", () => {
  it("cancels at once before the seller accepts: money and stock back", async () => {
    const before = await wallet(BUYER);
    const id = await buy();
    await assert.rejects(call(fns.cancelProductOrder, SELLER, {orderId: id}), /not your order/);
    const r = await call(fns.cancelProductOrder, BUYER, {orderId: id, reason: "changed_mind"});
    assert.deepEqual([r.refunded, r.to], [24000, "wallet"]);
    assert.equal(await wallet(BUYER), before);
    assert.equal(await stock(), 20);
    const o = await order(id);
    assert.deepEqual([o.cancelledBy, o.cancelReason, o.sellerMiss], ["buyer", "buyer:changed_mind", undefined]);
    await assert.rejects(call(fns.cancelProductOrder, BUYER, {orderId: id}), /already/);
  });

  it("asks after acceptance; the seller approves", async () => {
    const id = await buy();
    await call(fns.acceptProductOrder, SELLER, {orderId: id});
    await assert.rejects(call(fns.cancelProductOrder, BUYER, {orderId: id}), /ask them to cancel/);
    await assert.rejects(call(fns.respondToCancellation, SELLER, {orderId: id, approve: true}), /no cancellation request/);
    await call(fns.requestOrderCancellation, BUYER, {orderId: id, reason: "found_cheaper"});
    await assert.rejects(call(fns.requestOrderCancellation, BUYER, {orderId: id}), /already asked/);
    assert.ok(await notes(SELLER, "marketplace_cancel_requested") >= 1);
    await assert.rejects(call(fns.respondToCancellation, SELLER, {orderId: id, approve: false}), /ship it/);
    await call(fns.respondToCancellation, SELLER, {orderId: id, approve: true});
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.cancellationRequest.status, o.cancelledBy], ["cancelled", "approved", "buyer"]);
  });

  it("asks after acceptance; the seller ships instead, which refuses the request", async () => {
    const id = await acceptedDelivery();
    await call(fns.requestOrderCancellation, BUYER, {orderId: id});
    await call(fns.markOrderDispatched, SELLER, {orderId: id, trackingInfo: tracking});
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.cancellationRequest.status, o.cancelRespondBy], ["dispatched", "refused", null]);
  });

  it("asks after acceptance; the seller stays silent for 24h, so it's approved", async () => {
    const before = await wallet(BUYER);
    const id = await buy();
    await call(fns.acceptProductOrder, SELLER, {orderId: id});
    const r = await call(fns.requestOrderCancellation, BUYER, {orderId: id});
    await advanceOrders(db, Number(r.respondBy) + 1000);
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.cancelReason], ["cancelled", "buyer_request_auto_approved"]);
    assert.equal(await wallet(BUYER), before);
  });

  it("cancels at once once the seller is past ship-by, which counts against the seller", async () => {
    const id = await buy();
    await call(fns.acceptProductOrder, SELLER, {orderId: id});
    await db.collection("product_orders").doc(id).update({shipBy: Timestamp.fromMillis(Date.now() - 1000)});
    await call(fns.cancelProductOrder, BUYER, {orderId: id, reason: "too_slow"});
    assert.equal((await order(id)).sellerMiss, "ship");
  });

  it("disputes through the server; 'not received' only once the arrival date has passed", async () => {
    const id = await acceptedDelivery();
    await call(fns.markOrderDispatched, SELLER, {orderId: id, trackingInfo: tracking});
    await assert.rejects(call(fns.openProductOrderDispute, BUYER, {orderId: id, category: "not_received", details: "Nothing came yet"}), /still on its way/);
    await db.collection("product_orders").doc(id).update({deliverBy: Timestamp.fromMillis(Date.now() - 1000)});
    await assert.rejects(call(fns.openProductOrderDispute, BUYER, {orderId: id, category: "not_received", details: "short"}), /sentence or two/);
    await call(fns.openProductOrderDispute, BUYER, {orderId: id, category: "not_received", details: "Nothing came at all", images: ["https://evil.example/a.jpg"]});
    const o = await order(id);
    assert.deepEqual([o.deliveryStatus, o.disputedFrom, o.proofOfDeliveryRequired, o.reminderAt], ["disputed", "dispatched", true, null]);
    assert.deepEqual(o.disputeEvidenceImages, [], "only photos from our own dispute folder are kept");
    // Frozen: no deadline acts on a disputed order.
    await advanceOrders(db, Date.now() + 30 * DAY);
    assert.equal((await order(id)).deliveryStatus, "disputed");
  });
});

describe("deadlines nobody met", () => {
  it("a seller who never accepts: cancelled, refunded, counted as a miss (once)", async () => {
    const before = await wallet(BUYER);
    const id = await buy();
    const o = await order(id);
    const counts = await advanceOrders(db, ms(o.acceptBy) + 1000);
    assert.ok(counts.acceptMissed >= 1);
    const after = await order(id);
    assert.deepEqual([after.deliveryStatus, after.cancelledBy, after.cancelReason, after.sellerMiss], ["cancelled", "system", "accept_missed", "accept"]);
    assert.equal(await wallet(BUYER), before);
    await advanceOrders(db, ms(o.acceptBy) + 2000);
    assert.equal(await wallet(BUYER), before, "a second run refunds nothing more");
  });

  it("an admin's extension stops the cancellation", async () => {
    const id = await buy();
    const o = await order(id);
    await assert.rejects(call(fns.adminExtendOrderDeadline, SELLER, {orderId: id, hours: 24, note: "x"}), /Admin privileges/);
    await call(fns.adminExtendOrderDeadline, "lc_admin", {orderId: id, hours: 24, note: "Seller is travelling"}).catch(() => null);
    await db.collection("admins").doc("lc_admin").set({role: "admin"});
    await call(fns.adminExtendOrderDeadline, "lc_admin", {orderId: id, hours: 24, note: "Seller is travelling"});
    await advanceOrders(db, ms(o.acceptBy) + 1000);
    assert.equal((await order(id)).deliveryStatus, "order_placed");
  });

  it("the seller is reminded at 12h and 2h left", async () => {
    const id = await buy();
    const o = await order(id);
    const before = await notes(SELLER, "marketplace_accept_reminder");
    await advanceOrders(db, ms(o.reminderAt) + 1000);
    assert.equal((await order(id)).reminderKind, "accept_2h");
    await advanceOrders(db, ms(o.acceptBy) - 2 * HOUR + 1000);
    assert.equal((await order(id)).reminderAt, null);
    assert.equal(await notes(SELLER, "marketplace_accept_reminder"), before + 2);
  });

  it("an accepted order that never ships: the buyer is told at ship-by, and it's cancelled after the grace days", async () => {
    const id = await buy();
    await call(fns.acceptProductOrder, SELLER, {orderId: id});
    const o = await order(id);
    await advanceOrders(db, ms(o.shipBy) + 1000);
    assert.equal((await order(id)).deliveryStatus, "confirmed");
    assert.ok(await notes(BUYER, "marketplace_late_ship") >= 1);
    await advanceOrders(db, ms(o.shipBy) + 2 * DAY + 1000);
    const after = await order(id);
    assert.deepEqual([after.deliveryStatus, after.cancelReason, after.sellerMiss], ["cancelled", "late_ship", "ship"]);
  });

  it("a shipped order past its arrival date: the buyer is asked, nothing completes on its own", async () => {
    const id = await acceptedDelivery();
    await call(fns.markOrderDispatched, SELLER, {orderId: id, trackingInfo: tracking});
    const o = await order(id);
    await advanceOrders(db, ms(o.deliverBy) + 1000);
    const after = await order(id);
    assert.deepEqual([after.deliveryStatus, after.deliveryOverdue, after.paymentStatus], ["dispatched", true, "escrow_held"]);
  });
});

describe("card orders", () => {
  it("are refunded to the card when cancelled", async () => {
    const refunds: number[] = [];
    setPaystackRefundApi({
      createRefund: async ({amountKobo}) => {
        refunds.push(amountKobo);
        return {id: "rf_lc", status: "pending"};
      },
      fetchRefund: async () => ({id: "rf_lc", status: "processed"}),
    });
    const walletBefore = await wallet(BUYER);
    const r = await call(fns.placeProductOrder, BUYER, {
      items: [{productId: PRODUCT, variantId: null, quantity: 1}], couponCode: null, deliveryOption: "pickup",
      shippingAddress: address, paymentMethod: "paystack",
    });
    await fulfillPayment(db, String(r.reference), "webhook",
      async (reference) => toPaystackTransaction({reference, status: "success", amount: 1_200_000, currency: "NGN", fees: 0}));
    const inTransit = await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.refundsInTransit.accountId);
    await call(fns.declineProductOrder, SELLER, {orderId: r.orderId, reason: "cannot_deliver"});
    const o = await order(r.orderId);
    assert.deepEqual([o.refundMethod, o.cardRefund.status], ["card", "processing"]);
    assert.deepEqual(refunds, [1_200_000]);
    assert.equal(await wallet(BUYER), walletBefore);
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.refundsInTransit.accountId) - inTransit, 1_200_000);
  });
});

describe("rollout and stats", () => {
  it("backfills deadlines from now for open orders that have none", async () => {
    const id = await buy();
    await db.collection("product_orders").doc(id).update({acceptBy: null, reminderAt: null});
    // Firestore can't find missing fields by query, but the backfill reads open orders and checks.
    const now = Date.now();
    const r = await backfillOrderDeadlines(db, now);
    assert.ok(r.order_placed >= 1);
    assert.equal(ms((await order(id)).acceptBy), now + 24 * HOUR);
  });

  it("builds seller stats from the orders and listings", async () => {
    await db.collection("products").doc(PRODUCT).update({soldCount: 7, rating: 4.5, reviewCount: 2});
    await rebuildSellerStats(db);
    const stats = (await db.collection("seller_stats").doc(SELLER).get()).data() || {};
    assert.ok(Number(stats.orders) > 5);
    assert.equal(typeof stats.acceptanceRate, "number");
    assert.equal(typeof stats.cancellationRate, "number");
    assert.deepEqual([stats.itemsSold, stats.rating, stats.ratingCount], [7, 4.5, 2], "items sold and rating across the seller's listings");
  });

  it("the trial balance still balances", async () => {
    assert.equal((await computeTrialBalance(db)).balanced, true);
  });
});
