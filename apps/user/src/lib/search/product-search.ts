// Product search on the server's indexes (kept by the onProductIndexed Cloud
// Function): products.searchTerms for words, and stateKey / priceBand /
// ratingStars / providerVerified for filters. Firestore returns only products
// that can match instead of the app downloading the catalogue; the app then
// checks every filter exactly and ranks by relevance, tolerating typos.
// The word, state and price-band rules mirror functions/src/shared/indexing.ts;
// keep the two in step. All search code lives in this folder, so moving to a
// search service later is a swap (spec 0009 decisions).
import { collection, getDocs, limit, query, where, type QueryConstraint } from "firebase/firestore";
import type { Product } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { scoreDoc, tokenize, type SearchDoc } from "./search-engine";

const MIN_TERM = 2;
const MAX_TERM = 15;
/** Shortest word start tried when a typed word finds nothing (a typo past the third letter). */
const TYPO_PREFIX = 3;
export const SELLABLE = ["active", "out_of_stock"];

/** Lowercase words, accents removed, split on anything that isn't a letter or digit. */
export function searchWords(text: string): string[] {
    return String(text || "")
        .normalize("NFD").replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= MIN_TERM);
}

/** The word to query by: the longest typed word (most selective), cut to the indexed length. */
export function productQueryTerm(typed: string): string | null {
    const words = searchWords(typed);
    if (!words.length) return null;
    return [...words].sort((a, b) => b.length - a.length)[0].slice(0, MAX_TERM);
}

// ── Filters ─────────────────────────────────────────────────────────────────

export const PRICE_BAND_LIMITS = [10_000, 25_000, 50_000, 100_000, 250_000, 1_000_000];

export function priceBandOf(price: number): number {
    const i = PRICE_BAND_LIMITS.findIndex((l) => (Number(price) || 0) < l);
    return i === -1 ? PRICE_BAND_LIMITS.length : i;
}

/** The bands a price range overlaps, or null when the range doesn't narrow anything. */
export function priceBandsFor(min?: number, max?: number): number[] | null {
    const lo = min != null && min > 0 ? priceBandOf(min) : 0;
    const hi = max != null && max >= 0 ? priceBandOf(max) : PRICE_BAND_LIMITS.length;
    if (lo === 0 && hi === PRICE_BAND_LIMITS.length) return null;
    const bands: number[] = [];
    for (let b = lo; b <= hi; b++) bands.push(b);
    return bands;
}

export const stateKeyOf = (state?: string): string => searchWords(state ?? "").join(" ");

export interface ProductFilters {
    categoryId?: string;
    verifiedOnly?: boolean;
    state?: string;
    minPrice?: number;
    maxPrice?: number;
    /** Whole stars, e.g. 4 for "4★ and up". */
    minRating?: number;
    condition?: string;
    freeShipping?: boolean;
    inStock?: boolean;
}

const has = (v?: string) => Boolean(v && v !== "all");

/** Whether a product passes every filter (exact; the server query only narrows). */
export function matchesFilters(p: Product, f: ProductFilters): boolean {
    if (has(f.categoryId) && p.categoryId !== f.categoryId) return false;
    if (f.verifiedOnly && p.providerVerified !== true) return false;
    if (has(f.state) && stateKeyOf(p.location?.state) !== stateKeyOf(f.state)) return false;
    if (f.minPrice != null && p.price < f.minPrice) return false;
    if (f.maxPrice != null && p.price > f.maxPrice) return false;
    if (f.minRating && !((p.reviewCount || 0) > 0 && (p.rating || 0) >= f.minRating)) return false;
    if (has(f.condition) && p.condition !== f.condition) return false;
    if (f.freeShipping && !p.shipping?.freeShipping) return false;
    if (f.inStock && !(p.stock > 0)) return false;
    return true;
}

/** The server-side part of the filters (fields the index trigger maintains). */
function facetConstraints(f: ProductFilters): QueryConstraint[] {
    const c: QueryConstraint[] = [];
    if (f.verifiedOnly) c.push(where("providerVerified", "==", true));
    if (has(f.state)) c.push(where("stateKey", "==", stateKeyOf(f.state)));
    const bands = priceBandsFor(f.minPrice, f.maxPrice);
    if (bands) c.push(bands.length === 1 ? where("priceBand", "==", bands[0]) : where("priceBand", "in", bands));
    if (f.minRating) {
        const stars = Array.from({ length: 6 - Math.max(1, Math.min(5, f.minRating)) }, (_, i) => 5 - i);
        c.push(stars.length === 1 ? where("ratingStars", "==", stars[0]) : where("ratingStars", "in", stars));
    }
    return c;
}

// ── Ranking ─────────────────────────────────────────────────────────────────

const toSearchDoc = (p: Product): SearchDoc => ({
    id: p.id,
    kind: "product",
    title: p.title,
    href: "",
    keywords: [p.brand, p.categoryName, p.providerName, ...(p.tags ?? [])].filter((x): x is string => typeof x === "string"),
});

/**
 * Products that match typed text, best first: every typed word must match the
 * title or the brand / category / tags / seller (exactly, as a prefix, or with
 * a small typo). Ties go to the better-selling product.
 */
export function rankProducts(products: Product[], text: string): Product[] {
    const words = tokenize(text);
    if (!words.length) return products;
    const full = words.join(" ");
    return products
        .map((p) => ({ p, score: scoreDoc(words, full, toSearchDoc(p)) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || (b.p.soldCount || 0) - (a.p.soldCount || 0))
        .map((x) => x.p);
}

// ── Fetching ────────────────────────────────────────────────────────────────

async function run(term: string | null, f: ProductFilters, facets: QueryConstraint[], max: number): Promise<Product[]> {
    const constraints: QueryConstraint[] = [where("status", "in", SELLABLE)];
    if (term) constraints.push(where("searchTerms", "array-contains", term));
    // With a text term the category is checked after (the word is selective enough).
    else if (has(f.categoryId)) constraints.push(where("categoryId", "==", f.categoryId));
    const snap = await getDocs(query(collection(db, "products"), ...constraints, ...facets, limit(max)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) }));
}

/** Server filters first; if that query fails or finds nothing (e.g. products not re-indexed yet), the plain one. */
async function runFiltered(term: string | null, f: ProductFilters, max: number): Promise<Product[]> {
    const facets = facetConstraints(f);
    if (!facets.length) return run(term, f, [], max);
    try {
        const list = await run(term, f, facets, max);
        if (list.length) return list;
    } catch (e) {
        console.warn("Product search: filtered query failed, filtering in the app instead", e);
    }
    return run(term, f, [], max);
}

/**
 * Candidate products for typed text and filters, at most `max`. They may
 * include products that don't match: run them through `matchesFilters` and
 * `rankProducts`. A typed word that finds nothing is retried by its first
 * three letters, so "samsnug" still finds Samsung.
 */
export async function fetchProducts(opts: { text?: string; filters?: ProductFilters; categoryId?: string; max?: number }): Promise<Product[]> {
    const f: ProductFilters = { ...opts.filters, categoryId: opts.filters?.categoryId ?? opts.categoryId };
    const max = opts.max ?? 100;
    const term = opts.text ? productQueryTerm(opts.text) : null;
    const list = await runFiltered(term, f, max);
    if (list.length || !term || term.length <= TYPO_PREFIX) return list;
    return runFiltered(term.slice(0, TYPO_PREFIX), f, max);
}
