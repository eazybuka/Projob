// Shipping fee matching (spec 0008). Pure functions, no emulator:
// run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SHIPPING_SETTINGS, GeoRegion, ShippingLine, ShippingProfile, ShippingRate, ShippingZone,
  matchRate, quoteSellerShipping, resolveDestination,
} from "../src/payments/shipping.js";

const zones: ShippingZone[] = [
  {id: "north_central", stateCodes: ["FC", "NI", "PL"]},
  {id: "south_west", stateCodes: ["LA", "OG", "OY"]},
];

const regions: GeoRegion[] = [
  {code: "FC", name: "Federal Capital Territory", aliases: ["FCT", "Abuja"], cities: [{id: "abuja_municipal", name: "Abuja Municipal (AMAC)"}, {id: "bwari", name: "Bwari"}]},
  {code: "LA", name: "Lagos", aliases: [], cities: [{id: "ikeja", name: "Ikeja"}, {id: "eti_osa", name: "Eti-Osa"}]},
  {code: "NI", name: "Niger", aliases: [], cities: [{id: "minna", name: "Minna"}]},
  {code: "KN", name: "Kano", aliases: [], cities: [{id: "kano", name: "Kano"}]},
  {code: "OG", name: "Ogun", aliases: [], cities: [{id: "abeokuta", name: "Abeokuta"}]},
];

const rate = (id: string, destination: ShippingRate["destination"], fee: number, extra: Partial<ShippingRate> = {}): ShippingRate =>
  ({id, destination, fee, etaMinDays: 1, etaMaxDays: 3, ...extra});

// The Abuja seller from the spec's example, plus a city rate.
const abuja: ShippingProfile = {
  id: "default", providerId: "seller", name: "Default", isDefault: true,
  origin: {stateCode: "FC", cityId: "abuja_municipal"},
  rates: [
    rate("rest", {type: "rest_of_country"}, 6000, {etaMinDays: 3, etaMaxDays: 6}),
    rate("nc", {type: "zone", zoneId: "north_central"}, 3000),
    rate("lagos", {type: "state", stateCode: "LA"}, 4500, {etaMinDays: 2, etaMaxDays: 4}),
    rate("same_state", {type: "same_state"}, 2000),
    rate("same_city", {type: "same_city"}, 1500),
    rate("ikeja", {type: "city", stateCode: "LA", cityId: "ikeja"}, 4000),
  ],
};

const line = (extra: Partial<ShippingLine> = {}): ShippingLine => ({profileId: null, freeShipping: false, legacyFee: 0, quantity: 1, ...extra});

describe("resolveDestination", () => {
  it("matches codes, names, aliases and free-text cities", () => {
    assert.deepEqual(resolveDestination(regions, {stateCode: "la", cityId: "ikeja"}), {stateCode: "LA", cityId: "ikeja"});
    assert.deepEqual(resolveDestination(regions, {state: "Lagos State", city: "eti osa"}), {stateCode: "LA", cityId: "eti_osa"});
    assert.deepEqual(resolveDestination(regions, {state: "Abuja", city: "Gwarinpa"}), {stateCode: "FC", cityId: null});
    assert.deepEqual(resolveDestination(regions, {state: "fct"}), {stateCode: "FC", cityId: null});
    assert.equal(resolveDestination(regions, {state: "Atlantis"}), null);
    assert.equal(resolveDestination(regions, {}), null);
  });
});

describe("matchRate: the most specific rate wins", () => {
  const m = (stateCode: string, cityId: string | null) => matchRate(abuja, {stateCode, cityId}, zones)?.id;

  it("1. exact city", () => assert.equal(m("LA", "ikeja"), "ikeja"));
  it("2. same city as origin", () => assert.equal(m("FC", "abuja_municipal"), "same_city"));
  it("3. destination state", () => assert.equal(m("LA", "eti_osa"), "lagos"));
  it("4. same state as origin", () => assert.equal(m("FC", "bwari"), "same_state"));
  it("5. destination zone", () => assert.equal(m("NI", "minna"), "nc"));
  it("6. rest of Nigeria", () => assert.equal(m("KN", "kano"), "rest"));

  it("7. nothing matches: the seller doesn't deliver there", () => {
    const lagosOnly = {...abuja, rates: [rate("lagos", {type: "state", stateCode: "LA"}, 4500)]};
    assert.equal(matchRate(lagosOnly, {stateCode: "KN", cityId: null}, zones), null);
  });

  it("an unknown city never matches city or same_city rates", () => {
    assert.equal(m("FC", null), "same_state");
    assert.equal(m("LA", null), "lagos");
  });

  it("ignores rows a client wrote badly", () => {
    const bad = {...abuja, rates: [
      {id: "neg", destination: {type: "state", stateCode: "LA"}, fee: -100, etaMinDays: 1, etaMaxDays: 2},
      {id: "str", destination: {type: "state", stateCode: "LA"}, fee: "0" as unknown as number, etaMinDays: 1, etaMaxDays: 2},
      {id: "odd", destination: {type: "moon"} as unknown as ShippingRate["destination"], fee: 0, etaMinDays: 1, etaMaxDays: 2},
      rate("rest", {type: "rest_of_country"}, 6000),
    ] as ShippingRate[]};
    assert.equal(matchRate(bad, {stateCode: "LA", cityId: null}, zones)?.id, "rest");
  });
});

