// Event cancellation refund tests, with a fake Paystack. Run with
// `npm run test:ledger` (Firestore emulator only).
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {Firestore, getFirestore} from "firebase-admin/firestore";
import {PLATFORM_ACCOUNTS, computeTrialBalance, getAccountBalanceKobo, providerPendingAccount} from "../src/payments/ledger/index.js";
import {EntryBuilder, moveMoney} from "../src/payments/wallets.js";
import {settleEndedEvents} from "../src/payments/event-payouts.js";
import {ADMIN_ALERTS} from "../src/payments/alerts.js";
import {
  RefundState,
  cancelEvent,
  processEventRefunds,
  setPaystackRefundApi,
  setRefundNotifier,
  settleRefundByReference,
  startOrderRefund,
} from "../src/payments/event-refunds.js";

const PROJECT_ID = "demo-easybuka-event-refunds";
const {paystackClearing, escrow, refundsInTransit} = PLATFORM_ACCOUNTS;
let db: Firestore;

// The fake Paystack.
let createResult: RefundState | Error = {id: "rf_1", status: "pending"};
let fetchResult: RefundState = {id: "rf_1", status: "pending"};
let createCalls: {reference: string; amountKobo: number}[] = [];
const notices: string[] = [];

/**
 * An event with one card-paid ticket order whose money sits in escrow, as verifyTicketPayment leaves it.
 * @param {string} eventId The event.
 * @param {number} naira The order's grand total.
 * @param {object} eventFields Extra event fields.
 * @return {Promise<string>} The order id.
 */
async function eventWithPaidOrder(eventId: string, naira: number, eventFields: Record<string, unknown> = {}) {
  const orderId = `ord_${eventId}`;
  const reference = `tkt_${eventId}`;
  await db.collection("events").doc(eventId).set({
    title: `Event ${eventId}`, providerId: "org1", status: "published",
    endDateTime: new Date(Date.now() - 3600_000).toISOString(), ...eventFields,
  });
  await db.runTransaction((t) => moveMoney(db, t, {
    journalId: `paystack:charge:${reference}`,
    type: "ticket_payment",
    description: "Ticket",
    entries: new EntryBuilder().debit(paystackClearing.accountId, naira * 100).credit(escrow.accountId, naira * 100).entries,
    actor: {type: "system", id: "test"},
  }));
  await db.collection("eventOrders").doc(orderId).set({
    id: orderId, eventId, eventTitle: `Event ${eventId}`, providerId: "org1", userId: "buyer1",
    grandTotal: naira, subtotal: naira * 0.9, platformFee: naira * 0.05, vat: naira * 0.05,
    paymentStatus: "paid", paymentReference: reference, ledgerJournalId: `paystack:charge:${reference}`,
  });
  await db.collection("eventTickets").doc(`TKT_${orderId}_1`).set({orderId, eventId, status: "valid"});
  return orderId;
}

/**
 * @param {string} id The order id.
 * @return {Promise<FirebaseFirestore.DocumentData | undefined>} The order.
 */
async function order(id: string) {
  return (await db.collection("eventOrders").doc(id).get()).data();
}

before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  initializeApp({projectId: PROJECT_ID});
  db = getFirestore();
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {method: "DELETE"});
  setPaystackRefundApi({
    createRefund: async (input) => {
      createCalls.push(input);
      if (createResult instanceof Error) throw createResult;
      return createResult;
    },
    fetchRefund: async () => fetchResult,
  });
  setRefundNotifier(async (uid, kind, o) => {
    notices.push(`${kind}:${uid}:${o.id}`);
  });
});

beforeEach(() => {
  createResult = {id: "rf_1", status: "pending"};
  fetchResult = {id: "rf_1", status: "pending"};
  createCalls = [];
});

after(async () => {
  await db?.terminate();
});

