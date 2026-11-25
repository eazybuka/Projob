// End-to-end money flows through the real callables in src/index.ts, on the
// Firestore emulator. Run with `npm run test:ledger`.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore, Timestamp} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {
  PLATFORM_ACCOUNTS,
  computeTrialBalance,
  getAccountBalanceKobo,
  promoterPendingAccount,
  providerPendingAccount,
  userWalletAccount,
} from "../src/payments/ledger/index.js";
import {EARNING_HOLDS, releaseDueHolds} from "../src/payments/holds.js";
import {rollUpClicks} from "../src/promoters/campaigns.js";
import axios from "axios";
import {fulfillPayment} from "../src/payments/fulfillment.js";
import {toPaystackTransaction} from "../src/payments/paystack/client.js";
import {setPaystackTransferApi} from "../src/payments/payouts.js";

const ADMIN_UID = "hrYD5ThwGlR43wNRQtR9hG0Dsv13";
// The project `npm run test:ledger` runs under, where index.ts's default app writes. Not read
// from GCLOUD_PROJECT: functionsTest() below overwrites it with "not-a-project", so the wipe
// in before() used to clear an empty project and leave other files' data behind.
const PROJECT_ID = "demo-easybuka-ledger";
const fft = functionsTest();
let db: Firestore;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CallResult = Record<string, any>;

/**
 * Call a v2 callable as a signed-in user.
 * @param {unknown} fn The exported callable.
 * @param {string} uid The caller.
 * @param {object} data The request data.
 * @return {Promise<CallResult>} The callable's result.
 */
function call(fn: unknown, uid: string, data: object): Promise<CallResult> {
  // Admins are recognised by the custom claim only (not by a hard-coded uid).
  return fft.wrap(fn as never)({data, auth: {uid, token: uid === ADMIN_UID ? {admin: true} : {}}} as never) as Promise<CallResult>;
}

/**
 * @param {string} uid The wallet owner.
 * @return {Promise<FirebaseFirestore.DocumentData>} The wallet document.
 */
async function wallet(uid: string) {
  return (await db.collection("wallets").doc(uid).get()).data() || {};
}

before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {method: "DELETE"});
  // These tests buy cheap items; the minimum checkout has its own tests.
  await db.collection("platform_settings").doc("marketplace").set({minOrderAmount: 0}, {merge: true});
  // These tests pay the seller on delivery; the returns window has its own (order-returns.test.ts).
  await db.collection("platform_settings").doc("returns").set({windowDays: 0});

  await db.collection("users").doc("buyer").set({firstName: "Ada", lastName: "Buyer", email: "ada@example.com", role: "client"});
  await db.collection("users").doc("seller").set({firstName: "Seyi", lastName: "Seller", email: "seyi@example.com", role: "provider"});
  // A wallet that predates the ledger: its balance must be opened on first use.
  await db.collection("wallets").doc("buyer").set({userId: "buyer", balance: 50000, totalSpending: 0});
  await db.collection("products").doc("p1").set({
    providerId: "seller", providerName: "Seyi Store", title: "Drill", price: 4000, stock: 5,
    status: "active", shipping: {shippingFee: 1000},
  });
  await db.collection("courses").doc("c1").set({title: "Tiling 101", price: 10000, providerId: "seller", status: "published"});
});

after(async () => {
  fft.cleanup();
  await db?.terminate();
});

const address = {fullName: "Ada Buyer", phone: "08000000000", street: "1 Lagos Rd", city: "Lagos", state: "Lagos"};

describe("marketplace on the ledger", () => {
  let orderId = "";

  it("wallet checkout opens the old balance and moves the payment into escrow", async () => {
    const res = await call(fns.placeProductOrder, "buyer", {
      items: [{productId: "p1", variantId: null, quantity: 2}],
      couponCode: null, deliveryOption: "standard_delivery", shippingAddress: address, paymentMethod: "wallet",
    });
    orderId = res.orderId;
    assert.equal(res.totalAmount, 10500); // 2 × ₦4,000 + ₦2,500 shipping

    const order = (await db.collection("product_orders").doc(orderId).get()).data();
    assert.equal(order?.paymentStatus, "escrow_held");
    assert.ok(order?.ledgerJournalId);
    assert.equal((await wallet("buyer")).balance, 39500);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("buyer")), 3_950_000);
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.escrow.accountId), 1_050_000);
  });

  it("buyer confirmation releases escrow into the seller's 48-hour hold", async () => {
    const res = await call(fns.confirmProductOrderReceived, "buyer", {orderId});
    assert.equal(res.payoutAmount, 10100); // 10,500 less EazyBuka's 5% of the 8,000 of goods (400); shipping isn't charged
    const sellerWallet = await wallet("seller");
    assert.equal(sellerWallet.balance, 0);
    assert.equal(sellerWallet.heldEarnings, 10100);
    assert.equal(await getAccountBalanceKobo(db, providerPendingAccount("seller")), 1_010_000);
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.commissionRevenue.accountId), 40_000); // the 400 fee
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.escrow.accountId), 0);
    const holds = await db.collection(EARNING_HOLDS).where("providerId", "==", "seller").get();
    assert.equal(holds.size, 1);

    // Confirming again moves nothing.
    await assert.rejects(call(fns.confirmProductOrderReceived, "buyer", {orderId}));
    assert.equal((await wallet("seller")).heldEarnings, 10100);
  });

  it("an admin refund returns escrow to the buyer's wallet", async () => {
    const res = await call(fns.placeProductOrder, "buyer", {
      items: [{productId: "p1", variantId: null, quantity: 1}],
      couponCode: null, deliveryOption: "pickup", shippingAddress: address, paymentMethod: "wallet",
    });
    assert.equal((await wallet("buyer")).balance, 35500);
    await call(fns.adminSettleProductOrder, ADMIN_UID, {orderId: res.orderId, resolution: "refund", notes: "Item damaged"});
    assert.equal((await wallet("buyer")).balance, 39500);
    assert.equal((await wallet("buyer")).totalRefunded, 4000); // BUG-061: counted against Total Spending
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.escrow.accountId), 0);
    const order = (await db.collection("product_orders").doc(res.orderId).get()).data();
    assert.equal(order?.paymentStatus, "refunded");
  });
});

describe("wallet course purchase on the ledger", () => {
  it("splits 85/15, holding the provider's share", async () => {
    await call(fns.payWithWallet, "buyer", {paymentType: "course", targetId: "c1"});
    assert.equal((await wallet("buyer")).balance, 29500);
    assert.equal((await wallet("seller")).heldEarnings, 10100 + 8500);
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.commissionRevenue.accountId), 40_000 + 150_000); // marketplace fee + the course's 15%

    // Buying it twice is refused and charges nothing.
    await assert.rejects(call(fns.payWithWallet, "buyer", {paymentType: "course", targetId: "c1"}));
    assert.equal((await wallet("buyer")).balance, 29500);
  });

  // BUG-060: only a published course can be bought; one in review, rejected or taken down by an
  // admin used to be buyable by its id, by wallet and by card.
  it("refuses a course that isn't published, by wallet and by card", async () => {
    for (const [id, status] of [["c_review", "pendingReview"], ["c_down", "unpublished"], ["c_rejected", "rejected"]]) {
      await db.collection("courses").doc(id).set({title: `Course ${id}`, price: 5000, providerId: "seller", status});
      const before = (await wallet("buyer")).balance;
      await assert.rejects(call(fns.payWithWallet, "buyer", {paymentType: "course", targetId: id}), /isn't available/);
      await assert.rejects(call(fns.initializeCoursePayment, "buyer", {courseId: id, email: "ada@example.com"}), /isn't available/);
      assert.equal((await wallet("buyer")).balance, before);
    }
  });

  it("refuses a provider buying their own course", async () => {
    await assert.rejects(call(fns.payWithWallet, "seller", {paymentType: "course", targetId: "c1"}), /own course/);
  });
});

