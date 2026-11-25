// Order lifecycle (spec 0009): the admin's timings and the deadline maths.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {
  DAY, DEFAULT_ORDER_SETTINGS, HOUR, TIMER_STATUS, acceptedDeadlines, buyerCancelMode, claimedDeadlines, dispatchedDeadlines,
  handlingDaysFor, lateCancelAt, nextTimer, parseOrderSettings, pickupDeadlines, placedDeadlines, sellerPerformance, sellerShortfalls,
} from "../src/payments/order-rules.js";

const s = DEFAULT_ORDER_SETTINGS;
const T0 = Date.UTC(2026, 10, 25, 9, 0, 0);

describe("order settings", () => {
  it("defaults to the decisions of 2026-11-25", () => {
    const d = parseOrderSettings({});
    assert.equal(d.acceptHours, 24);
    assert.equal(d.autoCompleteHours, 72);
    assert.equal(d.cancelResponseHours, 24);
    assert.equal(d.maxFailedAttempts, 2);
    assert.equal(d.defaultHandlingDays, 2);
    assert.equal(d.maxHandlingDays, 5);
  });
  it("takes the admin's whole numbers in range and ignores the rest", () => {
    assert.equal(parseOrderSettings({acceptHours: 48}).acceptHours, 48);
    for (const bad of [0, -1, 1.5, "24", null, 1000]) assert.equal(parseOrderSettings({acceptHours: bad}).acceptHours, 24, String(bad));
    assert.equal(parseOrderSettings({autoCompleteHours: 1}).autoCompleteHours, 72, "never under a day");
  });
  it("keeps the default handling days within the maximum", () => {
    assert.equal(parseOrderSettings({defaultHandlingDays: 4, maxHandlingDays: 3}).defaultHandlingDays, 3);
  });
  it("caps a seller's handling days at the maximum", () => {
    assert.equal(handlingDaysFor(undefined, s), 2);
    assert.equal(handlingDaysFor(1, s), 1);
    assert.equal(handlingDaysFor(9, s), 5);
    assert.equal(handlingDaysFor(-2, s), 2);
    assert.equal(handlingDaysFor("x", s), 2);
  });
});

describe("deadlines", () => {
  it("gives a paid order 24h to be accepted, with reminders at 12h and 2h left", () => {
    const d = placedDeadlines(T0, s);
    assert.equal(d.acceptBy, T0 + 24 * HOUR);
    assert.deepEqual([d.reminderAt, d.reminderKind], [T0 + 12 * HOUR, "accept_12h"]);
    assert.deepEqual(nextTimer("accept_12h", {acceptBy: T0 + 24 * HOUR}), {reminderAt: T0 + 22 * HOUR, reminderKind: "accept_2h"});
    assert.deepEqual(nextTimer("accept_2h", {acceptBy: T0 + 24 * HOUR}), {reminderAt: null, reminderKind: null});
  });
  it("skips reminders a short accept window has no room for", () => {
    const short = parseOrderSettings({acceptHours: 6});
    assert.deepEqual([placedDeadlines(T0, short).reminderAt, placedDeadlines(T0, short).reminderKind], [T0 + 4 * HOUR, "accept_2h"]);
    const tiny = parseOrderSettings({acceptHours: 2});
    assert.equal(placedDeadlines(T0, tiny).reminderKind, null);
  });
  it("ships by the seller's handling days, never in under a day, and cancels after the grace days", () => {
    assert.equal(acceptedDeadlines(T0, 2).shipBy, T0 + 2 * DAY);
    assert.equal(acceptedDeadlines(T0, 0).shipBy, T0 + DAY);
    assert.deepEqual([acceptedDeadlines(T0, 2).reminderAt, acceptedDeadlines(T0, 2).reminderKind], [T0 + 2 * DAY, "late_ship"]);
    assert.equal(lateCancelAt(T0 + 2 * DAY, s), T0 + 4 * DAY);
  });
  it("expects delivery by the quote's longest ETA plus grace, or a fallback ETA", () => {
    assert.equal(dispatchedDeadlines(T0, 3, s).deliverBy, T0 + 5 * DAY);
    assert.equal(dispatchedDeadlines(T0, null, s).deliverBy, T0 + 7 * DAY);
    assert.equal(dispatchedDeadlines(T0, 0, s).reminderKind, "not_received");
  });
  it("completes 72h after a delivery claim, reminding a day before", () => {
    const d = claimedDeadlines(T0, s);
    assert.equal(d.autoCompleteAt, T0 + 72 * HOUR);
    assert.deepEqual([d.reminderAt, d.reminderKind], [T0 + 48 * HOUR, "auto_complete_24h"]);
  });
  it("reminds about a pickup on day 3 and day 6, then hands it to support on day 7", () => {
    const d = pickupDeadlines(T0, s);
    const pickupBy = T0 + 7 * DAY;
    assert.equal(d.pickupBy, pickupBy);
    assert.deepEqual([d.reminderAt, d.reminderKind], [T0 + 3 * DAY, "pickup_d3"]);
    assert.deepEqual(nextTimer("pickup_d3", {pickupBy, readyAt: T0}), {reminderAt: T0 + 6 * DAY, reminderKind: "pickup_d6"});
    assert.deepEqual(nextTimer("pickup_d6", {pickupBy, readyAt: T0}), {reminderAt: pickupBy, reminderKind: "pickup_expired"});
    assert.deepEqual(nextTimer("pickup_expired", {pickupBy, readyAt: T0}), {reminderAt: null, reminderKind: null});
  });
  it("drops pickup reminders that would fall after a short pickup window", () => {
    const short = parseOrderSettings({pickupDays: 2});
    assert.equal(pickupDeadlines(T0, short).reminderKind, "pickup_expired");
  });
  it("ties every timer to one state", () => {
    assert.equal(TIMER_STATUS.accept_2h, "order_placed");
    assert.equal(TIMER_STATUS.late_ship, "confirmed");
    assert.equal(TIMER_STATUS.pickup_expired, "ready_for_pickup");
  });
});