describe("cancelling an event", () => {
  it("refunds the buyer in full to their card and never pays the organiser", async () => {
    const orderId = await eventWithPaidOrder("ev1", 10_000);
    const escrowBefore = await getAccountBalanceKobo(db, escrow.accountId);
    const clearingBefore = await getAccountBalanceKobo(db, paystackClearing.accountId);

    assert.equal(await cancelEvent(db, "ev1", {type: "organiser", id: "org1"}, "Venue flooded"), 1);
    assert.equal((await db.collection("events").doc("ev1").get()).data()?.status, "cancelled");
    assert.equal((await order(orderId))?.refundStatus, "queued");
    assert.equal((await db.collection("eventTickets").doc(`TKT_${orderId}_1`).get()).data()?.status, "cancelled");
    assert.ok(notices.includes(`cancelled:buyer1:${orderId}`));

    // The event has ended, but the hourly payout must not touch it.
    await settleEndedEvents(db);
    assert.equal(await getAccountBalanceKobo(db, providerPendingAccount("org1")), 0);

    assert.equal(await startOrderRefund(db, orderId), "processing");
    assert.deepEqual(createCalls, [{reference: "tkt_ev1", amountKobo: 1_000_000, note: "Refund: Event ev1 was cancelled"}]);
    assert.equal(await getAccountBalanceKobo(db, escrow.accountId), escrowBefore - 1_000_000);
    assert.equal(await getAccountBalanceKobo(db, refundsInTransit.accountId), 1_000_000);

    fetchResult = {id: "rf_1", status: "processed"};
    assert.equal(await settleRefundByReference(db, "tkt_ev1"), "refunded");
    const done = await order(orderId);
    assert.equal(done?.refundStatus, "refunded");
    assert.equal(done?.paymentStatus, "refunded");
    assert.equal(await getAccountBalanceKobo(db, refundsInTransit.accountId), 0);
    // BUG-061: the charge records what went back, so "Total Spending" leaves it out; settling again adds nothing.
    assert.equal((await db.collection("payments").doc("tkt_ev1").get()).data()?.refundedAmountKobo, 1_000_000);
    assert.equal(await settleRefundByReference(db, "tkt_ev1"), "refunded");
    assert.equal((await db.collection("payments").doc("tkt_ev1").get()).data()?.refundedAmountKobo, 1_000_000);
    assert.equal(await getAccountBalanceKobo(db, paystackClearing.accountId), clearingBefore - 1_000_000);
    assert.ok(notices.includes(`refunded:buyer1:${orderId}`));
    assert.equal((await computeTrialBalance(db)).balanced, true);

    // A replayed webhook or a second sweep changes nothing.
    assert.equal(await settleRefundByReference(db, "tkt_ev1"), "refunded");
    assert.equal(await startOrderRefund(db, orderId), "refunded");
    assert.equal(createCalls.length, 1);
  });

  it("alerts an admin when Paystack refuses, and the sweep retries", async () => {
    const orderId = await eventWithPaidOrder("ev2", 2_000);
    await cancelEvent(db, "ev2", {type: "admin", id: "admin1"}, "Organiser unreachable");
    createResult = new Error("Insufficient balance");
    assert.equal(await startOrderRefund(db, orderId), "refund_error");
    assert.equal((await order(orderId))?.refundError, "Insufficient balance");
    const alert = (await db.collection(ADMIN_ALERTS).where("kind", "==", "refund_problem").get()).docs[0]?.data();
    assert.equal(alert?.key, orderId);

    createResult = {id: "rf_2", status: "pending"};
    await processEventRefunds(db);
    const retried = await order(orderId);
    assert.equal(retried?.refundStatus, "processing");
    assert.equal(retried?.refundAttempts, 2);
    // The ledger moved the money once, however many attempts.
    assert.equal(await getAccountBalanceKobo(db, refundsInTransit.accountId), 200_000);
  });

  it("refunds an event cancelled by editing its document directly", async () => {
    const orderId = await eventWithPaidOrder("ev3", 500);
    await db.collection("events").doc("ev3").update({status: "cancelled"});
    const counts = await processEventRefunds(db);
    assert.ok(counts.queued >= 1);
    assert.equal((await order(orderId))?.refundStatus, "processing");
  });

  it("refuses to cancel twice, without a reason, or after the organiser was paid", async () => {
    await eventWithPaidOrder("ev4", 100);
    await assert.rejects(cancelEvent(db, "ev4", {type: "organiser", id: "org1"}, "no"), /reason/);
    await cancelEvent(db, "ev4", {type: "organiser", id: "org1"}, "Speaker cancelled");
    await assert.rejects(cancelEvent(db, "ev4", {type: "organiser", id: "org1"}, "Speaker cancelled"), /already cancelled/);

    await eventWithPaidOrder("ev5", 100, {ticketPayoutsSettledAt: new Date()});
    await assert.rejects(cancelEvent(db, "ev5", {type: "admin", id: "admin1"}, "Too late now"), /already paid out/);
  });
});