describe("marketplace shipping by route", () => {
  const lagos = {...address, state: "Lagos", city: "Ikeja"};
  const kano = {...address, street: "2 Kano Rd", state: "Kano", city: "Kano"};

  before(async () => {
    await db.collection("geo_regions").doc("LA").set({name: "Lagos", aliases: [], cities: [{id: "ikeja", name: "Ikeja"}], isActive: true});
    await db.collection("geo_regions").doc("FC").set({name: "Federal Capital Territory", aliases: ["Abuja"], cities: [], isActive: true});
    await db.collection("geo_regions").doc("KN").set({name: "Kano", aliases: [], cities: [], isActive: true});
    await db.collection("shipping_zones").doc("south_west").set({name: "South-West", stateCodes: ["LA"], isActive: true});
    await db.collection("users").doc("shopper").set({firstName: "Bisi", email: "bisi@example.com", role: "client"});
    await db.collection("wallets").doc("shopper").set({userId: "shopper", balance: 50000, totalSpending: 0});
    await db.collection("products").doc("lamp").set({
      providerId: "abuja_seller", providerName: "Abuja Lights", title: "Lamp", price: 8000, stock: 10,
      status: "active", shipping: {profileId: null, freeShipping: false},
    });
    await db.collection("shipping_profiles").doc("abuja_default").set({
      providerId: "abuja_seller", name: "Default", isDefault: true, origin: {stateCode: "FC", cityId: null},
      rates: [
        {id: "sw", destination: {type: "zone", zoneId: "south_west"}, fee: 4500, additionalItemFee: 500, etaMinDays: 2, etaMaxDays: 4},
        {id: "home", destination: {type: "same_state"}, fee: 1500, etaMinDays: 1, etaMaxDays: 1},
      ],
    });
  });

  it("quoteShipping prices each seller from their profile, and says where they don't deliver", async () => {
    const items = [{productId: "lamp", quantity: 2}, {productId: "p1", quantity: 1}];
    const toLagos = await call(fns.quoteShipping, "shopper", {items, address: lagos});
    assert.deepEqual(toLagos.destination, {stateCode: "LA", cityId: "ikeja"});
    const lamp = toLagos.sellers.find((s: CallResult) => s.providerId === "abuja_seller");
    const legacy = toLagos.sellers.find((s: CallResult) => s.providerId === "seller");
    assert.deepEqual([lamp.available, lamp.fee, lamp.etaMinDays, lamp.etaMaxDays], [true, 5000, 2, 4]);
    assert.equal(legacy.fee, 2500); // no profile yet: the old flat fee
    assert.equal(toLagos.totalShipping, 7500);

    const toKano = await call(fns.quoteShipping, "shopper", {items, address: kano});
    assert.deepEqual(toKano.sellers.find((s: CallResult) => s.providerId === "abuja_seller"),
      {providerId: "abuja_seller", providerName: "Abuja Lights", available: false, reason: "not_delivered"});
  });

  it("placeProductOrder charges the route fee and snapshots the quote", async () => {
    const res = await call(fns.placeProductOrder, "shopper", {
      items: [{productId: "lamp", variantId: null, quantity: 2}],
      couponCode: null, deliveryOption: "standard_delivery", shippingAddress: lagos, paymentMethod: "wallet",
    });
    assert.equal(res.totalAmount, 21000); // 2 × ₦8,000 + ₦4,500 + ₦500 for the second lamp
    const order = (await db.collection("product_orders").doc(res.orderId).get()).data();
    assert.equal(order?.shippingFee, 5000);
    assert.deepEqual(order?.shippingQuote, {profileId: "abuja_default", rateId: "sw", matchedOn: "zone", fee: 5000, etaMinDays: 2, etaMaxDays: 4});
    assert.equal(order?.shippingAddress.stateCode, "LA");
    assert.equal((await wallet("shopper")).balance, 29000);
  });

  it("refuses delivery where the seller doesn't ship, and charges nothing", async () => {
    await assert.rejects(call(fns.placeProductOrder, "shopper", {
      items: [{productId: "lamp", variantId: null, quantity: 1}],
      couponCode: null, deliveryOption: "standard_delivery", shippingAddress: kano, paymentMethod: "wallet",
    }), /Abuja Lights doesn't deliver to Kano/);
    await assert.rejects(call(fns.placeProductOrder, "shopper", {
      items: [{productId: "lamp", variantId: null, quantity: 1}],
      couponCode: null, deliveryOption: "standard_delivery", shippingAddress: {...lagos, state: "Atlantis"}, paymentMethod: "wallet",
    }), /couldn't recognise the delivery state/);
    assert.equal((await wallet("shopper")).balance, 29000);
  });
});

describe("marketplace coupons", () => {
  const order = (couponCode: string, items = [{productId: "lamp", variantId: null, quantity: 1}]) => call(fns.placeProductOrder, "shopper", {
    items, couponCode, deliveryOption: "pickup", shippingAddress: address, paymentMethod: "wallet",
  });
  const platformCode = (code: string, terms: object) =>
    db.collection("promo_codes").doc(code).set({code, kind: "platform", isActive: true, ...terms});

  // These tests place more orders a minute than one buyer is allowed.
  beforeEach(async () => {
    const counters = await db.collection("rate_limits").get();
    await Promise.all(counters.docs.map((d) => d.ref.delete()));
  });

  it("applies an admin-managed promo code", async () => {
    await platformCode("WELCOME10", {discountType: "percentage", discountValue: 10});
    const res = await order("welcome10");
    assert.equal(res.totalAmount, 7200); // ₦8,000 − 10%, pickup
    assert.equal((await wallet("shopper")).balance, 21800);
  });

  it("still accepts a code that is only in the old coupons collection", async () => {
    await db.collection("marketplace_coupons").doc("old5").set({code: "OLD5", discountType: "percentage", discountValue: 5, isActive: true});
    const res = await order("OLD5");
    assert.equal(res.totalAmount, 7600);
    assert.equal((await wallet("shopper")).balance, 14200);
  });

  it("goes by the promo_codes document when both exist", async () => {
    await db.collection("marketplace_coupons").doc("switch").set({code: "SWITCH", discountType: "percentage", discountValue: 50, isActive: true});
    await platformCode("SWITCH", {discountType: "percentage", discountValue: 50, isActive: false});
    await assert.rejects(order("SWITCH"), /Invalid promo code/);
  });

  it("refuses codes with no document, even the old built-in ones", async () => {
    await assert.rejects(order("SAVE1000"), /Invalid promo code/);
    await assert.rejects(order("EAZYBUKA5"), /Invalid promo code/);
    assert.equal((await wallet("shopper")).balance, 14200);
  });

  it("refuses a misconfigured code instead of applying it", async () => {
    await platformCode("HALFOFF", {discountType: "percentage", discountValue: 150});
    await assert.rejects(order("HALFOFF"), /can't be used right now/);
    assert.equal((await wallet("shopper")).balance, 14200);
  });

  it("refuses a promoter code that has no campaign", async () => {
    await db.collection("promo_codes").doc("TOLU-LAMPS").set({code: "TOLU-LAMPS", kind: "promoter", isActive: true,
      discountType: "percentage", discountValue: 10, providerId: "abuja_seller", promoterId: "tolu"});
    await assert.rejects(order("TOLU-LAMPS"), /Invalid promo code/);
  });

  it("a code for one seller discounts only that seller's order, and the preview matches", async () => {
    await platformCode("LAMPS10", {discountType: "percentage", discountValue: 10, providerId: "abuja_seller"});
    const items = [{productId: "lamp", variantId: null, quantity: 1}, {productId: "p1", variantId: null, quantity: 1}];

    const preview = await call(fns.validatePromoCode, "shopper", {code: "lamps10", items});
    assert.equal(preview.discountAmount, 800);
    assert.equal(preview.eligibleSubtotal, 8000);
    assert.deepEqual(preview.sellers, [{providerId: "abuja_seller", amount: 800}]);

    const res = await order("LAMPS10", items);
    assert.equal(res.totalAmount, 11200); // (₦8,000 − ₦800) + ₦4,000, pickup
    const orders = await Promise.all(res.orderIds.map(async (id: string) => (await db.collection("product_orders").doc(id).get()).data()));
    const lampOrder = orders.find((o) => o?.providerId === "abuja_seller");
    const drillOrder = orders.find((o) => o?.providerId === "seller");
    assert.deepEqual([lampOrder?.discountAmount, lampOrder?.couponCode, lampOrder?.totalAmount], [800, "LAMPS10", 7200]);
    assert.deepEqual([drillOrder?.discountAmount, drillOrder?.couponCode, drillOrder?.totalAmount], [0, null, 4000]);
    assert.equal((await wallet("shopper")).balance, 3000);
  });

  it("refuses a code that covers nothing in the cart", async () => {
    await platformCode("DRILLS", {discountType: "fixed", discountValue: 500, productIds: ["p1"]});
    await assert.rejects(call(fns.validatePromoCode, "shopper", {code: "DRILLS", items: [{productId: "lamp", quantity: 1}]}),
      /doesn't apply to any item/);
  });
});

describe("holds and the books", () => {
  it("releases matured holds into the seller's wallet", async () => {
    const holds = await db.collection(EARNING_HOLDS).where("providerId", "==", "seller").get();
    await Promise.all(holds.docs.map((d) => d.ref.update({releaseAt: Timestamp.fromMillis(Date.now() - 1000)})));
    assert.equal(await releaseDueHolds(db), 2);
    const sellerWallet = await wallet("seller");
    assert.equal(sellerWallet.balance, 10100 + 8500);
    assert.equal(sellerWallet.heldEarnings, 0);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("seller")), 1_860_000);
    // J-16: and an email says so, once for the run.
    const mail = (await db.collection("mail_queue").where("userId", "==", "seller").get()).docs.map((d) => d.data().email)
      .filter((e) => /is now in your wallet/.test(e.subject));
    assert.equal(mail.length, 1);
    assert.equal(mail[0].subject, "₦18,600 is now in your wallet");
  });

  it("the trial balance still balances", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });
});

describe("promoter profiles", () => {
  // Promoter sign-ups are limited per connection; every test call comes from the same one.
  beforeEach(async () => {
    const counters = await db.collection("rate_limits").get();
    await Promise.all(counters.docs.map((c) => c.ref.delete()));
  });
  const promoter = async (uid: string) => (await db.collection("promoters").doc(uid).get()).data();

  before(async () => {
    await db.collection("users").doc("tolu").set({firstName: "Tolu", lastName: "Ade", email: "tolu@example.com", role: "client"});
    await db.collection("users").doc("kemi").set({firstName: "Kemi", email: "kemi@example.com", role: "client"});
  });

  it("a signed-in user applies and waits for approval", async () => {
    const res = await call(fns.registerPromoter, "tolu", {handle: "tolu", socials: [{platform: "Instagram", url: "https://instagram.com/tolu"}]});
    assert.deepEqual([res.status, res.handle], ["pending", "TOLU"]);
    const p = await promoter("tolu");
    assert.deepEqual([p?.status, p?.displayName, p?.email, p?.payout], ["pending", "Tolu Ade", "tolu@example.com", null]);
    assert.equal((await db.collection("promoter_handles").doc("TOLU").get()).data()?.uid, "tolu");
  });

  it("refuses a second application, a taken handle and bad input", async () => {
    await assert.rejects(call(fns.registerPromoter, "tolu", {handle: "TOLU2"}), /already applied/);
    await assert.rejects(call(fns.registerPromoter, "kemi", {handle: "Tolu"}), /TOLU is taken/);
    await assert.rejects(call(fns.registerPromoter, "kemi", {handle: "K"}), /3–15 letters/);
    await assert.rejects(call(fns.registerPromoter, "kemi", {handle: "KEMI", socials: [{platform: "X", url: "javascript:alert(1)"}]}), /https:\/\//);
    assert.equal(await promoter("kemi"), undefined);
  });

  it("only an admin approves, and suspending needs a reason", async () => {
    await assert.rejects(call(fns.setPromoterStatus, "tolu", {promoterId: "tolu", status: "active"}), /Admin privileges/);
    await call(fns.setPromoterStatus, ADMIN_UID, {promoterId: "tolu", status: "active"});
    assert.deepEqual([(await promoter("tolu"))?.status, (await promoter("tolu"))?.approvedBy], ["active", ADMIN_UID]);
    await assert.rejects(call(fns.setPromoterStatus, ADMIN_UID, {promoterId: "tolu", status: "active"}), /already active/);
    await assert.rejects(call(fns.setPromoterStatus, ADMIN_UID, {promoterId: "tolu", status: "suspended"}), /Give a reason/);
    await call(fns.setPromoterStatus, ADMIN_UID, {promoterId: "tolu", status: "suspended", reason: "Spam links"});
    assert.deepEqual([(await promoter("tolu"))?.status, (await promoter("tolu"))?.suspendedReason], ["suspended", "Spam links"]);
  });

  it("approves on sign-up when the admin turns on auto-approval", async () => {
    await db.collection("platform_settings").doc("promoters").set({autoApprovePromoters: true});
    const res = await call(fns.registerPromoter, "kemi", {handle: "KEMI"});
    assert.equal(res.status, "active");
    assert.equal((await promoter("kemi"))?.approvedBy, "auto");
    await db.collection("platform_settings").doc("promoters").delete();
  });
});

describe("promoter sign-up limit", () => {
  // Instant approval (autoApprovePromoters) makes sign-ups worth limiting: 3 an hour, 5 a day per connection.
  it("refuses a fourth promoter sign-up from one connection within the hour", async () => {
    const counters = await db.collection("rate_limits").get();
    await Promise.all(counters.docs.map((c) => c.ref.delete()));
    for (const [uid, handle] of [["lim1", "LIMONE"], ["lim2", "LIMTWO"], ["lim3", "LIMTHREE"], ["lim4", "LIMFOUR"]]) {
      await db.collection("users").doc(uid).set({firstName: "Lim", lastName: uid, email: `${uid}@example.com`, role: "client"});
      // All from one connection (the same IP address), as real requests carry.
      const attempt = fft.wrap(fns.registerPromoter as never)({data: {handle}, auth: {uid, token: {}}, rawRequest: {ip: "102.89.0.7"}} as never) as Promise<unknown>;
      if (uid === "lim4") await assert.rejects(attempt, /Too many promoter sign-ups/);
      else await attempt;
    }
    assert.equal((await db.collection("promoters").doc("lim4").get()).exists, false);
    await Promise.all((await db.collection("rate_limits").get()).docs.map((c) => c.ref.delete()));
  });
});

describe("promo campaigns", () => {
  // Promoter sign-ups are limited per connection; every test call comes from the same one.
  beforeEach(async () => {
    const counters = await db.collection("rate_limits").get();
    await Promise.all(counters.docs.map((c) => c.ref.delete()));
  });
  const terms = (over: object = {}) => ({
    title: "Festive sale", status: "active", joinMode: "open", productScope: {type: "all"},
    commission: {type: "percentage", value: 10}, buyerDiscount: {type: "percentage", value: 5}, ...over,
  });
  let openId = "";
  let inviteOnlyId = "";

  before(async () => {
    await db.collection("users").doc("amaka").set({firstName: "Amaka", businessName: "Amaka Stores", email: "amaka@example.com", role: "provider"});
    await db.collection("products").doc("bag").set({providerId: "amaka", providerName: "Amaka Stores", title: "Bag", price: 10000, stock: 5, status: "active"});
    await db.collection("products").doc("purse").set({providerId: "amaka", providerName: "Amaka Stores", title: "Purse", price: 2000, stock: 5, status: "active"});
    // Amaka and Seyi (another provider) are approved promoters too; Kemi was auto-approved above.
    await db.collection("promoters").doc("amaka").set({uid: "amaka", handle: "AMAKA", status: "active", email: "amaka@example.com"});
    await db.collection("promoters").doc("seller").set({uid: "seller", handle: "SEYI", status: "active", email: "seyi@example.com"});
    await db.collection("promoter_handles").doc("SEYI").set({uid: "seller"});
  });

  it("only providers create campaigns, for their own products", async () => {
    await assert.rejects(call(fns.upsertPromoCampaign, "shopper", terms()), /Only providers/);
    await assert.rejects(call(fns.upsertPromoCampaign, "amaka", terms({productScope: {type: "products", productIds: ["lamp"]}})),
      /your own products/);
  });

  it("keeps discount and commission inside the limits", async () => {
    await assert.rejects(call(fns.upsertPromoCampaign, "amaka", terms({commission: {type: "percentage", value: 40}})), /from 1 to 30/);
    await assert.rejects(call(fns.upsertPromoCampaign, "amaka", terms({buyerDiscount: {type: "percentage", value: 70}, commission: {type: "percentage", value: 25}})),
      /at most 90%/);
    // A fixed 500 off plus a fixed 1,500 commission is the whole 2,000 purse.
    await assert.rejects(call(fns.upsertPromoCampaign, "amaka", terms({buyerDiscount: {type: "fixed", value: 500}, commission: {type: "fixed", value: 1500}})),
      /cheapest product/);
  });

  it("a promoter joins an open campaign and gets a code", async () => {
    openId = (await call(fns.upsertPromoCampaign, "amaka", terms())).campaignId;
    const res = await call(fns.joinPromoCampaign, "kemi", {campaignId: openId});
    assert.equal(res.code, "KEMI-AMAKA");
    const code = (await db.collection("promo_codes").doc("KEMI-AMAKA").get()).data();
    assert.deepEqual([code?.kind, code?.campaignId, code?.providerId, code?.promoterId, code?.isActive], ["promoter", openId, "amaka", "kemi", true]);
    const member = (await db.collection("promo_campaigns").doc(openId).collection("members").doc("kemi").get()).data();
    assert.deepEqual([member?.code, member?.joinedVia, member?.status], ["KEMI-AMAKA", "open", "active"]);
    assert.equal((await db.collection("promo_campaigns").doc(openId).get()).data()?.stats.promoters, 1);
    await assert.rejects(call(fns.joinPromoCampaign, "kemi", {campaignId: openId}), /already in this campaign/);
  });

  it("another provider can promote it, but nobody promotes their own", async () => {
    assert.equal((await call(fns.joinPromoCampaign, "seller", {campaignId: openId})).code, "SEYI-AMAKA");
    await assert.rejects(call(fns.joinPromoCampaign, "amaka", {campaignId: openId}), /your own products/);
    await assert.rejects(call(fns.joinPromoCampaign, "tolu", {campaignId: openId}), /Only approved promoters/);
  });

  it("invite-only campaigns are joined by accepting an invite", async () => {
    inviteOnlyId = (await call(fns.upsertPromoCampaign, "amaka", terms({title: "VIP", joinMode: "invite_only"}))).campaignId;
    await assert.rejects(call(fns.joinPromoCampaign, "kemi", {campaignId: inviteOnlyId}), /invite-only/);
    await assert.rejects(call(fns.invitePromoter, "amaka", {campaignId: inviteOnlyId, promoter: "TOLU"}), /No approved promoter/);
    await assert.rejects(call(fns.invitePromoter, "seller", {campaignId: inviteOnlyId, promoter: "KEMI"}), /Campaign not found/);

    const invite = await call(fns.invitePromoter, "amaka", {campaignId: inviteOnlyId, promoter: "Kemi@Example.com"});
    assert.equal(invite.handle, "KEMI");
    await assert.rejects(call(fns.invitePromoter, "amaka", {campaignId: inviteOnlyId, promoter: "kemi"}), /already has an invite/);
    await assert.rejects(call(fns.respondPromoInvite, "seller", {inviteId: invite.inviteId, accept: true}), /Invite not found/);

    // KEMI-AMAKA is taken by the open campaign, so this one gets the next free code.
    const res = await call(fns.respondPromoInvite, "kemi", {inviteId: invite.inviteId, accept: true});
    assert.equal(res.code, "KEMI-AMAKA2");
    assert.equal((await db.collection("promo_invites").doc(invite.inviteId).get()).data()?.status, "accepted");
    await assert.rejects(call(fns.respondPromoInvite, "kemi", {inviteId: invite.inviteId, accept: false}), /already accepted/);
  });

  it("a removed promoter's code stops working and they can't rejoin", async () => {
    await assert.rejects(call(fns.removePromoterFromCampaign, "seller", {campaignId: openId, promoterId: "kemi"}), /Campaign not found/);
    await call(fns.removePromoterFromCampaign, "amaka", {campaignId: openId, promoterId: "kemi"});
    assert.equal((await db.collection("promo_codes").doc("KEMI-AMAKA").get()).data()?.isActive, false);
    assert.equal((await db.collection("promo_campaigns").doc(openId).get()).data()?.stats.promoters, 1);
    await assert.rejects(call(fns.joinPromoCampaign, "kemi", {campaignId: openId}), /removed you/);
  });

  it("paused and ended campaigns can't be joined, and ended ones can't be edited", async () => {
    await call(fns.upsertPromoCampaign, "amaka", {...terms(), campaignId: openId, status: "paused"});
    await assert.rejects(call(fns.joinPromoCampaign, "kemi", {campaignId: openId}), /isn't running/);
    await call(fns.upsertPromoCampaign, "amaka", {...terms(), campaignId: openId, status: "ended"});
    await assert.rejects(call(fns.upsertPromoCampaign, "amaka", {...terms(), campaignId: openId, status: "active"}), /has ended/);
  });
});

describe("promoter commission at checkout and delivery", () => {
  const order = (couponCode: string, productId = "bag") => call(fns.placeProductOrder, "pbuyer", {
    items: [{productId, variantId: null, quantity: 1}],
    couponCode, deliveryOption: "pickup", shippingAddress: address, paymentMethod: "wallet",
  });
  const doc = async (path: string) => (await db.doc(path).get()).data();
  const campaign = (over: object) => call(fns.upsertPromoCampaign, "amaka", {
    title: "Launch", status: "active", joinMode: "open", productScope: {type: "all"},
    commission: {type: "percentage", value: 10}, buyerDiscount: {type: "percentage", value: 5}, ...over,
  });
  let campaignId = "";
  let code = "";
  let orderId = "";

  before(async () => {
    await db.collection("users").doc("pbuyer").set({firstName: "Pat", email: "pat@example.com", role: "client"});
    await db.collection("wallets").doc("pbuyer").set({userId: "pbuyer", balance: 100000, totalSpending: 0});
    campaignId = (await campaign({})).campaignId;
    code = (await call(fns.joinPromoCampaign, "seller", {campaignId})).code;
  });
  // These tests place more orders a minute than one buyer is allowed.
  beforeEach(async () => {
    const counters = await db.collection("rate_limits").get();
    await Promise.all(counters.docs.map((d) => d.ref.delete()));
  });

  it("the preview shows the discount, and nobody can use their own code", async () => {
    const preview = await call(fns.validatePromoCode, "pbuyer", {code, items: [{productId: "bag", quantity: 1}]});
    assert.deepEqual([preview.discountAmount, preview.eligibleSubtotal], [500, 10000]);
    assert.equal(preview.commission, undefined);
    await assert.rejects(call(fns.validatePromoCode, "seller", {code, items: [{productId: "bag", quantity: 1}]}), /your own promo code/);
  });

  it("an order with a promoter code records the commission the seller will pay", async () => {
    const res = await order(code);
    orderId = res.orderId;
    assert.equal(res.totalAmount, 9500); // 10,000 less 5%
    const o = await doc(`product_orders/${orderId}`);
    assert.deepEqual([o?.promoterId, o?.campaignId, o?.commissionAmount, o?.discountFundedBy, o?.couponCode],
      ["seller", campaignId, 950, "provider", code]); // 10% of 9,500
    const a = await doc(`promo_attributions/${orderId}`);
    assert.deepEqual([a?.status, a?.commissionAmount, a?.buyerId], ["pending", 950, "pbuyer"]);
    const stats = (await doc(`promo_campaigns/${campaignId}`))?.stats;
    assert.deepEqual([stats.orders, stats.commissionPending], [1, 950]);
    assert.equal((await doc("promoters/seller"))?.stats.pending, 950);
  });

  it("on delivery the commission is split off and held 48 hours", async () => {
    const before = await getAccountBalanceKobo(db, providerPendingAccount("amaka"));
    await call(fns.confirmProductOrderReceived, "pbuyer", {orderId});
    assert.equal(await getAccountBalanceKobo(db, providerPendingAccount("amaka")) - before, 807_500); // 9,500 less the 475 fee (5%) and 950 commission
    assert.equal(await getAccountBalanceKobo(db, promoterPendingAccount("seller")), 95_000);
    assert.equal((await doc(`product_orders/${orderId}`))?.platformFee, 475);
    assert.equal((await doc(`product_orders/${orderId}`))?.payoutAmount, 8075);
    assert.equal((await doc(`promo_attributions/${orderId}`))?.status, "held");
    const hold = await doc(`${EARNING_HOLDS}/product_order:${orderId}:release:promoter`);
    assert.deepEqual([hold?.holderType, hold?.providerId, hold?.amount, hold?.status], ["promoter", "seller", 950, "held"]);
  });

  it("when the hold ends the commission reaches the promoter's wallet", async () => {
    const walletBefore = Number((await wallet("seller")).balance) || 0;
    const holds = await db.collection(EARNING_HOLDS).where("orderId", "==", orderId).get();
    await Promise.all(holds.docs.map((d) => d.ref.update({releaseAt: Timestamp.fromMillis(Date.now() - 1000)})));
    await releaseDueHolds(db);
    assert.equal((Number((await wallet("seller")).balance) || 0) - walletBefore, 950);
    assert.equal(await getAccountBalanceKobo(db, promoterPendingAccount("seller")), 0);
    assert.equal((await doc(`promo_attributions/${orderId}`))?.status, "paid");
    const stats = (await doc(`promo_campaigns/${campaignId}`))?.stats;
    assert.deepEqual([stats.commissionPending, stats.commissionPaid], [0, 950]);
    const promoterStats = (await doc("promoters/seller"))?.stats;
    assert.deepEqual([promoterStats.pending, promoterStats.earned, promoterStats.deliveredOrders], [0, 950, 1]);
  });

  it("a refund before delivery owes the promoter nothing", async () => {
    const res = await order(code, "purse");
    assert.equal((await doc(`product_orders/${res.orderId}`))?.commissionAmount, 190); // 10% of 1,900
    assert.equal((await doc(`promo_campaigns/${campaignId}`))?.stats.commissionPending, 190);
    await call(fns.adminSettleProductOrder, ADMIN_UID, {orderId: res.orderId, resolution: "refund", notes: "Out of stock"});
    assert.equal((await doc(`promo_attributions/${res.orderId}`))?.status, "reversed");
    const stats = (await doc(`promo_campaigns/${campaignId}`))?.stats;
    assert.deepEqual([stats.orders, stats.commissionPending], [1, 0]);
    assert.equal((await doc("promoters/seller"))?.stats.pending, 0);
  });

  it("a commission budget refuses the code once used up, or keeps only the discount", async () => {
    const capped = (await campaign({title: "Capped", budgetCap: 1000})).campaignId;
    const cappedCode = (await call(fns.joinPromoCampaign, "kemi", {campaignId: capped})).code;
    await order(cappedCode); // 950 of the 1,000 budget
    await assert.rejects(order(cappedCode), /reached its limit/);

    await call(fns.upsertPromoCampaign, "amaka", {
      campaignId: capped, title: "Capped", status: "active", joinMode: "open", productScope: {type: "all"},
      commission: {type: "percentage", value: 10}, buyerDiscount: {type: "percentage", value: 5},
      budgetCap: 1000, afterBudget: "discount_only",
    });
    const res = await order(cappedCode);
    const o = await doc(`product_orders/${res.orderId}`);
    assert.deepEqual([o?.discountAmount, o?.commissionAmount], [500, 0]);
  });

  it("a platform code's discount is paid to the seller by EazyBuka", async () => {
    await db.collection("promo_codes").doc("EAZY10").set({code: "EAZY10", kind: "platform", isActive: true, discountType: "percentage", discountValue: 10});
    const res = await order("EAZY10");
    assert.equal(res.totalAmount, 9000);
    assert.equal((await doc(`product_orders/${res.orderId}`))?.discountFundedBy, "platform");
    const before = await getAccountBalanceKobo(db, providerPendingAccount("amaka"));
    await call(fns.confirmProductOrderReceived, "pbuyer", {orderId: res.orderId});
    assert.equal(await getAccountBalanceKobo(db, providerPendingAccount("amaka")) - before, 950_000); // the full 10,000 (EazyBuka funds the discount) less the 5% fee
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.marketingExpense.accountId), 100_000);
  });

  it("the trial balance still balances", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });
});

