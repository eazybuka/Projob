// Query-only fields (expertiseKeys, locationGeohash, searchTerms), the expert
// directory stats and the promo click tally. Pure: run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {
  distanceKm, expertiseKeys, expertiseQueryKeys, geohashOf, geohashRanges, priceBandOf, productFacets, productSearchTerms,
  searchQueryTerm, stateKeyOf,
} from "../src/shared/indexing.js";
import {expertDirectoryStats, expertIndexUpdate, productIndexUpdate, userIndexUpdate} from "../src/index-maintenance.js";
import {tallyClicks} from "../src/promoters/campaigns.js";

const plumbing = {id: "plumb-1", name: "Plumbing"};
const tiling = {id: "tile-2", name: "Floor Tiling"};

describe("expertiseKeys", () => {
  it("holds each field's id and lowercased name, sorted and unique", () => {
    assert.deepEqual(expertiseKeys([plumbing, tiling, plumbing]), ["floor tiling", "plumb-1", "plumbing", "tile-2"]);
    assert.deepEqual(expertiseKeys(undefined), []);
    assert.deepEqual(expertiseKeys([{name: "  "}, null]), []);
  });

  it("matches a request by id or by name in any case, like checkExpertiseMatch", () => {
    const keys = expertiseKeys([plumbing]);
    for (const requested of ["plumb-1", "Plumbing", "PLUMBING"]) {
      assert.ok(expertiseQueryKeys(requested).some((k) => keys.includes(k)), requested);
    }
    assert.ok(!expertiseQueryKeys("Tiling").some((k) => keys.includes(k)));
    assert.deepEqual(expertiseQueryKeys(""), []);
  });

  it("updates an expert only when the keys are wrong", () => {
    assert.deepEqual(expertIndexUpdate({expertise: [plumbing]}), {expertiseKeys: ["plumb-1", "plumbing"]});
    assert.equal(expertIndexUpdate({expertise: [plumbing], expertiseKeys: ["plumb-1", "plumbing"]}), null);
  });
});

describe("provider geohash", () => {
  const lagos = {latitude: 6.5244, longitude: 3.3792};

  it("hashes real locations and refuses junk", () => {
    assert.match(geohashOf(lagos) || "", /^[0-9b-hjkmnp-z]{9}$/);
    assert.equal(geohashOf({latitude: 0, longitude: 0}), null);
    assert.equal(geohashOf({latitude: "x", longitude: 3}), null);
    assert.equal(geohashOf(null), null);
  });

  it("finds a provider 10 km away inside the 15 km ranges, and not one 40 km away", () => {
    const near = {latitude: 6.6144, longitude: 3.3792}; // ~10 km north
    const far = {latitude: 6.8844, longitude: 3.3792}; // ~40 km north
    const ranges = geohashRanges(lagos.latitude, lagos.longitude, 15);
    const inRanges = (h: string) => ranges.some(([a, b]) => h >= a && h <= b);
    assert.ok(inRanges(geohashOf(near) || ""));
    assert.ok(Math.abs(distanceKm(lagos.latitude, lagos.longitude, near.latitude, near.longitude) - 10) < 0.5);
    // Ranges may over-cover; the exact distance check is what excludes far providers.
    assert.ok(distanceKm(lagos.latitude, lagos.longitude, far.latitude, far.longitude) > 15);
  });

  it("is kept only on providers", () => {
    assert.deepEqual(userIndexUpdate({role: "provider", location: lagos}), {locationGeohash: geohashOf(lagos)});
    assert.equal(userIndexUpdate({role: "provider", location: lagos, locationGeohash: geohashOf(lagos)}), null);
    assert.equal(userIndexUpdate({role: "user", location: lagos}), null);
    assert.deepEqual(userIndexUpdate({role: "user", locationGeohash: "s0abc"}), {locationGeohash: null});
  });
});

