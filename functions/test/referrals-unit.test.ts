// Invite rewards: the pure parts (settings, codes, credit split, milestones).
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_REFERRAL_SETTINGS, allocateCredit, creditToUse, milestonesDue, normaliseReferralCode, parseReferralSettings, qualifyingValue,
} from "../src/referrals.js";

describe("referral settings", () => {
  it("are off with placeholder amounts until an admin sets them", () => {
    const s = parseReferralSettings({});
    assert.equal(s.enabled, false);
    assert.deepEqual(s, {...DEFAULT_REFERRAL_SETTINGS, enabled: false});
  });

  it("fall back per field when a value is missing or out of range", () => {
    const s = parseReferralSettings({enabled: true, friendReward: 800, inviterReward: -5, maxCreditPercent: 150, minOrderAmount: "x"});
    assert.equal(s.enabled, true);
    assert.equal(s.friendReward, 800);
    assert.equal(s.inviterReward, DEFAULT_REFERRAL_SETTINGS.inviterReward);
    assert.equal(s.maxCreditPercent, DEFAULT_REFERRAL_SETTINGS.maxCreditPercent);
    assert.equal(s.minOrderAmount, DEFAULT_REFERRAL_SETTINGS.minOrderAmount);
  });

  it("keep valid milestones only, sorted, one per step", () => {
    const s = parseReferralSettings({milestones: [{friends: 10, bonus: 5000}, {friends: 0, bonus: 1}, {friends: 3, bonus: 1000}, {friends: 3, bonus: 2000}, "x"]});
    assert.deepEqual(s.milestones, [{friends: 3, bonus: 2000}, {friends: 10, bonus: 5000}]);
  });

  it("only `enabled: true` turns the programme on", () => {
    assert.equal(parseReferralSettings({enabled: "true"}).enabled, false);
  });
});

describe("referral codes", () => {
  it("accept typing variations of a code", () => {
    assert.equal(normaliseReferralCode("eb-7kq2mx"), "EB-7KQ2MX");
    assert.equal(normaliseReferralCode(" EB 7KQ2MX "), "EB-7KQ2MX");
    assert.equal(normaliseReferralCode("EB7KQ2MX"), "EB-7KQ2MX");
  });

  it("reject anything that can't be a code", () => {
    for (const bad of ["", null, "TOLU-AMAKA", "EB-123", "EB-1234567", "XX-7KQ2MX"]) assert.equal(normaliseReferralCode(bad), "");
  });
});

describe("credit at checkout", () => {
  it("is capped by the balance and the admin's share of the checkout", () => {
    assert.equal(creditToUse(500, 2000, 50), 500);
    assert.equal(creditToUse(5000, 2000, 50), 1000);
    assert.equal(creditToUse(5000, 2000, 100), 2000);
    assert.equal(creditToUse(5000, 2000, 0), 0);
    assert.equal(creditToUse(333.7, 10000, 100), 333);
  });

  it("is split over seller orders in proportion, in whole naira, adding up exactly", () => {
    const shares = allocateCredit([3000, 1000], 1001);
    assert.equal(shares.reduce((a, b) => a + b, 0), 1001);
    assert.deepEqual(shares, [751, 250]);
    assert.deepEqual(allocateCredit([1500, 500], 0), [0, 0]);
  });

  it("never puts more on an order than its total", () => {
    const shares = allocateCredit([100, 900], 1000);
    assert.deepEqual(shares, [100, 900]);
    assert.deepEqual(allocateCredit([100, 900], 5000), [100, 900]);
  });
});

describe("rewards", () => {
  it("count an order's goods after discounts, not delivery", () => {
    assert.equal(qualifyingValue({subtotal: 6000, discountAmount: 1500, shippingFee: 2000}), 4500);
  });

  it("pay each milestone once, when the count reaches it", () => {
    const steps = [{friends: 3, bonus: 1000}, {friends: 10, bonus: 5000}];
    assert.deepEqual(milestonesDue(steps, 2, []), []);
    assert.deepEqual(milestonesDue(steps, 3, []), [{friends: 3, bonus: 1000}]);
    assert.deepEqual(milestonesDue(steps, 4, [3]), []);
    // A step added later is paid at the next reward if the inviter is already past it.
    assert.deepEqual(milestonesDue(steps, 11, [3]), [{friends: 10, bonus: 5000}]);
  });
});