describe("buyer cancelling", () => {
  it("is instant before acceptance, a request after, and instant again once the seller is late", () => {
    assert.equal(buyerCancelMode("order_placed", null, false, T0), "instant");
    assert.equal(buyerCancelMode("confirmed", T0 + DAY, false, T0), "request");
    assert.equal(buyerCancelMode("confirmed", T0 + DAY, true, T0), "pending");
    assert.equal(buyerCancelMode("confirmed", T0 - 1, false, T0), "instant");
    assert.equal(buyerCancelMode("dispatched", null, false, T0), "none");
    assert.equal(buyerCancelMode("awaiting_team", null, false, T0), "none");
  });
});

describe("seller performance", () => {
  const order = (o: Partial<Parameters<typeof sellerPerformance>[0][0]>) => ({
    placedAt: T0, acceptedAt: null, declined: false, missed: null, dispatchedAt: null, shipBy: null, sellerCancelled: false, ...o,
  });
  it("measures acceptance, time to accept, on-time shipping and cancellations", () => {
    const p = sellerPerformance([
      order({acceptedAt: T0 + 2 * HOUR, dispatchedAt: T0 + DAY, shipBy: T0 + 2 * DAY}),
      order({acceptedAt: T0 + 4 * HOUR, dispatchedAt: T0 + 3 * DAY, shipBy: T0 + 2 * DAY}),
      order({declined: true, sellerCancelled: true}),
      order({missed: "accept", sellerCancelled: true}),
    ]);
    assert.equal(p.orders, 4);
    assert.equal(p.acceptanceRate, 50);
    assert.equal(p.avgAcceptHours, 3);
    assert.equal(p.onTimeRate, 50);
    assert.equal(p.cancellationRate, 50);
    assert.equal(p.usualShipDays, 1);
  });
  it("has nothing to say about a seller with no orders", () => {
    const p = sellerPerformance([]);
    assert.deepEqual([p.acceptanceRate, p.onTimeRate, p.cancellationRate, p.usualShipDays], [null, null, null, null]);
  });
  it("alerts only once a seller has enough orders, and says what's wrong", () => {
    const bad = {orders: 10, acceptanceRate: 60, avgAcceptHours: 5, onTimeRate: 95, cancellationRate: 20, usualShipDays: 2};
    assert.deepEqual(sellerShortfalls({...bad, orders: 3}, s), []);
    const out = sellerShortfalls(bad, s);
    assert.equal(out.length, 2);
    assert.match(out[0], /accepts 60%/);
    assert.match(out[1], /cancels 20%/);
  });
});
