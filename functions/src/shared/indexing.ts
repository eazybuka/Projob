// Fields we keep on documents only so Firestore can find them with a query
// instead of reading a whole collection (scaling phase 2):
//   field-experts.expertiseKeys  → match experts by field (array-contains-any)
//   users.locationGeohash        → find providers near a point (geohash ranges)
//   products.searchTerms         → product search (array-contains)
//   products.stateKey, priceBand, ratingStars → search filters (equality / in)
// All pure; the triggers in src/index-maintenance.ts keep them up to date.
import {distanceBetween, geohashForLocation, geohashQueryBounds} from "geofire-common";

/**
 * Keys an expert can be matched on: each field's id and its lowercased name,
 * mirroring checkExpertiseMatch (request type == id, or == name ignoring case).
 * @param {unknown} expertise field-experts.expertise.
 * @return {string[]} Sorted, de-duplicated keys.
 */
export function expertiseKeys(expertise: unknown): string[] {
  if (!Array.isArray(expertise)) return [];
  const keys = new Set<string>();
  for (const e of expertise) {
    if (e?.id) keys.add(String(e.id));
    const name = String(e?.name || "").trim().toLowerCase();
    if (name) keys.add(name);
  }
  return [...keys].sort();
}

/**
 * What to query an expert by for a requested field.
 * @param {string} requested The consultation's expertiseType.
 * @return {string[]} The values for array-contains-any (≤ 2).
 */
export function expertiseQueryKeys(requested: string): string[] {
  const raw = String(requested || "").trim();
  return [...new Set([raw, raw.toLowerCase()].filter(Boolean))];
}

// Geohash precision for provider locations: 9 chars ≈ 5 m cells, plenty for a 15 km search.
const GEOHASH_LENGTH = 9;

/**
 * @param {unknown} location A {latitude, longitude} (or a GeoPoint).
 * @return {string | null} Its geohash, or null if it isn't a usable location.
 */
export function geohashOf(location: unknown): string | null {
  const l = location as {latitude?: unknown; longitude?: unknown} | null;
  const lat = Number(l?.latitude);
  const lng = Number(l?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
    return null;
  }
  return geohashForLocation([lat, lng], GEOHASH_LENGTH);
}

/**
 * The geohash ranges that together cover a circle (some extra area too, so
 * results still need the exact distance check).
 * @param {number} lat Centre latitude.
 * @param {number} lng Centre longitude.
 * @param {number} radiusKm Radius.
 * @return {Array<[string, string]>} [start, end] ranges for startAt/endAt.
 */
export function geohashRanges(lat: number, lng: number, radiusKm: number): Array<[string, string]> {
  return geohashQueryBounds([lat, lng], radiusKm * 1000) as Array<[string, string]>;
}

/**
 * @param {number} lat1 Point 1 latitude.
 * @param {number} lng1 Point 1 longitude.
 * @param {number} lat2 Point 2 latitude.
 * @param {number} lng2 Point 2 longitude.
 * @return {number} Distance in km.
 */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return distanceBetween([lat1, lng1], [lat2, lng2]);
}

const MIN_TERM = 2;
const MAX_TERM = 15;
const MAX_TERMS = 200;

/**
 * Lowercase words of some text, accents removed, split on anything that isn't a letter or digit.
 * @param {string} text The text.
 * @return {string[]} Its words.
 */
export function searchWords(text: string): string[] {
  return String(text || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= MIN_TERM);
}

/**
 * Every prefix (2–15 chars) of every word in a product's title, category,
 * brand, tags and seller name, so "sam" finds "Samsung Galaxy".
 * @param {FirebaseFirestore.DocumentData} p The product.
 * @return {string[]} Sorted, de-duplicated terms (at most 200).
 */
export function productSearchTerms(p: FirebaseFirestore.DocumentData): string[] {
  const parts = [
    p.title, p.name, p.category, p.categoryName, p.subcategory, p.subcategoryName, p.brand,
    p.providerName, p.storeName, p.sellerName,
    ...(Array.isArray(p.tags) ? p.tags : []),
  ].filter((x) => typeof x === "string");
  const terms = new Set<string>();
  for (const word of searchWords(parts.join(" "))) {
    for (let n = MIN_TERM; n <= Math.min(word.length, MAX_TERM); n++) terms.add(word.slice(0, n));
  }
  return [...terms].sort().slice(0, MAX_TERMS);
}

/**
 * What to query for a typed search: the longest word (most selective), cut to
 * the longest prefix we index. The other words filter the results.
 * @param {string} typed What the user typed.
 * @return {object} {term, words}: the query term (null if nothing searchable) and all words.
 */
export function searchQueryTerm(typed: string): {term: string | null; words: string[]} {
  const words = searchWords(typed);
  if (!words.length) return {term: null, words};
  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  return {term: longest.slice(0, MAX_TERM), words};
}

/**
 * @param {string[]} a One list.
 * @param {string[]} b The other.
 * @return {boolean} Whether they hold the same strings in the same order.
 */
export function sameList(a: unknown, b: string[]): boolean {
  return Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);
}

// Price bands (₦) for the search price filter. A typed range is turned into
// the bands it overlaps (`priceBand in [...]`) and the exact range is checked
// after. At most 7 bands, so with status (2) and rating (2) a query stays
// within Firestore's 30 disjunctions. Mirrored in apps/user/src/lib/search/product-search.ts.
export const PRICE_BAND_LIMITS = [10_000, 25_000, 50_000, 100_000, 250_000, 1_000_000];

/**
 * @param {unknown} price A price in naira.
 * @return {number} Its band, 0 (under ₦10k) to 6 (₦1m and over).
 */
export function priceBandOf(price: unknown): number {
  const n = Number(price) || 0;
  const i = PRICE_BAND_LIMITS.findIndex((limit) => n < limit);
  return i === -1 ? PRICE_BAND_LIMITS.length : i;
}

/**
 * A state name as the search filter matches it: lowercase, accents and punctuation removed.
 * @param {unknown} state E.g. "Abuja (FCT)".
 * @return {string} E.g. "abuja fct" ("" if none).
 */
export function stateKeyOf(state: unknown): string {
  return searchWords(typeof state === "string" ? state : "").join(" ");
}

/**
 * The search filter fields of a product.
 * @param {FirebaseFirestore.DocumentData} p The product.
 * @return {object} {stateKey, priceBand, ratingStars}; ratingStars is the
 * whole stars of its rating (0 without reviews), so "4★ and up" is `in [4, 5]`.
 */
export function productFacets(p: FirebaseFirestore.DocumentData): {stateKey: string; priceBand: number; ratingStars: number} {
  const rating = Number(p.reviewCount) > 0 ? Number(p.rating) || 0 : 0;
  return {
    stateKey: stateKeyOf(p.location?.state),
    priceBand: priceBandOf(p.price),
    ratingStars: Math.max(0, Math.min(5, Math.floor(rating))),
  };
}
