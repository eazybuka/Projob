// Paid boosts: settings, price with VAT, and when a boost runs.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {DEFAULT_BOOST_SETTINGS, boostQuote, boostWindow, parseBoostSettings} from "../src/payments/boosts.js";

const DAY = 24 * 60 * 60 * 1000;

describe("boost settings", () => {
  it("are on with placeholder prices until an admin sets them", () => {
    assert.deepEqual(parseBoostSettings({}), DEFAULT_BOOST_SETTINGS);
  });
  it("fall back per field when out of range", () => {
    const s = parseBoostSettings({price7: 50, price30: 9000, maxSponsoredPerPage: 50, enabled: false});
    assert.equal(s.price7, DEFAULT_BOOST_SETTINGS.price7);
    assert.equal(s.price30, 9000);
    assert.equal(s.maxSponsoredPerPage, DEFAULT_BOOST_SETTINGS.maxSponsoredPerPage);
    assert.equal(s.enabled, false);
  });
});

describe("boost price", () => {
  it("is the admin's price plus 7.5% VAT", () => {
    assert.deepEqual(boostQuote(7, DEFAULT_BOOST_SETTINGS), {days: 7, price: 2000, vat: 150, total: 2150});
    assert.deepEqual(boostQuote("30", DEFAULT_BOOST_SETTINGS), {days: 30, price: 6000, vat: 450, total: 6450});
  });
  it("is only for 7 or 30 days", () => {
    assert.throws(() => boostQuote(14, DEFAULT_BOOST_SETTINGS), /7-day or 30-day/);
  });
});

describe("boost window", () => {
  it("starts now, or after a boost that is still running", () => {
    assert.deepEqual(boostWindow(0, 7, 1000), {startsAtMs: 1000, endsAtMs: 1000 + 7 * DAY});
    assert.deepEqual(boostWindow(500, 7, 1000), {startsAtMs: 1000, endsAtMs: 1000 + 7 * DAY});
    assert.deepEqual(boostWindow(5 * DAY, 30, 1000), {startsAtMs: 5 * DAY, endsAtMs: 35 * DAY});
  });
});
