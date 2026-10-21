// End-to-end money flows through the real callables in src/index.ts, on the
// Firestore emulator. Run with `npm run test:ledger`.
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore, Timestamp} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {
  PLATFORM_ACCOUNTS,
  computeTrialBalance,
  getAccountBalanceKobo,
  providerPendingAccount,
  userWalletAccount,
} from "../src/payments/ledger/index.js";
import {EARNING_HOLDS, releaseDueHolds} from "../src/payments/holds.js";

const ADMIN_UID = "hrYD5ThwGlR43wNRQtR9hG0Dsv13";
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
  return fft.wrap(fn as never)({data, auth: {uid, token: {}}} as never) as Promise<CallResult>;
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
  const project = process.env.GCLOUD_PROJECT;
  await fetch(`http://${host}/emulator/v1/projects/${project}/databases/(default)/documents`, {method: "DELETE"});

  await db.collection("users").doc("buyer").set({firstName: "Ada", lastName: "Buyer", email: "ada@example.com", role: "client"});
  await db.collection("users").doc("seller").set({firstName: "Seyi", lastName: "Seller", email: "seyi@example.com", role: "provider"});
  // A wallet that predates the ledger: its balance must be opened on first use.
  await db.collection("wallets").doc("buyer").set({userId: "buyer", balance: 50000, totalSpending: 0});
  await db.collection("products").doc("p1").set({
    providerId: "seller", providerName: "Seyi Store", title: "Drill", price: 4000, stock: 5,
    status: "active", shipping: {shippingFee: 1000},
  });
  await db.collection("courses").doc("c1").set({title: "Tiling 101", price: 10000, providerId: "seller"});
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
    assert.equal(res.payoutAmount, 10500);
    const sellerWallet = await wallet("seller");
    assert.equal(sellerWallet.balance, 0);
    assert.equal(sellerWallet.heldEarnings, 10500);
    assert.equal(await getAccountBalanceKobo(db, providerPendingAccount("seller")), 1_050_000);
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.escrow.accountId), 0);
    const holds = await db.collection(EARNING_HOLDS).where("providerId", "==", "seller").get();
    assert.equal(holds.size, 1);

    // Confirming again moves nothing.
    await assert.rejects(call(fns.confirmProductOrderReceived, "buyer", {orderId}));
    assert.equal((await wallet("seller")).heldEarnings, 10500);
  });

  it("an admin refund returns escrow to the buyer's wallet", async () => {
    const res = await call(fns.placeProductOrder, "buyer", {
      items: [{productId: "p1", variantId: null, quantity: 1}],
      couponCode: null, deliveryOption: "pickup", shippingAddress: address, paymentMethod: "wallet",
    });
    assert.equal((await wallet("buyer")).balance, 35500);
    await call(fns.adminSettleProductOrder, ADMIN_UID, {orderId: res.orderId, resolution: "refund", notes: "Item damaged"});
    assert.equal((await wallet("buyer")).balance, 39500);
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.escrow.accountId), 0);
    const order = (await db.collection("product_orders").doc(res.orderId).get()).data();
    assert.equal(order?.paymentStatus, "refunded");
  });
});

describe("wallet course purchase on the ledger", () => {
  it("splits 95/5, holding the provider's share", async () => {
    await call(fns.payWithWallet, "buyer", {paymentType: "course", targetId: "c1"});
    assert.equal((await wallet("buyer")).balance, 29500);
    assert.equal((await wallet("seller")).heldEarnings, 10500 + 9500);
    assert.equal(await getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.commissionRevenue.accountId), 50_000);

    // Buying it twice is refused and charges nothing.
    await assert.rejects(call(fns.payWithWallet, "buyer", {paymentType: "course", targetId: "c1"}));
    assert.equal((await wallet("buyer")).balance, 29500);
  });

  it("refuses a provider buying their own course", async () => {
    await assert.rejects(call(fns.payWithWallet, "seller", {paymentType: "course", targetId: "c1"}), /own course/);
  });
});

describe("holds and the books", () => {
  it("releases matured holds into the seller's wallet", async () => {
    const holds = await db.collection(EARNING_HOLDS).where("providerId", "==", "seller").get();
    await Promise.all(holds.docs.map((d) => d.ref.update({releaseAt: Timestamp.fromMillis(Date.now() - 1000)})));
    assert.equal(await releaseDueHolds(db), 2);
    const sellerWallet = await wallet("seller");
    assert.equal(sellerWallet.balance, 20000);
    assert.equal(sellerWallet.heldEarnings, 0);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("seller")), 2_000_000);
  });

  it("the trial balance still balances", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });
});