// Your decision 2026-11-17: a provider withdraws to a bank only once their identity is verified.
// Before, only the role was checked, so an unverified provider could cash out (see BUG-059).
describe("provider withdrawals need approved KYC", () => {
  const bankDetails = {bankName: "Test Bank", bankCode: "999", accountNumber: "0123456789", accountName: "Kunle Pro"};
  before(async () => {
    await db.collection("users").doc("kunle").set({firstName: "Kunle", lastName: "Pro", email: "kunle@example.com", role: "provider", kycStatus: "pending"});
    await db.collection("users").doc("kemi").set({firstName: "Kemi", lastName: "Pro", email: "kemi@example.com", role: "provider", kycStatus: "approved"});
  });
  beforeEach(async () => {
    const counters = await db.collection("rate_limits").get();
    await Promise.all(counters.docs.map((d) => d.ref.delete()));
  });

  it("refuses a provider whose KYC isn't approved, before anything else", async () => {
    await assert.rejects(call(fns.requestWithdrawal, "kunle", {amount: 2000, bankDetails}), /verify your identity/i);
  });

  it("lets a verified provider on to the bank checks", async () => {
    // Past the KYC check; the test bank account then can't be verified with Paystack.
    await assert.rejects(call(fns.requestWithdrawal, "kemi", {amount: 2000, bankDetails}), /Could not verify this bank account/);
  });
});

