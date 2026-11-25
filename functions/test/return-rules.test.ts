// Returns window (spec 0009 Phase 3): the admin's settings and the deadline maths.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {DAY, HOUR} from "../src/payments/order-rules.js";
import {
  DEFAULT_RETURN_SETTINGS, isFaultReason, parseReturnSettings, payoutHoldMs, productReturnable, receiveByFrom, respondByFrom,
  returnRefusal, sendByFrom, whoShipsReturn, windowEndsAt,
} from "../src/payments/return-rules.js";

const s = DEFAULT_RETURN_SETTINGS;
const T0 = Date.UTC(2026, 10, 25, 9, 0, 0);

describe("return settings", () => {
  it("defaults to the decisions of 2026-11-25", () => {
    const d = parseReturnSettings({});
    assert.deepEqual([d.windowDays, d.respondHours, d.sendBackDays, d.receiveDays], [7, 48, 7, 7]);
    assert.equal(d.changeOfMindAllowed, true);
    assert.equal(d.returnShipping, "seller_if_fault");
    assert.deepEqual(d.nonReturnableCategoryIds, []);
  });

  it("takes the admin's values in range and ignores the rest", () => {
    const d = parseReturnSettings({
      windowDays: 0, respondHours: 500, sendBackDays: 3.5, receiveDays: 10, changeOfMindAllowed: false,
      returnShipping: "buyer", nonReturnableCategoryIds: ["cat_food", 7, ""],
    });
    assert.deepEqual([d.windowDays, d.respondHours, d.sendBackDays, d.receiveDays], [0, 48, 7, 10]);
    assert.equal(d.changeOfMindAllowed, false);
    assert.equal(d.returnShipping, "buyer");
    assert.deepEqual(d.nonReturnableCategoryIds, ["cat_food"]);
    assert.equal(parseReturnSettings({returnShipping: "nobody"}).returnShipping, "seller_if_fault");
  });

  it("never shares the default list between calls", () => {
    parseReturnSettings({}).nonReturnableCategoryIds.push("x");
    assert.deepEqual(parseReturnSettings({}).nonReturnableCategoryIds, []);
  });
});

describe("what can be returned", () => {
  it("treats every reason but a change of mind as the seller's fault", () => {
    assert.equal(isFaultReason("damaged"), true);
    assert.equal(isFaultReason("counterfeit"), true);
    assert.equal(isFaultReason("changed_mind"), false);
    assert.equal(isFaultReason("bored"), false);
  });

  it("marks products non-returnable by their own flag or their category", () => {
    const settings = parseReturnSettings({nonReturnableCategoryIds: ["cat_food"]});
    assert.equal(productReturnable({}, settings), true);
    assert.equal(productReturnable({returnable: false}, settings), false);
    assert.equal(productReturnable({categoryId: "cat_food"}, settings), false);
    assert.equal(productReturnable({categoryId: "cat_tools", returnable: true}, settings), true);
  });

  it("always allows a fault; a change of mind only when allowed and every item is returnable", () => {
    const items = [{returnable: true}, {}];
    assert.equal(returnRefusal("damaged", [{returnable: false}], s), null);
    assert.equal(returnRefusal("changed_mind", items, s), null, "lines from before the flag count as returnable");
    assert.match(String(returnRefusal("changed_mind", [{returnable: false}], s)), /can't be returned for a change of mind/);
    assert.match(String(returnRefusal("changed_mind", items, {...s, changeOfMindAllowed: false})), /faulty/);
    assert.match(String(returnRefusal("bored", items, s)), /Choose why/);
  });

  it("says who ships it back", () => {
    assert.equal(whoShipsReturn("damaged", s), "seller");
    assert.equal(whoShipsReturn("changed_mind", s), "buyer");
    assert.equal(whoShipsReturn("damaged", {...s, returnShipping: "buyer"}), "buyer");
    assert.equal(whoShipsReturn("changed_mind", {...s, returnShipping: "seller"}), "seller");
  });
});

describe("deadlines", () => {
  it("counts the window from the handover, but leaves at least a day", () => {
    assert.equal(windowEndsAt(T0, T0, s), T0 + 7 * DAY);
    assert.equal(windowEndsAt(T0 - 3 * DAY, T0, s), T0 + 4 * DAY, "an auto-completed order: from the delivery claim");
    assert.equal(windowEndsAt(T0 - 30 * DAY, T0, s), T0 + DAY);
  });

  it("gives the seller 48h to answer, the buyer 7 days to send, the seller 7 days to confirm", () => {
    assert.equal(respondByFrom(T0, s), T0 + 48 * HOUR);
    assert.equal(sendByFrom(T0, s), T0 + 7 * DAY);
    assert.equal(receiveByFrom(T0, s), T0 + 7 * DAY);
  });

  it("holds a payout 48h from delivery, not from the end of the window", () => {
    assert.equal(payoutHoldMs(null, T0), 48 * HOUR, "never in a window: the usual 48 hours");
    assert.equal(payoutHoldMs(T0 - 7 * DAY, T0), 0, "after a full window: available at once");
    assert.equal(payoutHoldMs(T0 - 2 * HOUR, T0), 46 * HOUR, "kept two hours after delivery: 46 more");
  });
});
