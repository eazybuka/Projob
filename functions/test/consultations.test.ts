// Paid consultations on the ledger: card fulfilment, duplicate charges, and the
// sweeps that settle or refund a session nobody (or only one side) attended.
// Runs on the Firestore emulator with `npm run test:ledger`.
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore, Timestamp} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {fulfillPayment} from "../src/payments/fulfillment.js";
import {TransactionFetcher, toPaystackTransaction} from "../src/payments/paystack/client.js";
import {
  PLATFORM_ACCOUNTS,
  computeTrialBalance,
  getAccountBalanceKobo,
  providerPendingAccount,
  userWalletAccount,
} from "../src/payments/ledger/index.js";

const fft = functionsTest();
let db: Firestore;

// A 1-hour online consultation at the default ₦5,000/hr: 5,000 + 7.5% VAT (375) + 2.5% fee (125).
const QUOTE = {quotedSubtotal: 5000, quotedVat: 375, maintenanceFee: 125, transportFee: 0, quotedAmount: 5500};
// A past slot, so the sweeps treat the session as over. Each sweep settles every ended
// consultation, other tests' included, so platform-wide accounts (escrow, VAT) are only
// compared in tests where nothing else is waiting.
const PAST = {preferredDate: "2026-01-10", preferredTime: "10:00"};

/**
 * @param {number} naira What Paystack says was charged.
 * @return {TransactionFetcher} A Paystack lookup that reports a successful charge.
 */
function paystackPaid(naira: number): TransactionFetcher {
  return async (reference) => toPaystackTransaction({reference, status: "success", amount: naira * 100, currency: "NGN", fees: 0});
}

/**
 * An accepted consultation request and a pending card payment for it, as
 * createConsultationRequest, acceptance and initializeConsultationPayment leave them.
 * @param {string} id Used for the request, payment reference, client and expert.
 * @param {"online" | "physical"} sessionType The session type.
 * @return {Promise<{requestId: string, reference: string, client: string, expert: string}>} The ids.
 */
async function acceptedAndPending(id: string, sessionType: "online" | "physical" = "online") {
  const requestId = `req_${id}`;
  const reference = `consultation_${id}`;
  const client = `client_${id}`;
  const expert = `expert_${id}`;
  await db.collection("users").doc(client).set({firstName: "Chi", lastName: "Client", email: `${client}@example.com`, role: "client"});
  await db.collection("users").doc(expert).set({firstName: "Eze", email: `${expert}@example.com`, role: "provider"});
  await db.collection("field-experts").doc(expert).set({userName: "Eze Expert", verified: true});
  await db.collection("consultationRequests").doc(requestId).set({
    userId: client, status: "accepted", acceptedBy: expert, expertiseType: "Law",
    preferences: {hours: 1, sessionType}, ratePerHour: 5000, ...QUOTE,
  });
  await pendingPayment(reference, {requestId, client, expert}, sessionType);
  return {requestId, reference, client, expert};
}

/**
 * A pending card payment for a consultation request, as initializeConsultationPayment writes it.
 * @param {string} reference The payment reference.
 * @param {{requestId: string, client: string, expert: string}} ids The request, payer and expert.
 * @param {"online" | "physical"} sessionType The session type.
 */
async function pendingPayment(reference: string, ids: {requestId: string; client: string; expert: string}, sessionType = "online") {
  const {requestId, client, expert} = ids;
  await db.collection("payments").doc(reference).set({
    userId: client, requestId, expertId: expert, amount: QUOTE.quotedAmount, amountKobo: QUOTE.quotedAmount * 100,
    reference, status: "pending", paymentType: "consultation", purpose: "consultation",
    booking: {sessionType, ...PAST, address: "", contactNumber: "", userName: "Chi Client", email: `${client}@example.com`},
  });
}

/**
 * @param {string} requestId The consultation request.
 * @return {Promise<FirebaseFirestore.QueryDocumentSnapshot[]>} The orders booked for it.
 */
async function ordersFor(requestId: string) {
  return (await db.collection("orders").where("requestId", "==", requestId).get()).docs;
}

/** Run the scheduler that settles ended consultations. */
async function runSweep() {
  await fft.wrap(fns.autoApproveCompletedOrders as never)({} as never);
}

