// Paid consultations on the ledger: card fulfilment, duplicate charges, and the
// sweeps that settle or refund a session nobody (or only one side) attended.
// Runs on the Firestore emulator with `npm run test:ledger`.
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore, Timestamp} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {fulfillPayment} from "../src/payments/fulfillment.js";
import {setPaystackRefundApi} from "../src/payments/event-refunds.js";
import {processConsultationCardRefunds, settleConsultationRefundByReference} from "../src/payments/consultation-refunds.js";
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
 * @param {object} [quote] The accepted quote (default: no transport).
 * @return {Promise<{requestId: string, reference: string, client: string, expert: string}>} The ids.
 */
async function acceptedAndPending(id: string, sessionType: "online" | "physical" = "online", quote: typeof QUOTE = QUOTE) {
  const requestId = `req_${id}`;
  const reference = `consultation_${id}`;
  const client = `client_${id}`;
  const expert = `expert_${id}`;
  await db.collection("users").doc(client).set({firstName: "Chi", lastName: "Client", email: `${client}@example.com`, role: "client"});
  await db.collection("users").doc(expert).set({firstName: "Eze", email: `${expert}@example.com`, role: "provider"});
  await db.collection("field-experts").doc(expert).set({userName: "Eze Expert", verified: true});
  await db.collection("consultationRequests").doc(requestId).set({
    userId: client, status: "accepted", acceptedBy: expert, expertiseType: "Law",
    preferences: {hours: 1, sessionType}, ratePerHour: 5000, ...quote,
  });
  await pendingPayment(reference, {requestId, client, expert}, sessionType, quote);
  return {requestId, reference, client, expert};
}

/**
 * A pending card payment for a consultation request, as initializeConsultationPayment writes it.
 * @param {string} reference The payment reference.
 * @param {{requestId: string, client: string, expert: string}} ids The request, payer and expert.
 * @param {"online" | "physical"} sessionType The session type.
 * @param {object} [quote] The accepted quote (default: no transport).
 */