describe("promoter withdrawals", () => {
  const bankDetails = {bankName: "Test Bank", bankCode: "999", accountNumber: "0123456789", accountName: "Ola Promo"};
  const withdraw = (uid: string, amount: number) => call(fns.requestWithdrawal, uid, {amount, bankDetails});

  before(async () => {
    await db.collection("users").doc("ola").set({firstName: "Ola", lastName: "Promo", email: "ola@example.com", role: "client"});
    await db.collection("promoters").doc("ola").set({uid: "ola", handle: "OLA", status: "active", stats: {earned: 5000}});
    await db.collection("withdrawals").doc("wth_ola_1").set({userId: "ola", amount: 3000, status: "pending"});
    await db.collection("withdrawals").doc("wth_ola_2").set({userId: "ola", amount: 4000, status: "rejected"});
  });
  beforeEach(async () => {
    const counters = await db.collection("rate_limits").get();
    await Promise.all(counters.docs.map((d) => d.ref.delete()));
  });

  it("a customer who isn't a promoter still can't withdraw", async () => {
    await assert.rejects(withdraw("pbuyer", 1000), /providers and approved promoters/);
  });

  it("a promoter can't withdraw more than the commission they've earned", async () => {
    // Earned 5,000; 3,000 is already on its way and the rejected 4,000 doesn't count.
    await assert.rejects(withdraw("ola", 2500), /up to ₦2,000/);
  });

  it("a promoter's withdrawal within their earnings goes on to the bank checks", async () => {
    // Past the promoter limit; the test bank account then can't be verified with Paystack.
    await assert.rejects(withdraw("ola", 2000), /Could not verify this bank account/);
  });
});

