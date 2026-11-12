// What promoters and providers are told when a campaign or a commission
// changes. Pure functions, no emulator: run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {
  attributionMessage, campaignChanges, campaignStatusMessage, describeAmount,
} from "../src/promoters/notifications.js";
import {campaignDue} from "../src/promoters/campaigns.js";

const pct = (value: number, maxAmount: number | null = null) => ({type: "percentage", value, maxAmount});
const base = {
  title: "Black Friday",
  status: "active",
  commission: pct(10),
  buyerDiscount: pct(5),
  productScope: {type: "all"},
  minOrderAmount: 0,
  endsAt: null,
  budgetCap: null,
  perBuyerLimit: null,
};

describe("describeAmount", () => {
  it("says percentages, caps, fixed amounts and none", () => {
    assert.equal(describeAmount(pct(10)), "10%");
    assert.equal(describeAmount(pct(10, 2000)), "10% (max ₦2,000)");
    assert.equal(describeAmount({type: "fixed", value: 500}), "₦500");
    assert.equal(describeAmount({type: "none", value: 0}), "none");
    assert.equal(describeAmount(null), "none");
  });
});

describe("campaignChanges", () => {
  it("finds nothing when only the title or status changes", () => {
    assert.deepEqual(campaignChanges(base, {...base, title: "BF", status: "paused"}), []);
  });

  it("lists each material change", () => {
    const after = {
      ...base,
      commission: pct(8),
      buyerDiscount: {type: "none", value: 0, maxAmount: null},
      productScope: {type: "products", productIds: ["a", "b"]},
      minOrderAmount: 5000,
      budgetCap: 20000,
      perBuyerLimit: 2,
    };
    assert.deepEqual(campaignChanges(base, after), [
      "Commission: 10% → 8%",
      "Buyer discount: 5% → none",
      "Products: now 2 selected product(s)",
      "Minimum order: ₦0 → ₦5,000",
      "Commission budget: no cap → ₦20,000",
      "Uses per buyer: unlimited → 2",
    ]);
  });

  it("compares a stored Timestamp end date with the new millis", () => {
    const ms = Date.UTC(2026, 11, 31, 12);
    const stored = {...base, endsAt: {toMillis: () => ms}};
    assert.deepEqual(campaignChanges(stored, {...base, endsAt: ms}), []);
    assert.equal(campaignChanges(stored, {...base, endsAt: null}).length, 1);
    assert.match(campaignChanges(stored, {...base, endsAt: null})[0], /^End date: .+ → no end date$/);
  });

  it("treats the same products in another order as unchanged", () => {
    const a = {...base, productScope: {type: "products", productIds: ["a", "b"]}};
    const b = {...base, productScope: {type: "products", productIds: ["b", "a"]}};
    assert.deepEqual(campaignChanges(a, b), []);
  });
});

describe("campaignStatusMessage", () => {
  it("covers pause, resume and both kinds of end", () => {
    assert.equal(campaignStatusMessage("active", "paused", "BF", "Ada")?.title, "Campaign paused");
    assert.equal(campaignStatusMessage("paused", "active", "BF", "Ada")?.title, "Campaign resumed");
    assert.match(campaignStatusMessage("active", "ended", "BF", "Ada")?.body || "", /^Ada ended "BF"/);
    assert.match(campaignStatusMessage("paused", "ended", "BF", "Ada", "schedule")?.body || "", /reached its end date/);
  });

  it("stays quiet when nothing changed or nobody could have joined", () => {
    assert.equal(campaignStatusMessage("active", "active", "BF", "Ada"), null);
    assert.equal(campaignStatusMessage("draft", "active", "BF", "Ada"), null);
    assert.equal(campaignStatusMessage("draft", "paused", "BF", "Ada"), null);
  });
});

describe("attributionMessage", () => {
  const a = {promoterId: "p1", code: "TOLU-ADA", commissionAmount: 1500};

  it("tells the promoter about a sale, a payout and a reversal", () => {
    assert.match(attributionMessage("awaiting_payment", {...a, status: "pending"})?.body || "", /₦1,500 commission is pending/);
    assert.match(attributionMessage("held", {...a, status: "paid"})?.body || "", /₦1,500 commission .* is now in your wallet/);
    assert.match(attributionMessage("pending", {...a, status: "reversed"})?.body || "", /won't be paid/);
    assert.match(attributionMessage("paid", {...a, status: "reversed", clawedBack: 1500})?.body || "", /₦1,500 commission was taken back/);
  });

  it("is quiet for steps the promoter wasn't told about", () => {
    assert.equal(attributionMessage(undefined, {...a, status: "awaiting_payment"}), null);
    assert.equal(attributionMessage("pending", {...a, status: "held"}), null);
    // An unpaid card checkout that never counted.
    assert.equal(attributionMessage("awaiting_payment", {...a, status: "reversed"}), null);
    assert.equal(attributionMessage("paid", {...a, status: "paid"}), null);
  });
});

describe("campaignDue", () => {
  const now = Date.UTC(2026, 10, 12, 12);
  const at = (ms: number) => ({toMillis: () => ms});
  const hour = 60 * 60 * 1000;

  it("ends active and paused campaigns past their end date", () => {
    assert.equal(campaignDue({status: "active", endsAt: at(now - hour)}, now), "end");
    assert.equal(campaignDue({status: "paused", endsAt: at(now)}, now), "end");
  });

  it("warns a running campaign once, within a day of its end", () => {
    assert.equal(campaignDue({status: "active", endsAt: at(now + 23 * hour)}, now), "warn");
    assert.equal(campaignDue({status: "active", endsAt: at(now + 23 * hour), endingSoonNotifiedAt: at(now)}, now), null);
    assert.equal(campaignDue({status: "paused", endsAt: at(now + 23 * hour)}, now), null);
    assert.equal(campaignDue({status: "active", endsAt: at(now + 25 * hour)}, now), null);
  });

  it("leaves open-ended, ended and draft campaigns alone", () => {
    assert.equal(campaignDue({status: "active", endsAt: null}, now), null);
    assert.equal(campaignDue({status: "ended", endsAt: at(now - hour)}, now), null);
    assert.equal(campaignDue({status: "draft", endsAt: at(now - hour)}, now), null);
  });
});
