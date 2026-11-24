// Flash sales: the pure parts (settings, a seller's terms, when a sale is live, the price checkout charges).
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {Timestamp} from "firebase-admin/firestore";
import {
  DEFAULT_FLASH_SALE_SETTINGS, checkSaleTerms, isSaleLive, parseFlashSaleSettings, saleUnitPrice,
} from "../src/payments/flash-sales.js";

const H = 60 * 60 * 1000;
const NOW = Date.parse("2026-11-24T12:00:00Z");
const settings = DEFAULT_FLASH_SALE_SETTINGS;
const product = {title: "Kettle", price: 10000, stock: 50, hasVariants: false};
const terms = (over: object = {}) => ({salePrice: 8000, quantity: 10, startsAt: NOW + H, endsAt: NOW + 5 * H, ...over});

describe("flash sale settings", () => {
  it("are on with placeholder limits until an admin changes them", () => {
    assert.deepEqual(parseFlashSaleSettings({}), DEFAULT_FLASH_SALE_SETTINGS);
    assert.equal(parseFlashSaleSettings({enabled: false}).enabled, false);
  });
  it("fall back per field when out of range, and keep max ≥ min duration", () => {
    const s = parseFlashSaleSettings({minDiscountPercent: 95, minDurationHours: 6, maxDurationHours: 2});
    assert.equal(s.minDiscountPercent, settings.minDiscountPercent);
    assert.equal(s.minDurationHours, 6);
    assert.equal(s.maxDurationHours, 6);
  });
});

describe("a seller's sale terms", () => {
  it("accept a real discount, in stock, for a sensible time", () => {
    const t = checkSaleTerms(terms(), product, settings, NOW);
    assert.deepEqual(t, {salePrice: 8000, quantity: 10, startsAtMs: NOW + H, endsAtMs: NOW + 5 * H});
  });
  it("refuse a discount smaller than the admin's minimum", () => {
    assert.throws(() => checkSaleTerms(terms({salePrice: 9500}), product, settings, NOW), /at least 10% off: ₦9,000/);
    assert.doesNotThrow(() => checkSaleTerms(terms({salePrice: 9000}), product, settings, NOW));
  });
  it("refuse more units than in stock or allowed, and odd amounts", () => {
    assert.throws(() => checkSaleTerms(terms({quantity: 51}), product, settings, NOW), /only have 50/);
    assert.throws(() => checkSaleTerms(terms({quantity: 0}), product, settings, NOW), /between 1 and/);
    assert.throws(() => checkSaleTerms(terms({salePrice: 7999.5}), product, settings, NOW), /whole naira/);
  });
  it("refuse a start in the past, too far ahead, too short or too long", () => {
    assert.throws(() => checkSaleTerms(terms({startsAt: NOW - H, endsAt: NOW + H}), product, settings, NOW), /past/);
    assert.throws(() => checkSaleTerms(terms({startsAt: NOW + 31 * 24 * H, endsAt: NOW + 31 * 24 * H + 2 * H}), product, settings, NOW), /30 days/);
    assert.throws(() => checkSaleTerms(terms({endsAt: NOW + H + 30 * 60_000}), product, settings, NOW), /between 1 and 72 hours/);
    assert.throws(() => checkSaleTerms(terms({endsAt: NOW + 80 * H}), product, settings, NOW), /between 1 and 72 hours/);
  });
  it("start a sale picked as 'now' from now, not a few seconds ago", () => {
    assert.equal(checkSaleTerms(terms({startsAt: NOW - 60_000, endsAt: NOW + 2 * H}), product, settings, NOW).startsAtMs, NOW);
  });
  it("aren't offered for products with options yet", () => {
    assert.throws(() => checkSaleTerms(terms(), {...product, hasVariants: true}, settings, NOW), /without options/);
  });
});

describe("checkout price", () => {
  const sale = {id: "s1", status: "active", salePrice: 8000, quantity: 5, sold: 3,
    startsAt: Timestamp.fromMillis(NOW - H), endsAt: Timestamp.fromMillis(NOW + H)};

  it("is the sale price only while the sale is live", () => {
    assert.equal(isSaleLive(sale, NOW), true);
    assert.equal(isSaleLive(sale, NOW - 2 * H), false);
    assert.equal(isSaleLive(sale, NOW + H), false); // ends exactly at endsAt
    assert.equal(isSaleLive({...sale, status: "cancelled"}, NOW), false);
    assert.deepEqual(saleUnitPrice(product, sale, 2, NOW), {unitPrice: 8000, flashSaleId: "s1"});
    assert.deepEqual(saleUnitPrice(product, sale, 2, NOW + 2 * H), {unitPrice: 10000, flashSaleId: null});
    assert.deepEqual(saleUnitPrice(product, null, 2, NOW), {unitPrice: 10000, flashSaleId: null});
  });

  it("refuses more units than the sale has left, saying how many", () => {
    assert.throws(() => saleUnitPrice(product, sale, 3, NOW), /Only 2 of "Kettle" are left/);
    assert.throws(() => saleUnitPrice(product, {...sale, sold: 5}, 1, NOW), /sold out/);
  });
});