describe("share-link clicks", () => {
  it("counts a visit for an active promoter code, signed in or not, and ignores others", async () => {
    const code = (await db.collection("promo_codes").where("promoterId", "==", "seller").where("isActive", "==", true).limit(1).get()).docs[0];
    const {campaignId} = code.data();
    const clicks = async () => [
      (await db.collection("promo_campaigns").doc(campaignId).get()).data()?.stats.clicks || 0,
      (await db.collection("promo_campaigns").doc(campaignId).collection("members").doc("seller").get()).data()?.stats.clicks || 0,
      (await db.collection("promoters").doc("seller").get()).data()?.stats.clicks || 0,
    ];
    const before = await clicks();
    await fft.wrap(fns.trackPromoClick as never)({data: {code: code.id.toLowerCase()}, rawRequest: {ip: "10.0.0.1"}} as never);
    await call(fns.trackPromoClick, "pbuyer", {code: code.id});
    // Clicks are queued; the totals move when the rollup runs.
    assert.deepEqual(await clicks(), before);
    assert.equal(await rollUpClicks(), 2);
    assert.deepEqual(await clicks(), before.map((n) => n + 2));
    assert.equal((await db.collection("promo_clicks").get()).size, 0);
    await call(fns.trackPromoClick, "pbuyer", {code: "KEMI-AMAKA"}); // switched off when Kemi was removed
    await call(fns.trackPromoClick, "pbuyer", {code: "NOPE-NOPE"});
    await call(fns.trackPromoClick, "pbuyer", {code: "EAZY10"}); // a platform code
    assert.equal(await rollUpClicks(), 0);
    assert.deepEqual(await clicks(), before.map((n) => n + 2));
  });
});