/**
 * Balances of the accounts a consultation touches, in kobo.
 * @param {string} client The client.
 * @param {string} expert The expert.
 * @return {Promise<Record<string, number>>} Balances by account.
 */
async function balances(client: string, expert: string) {
  const ids = {
    escrow: PLATFORM_ACCOUNTS.escrow.accountId,
    vat: PLATFORM_ACCOUNTS.vatPayable.accountId,
    commission: PLATFORM_ACCOUNTS.commissionRevenue.accountId,
    clientWallet: userWalletAccount(client),
    expertPending: providerPendingAccount(expert),
  };
  const out: Record<string, number> = {};
  for (const [k, acc] of Object.entries(ids)) out[k] = await getAccountBalanceKobo(db, acc);
  return out;
}

/**
 * @param {Record<string, number>} a Balances before.
 * @param {Record<string, number>} b Balances after.
 * @return {Record<string, number>} b − a per account.
 */
function diff(a: Record<string, number>, b: Record<string, number>) {
  return Object.fromEntries(Object.keys(a).map((k) => [k, b[k] - a[k]]));
}

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
});

after(async () => {
  fft.cleanup();
  await db?.terminate();
});

describe("consultation card payments", () => {
  it("books once and holds the money in escrow when the webhook and the redirect race", async () => {
    const {requestId, reference, client, expert} = await acceptedAndPending("race");
    const before = await balances(client, expert);
    const [a, b] = await Promise.all([
      fulfillPayment(db, reference, "webhook", paystackPaid(5500)),
      fulfillPayment(db, reference, "callback", paystackPaid(5500)),
    ]);
    assert.deepEqual([a.status, b.status].sort(), ["already_fulfilled", "fulfilled"]);
    const orders = await ordersFor(requestId);
    assert.equal(orders.length, 1);
    assert.equal(orders[0].data().paymentStatus, "paid");
    assert.equal(orders[0].data().totalAmount, 5500);
    assert.equal((await db.collection("consultationRequests").doc(requestId).get()).data()?.status, "confirmed");
    assert.equal(diff(before, await balances(client, expert)).escrow, 550000);
  });

  it("flags a second charge for an already-booked request instead of booking twice", async () => {
    const {requestId, reference, client, expert} = await acceptedAndPending("second");
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    await pendingPayment(`${reference}_2`, {requestId, client, expert});
    const before = await balances(client, expert);
    const second = await fulfillPayment(db, `${reference}_2`, "webhook", paystackPaid(5500));
    assert.equal(second.status, "flagged");
    assert.match(second.reason || "", /already paid/);
    assert.equal((await ordersFor(requestId)).length, 1);
    assert.equal(diff(before, await balances(client, expert)).escrow, 0);
  });

  it("flags a charge for the wrong amount and books nothing", async () => {
    const {requestId, reference} = await acceptedAndPending("amount");
    const outcome = await fulfillPayment(db, reference, "webhook", paystackPaid(55));
    assert.equal(outcome.status, "flagged");
    assert.equal((await ordersFor(requestId)).length, 0);
  });

  it("flags a payment for a request that was cancelled while the client paid", async () => {
    const {requestId, reference} = await acceptedAndPending("cancelled");
    await db.collection("consultationRequests").doc(requestId).update({status: "cancelled"});
    const outcome = await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    assert.equal(outcome.status, "flagged");
    assert.equal((await ordersFor(requestId)).length, 0);
  });

  it("refuses verification from someone other than the payer", async () => {
    const {reference} = await acceptedAndPending("stranger");
    await assert.rejects(
      fft.wrap(fns.verifyConsultationPayment as never)({data: {reference}, auth: {uid: "someone_else", token: {}}} as never) as Promise<unknown>,
      /belongs to another user/
    );
  });
});

