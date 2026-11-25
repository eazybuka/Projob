// Team buying: the pure parts (settings, a seller's offer, when an offer is live).
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {DEFAULT_TEAM_BUY_SETTINGS, checkTeamTerms, liveTeamOffer, maxTeamPrice, parseTeamBuySettings} from "../src/payments/team-buys.js";

const s = DEFAULT_TEAM_BUY_SETTINGS;
const product = {price: 10000, hasVariants: false};

describe("team settings", () => {
  it("default to teams of up to 3, 10% off, 24 hours", () => {
    assert.deepEqual(parseTeamBuySettings({}), DEFAULT_TEAM_BUY_SETTINGS);
  });
  it("fall back per field when out of range", () => {
    const p = parseTeamBuySettings({maxTeamSize: 1, windowHours: 48, enabled: false});
    assert.equal(p.maxTeamSize, 3);
    assert.equal(p.windowHours, 48);
    assert.equal(p.enabled, false);
  });
});

describe("a seller's team offer", () => {
  it("must be a real discount, for 2 up to the admin's team size", () => {
    assert.equal(maxTeamPrice(10000, 10), 9000);
    assert.deepEqual(checkTeamTerms({teamPrice: 8000, teamSize: 2}, product, s), {price: 8000, size: 2});
    assert.throws(() => checkTeamTerms({teamPrice: 9500, teamSize: 2}, product, s), /at least 10% off: ₦9,000/);
    assert.throws(() => checkTeamTerms({teamPrice: 8000, teamSize: 4}, product, s), /2 to 3 people/);
    assert.throws(() => checkTeamTerms({teamPrice: 8000.5, teamSize: 2}, product, s), /whole naira/);
    assert.throws(() => checkTeamTerms({teamPrice: 8000, teamSize: 2}, {...product, hasVariants: true}, s), /without options/);
  });

  it("stops being offered if the regular price drops so it's no longer a discount, or teams are paused", () => {
    const withTeam = {...product, teamBuy: {price: 8000, size: 2}};
    assert.deepEqual(liveTeamOffer(withTeam, s), {price: 8000, size: 2});
    assert.equal(liveTeamOffer({...withTeam, price: 8500}, s), null);
    assert.equal(liveTeamOffer(withTeam, {...s, enabled: false}), null);
    assert.equal(liveTeamOffer(product, s), null);
  });
});