describe("promoter settings, usage limits and refunds after delivery", () => {
  const order = (uid: string, couponCode: string | null, productId = "hat") => call(fns.placeProductOrder, uid, {
    items: [{productId, variantId: null, quantity: 1}],
    couponCode, deliveryOption: "pickup", shippingAddress: address, paymentMethod: "wallet",
  });
  const doc = async (path: string) => (await db.doc(path).get()).data();
  const balance = (account: string) => getAccountBalanceKobo(db, account);
  const deliver = (orderId: string) => call(fns.confirmProductOrderReceived, "pbuyer", {orderId});
  const endHolds = async (orderId: string) => {
    const holds = await db.collection(EARNING_HOLDS).where("orderId", "==", orderId).get();
    await Promise.all(holds.docs.map((d) => d.ref.update({releaseAt: Timestamp.fromMillis(Date.now() - 1000)})));
    await releaseDueHolds(db);
  };
  const refund = (orderId: string) => call(fns.adminRefundDeliveredProductOrder, ADMIN_UID, {orderId, reason: "Item arrived broken"});
  let campaignId = "";
  let codeS = "";
  let codeK = "";

  before(async () => {
    await db.collection("users").doc("qbuyer").set({firstName: "Quinn", email: "quinn@example.com", role: "client"});
    await db.collection("wallets").doc("qbuyer").set({userId: "qbuyer", balance: 50000, totalSpending: 0});
    await db.collection("products").doc("hat").set({providerId: "amaka", providerName: "Amaka Stores", title: "Hat", price: 5000, stock: 50, status: "active"});
    await db.collection("products").doc("pin").set({providerId: "abuja_seller", providerName: "Abuja Lights", title: "Pin", price: 400, stock: 50, status: "active"});
    await db.collection("platform_settings").doc("promoters").set({holdHours: 24, minWithdrawal: 3000});
    campaignId = (await call(fns.upsertPromoCampaign, "amaka", {
      title: "Hats", status: "active", joinMode: "open", productScope: {type: "products", productIds: ["hat"]},
      commission: {type: "percentage", value: 10}, buyerDiscount: {type: "percentage", value: 5},
    })).campaignId;
    codeS = (await call(fns.joinPromoCampaign, "seller", {campaignId})).code;
    codeK = (await call(fns.joinPromoCampaign, "kemi", {campaignId})).code;
  });
  beforeEach(async () => {
    const counters = await db.collection("rate_limits").get();
    await Promise.all(counters.docs.map((d) => d.ref.delete()));
  });
  after(async () => {
    await db.collection("platform_settings").doc("promoters").delete();
  });

  it("promoter commission is held for the admin's hold length; seller earnings stay at 48 hours", async () => {
    const {orderId} = await order("pbuyer", codeS);
    await deliver(orderId);
    const hours = (h?: FirebaseFirestore.DocumentData) => Math.round((h?.releaseAt.toMillis() - Date.now()) / 3_600_000);
    assert.equal(hours(await doc(`${EARNING_HOLDS}/product_order:${orderId}:release:promoter`)), 24);
    assert.equal(hours(await doc(`${EARNING_HOLDS}/product_order:${orderId}:release`)), 48);
  });

  it("a promoter's withdrawal minimum comes from the settings", async () => {
    const bankDetails = {bankName: "Test Bank", bankCode: "999", accountNumber: "0123456789", accountName: "Ola Promo"};
    await assert.rejects(call(fns.requestWithdrawal, "ola", {amount: 2000, bankDetails}), /Minimum withdrawal amount is ₦3,000/);
  });

  it("a refund after delivery takes the shares back from the holds", async () => {
    const {orderId} = await order("pbuyer", codeS);
    await deliver(orderId); // 4,750 paid: 238 fee (5%, rounded), 475 to the promoter, 4,037 to the seller
    const buyerBefore = await balance(userWalletAccount("pbuyer"));
    const sellerBefore = await balance(providerPendingAccount("amaka"));
    const promoterBefore = await balance(promoterPendingAccount("seller"));
    await refund(orderId);
    assert.equal(await balance(userWalletAccount("pbuyer")) - buyerBefore, 475_000);
    assert.equal(sellerBefore - await balance(providerPendingAccount("amaka")), 403_700);
    assert.equal(promoterBefore - await balance(promoterPendingAccount("seller")), 47_500);
    assert.equal((await doc(`${EARNING_HOLDS}/product_order:${orderId}:release`))?.status, "reversed");
    assert.equal((await doc(`${EARNING_HOLDS}/product_order:${orderId}:release:promoter`))?.status, "reversed");
    assert.deepEqual([(await doc(`product_orders/${orderId}`))?.paymentStatus, (await doc(`promo_attributions/${orderId}`))?.status],
      ["refunded", "reversed"]);
    await assert.rejects(refund(orderId), /Only delivered orders/);
  });

  it("after the holds end it takes them back from the wallets, or refuses if the money has gone", async () => {
    const paidOut = await order("pbuyer", codeS);
    await deliver(paidOut.orderId);
    await endHolds(paidOut.orderId);
    const sellerWallet = await balance(userWalletAccount("amaka"));
    const promoterWallet = await balance(userWalletAccount("seller"));
    await refund(paidOut.orderId);
    assert.equal(sellerWallet - await balance(userWalletAccount("amaka")), 403_700);
    assert.equal(promoterWallet - await balance(userWalletAccount("seller")), 47_500);
    assert.equal((await doc(`promo_campaigns/${campaignId}`))?.stats.commissionPaid, 0); // paid out, then taken back

    // Kemi earns 475 and spends 400 of it, so it can't be taken back.
    const spent = await order("pbuyer", codeK);
    await deliver(spent.orderId);
    await endHolds(spent.orderId);
    await order("kemi", null, "pin");
    const buyerBefore = await balance(userWalletAccount("pbuyer"));
    await assert.rejects(refund(spent.orderId), /promoter's wallet has only ₦75 of the ₦475/);
    assert.equal(await balance(userWalletAccount("pbuyer")), buyerBefore);
    assert.equal((await doc(`product_orders/${spent.orderId}`))?.paymentStatus, "escrow_released");
  });

  it("a code's total uses are limited", async () => {
    await db.collection("promo_codes").doc("ONCE").set({code: "ONCE", kind: "platform", isActive: true, discountType: "fixed", discountValue: 100, usageLimit: 1, usedCount: 0});
    await order("pbuyer", "ONCE");
    await assert.rejects(order("qbuyer", "ONCE", "pin"), /has been used up/);
    assert.equal((await doc("promo_codes/ONCE"))?.usedCount, 1);
  });

  it("a buyer's uses are limited, and a refunded order gives the use back", async () => {
    await db.collection("promo_codes").doc("MINE1").set({code: "MINE1", kind: "platform", isActive: true, discountType: "fixed", discountValue: 100, perBuyerLimit: 1});
    const first = await order("pbuyer", "MINE1");
    await assert.rejects(order("pbuyer", "MINE1"), /already used "MINE1"/);
    await call(fns.adminSettleProductOrder, ADMIN_UID, {orderId: first.orderId, resolution: "refund", notes: "Changed mind"});
    await order("pbuyer", "MINE1");
  });

  it("a campaign's per-buyer limit covers every promoter's code in it", async () => {
    await call(fns.upsertPromoCampaign, "amaka", {
      campaignId, title: "Hats", status: "active", joinMode: "open", productScope: {type: "products", productIds: ["hat"]},
      commission: {type: "percentage", value: 10}, buyerDiscount: {type: "percentage", value: 5}, perBuyerLimit: 1,
    });
    // pbuyer already has orders in this campaign that weren't refunded (one with Kemi's code).
    await assert.rejects(order("pbuyer", codeS), /already used/);
    await order("qbuyer", codeS);
  });

  it("the trial balance still balances", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });
});

