// Ticket checkout must never charge less than the tickets it issues: quantities are
// whole numbers within the tier's per-order limit, each tier once per order.
// Runs on the Firestore emulator with `npm run test:ledger`.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {fulfillPayment} from "../src/payments/fulfillment.js";
import {TransactionFetcher, toPaystackTransaction} from "../src/payments/paystack/client.js";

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

// Paystack's initialise call, stubbed: records what we'd have charged.
const realPost = axios.post;
let charged: number[] = [];

const EVENT = "ev_tickets";
const tiers = () => [
  {id: "vip", name: "VIP", price: 50000, remainingStock: 10, totalStock: 10, maxPerOrder: 5},
  {id: "reg", name: "Regular", price: 5000, remainingStock: 100, totalStock: 100, maxPerOrder: 20},
  {id: "free", name: "Free", price: 0, type: "free", remainingStock: 5, totalStock: 5, maxPerOrder: 5},
];

/**
 * @return {Promise<{vip: number, reg: number, free: number}>} Each tier's remaining stock.
 */
async function stock() {
  const t = ((await db.collection("events").doc(EVENT).get()).data()?.ticketTiers || []) as {id: string; remainingStock: number}[];
  const of = (id: string) => t.find((x) => x.id === id)?.remainingStock as number;
  return {vip: of("vip"), reg: of("reg"), free: of("free")};
}

/**
 * @param {string} uid A buyer.
 * @param {object[]} selectedTiers What they ask for.
 * @return {Promise<CallResult>} The callable's result.
 */
function buy(uid: string, selectedTiers: object[]) {
  return call(fns.initializeTicketPayment, uid, {eventId: EVENT, email: `${uid}@example.com`, selectedTiers});
}

before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = async (_url: string, body: any) => {
    charged.push(body.amount);
    return {data: {status: true, data: {access_code: "ac_test", authorization_url: "https://checkout.paystack.test/x"}}};
  };
});

after(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (axios as any).post = realPost;
  fft.cleanup();
  await db?.terminate();
});

beforeEach(async () => {
  charged = [];
  await db.collection("events").doc(EVENT).set({
    title: "QA Concert", status: "published", providerId: "organiser", ticketTiers: tiers(), totalTicketsSold: 0,
  });
});

describe("paid ticket quantities", () => {
  it("prices a normal order from the event and records it", async () => {
    const res = await buy("t_ok", [{tierId: "reg", quantity: 2}, {tierId: "vip", quantity: 1}]);
    // 2 × 5,000 + 50,000 = 60,000; fee 5% = 3,000; VAT 7.5% of 63,000 = 4,725
    assert.deepEqual(charged, [6772500]);
    const payment = (await db.collection("payments").doc(res.reference).get()).data();
    assert.equal(payment?.amount, 67725);
    assert.equal(payment?.totalQuantity, 3);
  });

  it("refuses a fraction of an expensive ticket instead of selling a whole one cheaply", async () => {
    await assert.rejects(buy("t_frac", [{tierId: "vip", quantity: 0.1}]), /whole number/);
    assert.deepEqual(charged, []);
  });

  it("refuses a negative quantity that would cancel out the price of other tickets", async () => {
    await assert.rejects(buy("t_neg", [{tierId: "reg", quantity: 11}, {tierId: "vip", quantity: -1}]), /whole number/);
    assert.deepEqual(charged, []);
    assert.deepEqual(await stock(), {vip: 10, reg: 100, free: 5});
  });

  it("refuses zero, non-numbers and more than the tier allows per order", async () => {
    for (const quantity of [0, "abc", null, Number.NaN, Infinity]) {
      await assert.rejects(buy(`t_bad_${String(quantity)}`, [{tierId: "reg", quantity}]), /whole number/);
    }
    await assert.rejects(buy("t_max", [{tierId: "vip", quantity: 6}]), /at most 5/);
    assert.deepEqual(charged, []);
  });

  it("refuses the same tier listed twice", async () => {
    await assert.rejects(buy("t_dup", [{tierId: "vip", quantity: 1}, {tierId: "vip", quantity: 1}]), /listed twice/);
    assert.deepEqual(charged, []);
  });
});

