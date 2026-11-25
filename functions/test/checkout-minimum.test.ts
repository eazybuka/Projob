// Minimum marketplace checkout: the admin's setting and the check itself.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {DEFAULT_MIN_ORDER_AMOUNT, assertMinOrder, parseMinOrderAmount} from "../src/payments/checkout-minimum.js";

describe("minimum order setting", () => {
  it("is ₦10,000 unless an admin sets it", () => {
    assert.equal(DEFAULT_MIN_ORDER_AMOUNT, 10000);
    assert.equal(parseMinOrderAmount({}), 10000);
    assert.equal(parseMinOrderAmount({minOrderAmount: 15000}), 15000);
  });
  it("can be turned off with 0", () => {
    assert.equal(parseMinOrderAmount({minOrderAmount: 0}), 0);
  });
  it("ignores values that aren't whole naira in range", () => {
    for (const bad of [-1, 2500.5, "5000", null, NaN, 1_000_001]) {
      assert.equal(parseMinOrderAmount({minOrderAmount: bad}), 10000, String(bad));
    }
  });
});

describe("the minimum check", () => {
  it("passes at or above the minimum", () => {
    assert.doesNotThrow(() => assertMinOrder(10000, 10000));
    assert.doesNotThrow(() => assertMinOrder(25000, 10000));
  });
  it("refuses below it and says how much more to add", () => {
    assert.throws(() => assertMinOrder(9999, 10000), /The minimum order is ₦10,000\. Add ₦1 more to your cart to check out\./);
    assert.throws(() => assertMinOrder(0, 10000), /Add ₦10,000 more/);
  });
  it("lets anything through when it's off", () => {
    assert.doesNotThrow(() => assertMinOrder(100, 0));
  });
});
