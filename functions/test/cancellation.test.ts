// Cancelling a paid consultation: who gets what, by tier. Pure: `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {consultationCancellationTerms} from "../src/shared/cancellation.js";

const H = 3600 * 1000;
const NOW = Date.parse("2027-01-10T09:00:00+01:00");
// 1h online at ₦5,000/hr (₦5,500 paid) and the same in person (+ ₦5,000 transport).
const online = {orderStatus: "confirmed", subtotal: 5000, vat: 375, transportFee: 0, totalAmount: 5500, createdAt: NOW - 2 * H};
const physical = {...online, transportFee: 5000, totalAmount: 10500};

const terms = (order: object, by: "client" | "expert", startInHours: number) =>
  consultationCancellationTerms(order, by, NOW, NOW + startInHours * H);

describe("consultationCancellationTerms", () => {
  it("refunds everything 24 hours or more before the session", () => {
    const t = terms(online, "client", 24);
    assert.deepEqual([t.tier, t.clientRefund, t.expertPayout], ["free", 5500, 0]);
  });

  it("charges 25% of the session price under 24 hours, 95% of the fee's share to the expert", () => {
    const t = terms(online, "client", 23.9);
    assert.deepEqual([t.tier, t.clientRefund, t.expertPayout], ["late", 4125, 1188]);
  });

  it("always refunds transport in full on a late in-person cancellation", () => {
    const t = terms(physical, "client", 5);
    assert.deepEqual([t.tier, t.clientRefund, t.expertPayout], ["late", 9125, 1188]);
  });

  it("refunds everything within 30 minutes of paying, if the session is 3+ hours away", () => {
    const justPaid = {...online, createdAt: NOW - 29 * 60 * 1000};
    assert.equal(terms(justPaid, "client", 3).tier, "grace");
    assert.equal(terms(justPaid, "client", 3).clientRefund, 5500);
    assert.equal(terms(justPaid, "client", 2.9).tier, "late");
    assert.equal(terms({...online, createdAt: NOW - 31 * 60 * 1000}, "client", 5).tier, "late");
  });

  it("pays the travel allowance once the expert is en route", () => {
    const t = terms({...physical, orderStatus: "provider_en_route"}, "client", 1);
    assert.deepEqual([t.tier, t.clientRefund, t.expertPayout], ["en_route", 8500, 2000]);
  });

  it("refunds everything when the expert cancels, at any time before the start", () => {
    for (const hours of [48, 2, 0.1]) {
      const t = terms(online, "expert", hours);
      assert.deepEqual([t.tier, t.clientRefund, t.expertPayout], ["by_expert", 5500, 0]);
    }
  });

  it("never lets the platform keep less than the VAT on what it keeps", () => {
    for (const order of [online, physical]) {
      const t = terms(order, "client", 5);
      const kept = order.totalAmount - t.clientRefund - t.expertPayout;
      const vatOnKept = Math.round(order.vat * (order.totalAmount - t.clientRefund) / order.totalAmount);
      assert.ok(kept >= vatOnKept, `kept ${kept} < VAT ${vatOnKept}`);
    }
  });

  it("refuses once the session has started, been settled, or has no start time", () => {
    assert.equal(terms(online, "client", 0).allowed, false);
    assert.equal(terms(online, "client", -1).allowed, false);
    assert.equal(terms({...online, orderStatus: "service_started"}, "client", 1).allowed, false);
    assert.equal(terms({...online, escrowRefunded: true}, "expert", 5).allowed, false);
    assert.equal(consultationCancellationTerms(online, "client", NOW, null).allowed, false);
  });
});