describe("pending ticket payments made before the check", () => {
  const paid: TransactionFetcher = async (reference) =>
    toPaystackTransaction({reference, status: "success", amount: 563750, currency: "NGN", fees: 0});

  for (const [name, selectedTiers] of [
    ["a fraction", [{tierId: "vip", tierName: "VIP", unitPrice: 50000, quantity: 0.1, subtotal: 5000}]],
    ["a negative", [{tierId: "reg", quantity: 11, unitPrice: 5000, subtotal: 55000}, {tierId: "vip", quantity: -1, unitPrice: 50000, subtotal: -50000}]],
    ["a repeated tier", [{tierId: "vip", quantity: 1, unitPrice: 50000, subtotal: 50000}, {tierId: "vip", quantity: 1, unitPrice: 50000, subtotal: 50000}]],
  ] as const) {
    it(`flags one with ${name} instead of issuing tickets`, async () => {
      const reference = `tkt_old_${name.replace(/\W/g, "_")}`;
      await db.collection("payments").doc(reference).set({
        userId: "t_old", eventId: EVENT, providerId: "organiser", paymentType: "ticket", status: "pending",
        amount: 5637.5, subtotal: 5000, platformFee: 250, vat: 387.5, selectedTiers, totalQuantity: 10, reference,
      });
      const outcome = await fulfillPayment(db, reference, "webhook", paid);
      assert.equal(outcome.status, "flagged");
      assert.match(outcome.reason || "", /invalid quantity|lists a tier twice/);
      const issued = await db.collection("eventTickets").where("eventId", "==", EVENT).get();
      assert.equal(issued.size, 0);
      assert.deepEqual(await stock(), {vip: 10, reg: 100, free: 5});
    });
  }
});

// PAY-15: a tier sold out while this buyer was on Paystack. The charge is flagged for a refund and
// nothing is oversold.
describe("a tier that sells out mid-payment", () => {
  it("flags the payment instead of issuing tickets past the stock", async () => {
    await db.collection("events").doc(EVENT).update({ticketTiers: (await db.collection("events").doc(EVENT).get()).data()?.ticketTiers.map((t: {id: string}) => (t.id === "vip" ? {...t, remainingStock: 1} : t))});
    const reference = "tkt_sold_out";
    await db.collection("payments").doc(reference).set({
      userId: "t_late", eventId: EVENT, providerId: "organiser", paymentType: "ticket", status: "pending",
      amount: 5637.5, subtotal: 5000, platformFee: 250, vat: 387.5, totalQuantity: 2, reference,
      selectedTiers: [{tierId: "vip", tierName: "VIP", unitPrice: 2500, quantity: 2, subtotal: 5000}],
    });
    const paid: TransactionFetcher = async (ref) => toPaystackTransaction({reference: ref, status: "success", amount: 563750, currency: "NGN", fees: 0});
    const outcome = await fulfillPayment(db, reference, "webhook", paid);
    assert.equal(outcome.status, "flagged");
    assert.match(outcome.reason || "", /sold out while this buyer was paying/);
    assert.equal((await db.collection("eventTickets").where("userId", "==", "t_late").get()).size, 0);
    assert.equal((await stock()).vip, 1);
    // Back to the stock later tests expect.
    await db.collection("events").doc(EVENT).update({ticketTiers: (await db.collection("events").doc(EVENT).get()).data()?.ticketTiers.map((t: {id: string}) => (t.id === "vip" ? {...t, remainingStock: 10} : t))});
  });
});

describe("free ticket quantities", () => {
  it("issues a normal claim and takes it off the stock", async () => {
    await call(fns.claimFreeTicket, "t_free_ok", {eventId: EVENT, tierId: "free", quantity: 2});
    assert.equal((await stock()).free, 3);
  });

  it("refuses negative, fractional and over-limit claims and leaves the stock alone", async () => {
    for (const quantity of [-50, 0.5, 6]) {
      await assert.rejects(call(fns.claimFreeTicket, "t_free_bad", {eventId: EVENT, tierId: "free", quantity}));
    }
    assert.equal((await stock()).free, 5);
  });

  it("never gives out more free tickets than there are, even when claims race", async () => {
    const claims = await Promise.allSettled(
      ["r1", "r2", "r3"].map((uid) => call(fns.claimFreeTicket, uid, {eventId: EVENT, tierId: "free", quantity: 2}))
    );
    const won = claims.filter((c) => c.status === "fulfilled").length;
    assert.equal(won, 2);
    assert.equal((await stock()).free, 1);
  });
});