describe("settling ended online consultations", () => {
  it("refunds the client in full, once, when nobody joined", async () => {
    const {requestId, reference, client, expert} = await acceptedAndPending("mutual");
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const before = await balances(client, expert);
    await runSweep();
    await runSweep();
    const moved = diff(before, await balances(client, expert));
    assert.equal(moved.clientWallet, 550000);
    assert.equal(moved.expertPending, 0);
    const order = (await ordersFor(requestId))[0].data();
    assert.equal(order.refundAmount, 5500);
    assert.equal(order.orderStatus, "refunded");
    assert.equal(order.subStatus, "unattended_mutual_no_show");
  });

  it("refunds the client and strikes the expert when only the client joined", async () => {
    const {requestId, reference, client, expert} = await acceptedAndPending("expertnoshow");
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const orderId = (await ordersFor(requestId))[0].id;
    await db.collection("consultationSessions").doc(orderId).set({clientJoinedAt: Timestamp.now()});
    const before = await balances(client, expert);
    await runSweep();
    const moved = diff(before, await balances(client, expert));
    assert.equal(moved.clientWallet, 550000);
    assert.equal(moved.expertPending, 0);
    // The strike is written after the money moves, outside the transaction.
    await new Promise((r) => setTimeout(r, 300));
    assert.equal((await db.collection("users").doc(expert).get()).data()?.noShowCount, 1);
  });

  it("pays the expert, once, when only the expert joined", async () => {
    const {requestId, reference, client, expert} = await acceptedAndPending("clientnoshow");
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const orderId = (await ordersFor(requestId))[0].id;
    await db.collection("consultationSessions").doc(orderId).set({providerJoinedAt: Timestamp.now()});
    const before = await balances(client, expert);
    await runSweep();
    await runSweep();
    const moved = diff(before, await balances(client, expert));
    assert.equal(moved.clientWallet, 0);
    // 95% of the ₦5,000 fee; the VAT and the platform fee are not the expert's.
    assert.equal(moved.expertPending, 475000);
  });

  it("records all the VAT the client paid when the expert is paid", async () => {
    const {requestId, reference, client, expert} = await acceptedAndPending("vat");
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const orderId = (await ordersFor(requestId))[0].id;
    await db.collection("consultationSessions").doc(orderId).set({providerJoinedAt: Timestamp.now()});
    const before = await balances(client, expert);
    await runSweep();
    const moved = diff(before, await balances(client, expert));
    assert.equal(moved.vat, 37500);
    assert.equal(moved.expertPending, 475000);
    assert.equal(moved.commission, 37500);
  });

  it("refunds 25% and pays the expert 90% of the rest of the fee when they joined late", async () => {
    const {requestId, reference, client, expert} = await acceptedAndPending("late");
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const orderId = (await ordersFor(requestId))[0].id;
    await db.collection("consultationSessions").doc(orderId).set({
      clientJoinedAt: Timestamp.now(), providerJoinedAt: Timestamp.now(),
      providerJoinedLate: true, providerLateMinutes: 20, extensionAccepted: false,
    });
    const before = await balances(client, expert);
    await runSweep();
    const moved = diff(before, await balances(client, expert));
    assert.equal(moved.clientWallet, 137500); // 25% of ₦5,500
    assert.equal(moved.expertPending, 337500); // 90% of 75% of the ₦5,000 fee
    assert.equal(moved.vat, 28125); // VAT on the ₦4,125 the client didn't get back
    assert.equal((await ordersFor(requestId))[0].data().subStatus, "provider_late_25_refund");
  });

  it("leaves a session both sides attended as completed, with the money still in escrow for approval", async () => {
    const {requestId, reference, client, expert} = await acceptedAndPending("both");
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const orderId = (await ordersFor(requestId))[0].id;
    await db.collection("consultationSessions").doc(orderId).set({clientJoinedAt: Timestamp.now(), providerJoinedAt: Timestamp.now()});
    const before = await balances(client, expert);
    await runSweep();
    assert.equal((await ordersFor(requestId))[0].data().orderStatus, "completed");
    assert.deepEqual(diff(before, await balances(client, expert)), {escrow: 0, vat: 0, commission: 0, clientWallet: 0, expertPending: 0});
  });
});

describe("abandoned physical consultations", () => {
  it("refunds the client in full when nobody started the session within 2 hours", async () => {
    const {requestId, reference, client, expert} = await acceptedAndPending("physical", "physical");
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const before = await balances(client, expert);
    await runSweep();
    const moved = diff(before, await balances(client, expert));
    assert.equal(moved.clientWallet, 550000);
    assert.equal(moved.expertPending, 0);
    assert.equal((await ordersFor(requestId))[0].data().subStatus, "mutual_abandonment");
  });
});

describe("consultation books", () => {
  it("the trial balance still balances", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });
});
