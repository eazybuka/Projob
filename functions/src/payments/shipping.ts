import type {Firestore, Query} from "firebase-admin/firestore";
import {cached} from "../shared/cache.js";

// =============================================================================
// MARKETPLACE SHIPPING — provider price lists by destination (spec 0008)
//
// A provider keeps one or more shipping_profiles: an origin plus rate rows
// keyed by destination. For each seller order the most specific matching rate
// wins (city → same city → state → same state → zone → rest of Nigeria); no
// match means the seller doesn't deliver there. Providers with no profile yet
// keep the old flat fee (`legacyFlatFee`) so nobody's prices change on day one.
//
// Everything here except the loaders is pure, so placeProductOrder and
// quoteShipping price an order identically and the tiers are unit-tested.
// =============================================================================

export type RateDestination =
  | {type: "city"; stateCode: string; cityId: string}
  | {type: "same_city"}
  | {type: "state"; stateCode: string}
  | {type: "same_state"}
  | {type: "zone"; zoneId: string}
  | {type: "rest_of_country"};

export type MatchedOn = RateDestination["type"];

export interface ShippingRate {
  id: string;
  destination: RateDestination;
  fee: number;
  additionalItemFee?: number;
  etaMinDays: number;
  etaMaxDays: number;
  freeAbove?: number;
}

export interface ShippingProfile {
  id: string;
  providerId: string;
  name: string;
  isDefault: boolean;
  origin: {stateCode: string; cityId: string | null};
  rates: ShippingRate[];
}

export interface ShippingZone {
  id: string;
  stateCodes: string[];
}

export interface GeoRegion {
  code: string;
  name: string;
  aliases: string[];
  cities: {id: string; name: string}[];
}

export interface MarketplaceShippingSettings {
  minShippingFee: number;
  maxShippingFee: number;
  legacyFlatFee: number;
}

export interface Destination {
  stateCode: string;
  cityId: string | null;
}

/** One product line of a seller order, as far as shipping cares. */
export interface ShippingLine {
  profileId: string | null;
  freeShipping: boolean;
  legacyFee: number;
  quantity: number;
}

/** What a seller order stores, so later price edits don't change it. */
export interface ShippingQuoteSnapshot {
  profileId: string;
  rateId: string;
  matchedOn: MatchedOn;
  fee: number;
  etaMinDays: number;
  etaMaxDays: number;
}

export type SellerShippingQuote =
  | {available: true; fee: number; etaMinDays: number | null; etaMaxDays: number | null; freeAbove: number | null; snapshot: ShippingQuoteSnapshot | null}
  | {available: false; reason: "unknown_destination" | "not_delivered"};

export const DEFAULT_SHIPPING_SETTINGS: MarketplaceShippingSettings = {
  minShippingFee: 0,
  maxShippingFee: 50000,
  legacyFlatFee: 2500,
};

const RATE_TYPES: MatchedOn[] = ["city", "same_city", "state", "same_state", "zone", "rest_of_country"];

/**
 * @param {string} s A state or city name as typed.
 * @return {string} It lowercased, without "state" and punctuation.
 */
function normalise(s: string): string {
  return s.toLowerCase().replace(/\bstate\b/g, "").replace(/[^a-z0-9]/g, "");
}

/**
 * Match a delivery address to a state code and city id. Accepts codes from
 * the new dropdowns or the free-text names older addresses carry.
 * @param {GeoRegion[]} regions Active states.
 * @param {object} address The buyer's address.
 * @return {Destination | null} Where it is, or null if the state is unknown.
 */
export function resolveDestination(
  regions: GeoRegion[],
  address: {stateCode?: string | null; state?: string | null; cityId?: string | null; city?: string | null},
): Destination | null {
  const code = String(address.stateCode || "").trim().toUpperCase();
  const name = normalise(String(address.state || ""));
  const region = regions.find((r) => r.code === code) ||
    (name ? regions.find((r) => [r.code, r.name, ...r.aliases].some((n) => normalise(n) === name)) : undefined);
  if (!region) return null;
  const cityId = String(address.cityId || "").trim();
  const cityName = normalise(String(address.city || ""));
  const city = region.cities.find((c) => c.id === cityId) ||
    (cityName ? region.cities.find((c) => normalise(c.name) === cityName) : undefined);
  return {stateCode: region.code, cityId: city?.id || null};
}