describe("gate check-in", () => {
  beforeEach(async () => {
    await db.collection("eventTickets").doc("TKT_gate_1").set({
      id: "TKT_gate_1", eventId: EVENT, providerId: "organiser", userId: "buyer", attendeeName: "Ada",
      tierName: "VIP", ticketCode: "GATE-AAAA-BBBB", status: "valid",
    });
    await db.collection("events").doc(EVENT).collection("attendees").doc("TKT_gate_1").set({status: "valid", checkedIn: false});
  });

  it("lets a ticket in once, even when two scanners read it at the same moment", async () => {
    const scans = await Promise.all([1, 2, 3].map(() =>
      call(fns.validateAndCheckInTicket, "organiser", {eventId: EVENT, scannedCode: JSON.stringify({ticketId: "TKT_gate_1"})})
    ));
    assert.deepEqual(scans.map((s) => s.resultCode).sort(), ["ALREADY_CHECKED_IN", "ALREADY_CHECKED_IN", "VALID"]);
    assert.equal((await db.collection("eventTickets").doc("TKT_gate_1").get()).data()?.status, "checked_in");
    assert.equal((await db.collection("events").doc(EVENT).collection("attendees").doc("TKT_gate_1").get()).data()?.checkedIn, true);
  });

  it("finds a ticket by its typed code, and refuses cancelled, foreign and unknown ones", async () => {
    assert.equal((await call(fns.validateAndCheckInTicket, "organiser", {eventId: EVENT, scannedCode: "GATE-AAAA-BBBB"})).resultCode, "VALID");
    await db.collection("eventTickets").doc("TKT_gate_2").set({eventId: EVENT, providerId: "organiser", status: "refunded", ticketCode: "GATE-REF"});
    await db.collection("eventTickets").doc("TKT_gate_3").set({eventId: "other", providerId: "organiser", status: "valid", ticketCode: "GATE-OTHER"});
    assert.equal((await call(fns.validateAndCheckInTicket, "organiser", {eventId: EVENT, scannedCode: "TKT_gate_2"})).resultCode, "CANCELLED");
    assert.equal((await call(fns.validateAndCheckInTicket, "organiser", {eventId: EVENT, scannedCode: "GATE-OTHER"})).resultCode, "WRONG_EVENT");
    assert.equal((await call(fns.validateAndCheckInTicket, "organiser", {eventId: EVENT, scannedCode: "NOPE"})).resultCode, "INVALID_TICKET");
  });

  it("works for a ticket with no attendee row", async () => {
    await db.collection("events").doc(EVENT).collection("attendees").doc("TKT_gate_1").delete();
    assert.equal((await call(fns.validateAndCheckInTicket, "organiser", {eventId: EVENT, scannedCode: "TKT_gate_1"})).resultCode, "VALID");
  });

  it("is refused to anyone but the organiser", async () => {
    await assert.rejects(call(fns.validateAndCheckInTicket, "stranger", {eventId: EVENT, scannedCode: "TKT_gate_1"}));
  });
});

describe("online event access", () => {
  const ONLINE = "ev_online";
  const access = (uid: string) => call(fns.getEventAccess, uid, {eventId: ONLINE});

  beforeEach(async () => {
    await db.collection("events").doc(ONLINE).set({title: "Webinar", status: "published", providerId: "organiser", eventType: "virtual", virtualPlatform: "Zoom"});
    await db.collection("events").doc(ONLINE).collection("private").doc("access").set({virtualJoinUrl: "https://zoom.us/j/9", virtualInstructions: "Passcode 42"});
    await db.collection("eventTickets").doc("TKT_online_holder").set({eventId: ONLINE, userId: "holder", status: "valid"});
    await db.collection("eventTickets").doc("TKT_online_refunded").set({eventId: ONLINE, userId: "refunded", status: "refunded"});
  });

  it("gives the link to ticket holders and the organiser", async () => {
    assert.deepEqual(await access("holder"), {joinUrl: "https://zoom.us/j/9", instructions: "Passcode 42", platform: "Zoom"});
    assert.equal((await access("organiser")).joinUrl, "https://zoom.us/j/9");
  });

  it("refuses people without a live ticket", async () => {
    await assert.rejects(access("stranger"), /Only ticket holders/);
    await assert.rejects(access("refunded"), /Only ticket holders/);
  });

  it("falls back to an older event's public link until it is moved, then moves it", async () => {
    await db.collection("events").doc(ONLINE).collection("private").doc("access").delete();
    await db.collection("events").doc(ONLINE).update({virtualJoinUrl: "https://zoom.us/j/old", virtualInstructions: "Old notes"});
    assert.equal((await access("holder")).joinUrl, "https://zoom.us/j/old");

    const {moveEventPrivateFields} = await import("../src/event-access.js");
    assert.equal(await moveEventPrivateFields(ONLINE, db), true);
    const pub = (await db.collection("events").doc(ONLINE).get()).data()!;
    assert.equal("virtualJoinUrl" in pub, false);
    assert.equal("virtualInstructions" in pub, false);
    assert.equal((await access("holder")).joinUrl, "https://zoom.us/j/old");
    assert.equal(await moveEventPrivateFields(ONLINE, db), false);
  });
});