describe("product search terms", () => {
  const product = {
    title: "Samsung Galaxy A15 – Négociable", brand: "Samsung", categoryName: "Phones",
    tags: ["android", "5G"], providerName: "Ada's Gadgets", description: "not indexed",
  };

  it("indexes word prefixes of title, brand, category, tags and seller", () => {
    const terms = productSearchTerms(product);
    for (const t of ["sa", "sam", "samsung", "ga", "galaxy", "a1", "a15", "negociable", "phones", "android", "5g", "ada", "gadgets"]) {
      assert.ok(terms.includes(t), t);
    }
    assert.ok(!terms.includes("not"));
    assert.ok(!terms.includes("s"));
    assert.deepEqual(terms, [...terms].sort());
  });

  it("picks the longest typed word to query, keeping all words for filtering", () => {
    assert.deepEqual(searchQueryTerm("galaxy a15"), {term: "galaxy", words: ["galaxy", "a15"]});
    assert.deepEqual(searchQueryTerm("!"), {term: null, words: []});
    assert.equal(searchQueryTerm("supercalifragilistic").term, "supercalifragil");
  });

  it("updates a product only when the terms are wrong", () => {
    const terms = productSearchTerms(product);
    const facets = productFacets(product);
    assert.equal(productIndexUpdate({...product, searchTerms: terms, ...facets}), null);
    assert.deepEqual(productIndexUpdate({...product, ...facets}), {searchTerms: terms});
    assert.deepEqual(productIndexUpdate({...product, searchTerms: terms, ...facets, ratingStars: 5}), {ratingStars: 0});
  });
});

describe("product search filters", () => {
  it("puts prices in bands, edges going up", () => {
    assert.equal(priceBandOf(0), 0);
    assert.equal(priceBandOf(9_999), 0);
    assert.equal(priceBandOf(10_000), 1);
    assert.equal(priceBandOf(99_999), 3);
    assert.equal(priceBandOf(100_000), 4);
    assert.equal(priceBandOf(5_000_000), 6);
    assert.equal(priceBandOf("oops"), 0);
  });

  it("matches states however they were typed", () => {
    assert.equal(stateKeyOf("Abuja (FCT)"), "abuja fct");
    assert.equal(stateKeyOf(" LAGOS "), "lagos");
    assert.equal(stateKeyOf(undefined), "");
  });

  it("counts whole stars only for reviewed products", () => {
    assert.deepEqual(productFacets({price: 30_000, rating: 4.7, reviewCount: 3, location: {state: "Lagos"}}),
      {stateKey: "lagos", priceBand: 2, ratingStars: 4});
    assert.equal(productFacets({rating: 5, reviewCount: 0}).ratingStars, 0);
  });
});

describe("expertDirectoryStats", () => {
  it("counts experts per catalog field by id or name, with rating totals", () => {
    const stats = expertDirectoryStats(
      [{id: "plumb-1", serviceName: "Plumbing"}, {id: "elec", serviceName: "Electrical"}],
      [
        {expertise: [plumbing], ratingSum: 9, ratingCount: 2},
        {expertise: [{id: "legacy", name: "plumbing"}], ratingSum: 5, ratingCount: 1},
        {expertise: [tiling], ratingSum: 4, ratingCount: 1},
      ],
    );
    assert.equal(stats.total, 3);
    assert.deepEqual(stats.byField["plumb-1"], {count: 2, ratingSum: 14, ratingCount: 3});
    assert.deepEqual(stats.byField.elec, {count: 0, ratingSum: 0, ratingCount: 0});
  });
});

describe("tallyClicks", () => {
  it("counts per campaign, membership and promoter, skipping incomplete clicks", () => {
    const t = tallyClicks([
      {campaignId: "c1", promoterId: "p1"}, {campaignId: "c1", promoterId: "p1"},
      {campaignId: "c1", promoterId: "p2"}, {campaignId: "c2", promoterId: "p1"}, {campaignId: "c3"},
    ]);
    assert.deepEqual([...t.campaigns], [["c1", 3], ["c2", 1]]);
    assert.deepEqual([...t.members], [["c1/p1", 2], ["c1/p2", 1], ["c2/p1", 1]]);
    assert.deepEqual([...t.promoters], [["p1", 3], ["p2", 1]]);
  });
});