async function pendingPayment(reference: string, ids: {requestId: string; client: string; expert: string}, sessionType = "online", quote: typeof QUOTE = QUOTE) {
  const {requestId, client, expert} = ids;
  await db.collection("payments").doc(reference).set({
    userId: client, requestId, expertId: expert, amount: quote.quotedAmount, amountKobo: quote.quotedAmount * 100,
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

// A fake Paystack refund API for the whole file: records each refund and reports whatever
// status a test sets, so no test ever reaches the real Paystack.
const created: {reference: string; amountKobo: number}[] = [];
const statusOf = new Map<string, string>();
let refuse = false;
setPaystackRefundApi({
  async createRefund({reference, amountKobo}) {
    if (refuse) throw new Error("Transaction has been fully reversed");
    created.push({reference, amountKobo});
    statusOf.set(`rf_${reference}`, "pending");
    return {id: `rf_${reference}`, status: "pending"};
  },
  async fetchRefund(id) {
    return {id, status: statusOf.get(id) || "pending"};
  },
});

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
    // 85% of the ₦5,000 fee; the VAT and the platform fee are not the expert's.
    assert.equal(moved.expertPending, 425000);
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
    assert.equal(moved.expertPending, 425000);
    assert.equal(moved.commission, 87500); // 15% of the fee + the ₦125 platform fee
  });

  it("refunds 25% and pays the expert 80% of the rest of the fee when they joined late", async () => {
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
    assert.equal(moved.expertPending, 300000); // 80% of 75% of the ₦5,000 fee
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

describe("consultation wallet payments", () => {
  // A future slot, so the settlement sweeps leave these bookings alone.
  const FUTURE = {preferredDate: "2027-03-01", preferredTime: "10:00"};

  /**
   * An accepted request from `client` to `expert`, and `client`'s wallet holding `balance`.
   * @param {string} id The request id suffix.
   * @param {string} client The client.
   * @param {string} expert The expert who accepted.
   * @param {number} balance The client's wallet balance, in naira.
   * @param {"online" | "physical"} sessionType The session type.
   * @return {Promise<string>} The request id.
   */
  async function acceptedRequest(id: string, client: string, expert: string, balance: number, sessionType = "online") {
    const requestId = `req_wallet_${id}`;
    await db.collection("users").doc(client).set({firstName: "Wale", email: `${client}@example.com`, role: "client"});
    await db.collection("users").doc(expert).set({firstName: "Eze", role: "provider"});
    await db.collection("field-experts").doc(expert).set({userName: "Eze Expert", verified: true});
    await db.collection("wallets").doc(client).set({userId: client, balance, totalSpending: 0});
    await db.collection("consultationRequests").doc(requestId).set({
      userId: client, status: "accepted", acceptedBy: expert, expertiseType: "Law",
      preferences: {hours: 1, sessionType}, ratePerHour: 5000, ...QUOTE,
    });
    return requestId;
  }

  /**
   * @param {string} client The payer.
   * @param {string} requestId The request.
   * @param {object} slot The booking page's date, time and session type.
   * @return {Promise<unknown>} The callable's result.
   */
  function payByWallet(client: string, requestId: string, slot: object = {...FUTURE, sessionType: "online"}) {
    return fft.wrap(fns.payWithWallet as never)({
      data: {paymentType: "consultation", targetId: requestId, metadata: slot}, auth: {uid: client, token: {}},
    } as never) as Promise<unknown>;
  }

  it("books once from the wallet and holds the money in escrow; a second tap is refused", async () => {
    const requestId = await acceptedRequest("once", "wal_client_once", "wal_expert_once", 20000);
    await payByWallet("wal_client_once", requestId);
    await assert.rejects(payByWallet("wal_client_once", requestId), /already been paid|status 'confirmed'/);
    assert.equal((await ordersFor(requestId)).length, 1);
    assert.equal(await getAccountBalanceKobo(db, userWalletAccount("wal_client_once")), 1450000);
    const order = (await ordersFor(requestId))[0].data();
    assert.equal(order.paymentMethod, "wallet");
    assert.equal(order.transportFee, 0);
  });

  it("refuses a wallet that can't cover the quote, and books nothing", async () => {
    const requestId = await acceptedRequest("poor", "wal_client_poor", "wal_expert_poor", 1000);
    await assert.rejects(payByWallet("wal_client_poor", requestId));
    assert.equal((await ordersFor(requestId)).length, 0);
    assert.equal((await db.collection("consultationRequests").doc(requestId).get()).data()?.status, "accepted");
  });

  it("won't book an expert twice for overlapping times", async () => {
    const first = await acceptedRequest("slot1", "wal_client_a", "wal_expert_busy", 20000);
    const second = await acceptedRequest("slot2", "wal_client_b", "wal_expert_busy", 20000);
    await payByWallet("wal_client_a", first, {preferredDate: "2027-03-02", preferredTime: "10:00", sessionType: "online"});
    await assert.rejects(
      payByWallet("wal_client_b", second, {preferredDate: "2027-03-02", preferredTime: "10:30", sessionType: "online"}),
      /overlaps/
    );
    assert.equal((await ordersFor(second)).length, 0);
    // Nothing moved: the wallet never entered the ledger, so read its balance directly.
    assert.equal((await db.collection("wallets").doc("wal_client_b").get()).data()?.balance, 20000);
  });

  // BUG-047: the card path threw plain Errors, which reach the app as "INTERNAL", so the
  // customer saw "INTERNAL [500]" instead of "this expert already has a booking…".
  it("tells a card payer why a slot is refused, not just INTERNAL", async () => {
    const first = await acceptedRequest("card_busy1", "wal_client_c1", "wal_expert_card_busy", 20000);
    const second = await acceptedRequest("card_busy2", "wal_client_c2", "wal_expert_card_busy", 20000);
    await payByWallet("wal_client_c1", first, {preferredDate: "2027-03-05", preferredTime: "10:00", sessionType: "online"});
    const initCard = fft.wrap(fns.initializeConsultationPayment as never)({
      data: {requestId: second, email: "wal_client_c2@example.com", metadata: {preferredDate: "2027-03-05", preferredTime: "10:30", sessionType: "online"}},
      auth: {uid: "wal_client_c2", token: {}},
    } as never) as Promise<unknown>;
    await assert.rejects(initCard, (err: {code?: string; message?: string}) => {
      assert.equal(err.code, "failed-precondition");
      assert.match(String(err.message), /overlaps/);
      return true;
    });
  });

  // BUG-041: an online slot in the past made the expert "late" (25% to the client) the moment
  // they joined, or a no-show (full refund, expert strike) if the whole window had passed.
  it("refuses an online session whose start time has already passed", async () => {
    const requestId = await acceptedRequest("past", "wal_client_past", "wal_expert_past", 20000);
    const wat = new Date(Date.now() - 20 * 60 * 1000 + 3600 * 1000).toISOString(); // 20 minutes ago, WAT
    await assert.rejects(
      payByWallet("wal_client_past", requestId, {preferredDate: wat.slice(0, 10), preferredTime: wat.slice(11, 16), sessionType: "online"}),
      /already passed/
    );
    await assert.rejects(
      payByWallet("wal_client_past", requestId, {preferredDate: "2026-01-10", preferredTime: "10:00", sessionType: "online"}),
      /already passed/
    );
    assert.equal((await ordersFor(requestId)).length, 0);
    assert.equal((await db.collection("wallets").doc("wal_client_past").get()).data()?.balance, 20000);
  });

  it("refuses a booking with no date or time", async () => {
    const requestId = await acceptedRequest("nodate", "wal_client_nodate", "wal_expert_nodate", 20000);
    await assert.rejects(payByWallet("wal_client_nodate", requestId, {sessionType: "online"}), /date and time/);
    await assert.rejects(payByWallet("wal_client_nodate", requestId, {preferredDate: "2027-03-04", preferredTime: "soon", sessionType: "online"}), /date and time/);
    assert.equal((await ordersFor(requestId)).length, 0);
  });

  it("refuses a physical session that starts after the 10 PM curfew", async () => {
    const requestId = await acceptedRequest("late", "wal_client_late", "wal_expert_late", 20000, "physical");
    await assert.rejects(
      payByWallet("wal_client_late", requestId, {preferredDate: "2027-03-03", preferredTime: "22:30", sessionType: "physical"}),
      /10/
    );
    assert.equal((await ordersFor(requestId)).length, 0);
  });
});

describe("no-show claims", () => {
  /**
   * @param {string} caller Who claims.
   * @param {string} orderId The consultation order.
   * @param {object} extra Anything else the client sends.
   * @return {Promise<unknown>} The callable's result.
   */
  function claimNoShow(caller: string, orderId: string, extra: object = {}) {
    return fft.wrap(fns.resolveConsultationNoShow as never)({
      data: {orderId, ...extra}, auth: {uid: caller, token: {}},
    } as never) as Promise<unknown>;
  }

  /**
   * A paid consultation, optionally moved to a future slot.
   * @param {string} id The ids' suffix.
   * @param {"online" | "physical"} sessionType The session type.
   * @param {boolean} future Whether the session is still to come.
   * @return {Promise<{orderId: string, client: string, expert: string}>} The order and its two sides.
   */
  async function paidConsultation(id: string, sessionType: "online" | "physical" = "online", future = false) {
    const {requestId, reference, client, expert} = await acceptedAndPending(id, sessionType);
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const orderId = (await ordersFor(requestId))[0].id;
    if (future) {
      await db.collection("orders").doc(orderId).update({preferredDate: "2027-06-01", preferredTime: "10:00", date: "2027-06-01", time: "10:00"});
    }
    return {orderId, client, expert};
  }

  const minutesAgo = (m: number) => Timestamp.fromMillis(Date.now() - m * 60 * 1000);

  it("refunds the client in full and strikes the expert when the expert never joined", async () => {
    const {orderId, client, expert} = await paidConsultation("ns_ok_client");
    const before = await balances(client, expert);
    await claimNoShow(client, orderId);
    assert.equal(diff(before, await balances(client, expert)).clientWallet, 550000);
    assert.equal((await db.collection("orders").doc(orderId).get()).data()?.subStatus, "provider_no_show");
  });

  it("pays the expert who waited in the room when the client never joined", async () => {
    const {orderId, client, expert} = await paidConsultation("ns_ok_expert");
    await db.collection("consultationSessions").doc(orderId).set({providerJoinedAt: minutesAgo(15)});
    const before = await balances(client, expert);
    await claimNoShow(expert, orderId);
    assert.equal(diff(before, await balances(client, expert)).expertPending, 425000);
  });

  it("won't let a client claim the expert didn't show before the session has started", async () => {
    const {orderId, client, expert} = await paidConsultation("ns_early_client", "online", true);
    await assert.rejects(claimNoShow(client, orderId, {elapsedWaitSeconds: 600}), /wait at least 10 minutes/);
    const order = (await db.collection("orders").doc(orderId).get()).data();
    assert.equal(order?.escrowRefunded ?? false, false);
    assert.equal((await db.collection("users").doc(expert).get()).data()?.noShowCount, undefined);
  });

  it("won't let an expert who joined the room early claim the client didn't show before it started", async () => {
    const {orderId, expert} = await paidConsultation("ns_early_expert", "online", true);
    await db.collection("consultationSessions").doc(orderId).set({providerJoinedAt: minutesAgo(15)});
    await assert.rejects(claimNoShow(expert, orderId, {elapsedWaitSeconds: 600}), /wait at least 10 minutes/);
    assert.equal((await db.collection("orders").doc(orderId).get()).data()?.escrowSettled ?? false, false);
  });

  it("can't be used on an in-person consultation, which has its own on-site check", async () => {
    const {orderId, client, expert} = await paidConsultation("ns_physical", "physical");
    await assert.rejects(claimNoShow(client, orderId), /in-person/);
    assert.equal((await db.collection("orders").doc(orderId).get()).data()?.escrowRefunded ?? false, false);
    assert.equal((await db.collection("users").doc(expert).get()).data()?.noShowCount, undefined);
  });

  it("refuses someone outside the consultation, and a second claim once it's settled", async () => {
    const {orderId, client} = await paidConsultation("ns_twice");
    await assert.rejects(claimNoShow("stranger", orderId), /only consultation participants/);
    await claimNoShow(client, orderId);
    await assert.rejects(claimNoShow(client, orderId), /already been settled/);
  });
});

describe("call room and session status", () => {
  /**
   * A booking slot in Lagos time, `minutes` from now.
   * @param {number} minutes Offset from now.
   * @return {{preferredDate: string, preferredTime: string}} The slot.
   */
  function watSlot(minutes: number) {
    const wat = new Date(Date.now() + minutes * 60 * 1000 + 60 * 60 * 1000).toISOString();
    return {preferredDate: wat.slice(0, 10), preferredTime: wat.slice(11, 16)};
  }

  /**
   * A paid consultation booked for `slot`.
   * @param {string} id The ids' suffix.
   * @param {"online" | "physical"} sessionType The session type.
   * @param {object} slot preferredDate/preferredTime.
   * @param {object} [quote] The accepted quote (default: no transport).
   * @return {Promise<{orderId: string, requestId: string, client: string, expert: string}>} The ids.
   */
  async function booked(id: string, sessionType: "online" | "physical", slot: {preferredDate: string; preferredTime: string}, quote: typeof QUOTE = QUOTE) {
    const {requestId, reference, client, expert} = await acceptedAndPending(id, sessionType, quote);
    await fulfillPayment(db, reference, "webhook", paystackPaid(quote.quotedAmount));
    const orderId = (await ordersFor(requestId))[0].id;
    const startMs = Date.parse(`${slot.preferredDate}T${slot.preferredTime}:00+01:00`);
    await db.collection("orders").doc(orderId).update({
      ...slot, date: slot.preferredDate, time: slot.preferredTime, hours: 1,
      sessionEndsAt: Timestamp.fromMillis(startMs + 3600 * 1000),
    });
    return {orderId, requestId, client, expert};
  }
  const callEvent = (uid: string, orderId: string, event: string) =>
    fft.wrap(fns.syncConsultationCallEvent as never)({data: {orderId, event}, auth: {uid, token: {}}} as never) as Promise<unknown>;
  const setStatus = (uid: string, orderId: string, newStatus: string) =>
    fft.wrap(fns.updateConsultationSessionStatus as never)({data: {orderId, newStatus}, auth: {uid, token: {}}} as never) as Promise<unknown>;
  const status = async (orderId: string) => (await db.collection("orders").doc(orderId).get()).data()?.orderStatus;

  it("won't let anyone mark a session started or completed days before it", async () => {
    const {orderId, expert} = await booked("call_early", "online", watSlot(3 * 24 * 60));
    await assert.rejects(callEvent(expert, orderId, "joined"), /hasn't started/);
    await assert.rejects(callEvent(expert, orderId, "completed"), /hasn't started/);
    assert.equal(await status(orderId), "confirmed");
  });

  it("completes a session only when both sides joined", async () => {
    const {orderId, client, expert} = await booked("call_alone", "online", watSlot(-5));
    await callEvent(expert, orderId, "joined");
    await assert.rejects(callEvent(expert, orderId, "completed"), /Both of you/);
    await callEvent(client, orderId, "joined");
    await callEvent(expert, orderId, "completed");
    assert.equal(await status(orderId), "completed");
  });

  it("has no call room for an in-person session, so it can't skip the doorstep code", async () => {
    const {orderId, expert} = await booked("call_physical", "physical", watSlot(-5));
    await assert.rejects(callEvent(expert, orderId, "completed"), /in-person/);
    await assert.rejects(callEvent(expert, orderId, "joined"), /in-person/);
    assert.equal(await status(orderId), "confirmed");
  });

  it("lets the expert set off only in the hours before an in-person session", async () => {
    const far = await booked("enroute_far", "physical", watSlot(2 * 24 * 60));
    await assert.rejects(setStatus(far.expert, far.orderId, "provider_en_route"), /hours before/);
    const near = await booked("enroute_near", "physical", watSlot(60));
    await setStatus(near.expert, near.orderId, "provider_en_route");
    assert.equal(await status(near.orderId), "provider_en_route");
  });

  // FE-09: a consultation is reviewed by its client only, once, after the session.
  it("takes one review from the client, only after the session", async () => {
    const review = (uid: string, orderId: string, rating: number) =>
      fft.wrap(fns.submitConsultationReview as never)({data: {orderId, rating, comment: "Clear advice"}, auth: {uid, token: {}}} as never) as Promise<unknown>;
    // Not yet: the session hasn't happened.
    const early = await booked("review_early", "online", watSlot(30));
    await assert.rejects(review(early.client, early.orderId, 5), /after the session has ended/);
    // Completed: only the client, a rating of 1 to 5, once.
    const {orderId, client, expert} = await booked("review_done", "online", watSlot(-5));
    await callEvent(client, orderId, "joined");
    await callEvent(expert, orderId, "joined");
    await callEvent(expert, orderId, "completed");
    await assert.rejects(review(expert, orderId, 5), /only the order's client/);
    await assert.rejects(review("stranger", orderId, 5), /only the order's client/);
    await assert.rejects(review(client, orderId, 6), /between 1 and 5/);
    await review(client, orderId, 4);
    assert.equal((await db.collection("orders").doc(orderId).get()).data()?.rating, 4);
    await assert.rejects(review(client, orderId, 1), /already been reviewed/);
    assert.equal((await db.collection("orders").doc(orderId).get()).data()?.rating, 4);
  });

  // BUG-043: approving and disputing went through the service-order photo rule, and the
  // consultation page sends no photos (a video call has nothing to photograph), so a client
  // could do neither.
  it("lets the client approve or dispute a completed consultation without photos", async () => {
    const orderStatus = (uid: string, orderId: string, data: object) =>
      fft.wrap(fns.updateOrderStatus as never)({data: {orderId, ...data}, auth: {uid, token: {}}} as never) as Promise<unknown>;
    const done = async (id: string) => {
      const b = await booked(id, "online", watSlot(-5));
      await callEvent(b.client, b.orderId, "joined");
      await callEvent(b.expert, b.orderId, "joined");
      await callEvent(b.expert, b.orderId, "completed");
      return b;
    };
    const a = await done("approve_nophoto");
    await assert.rejects(orderStatus(a.expert, a.orderId, {newStatus: "approved"}), /only the client/);
    await orderStatus(a.client, a.orderId, {newStatus: "approved"});
    const approved = (await db.collection("orders").doc(a.orderId).get()).data();
    assert.equal(approved?.orderStatus, "approved");
    assert.equal(approved?.escrowSettled, true);

    const d = await done("dispute_nophoto");
    await assert.rejects(orderStatus(d.client, d.orderId, {newStatus: "disputed"}), /what went wrong/);
    await orderStatus(d.client, d.orderId, {newStatus: "disputed", disputeReason: "The expert left after ten minutes."});
    assert.equal(await status(d.orderId), "disputed");
  });

  // BUG-053: the in-person late-extension answer read `order` inside its transaction before the
  // `const order` declared after it, so every call failed ("Cannot access 'order' before
  // initialization") and an in-person client could never take the extension or the 25% refund.
  // It now has BUG-042's guards too: only when the expert started late, once, before settlement.
  describe("the client's answer to a late in-person expert", () => {
    const respondPhysical = (uid: string, orderId: string, acceptExtension: boolean) =>
      fft.wrap(fns.respondToPhysicalLateExtension as never)({data: {orderId, acceptExtension}, auth: {uid, token: {}}} as never) as Promise<unknown>;
    /**
     * The expert sets off and starts the in-person session with the client's doorstep code.
     * @param {string} expert The expert.
     * @param {string} orderId The order.
     */
    async function startAtDoor(expert: string, orderId: string) {
      await setStatus(expert, orderId, "provider_en_route");
      const startOtp = (await db.collection("orderSecrets").doc(orderId).get()).data()?.startOtp;
      await fft.wrap(fns.updateConsultationSessionStatus as never)({
        data: {orderId, newStatus: "service_started", startOtp}, auth: {uid: expert, token: {}},
      } as never);
    }
    const order = async (orderId: string) => (await db.collection("orders").doc(orderId).get()).data() || {};

    it("takes the client's answer once when the expert started late", async () => {
      const {orderId, client, expert} = await booked("phys_late", "physical", watSlot(-20));
      await startAtDoor(expert, orderId);
      assert.equal((await order(orderId)).providerArrivedLate, true);
      await assert.rejects(respondPhysical(expert, orderId, false), /Only the client/);
      await respondPhysical(client, orderId, false);
      const o = await order(orderId);
      assert.deepEqual([o.extensionAccepted, o.extensionChoicePending, o.latePenaltyPercent], [false, false, 25]);
      await assert.rejects(respondPhysical(client, orderId, true), /already/);
      assert.equal((await order(orderId)).extensionAccepted, false);
    });

    // BUG-054: the en-route cancellation read the transport only from `pricing`, which
    // consultation orders don't have, and fell back to 20% of the total capped at ₦2,000
    // (₦1,440 on a ₦7,200 booking with ₦5,000 transport): the expert was underpaid for the
    // trip and the client over-refunded.
    it("pays the expert the transport the client paid when the client cancels en route", async () => {
      // As production priced it: ₦5,000 fee, VAT, 2.5% fee and ₦5,000 transport.
      const inPerson = {quotedSubtotal: 5000, quotedVat: 375, maintenanceFee: 125, transportFee: 5000, quotedAmount: 10500};
      const {orderId, client, expert} = await booked("phys_enroute", "physical", watSlot(60), inPerson);
      const before = await order(orderId);
      assert.ok(Number(before.transportFee) > 0, "the in-person booking has a transport fee");
      await setStatus(expert, orderId, "provider_en_route");
      await fft.wrap(fns.cancelPhysicalConsultationEnRoute as never)({
        data: {orderId, reason: "plans changed"}, auth: {uid: client, token: {}},
      } as never);
      const after = await order(orderId);
      assert.equal(after.subStatus, "cancelled_en_route_transport_paid");
      assert.equal(after.payoutAmount, before.transportFee);
      assert.equal(after.refundAmount, before.totalAmount - before.transportFee);
      // BUG-055: the cancelled booking leaves the expert's calendar, so the hour can be booked again.
      const calendar = (await db.collection("field-experts").doc(expert).collection("private").doc("profile").get()).data()?.upcomingConsultations || [];
      const entry = calendar.find((c: {bookingId?: string}) => c.bookingId === orderId);
      assert.equal(entry?.status, "cancelled");
    });

    // The late in-person settlement: client kept the end time, expert finishes. With transport
    // (₦5,000 on ₦10,500) the 25% refund of the whole charge plus the expert's 75% at the late rate
    // plus full transport must still fit in what was paid, and the books must balance.
    it("settles a late in-person session the client kept to its end time, within what was paid", async () => {
      const inPerson = {quotedSubtotal: 5000, quotedVat: 375, maintenanceFee: 125, transportFee: 5000, quotedAmount: 10500};
      const {orderId, client, expert} = await booked("phys_late_settle", "physical", watSlot(-20), inPerson);
      await startAtDoor(expert, orderId);
      await respondPhysical(client, orderId, false);
      await setStatus(expert, orderId, "completed");
      const o = await order(orderId);
      assert.equal(o.subStatus, "provider_late_25_refund", `settled as late (got ${o.subStatus}, ${o.orderStatus})`);
      // BUG-056 (your decision): 25% of the ₦5,500 session back, not of the transport: ₦1,375.
      // The expert: 75% of the ₦5,000 fee at the late 80% (₦3,000) plus the full ₦5,000 transport.
      assert.deepEqual([o.refundAmount, o.payoutAmount], [1375, 8000]);
      assert.ok(o.refundAmount + o.payoutAmount <= o.totalAmount, "fits in what was paid");
    });

    it("refuses an answer when the expert was on time", async () => {
      const {orderId, client, expert} = await booked("phys_ontime", "physical", watSlot(-2));
      await startAtDoor(expert, orderId);
      await assert.rejects(respondPhysical(client, orderId, true), /wasn't late/);
    });
  });

  // BUG-042: the late-extension answer was taken from any client, at any time, any number of
  // times: accept then decline gave the client both the extra time and the 25% refund, and each
  // repeated accept pushed the end (and the expert's payout) back another 15+ minutes.
  describe("the client's answer to a late expert", () => {
    const respond = (uid: string, orderId: string, acceptExtension: boolean) =>
      fft.wrap(fns.respondToProviderLateExtension as never)({data: {orderId, acceptExtension}, auth: {uid, token: {}}} as never) as Promise<unknown>;
    const join = (uid: string, orderId: string) =>
      fft.wrap(fns.getStreamVideoToken as never)({data: {orderId}, auth: {uid, token: {}}} as never) as Promise<unknown>;
    const endsAt = async (orderId: string) => (await db.collection("orders").doc(orderId).get()).data()?.sessionEndsAt?.toMillis();
    before(() => {
      process.env.STREAM_API_KEY = "qa_key";
      process.env.STREAM_API_SECRET = "qa_secret_for_tests_only";
    });

    it("is refused when the expert wasn't late", async () => {
      const {orderId, client, expert} = await booked("ext_ontime", "online", watSlot(-2));
      await join(client, orderId);
      await join(expert, orderId);
      const end = await endsAt(orderId);
      await assert.rejects(respond(client, orderId, true), /wasn't late/);
      await assert.rejects(respond(client, orderId, false), /wasn't late/);
      assert.equal(await endsAt(orderId), end);
    });

    it("is taken once: the extension can't be repeated or swapped for the refund", async () => {
      const {orderId, client, expert} = await booked("ext_once", "online", watSlot(-20));
      await join(client, orderId);
      await join(expert, orderId); // 20 minutes late (21 when the slot's dropped seconds round up)
      const end = await endsAt(orderId);
      const lateMin = (await db.collection("consultationSessions").doc(orderId).get()).data()?.providerLateMinutes;
      assert.ok(lateMin >= 20 && lateMin <= 21);
      await assert.rejects(respond(expert, orderId, true), /Only the client/);
      await respond(client, orderId, true);
      const extended = await endsAt(orderId);
      assert.equal(extended, end + lateMin * 60 * 1000);
      await assert.rejects(respond(client, orderId, true), /already/);
      await assert.rejects(respond(client, orderId, false), /already/);
      assert.equal(await endsAt(orderId), extended);
      const session = (await db.collection("consultationSessions").doc(orderId).get()).data();
      assert.equal(session?.extensionAccepted, true);
    });
  });

  it("gives participants a video token for their own call only", async () => {
    process.env.STREAM_API_KEY = "qa_key";
    process.env.STREAM_API_SECRET = "qa_secret_for_tests_only";
    const {orderId, requestId, client} = await booked("token", "online", watSlot(0));
    const res = await fft.wrap(fns.getStreamVideoToken as never)({data: {orderId}, auth: {uid: client, token: {}}} as never) as {token: string};
    const claims = JSON.parse(Buffer.from(res.token.split(".")[1], "base64url").toString());
    assert.deepEqual(claims.call_cids, [`default:consult-${requestId}`]);
    await assert.rejects(
      fft.wrap(fns.getStreamVideoToken as never)({data: {orderId}, auth: {uid: "stranger", token: {}}} as never) as Promise<unknown>,
      /not a participant/
    );
  });
});

// PAY-16 / FE-03: an accepted request that isn't paid within 30 minutes is cancelled and the
// expert is freed; a payment after that is flagged, not booked ("flags a payment for a request
// that was cancelled while the client paid", above), and a new checkout is refused.
describe("consultation payment timeout", () => {
  /**
   * An accepted, unpaid request whose expert accepted `minutesAgo` minutes ago.
   * @param {string} id The ids' suffix.
   * @param {number} minutesAgo When the expert accepted.
   * @return {Promise<{requestId: string, client: string, expert: string}>} The ids.
   */
  async function acceptedUnpaid(id: string, minutesAgo: number) {
    const [requestId, client, expert] = [`req_to_${id}`, `client_to_${id}`, `expert_to_${id}`];
    await db.collection("users").doc(client).set({firstName: "Tola", email: `${client}@example.com`, role: "client"});
    await db.collection("users").doc(expert).set({firstName: "Eze", role: "provider"});
    await db.collection("consultationRequests").doc(requestId).set({
      userId: client, status: "accepted", paymentStatus: "unpaid", acceptedBy: expert, expertiseType: "Law",
      acceptedAt: Timestamp.fromMillis(Date.now() - minutesAgo * 60 * 1000), preferences: {hours: 1, sessionType: "online"}, ...QUOTE,
    });
    await db.collection("users").doc(expert).collection("incomingConsultations").doc(requestId).set({status: "accepted", userId: client});
    return {requestId, client, expert};
  }
  const runTimeout = () => fft.wrap(fns.enforceConsultationPaymentTimeout as never)({} as never);
  const request = async (id: string) => (await db.collection("consultationRequests").doc(id).get()).data() || {};

  it("cancels a request still unpaid 30 minutes after the expert accepted, and frees the expert", async () => {
    const late = await acceptedUnpaid("late", 31);
    const recent = await acceptedUnpaid("recent", 10);
    await runTimeout();
    assert.equal((await request(late.requestId)).status, "cancelled");
    const offer = (await db.collection("users").doc(late.expert).collection("incomingConsultations").doc(late.requestId).get()).data();
    assert.equal(offer?.status, "cancelled");
    assert.equal((await request(recent.requestId)).status, "accepted"); // still within its 30 minutes
    // Paying for the cancelled request is refused before any Paystack call.
    await assert.rejects(
      fft.wrap(fns.payWithWallet as never)({data: {paymentType: "consultation", targetId: late.requestId, metadata: {preferredDate: "2027-04-01", preferredTime: "10:00", sessionType: "online"}}, auth: {uid: late.client, token: {}}} as never) as Promise<unknown>,
      /status 'cancelled'/
    );
    assert.equal((await ordersFor(late.requestId)).length, 0);
  });
});

describe("cancelling an unpaid request", () => {
  const cancel = (uid: string, requestId: string) =>
    fft.wrap(fns.cancelConsultationRequest as never)({data: {requestId}, auth: {uid, token: {}}} as never) as Promise<unknown>;

  it("lets only the client cancel before paying, and not once it's paid", async () => {
    const open = await acceptedAndPending("cancel_open");
    await assert.rejects(cancel("someone_else", open.requestId), /your own/);
    const paid = await acceptedAndPending("cancel_paid");
    await fulfillPayment(db, paid.reference, "webhook", paystackPaid(5500));
    await assert.rejects(cancel(paid.client, paid.requestId), /already been paid|can no longer/);
    assert.equal((await ordersFor(paid.requestId)).length, 1);
  });
});

describe("cancelling a paid consultation", () => {
  /**
   * A paid consultation starting `hours` from now, paid `paidMinutesAgo` ago.
   * @param {string} id The ids' suffix.
   * @param {number} hours Hours until the start.
   * @param {number} paidMinutesAgo When it was paid.
   * @return {Promise<{orderId: string, requestId: string, client: string, expert: string}>} The ids.
   */
  async function paidFor(id: string, hours: number, paidMinutesAgo = 120) {
    const {requestId, reference, client, expert} = await acceptedAndPending(id);
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const orderId = (await ordersFor(requestId))[0].id;
    const wat = new Date(Date.now() + hours * 3600 * 1000 + 3600 * 1000).toISOString();
    const startMs = Date.parse(`${wat.slice(0, 16)}:00+01:00`);
    await db.collection("orders").doc(orderId).update({
      preferredDate: wat.slice(0, 10), preferredTime: wat.slice(11, 16), date: wat.slice(0, 10), time: wat.slice(11, 16),
      sessionEndsAt: Timestamp.fromMillis(startMs + 3600 * 1000),
      createdAt: Timestamp.fromMillis(Date.now() - paidMinutesAgo * 60 * 1000),
    });
    return {orderId, requestId, client, expert};
  }
  const cancel = (uid: string, orderId: string, preview = false) =>
    fft.wrap(fns.cancelPaidConsultation as never)({data: {orderId, preview, reason: "Plans changed"}, auth: {uid, token: {}}} as never) as
      Promise<{allowed: boolean; tier: string; clientRefund: number; expertPayout: number}>;
  const order = async (orderId: string) => (await db.collection("orders").doc(orderId).get()).data() || {};

  it("previews without moving money, then refunds in full 24+ hours ahead and frees the expert's slot", async () => {
    const {orderId, requestId, client, expert} = await paidFor("cx_free", 48);
    const before = await balances(client, expert);
    const preview = await cancel(client, orderId, true);
    assert.deepEqual([preview.tier, preview.clientRefund], ["free", 5500]);
    assert.deepEqual(diff(before, await balances(client, expert)), {escrow: 0, vat: 0, commission: 0, clientWallet: 0, expertPending: 0});
    await cancel(client, orderId);
    const moved = diff(before, await balances(client, expert));
    assert.equal(moved.clientWallet, 550000);
    assert.equal(moved.expertPending, 0);
    assert.equal((await order(orderId)).subStatus, "cancelled_free");
    assert.equal((await db.collection("consultationRequests").doc(requestId).get()).data()?.status, "cancelled");
    const slots = ((await db.doc(`field-experts/${expert}/private/profile`).get()).data()?.upcomingConsultations || []) as
      {bookingId: string; status: string}[];
    assert.equal(slots.find((c) => c.bookingId === orderId)?.status, "cancelled");
    await assert.rejects(cancel(client, orderId), /can't be cancelled/);
  });

  it("charges 25% of the session price under 24 hours, most of it to the expert, with the VAT recorded", async () => {
    const {orderId, client, expert} = await paidFor("cx_late", 5);
    const before = await balances(client, expert);
    const res = await cancel(client, orderId);
    assert.equal(res.tier, "late");
    const moved = diff(before, await balances(client, expert));
    assert.equal(moved.clientWallet, 412500);
    assert.equal(moved.expertPending, 106300);
    assert.equal(moved.vat, 9375); // 7.5% VAT on the ₦1,375 kept
  });

  it("refunds in full within 30 minutes of paying when the session is 3+ hours away", async () => {
    const {orderId, client, expert} = await paidFor("cx_grace", 5, 10);
    const before = await balances(client, expert);
    assert.equal((await cancel(client, orderId)).tier, "grace");
    assert.equal(diff(before, await balances(client, expert)).clientWallet, 550000);
  });

  it("refunds the client in full (to the card they paid with) and strikes the expert when the expert cancels", async () => {
    const {orderId, client, expert} = await paidFor("cx_expert", 2);
    const before = await balances(client, expert);
    assert.equal((await cancel(expert, orderId)).tier, "by_expert");
    assert.equal(diff(before, await balances(client, expert)).escrow, -550000);
    assert.equal((await db.collection("orders").doc(orderId).get()).data()?.cardRefund?.amountKobo, 550000);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal((await db.collection("users").doc(expert).get()).data()?.noShowCount, 1);
  });

  it("refuses strangers and sessions that have already started", async () => {
    const future = await paidFor("cx_stranger", 30);
    await assert.rejects(cancel("stranger", future.orderId), /Only the client or the expert/);
    const started = await paidFor("cx_started", -0.5);
    await assert.rejects(cancel(started.client, started.orderId), /start time has passed/);
    assert.equal((await order(started.orderId)).escrowRefunded ?? false, false);
  });
});

describe("consultation card refunds", () => {
  /**
   * A card-paid consultation starting `hours` from now.
   * @param {string} id The ids' suffix.
   * @param {number} hours Hours until the start.
   * @return {Promise<{orderId: string, reference: string, client: string, expert: string}>} The ids.
   */
  async function cardBooking(id: string, hours: number) {
    const {requestId, reference, client, expert} = await acceptedAndPending(id);
    await fulfillPayment(db, reference, "webhook", paystackPaid(5500));
    const orderId = (await ordersFor(requestId))[0].id;
    const wat = new Date(Date.now() + hours * 3600 * 1000 + 3600 * 1000).toISOString();
    await db.collection("orders").doc(orderId).update({
      preferredDate: wat.slice(0, 10), preferredTime: wat.slice(11, 16), createdAt: Timestamp.fromMillis(Date.now() - 2 * 3600 * 1000),
    });
    return {orderId, reference, client, expert};
  }
  const cancel = (uid: string, orderId: string, extra: object = {}) =>
    fft.wrap(fns.cancelPaidConsultation as never)({data: {orderId, ...extra}, auth: {uid, token: {}}} as never) as
      Promise<{cardRefundAvailable?: boolean; refundTo?: string; clientRefund: number}>;
  const inTransit = () => getAccountBalanceKobo(db, PLATFORM_ACCOUNTS.refundsInTransit.accountId);
  const cardRefund = async (orderId: string) => (await db.collection("orders").doc(orderId).get()).data()?.cardRefund;

  it("offers the card for a card booking and refunds it there once Paystack confirms", async () => {
    const {orderId, reference, client, expert} = await cardBooking("cr_card", 48);
    assert.equal((await cancel(client, orderId, {preview: true})).cardRefundAvailable, true);
    const before = await balances(client, expert);
    const transitBefore = await inTransit();
    assert.equal((await cancel(client, orderId, {refundTo: "card"})).refundTo, "card");
    assert.equal(diff(before, await balances(client, expert)).clientWallet, 0);
    assert.equal(await inTransit() - transitBefore, 550000);
    assert.deepEqual(created.at(-1), {reference, amountKobo: 550000});
    assert.equal((await cardRefund(orderId))?.status, "processing");

    statusOf.set(`rf_${reference}`, "processed");
    assert.equal(await settleConsultationRefundByReference(db, reference), "refunded");
    assert.equal(await inTransit() - transitBefore, 0);
    assert.equal((await cardRefund(orderId))?.status, "refunded");
    // BUG-061: recorded on the charge, for "Total Spending"; a repeat settle changes nothing.
    await settleConsultationRefundByReference(db, reference);
    assert.equal((await db.collection("payments").doc(reference).get()).data()?.refundedAmountKobo, 550000);
  });

  it("refunds 75% to the card on a late cancellation", async () => {
    const {orderId, reference, client} = await cardBooking("cr_late", 5);
    await cancel(client, orderId, {refundTo: "card"});
    assert.deepEqual(created.at(-1), {reference, amountKobo: 412500});
  });

  it("sends the refund back to the card when the expert cancels a card booking", async () => {
    const {orderId, reference, expert} = await cardBooking("cr_expert", 30);
    assert.equal((await cancel(expert, orderId, {reason: "Unwell"})).refundTo, "card");
    assert.deepEqual(created.at(-1), {reference, amountKobo: 550000});
  });

  it("keeps a wallet-paid booking's refund in the wallet", async () => {
    const {orderId, client} = await cardBooking("cr_walletpaid", 48);
    await db.collection("orders").doc(orderId).update({paymentMethod: "wallet", paymentReference: null});
    assert.equal((await cancel(client, orderId, {preview: true})).cardRefundAvailable, false);
    await assert.rejects(cancel(client, orderId, {refundTo: "card"}), /back to your wallet/);
  });

  it("credits the wallet instead after Paystack refuses five times", async () => {
    const {orderId, client, expert} = await cardBooking("cr_refused", 48);
    refuse = true;
    try {
      const before = await balances(client, expert);
      const transitBefore = await inTransit();
      await cancel(client, orderId, {refundTo: "card"});
      assert.equal((await cardRefund(orderId))?.status, "refund_error");
      for (let i = 0; i < 4; i++) await processConsultationCardRefunds(db);
      assert.equal((await cardRefund(orderId))?.status, "credited_to_wallet");
      assert.equal(diff(before, await balances(client, expert)).clientWallet, 550000);
      assert.equal(await inTransit() - transitBefore, 0);
      await processConsultationCardRefunds(db);
      assert.equal(diff(before, await balances(client, expert)).clientWallet, 550000);
    } finally {
      refuse = false;
    }
  });
});

describe("consultation books", () => {
  it("the trial balance still balances", async () => {
    const tb = await computeTrialBalance(db);
    assert.ok(tb.balanced, `trial balance off: debit ${tb.debitNormalKobo} vs credit ${tb.creditNormalKobo}`);
  });
});