describe("quoteSellerShipping", () => {
  const base = {profiles: [abuja], zones, settings: DEFAULT_SHIPPING_SETTINGS, subtotal: 10000};
  const lagos = {stateCode: "LA", cityId: "eti_osa"};

  it("charges the matched rate and snapshots it", () => {
    const q = quoteSellerShipping({...base, lines: [line()], destination: lagos});
    assert.deepEqual(q, {
      available: true, fee: 4500, etaMinDays: 2, etaMaxDays: 4, freeAbove: null,
      snapshot: {profileId: "default", rateId: "lagos", matchedOn: "state", fee: 4500, etaMinDays: 2, etaMaxDays: 4},
    });
  });

  it("providers without a profile keep the legacy flat fee", () => {
    const q = quoteSellerShipping({...base, profiles: [], lines: [line({legacyFee: 1000}), line({legacyFee: 4000})], destination: null});
    assert.equal(q.available && q.fee, 4000);
    const floor = quoteSellerShipping({...base, profiles: [], lines: [line({legacyFee: 1000})], destination: lagos});
    assert.equal(floor.available && floor.fee, 2500);
    assert.equal(floor.available && floor.snapshot, null);
  });

  it("refuses an unknown state or a destination the seller doesn't serve", () => {
    assert.deepEqual(quoteSellerShipping({...base, lines: [line()], destination: null}), {available: false, reason: "unknown_destination"});
    const lagosOnly = {...abuja, rates: [rate("lagos", {type: "state", stateCode: "LA"}, 4500)]};
    assert.deepEqual(quoteSellerShipping({...base, profiles: [lagosOnly], lines: [line()], destination: {stateCode: "KN", cityId: null}}),
      {available: false, reason: "not_delivered"});
  });

  it("uses each product's own profile, falling back to the default, and charges the dearest", () => {
    const bulky: ShippingProfile = {...abuja, id: "bulky", isDefault: false, rates: [rate("bulky_rest", {type: "rest_of_country"}, 9000)]};
    const q = quoteSellerShipping({...base, profiles: [abuja, bulky], lines: [line(), line({profileId: "bulky"})], destination: lagos});
    assert.equal(q.available && q.fee, 9000);
    assert.equal(q.available && q.snapshot?.profileId, "bulky");
    const missing = quoteSellerShipping({...base, profiles: [abuja, bulky], lines: [line({profileId: "deleted"})], destination: lagos});
    assert.equal(missing.available && missing.fee, 4500);
  });

  it("adds additionalItemFee for each extra unit", () => {
    const perItem = {...abuja, rates: [rate("lagos", {type: "state", stateCode: "LA"}, 4500, {additionalItemFee: 500})]};
    const q = quoteSellerShipping({...base, profiles: [perItem], lines: [line({quantity: 2}), line({quantity: 1})], destination: lagos});
    assert.equal(q.available && q.fee, 5500);
  });

  it("is free once the seller subtotal reaches freeAbove", () => {
    const promo = {...abuja, rates: [rate("lagos", {type: "state", stateCode: "LA"}, 4500, {freeAbove: 20000})]};
    const under = quoteSellerShipping({...base, profiles: [promo], lines: [line()], destination: lagos, subtotal: 19999});
    const over = quoteSellerShipping({...base, profiles: [promo], lines: [line()], destination: lagos, subtotal: 20000});
    assert.equal(under.available && under.fee, 4500);
    assert.equal(over.available && over.fee, 0);
    assert.equal(over.available && over.freeAbove, 20000);
  });

  it("free-shipping products add nothing but still need a rate", () => {
    const allFree = quoteSellerShipping({...base, lines: [line({freeShipping: true})], destination: lagos});
    assert.equal(allFree.available && allFree.fee, 0);
    assert.equal(allFree.available && allFree.etaMaxDays, 4);
    const mixed = quoteSellerShipping({...base, lines: [line({freeShipping: true, quantity: 3}), line()], destination: lagos});
    assert.equal(mixed.available && mixed.fee, 4500);
    const lagosOnly = {...abuja, rates: [rate("lagos", {type: "state", stateCode: "LA"}, 4500)]};
    assert.equal(quoteSellerShipping({...base, profiles: [lagosOnly], lines: [line({freeShipping: true})], destination: {stateCode: "KN", cityId: null}}).available, false);
  });

  it("clamps fees to the platform limits, but free stays free", () => {
    const settings = {minShippingFee: 500, maxShippingFee: 5000, legacyFlatFee: 2500};
    const pricey = {...abuja, rates: [rate("lagos", {type: "state", stateCode: "LA"}, 80000), rate("cheap", {type: "rest_of_country"}, 100)]};
    const high = quoteSellerShipping({...base, settings, profiles: [pricey], lines: [line()], destination: lagos});
    const low = quoteSellerShipping({...base, settings, profiles: [pricey], lines: [line()], destination: {stateCode: "KN", cityId: null}});
    const free = quoteSellerShipping({...base, settings, profiles: [pricey], lines: [line({freeShipping: true})], destination: lagos});
    assert.equal(high.available && high.fee, 5000);
    assert.equal(low.available && low.fee, 500);
    assert.equal(free.available && free.fee, 0);
  });
});