describe("promoters: card checkout, simultaneous withdrawals and expiry", () => {
  const realPost = axios.post;
  const realGet = axios.get;
  const doc = async (path: string) => (await db.doc(path).get()).data();
  let code = "";
  let campaignId = "";

  before(async () => {
    await db.collection("products").doc("scarf").set({providerId: "amaka", providerName: "Amaka Stores", title: "Scarf", price: 4000, stock: 20, status: "active"});
    await db.collection("users").doc("cbuyer").set({firstName: "Chidi", email: "chidi@example.com", role: "client"});
    campaignId = (await call(fns.upsertPromoCampaign, "amaka", {
      title: "Scarves", status: "active", joinMode: "open", productScope: {type: "products", productIds: ["scarf"]},
      commission: {type: "percentage", value: 10}, buyerDiscount: {type: "none", value: 0},
    })).campaignId;
    code = (await call(fns.joinPromoCampaign, "seller", {campaignId})).code;
    // Paystack: checkout gets a payment link; withdrawals resolve the bank account to the user's name.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (axios as any).post = async () => ({data: {status: true, data: {authorization_url: "https://checkout.paystack.test/x", access_code: "ac"}}});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (axios as any).get = async () => ({data: {status: true, data: {account_name: "PRIYA OKAFOR"}}});
    setPaystackTransferApi({
      createRecipient: async () => "RCP_test",
      initiateTransfer: async () => ({status: "pending", transferCode: "TRF_test", feeKobo: 0}),
      verifyTransfer: async () => ({status: "pending", transferCode: "TRF_test", feeKobo: 0}),
    } as never);
  });
  after(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (axios as any).post = realPost;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (axios as any).get = realGet;
  });
  beforeEach(async () => {
    const counters = await db.collection("rate_limits").get();
    await Promise.all(counters.docs.map((d) => d.ref.delete()));
  });

  it("a card payment confirmed by the webhook and the redirect at once counts the commission once", async () => {
    const promoterBefore = Number((await doc("promoters/seller"))?.stats?.pending) || 0;
    const res = await call(fns.placeProductOrder, "cbuyer", {
      items: [{productId: "scarf", variantId: null, quantity: 1}], couponCode: code,
      deliveryOption: "pickup", shippingAddress: address, paymentMethod: "paystack",
    });
    assert.equal((await doc(`promo_attributions/${res.orderId}`))?.status, "awaiting_payment");
    const reference = String(res.reference);
    const kobo = Number((await doc(`payments/${reference}`))?.amountKobo);
    const paid = async (ref: string) => toPaystackTransaction({reference: ref, status: "success", amount: kobo, currency: "NGN", fees: 0});
    const outcomes = await Promise.all([
      fulfillPayment(db, reference, "webhook", paid),
      fulfillPayment(db, reference, "callback", paid),
      fulfillPayment(db, reference, "reconcile", paid),
    ]);
    assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
    const a = await doc(`promo_attributions/${res.orderId}`);
    assert.deepEqual([a?.status, a?.commissionAmount], ["pending", 400]);
    const stats = (await doc(`promo_campaigns/${campaignId}`))?.stats;
    assert.deepEqual([stats.orders, stats.commissionPending], [1, 400]);
    assert.equal((Number((await doc("promoters/seller"))?.stats?.pending) || 0) - promoterBefore, 400);
  });

  it("a promoter can't withdraw more than they've earned by sending two requests at once", async () => {
    // A promoter-only account: ₦3,000 earned commission plus ₦2,000 of other wallet money.
    await db.collection("users").doc("priya").set({firstName: "Priya", lastName: "Okafor", email: "priya@example.com", role: "client"});
    await db.collection("promoters").doc("priya").set({uid: "priya", handle: "PRIYA", status: "active", stats: {earned: 3000}});
    await db.collection("wallets").doc("priya").set({userId: "priya", balance: 5000, totalSpending: 0});
    const bankDetails = {bankName: "Test Bank", bankCode: "058", accountNumber: "0123456789", accountName: "Priya Okafor"};
    const results = await Promise.allSettled([
      call(fns.requestWithdrawal, "priya", {amount: 2000, bankDetails}),
      call(fns.requestWithdrawal, "priya", {amount: 2000, bankDetails}),
    ]);
    const refused = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    assert.equal(results.length - refused.length, 1, "exactly one withdrawal should go through");
    assert.match(String(refused[0]?.reason?.message), /up to ₦1,000/);
    const live = (await db.collection("withdrawals").where("userId", "==", "priya").get()).docs
      .filter((d) => !["rejected", "failed", "reversed"].includes(d.data().status));
    assert.equal(live.reduce((n, d) => n + Number(d.data().amount), 0), 2000);
  });

  // BUG-071: the payout name is the name the bank confirms on the first withdrawal, then locked.
  it("the first withdrawal sets the payout name from the bank; later ones must match it", async () => {
    const priya = await doc("users/priya");
    assert.deepEqual([priya?.payoutName, priya?.payoutNameSource], ["PRIYA OKAFOR", "bank"]);
    // A promoter whose display name isn't the name on their bank can still be paid.
    await db.collection("users").doc("dave").set({firstName: "Dave", lastName: "Smith", email: "dave@example.com", role: "client"});
    await db.collection("promoters").doc("dave").set({uid: "dave", handle: "DAVE", status: "active", stats: {earned: 3000}});
    await db.collection("wallets").doc("dave").set({userId: "dave", balance: 3000, totalSpending: 0});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (axios as any).get = async () => ({data: {status: true, data: {account_name: "OLUWATAYO DAVID"}}});
    const bankDetails = {bankName: "Test Bank", bankCode: "058", accountNumber: "0123456780", accountName: "Dave Smith"};
    await call(fns.requestWithdrawal, "dave", {amount: 1000, bankDetails});
    assert.equal((await doc("users/dave"))?.payoutName, "OLUWATAYO DAVID");
    // After that, an account in someone else's name is refused, naming the payout name.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (axios as any).get = async () => ({data: {status: true, data: {account_name: "CHUKWU EMEKA"}}});
    await assert.rejects(call(fns.requestWithdrawal, "dave", {amount: 1000, bankDetails}), /your payout name, "OLUWATAYO DAVID"/);
    // A second promoter account paying out to Dave's bank account goes to an admin, whatever else.
    await db.collection("users").doc("dave2").set({firstName: "D", lastName: "S", email: "dave2@example.com", role: "client"});
    await db.collection("promoters").doc("dave2").set({uid: "dave2", handle: "DAVE2", status: "active", stats: {earned: 3000}});
    await db.collection("wallets").doc("dave2").set({userId: "dave2", balance: 3000, totalSpending: 0});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (axios as any).get = async () => ({data: {status: true, data: {account_name: "OLUWATAYO DAVID"}}});
    await call(fns.requestWithdrawal, "dave2", {amount: 1000, bankDetails});
    const w2 = (await db.collection("withdrawals").where("userId", "==", "dave2").get()).docs[0].data();
    assert.deepEqual([w2.autoApproved, w2.status], [false, "pending"]);
    assert.match(w2.approvalReason, /also used by another EazyBuka account/);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (axios as any).get = async () => ({data: {status: true, data: {account_name: "PRIYA OKAFOR"}}});
  });

  it("the hourly job ends a campaign past its end date, and its codes stop working", async () => {
    await db.collection("promo_campaigns").doc(campaignId).update({endsAt: Timestamp.fromMillis(Date.now() - 60 * 1000)});
    await fft.wrap(fns.endExpiredPromoCampaigns as never)({} as never);
    assert.equal((await doc(`promo_campaigns/${campaignId}`))?.status, "ended");
    await assert.rejects(call(fns.validatePromoCode, "cbuyer", {code, items: [{productId: "scarf", quantity: 1}]}));
  });
});
