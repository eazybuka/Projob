// Paystack's test bank is offered only while a test key is in use (J-14).
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {PAYSTACK_TEST_BANK, banksForMode} from "../src/payments/withdrawal-callables.js";

const banks = [{name: "Access Bank", code: "044"}, {name: "Zenith Bank", code: "057"}];

describe("banksForMode", () => {
  it("never shows the test bank with a live key", () => {
    assert.deepEqual(banksForMode(banks, "sk_live_abc"), banks);
    assert.deepEqual(banksForMode(banks, ""), banks);
  });
  it("puts the test bank first with a test key, once", () => {
    const shown = banksForMode([...banks, {name: "Test", code: "001"}], "sk_test_abc");
    assert.equal(shown[0], PAYSTACK_TEST_BANK);
    assert.equal(shown.filter((b) => b.code === "001").length, 1);
    assert.equal(shown.length, 3);
  });
});