/**
 * Rules can't check every row of a list, so the server ignores rows a client
 * wrote badly instead of trusting them.
 * @param {ShippingRate} r A rate row from Firestore.
 * @return {boolean} Whether it can be priced.
 */
function isUsableRate(r: ShippingRate): boolean {
  return !!r && RATE_TYPES.includes(r.destination?.type) &&
    typeof r.fee === "number" && Number.isFinite(r.fee) && r.fee >= 0;
}

/**
 * The most specific rate in a profile for a destination.
 * @param {ShippingProfile} profile The seller's price list.
 * @param {Destination} dest Where the order goes.
 * @param {ShippingZone[]} zones Active zones.
 * @return {ShippingRate | null} The winning rate, or null if they don't deliver there.
 */
export function matchRate(profile: ShippingProfile, dest: Destination, zones: ShippingZone[]): ShippingRate | null {
  const origin = profile.origin;
  const destZones = new Set(zones.filter((z) => z.stateCodes.includes(dest.stateCode)).map((z) => z.id));
  const tiers: ((d: RateDestination) => boolean)[] = [
    (d) => d.type === "city" && !!dest.cityId && d.stateCode === dest.stateCode && d.cityId === dest.cityId,
    (d) => d.type === "same_city" && !!dest.cityId && dest.stateCode === origin.stateCode && dest.cityId === origin.cityId,
    (d) => d.type === "state" && d.stateCode === dest.stateCode,
    (d) => d.type === "same_state" && dest.stateCode === origin.stateCode,
    (d) => d.type === "zone" && destZones.has(d.zoneId),
    (d) => d.type === "rest_of_country",
  ];
  const rates = (profile.rates || []).filter(isUsableRate);
  for (const tier of tiers) {
    const rate = rates.find((r) => tier(r.destination));
    if (rate) return rate;
  }
  return null;
}

/**
 * @param {number} fee A computed fee.
 * @param {MarketplaceShippingSettings} settings Platform limits.
 * @return {number} It rounded and held inside the platform limits.
 */
function clampFee(fee: number, settings: MarketplaceShippingSettings): number {
  return Math.round(Math.min(settings.maxShippingFee, Math.max(settings.minShippingFee, fee)));
}

/**
 * Price one seller order (spec 0008 §4.3): the highest matched base fee, plus
 * `additionalItemFee` per extra unit, free once the seller subtotal reaches
 * `freeAbove`. Free-shipping products still need a matching rate (the seller
 * must deliver there) but add nothing to the fee.
 * @param {object} input The seller's lines and profiles, and where it goes.
 * @return {SellerShippingQuote} The fee, or why they can't deliver.
 */
export function quoteSellerShipping(input: {
  lines: ShippingLine[];
  profiles: ShippingProfile[];
  destination: Destination | null;
  zones: ShippingZone[];
  settings: MarketplaceShippingSettings;
  subtotal: number;
}): SellerShippingQuote {
  const {lines, profiles, destination, zones, settings, subtotal} = input;

  if (profiles.length === 0) {
    const fee = Math.max(settings.legacyFlatFee, ...lines.map((l) => l.legacyFee || settings.legacyFlatFee));
    return {available: true, fee: clampFee(fee, settings), etaMinDays: null, etaMaxDays: null, freeAbove: null, snapshot: null};
  }
  if (!destination) return {available: false, reason: "unknown_destination"};

  const fallback = profiles.find((p) => p.isDefault) || profiles[0];
  const matches: {line: ShippingLine; profile: ShippingProfile; rate: ShippingRate}[] = [];
  for (const line of lines) {
    const profile = profiles.find((p) => p.id === line.profileId) || fallback;
    const rate = matchRate(profile, destination, zones);
    if (!rate) return {available: false, reason: "not_delivered"};
    matches.push({line, profile, rate});
  }

  const etaMinDays = Math.max(...matches.map((m) => m.rate.etaMinDays || 0));
  const etaMaxDays = Math.max(...matches.map((m) => m.rate.etaMaxDays || 0));
  const paid = matches.filter((m) => !m.line.freeShipping);
  const chosen = paid.reduce<typeof matches[number] | null>((best, m) => !best || m.rate.fee > best.rate.fee ? m : best, null);

  let fee = 0;
  if (chosen) {
    const units = paid.reduce((sum, m) => sum + m.line.quantity, 0);
    const freeAbove = chosen.rate.freeAbove;
    fee = freeAbove && subtotal >= freeAbove ?
      0 :
      clampFee(chosen.rate.fee + (chosen.rate.additionalItemFee || 0) * (units - 1), settings);
  }
  const winner = chosen || matches[0];
  return {
    available: true,
    fee,
    etaMinDays,
    etaMaxDays,
    freeAbove: chosen?.rate.freeAbove || null,
    snapshot: {
      profileId: winner.profile.id,
      rateId: winner.rate.id,
      matchedOn: winner.rate.destination.type,
      fee,
      etaMinDays,
      etaMaxDays,
    },
  };
}

