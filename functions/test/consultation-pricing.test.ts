// What an expert earns from a consultation: 95% of the fee plus transport, never VAT
// or the platform fee. Pure functions: run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {consultationCharges, consultationExpertPayout} from "../src/shared/pricing.js";

// Orders as fulfilment writes them, priced by computeConsultationQuote at ₦5,000/hr.
const online = {subtotal: 5000, vat: 375, maintenanceFee: 125, transportFee: 0, totalAmount: 5500};
const physical = {subtotal: 5000, vat: 375, maintenanceFee: 125, transportFee: 5000, totalAmount: 10500};

describe("consultationExpertPayout", () => {
  it("pays 95% of the fee on an online session", () => {
    assert.equal(consultationExpertPayout(online), 4750);
  });

  it("adds the transport fee in full on a physical session", () => {
    assert.equal(consultationExpertPayout(physical), 9750);
  });

  it("leaves the platform enough to record the VAT in full", () => {
    for (const order of [online, physical, {subtotal: 40000, vat: 3000, transportFee: 0, totalAmount: 44000}]) {
      assert.ok(order.totalAmount - consultationExpertPayout(order) >= order.vat);
    }
  });

  it("pays 90% of the 75% of the fee left when the expert was late", () => {
    assert.equal(consultationExpertPayout(online, 0.75, 0.9), 3375);
    assert.equal(consultationExpertPayout(physical, 0.75, 0.9), 8375);
  });

  it("reads the fee and transport back from orders booked before they were stored", () => {
    const oldOnline = {hours: 1, ratePerHour: 5000, vat: 375, totalAmount: 5500};
    const oldPhysical = {subtotal: 10000, vat: 750, totalAmount: 16000}; // 10,000 + 750 + 250 + 5,000
    assert.deepEqual(consultationCharges(oldOnline), {fee: 5000, vat: 375, transport: 0, total: 5500});
    assert.equal(consultationCharges(oldPhysical).transport, 5000);
    assert.equal(consultationExpertPayout(oldPhysical), 14500);
  });

  it("never pays more than the order took, or less than nothing", () => {
    assert.equal(consultationExpertPayout({subtotal: 5000, transportFee: 9000, totalAmount: 5500}), 5500);
    assert.equal(consultationExpertPayout({}), 0);
  });
});

describe("marketplacePlatformFee", () => {
  it("is 5% of the goods, the same rate as courses and consultations", async () => {
    const {marketplacePlatformFee, MARKETPLACE_PLATFORM_FEE_RATE} = await import("../src/shared/pricing.js");
    assert.equal(MARKETPLACE_PLATFORM_FEE_RATE, 0.05);
    assert.equal(marketplacePlatformFee(10000, 0), 500);
  });

  it("is charged on what the seller sells for: after their own discount, before an EazyBuka-funded one", async () => {
    const {marketplacePlatformFee} = await import("../src/shared/pricing.js");
    assert.equal(marketplacePlatformFee(5000, 250), 238); // 4,750 × 5% = 237.5, rounded
    assert.equal(marketplacePlatformFee(10000, 0), 500); // a platform code passes 0: the seller is topped up to 10,000
  });

  it("never goes negative and ignores junk input", async () => {
    const {marketplacePlatformFee} = await import("../src/shared/pricing.js");
    assert.equal(marketplacePlatformFee(1000, 5000), 0);
    assert.equal(marketplacePlatformFee(NaN as unknown as number, 0), 0);
  });
});