/**
 * @param {FirebaseFirestore.DocumentData} product A products document.
 * @param {number} quantity Units ordered.
 * @return {ShippingLine} What shipping needs from it.
 */
export function shippingLineOf(product: FirebaseFirestore.DocumentData, quantity: number): ShippingLine {
  return {
    profileId: product.shipping?.profileId || null,
    freeShipping: product.shipping?.freeShipping === true,
    legacyFee: Number(product.shipping?.shippingFee) || 0,
    quantity,
  };
}

/**
 * @param {Firestore} db Firestore.
 * @param {string} providerId The seller.
 * @return {Query} Their shipping profiles (read inside or outside a transaction).
 */
export function profilesQuery(db: Firestore, providerId: string): Query {
  return db.collection("shipping_profiles").where("providerId", "==", providerId);
}

/**
 * @param {FirebaseFirestore.QueryDocumentSnapshot} doc A shipping_profiles document.
 * @return {ShippingProfile} It, typed.
 */
export function profileFromDoc(doc: FirebaseFirestore.QueryDocumentSnapshot): ShippingProfile {
  const d = doc.data();
  return {
    id: doc.id,
    providerId: d.providerId,
    name: d.name || "",
    isDefault: d.isDefault === true,
    origin: {stateCode: d.origin?.stateCode || "", cityId: d.origin?.cityId || null},
    rates: Array.isArray(d.rates) ? d.rates : [],
  };
}

/**
 * Load the admin-managed reference data: limits, states and zones.
 * @param {Firestore} db Firestore.
 * @return {Promise<object>} Settings, regions and zones.
 */
export async function loadShippingReference(db: Firestore): Promise<{
  settings: MarketplaceShippingSettings; regions: GeoRegion[]; zones: ShippingZone[];
}> {
  // Every quote and checkout needs the whole set; it changes only when an admin edits it.
  return cached("shipping-reference", 5 * 60_000, () => readShippingReference(db));
}

/**
 * Read the shipping reference data from Firestore (uncached).
 * @param {Firestore} db Firestore.
 * @return {Promise<object>} Settings, regions and zones.
 */
async function readShippingReference(db: Firestore): Promise<{
  settings: MarketplaceShippingSettings; regions: GeoRegion[]; zones: ShippingZone[];
}> {
  const [settingsSnap, regionsSnap, zonesSnap] = await Promise.all([
    db.collection("platform_settings").doc("marketplace").get(),
    db.collection("geo_regions").where("isActive", "==", true).get(),
    db.collection("shipping_zones").where("isActive", "==", true).get(),
  ]);
  const s = settingsSnap.data() || {};
  const num = (v: unknown, fallback: number) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
  return {
    settings: {
      minShippingFee: num(s.minShippingFee, DEFAULT_SHIPPING_SETTINGS.minShippingFee),
      maxShippingFee: num(s.maxShippingFee, DEFAULT_SHIPPING_SETTINGS.maxShippingFee),
      legacyFlatFee: num(s.legacyFlatFee, DEFAULT_SHIPPING_SETTINGS.legacyFlatFee),
    },
    regions: regionsSnap.docs.map((d) => ({
      code: d.id,
      name: d.data().name || d.id,
      aliases: Array.isArray(d.data().aliases) ? d.data().aliases : [],
      cities: Array.isArray(d.data().cities) ? d.data().cities : [],
    })),
    zones: zonesSnap.docs.map((d) => ({id: d.id, stateCodes: Array.isArray(d.data().stateCodes) ? d.data().stateCodes : []})),
  };
}
