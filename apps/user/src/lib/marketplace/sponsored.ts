// Paid boosts on the user app (spec 0009). A boosted product
// (products.boostedUntil in the future, set only by the purchaseBoost
// function) is always labelled "Sponsored", and up to the admin's
// maxSponsoredPerPage of them go first in a list. Which ones go first rotates
// every hour, so one seller can't hold the top slot all day.
import { collection, doc, getDoc, getDocs, limit, query, Timestamp, where, type QueryConstraint } from "firebase/firestore";
import type { Product } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { SELLABLE } from "@/lib/search/product-search";
import { toMs } from "./flash-sale";

export const DEFAULT_MAX_SPONSORED = 4;

export function isBoosted(product: Pick<Product, "boostedUntil">, now: number): boolean {
    return toMs(product.boostedUntil) > now;
}

/** A number that changes every hour, to rotate sponsored slots. */
export const hourSeed = (now: number) => Math.floor(now / 3_600_000);

function score(id: string, seed: number): number {
    let h = seed | 0;
    for (let i = 0; i < id.length; i++) h = (Math.imul(h ^ id.charCodeAt(i), 2654435761) >>> 0) % 1_000_003;
    return h;
}

/**
 * The list with up to `max` boosted products moved to the top (rotating by
 * `seed`); everything else keeps its order. Nothing is added or removed.
 */
export function withSponsored<T extends Pick<Product, "id" | "boostedUntil">>(list: T[], now: number, max: number, seed = hourSeed(now)): T[] {
    if (max <= 0) return list;
    const top = list
        .filter((p) => isBoosted(p, now))
        .sort((a, b) => score(a.id, seed) - score(b.id, seed))
        .slice(0, max);
    if (!top.length) return list;
    const ids = new Set(top.map((p) => p.id));
    return [...top, ...list.filter((p) => !ids.has(p.id))];
}

/** Add products not already in `list` (by id), keeping `list` first. */
export function mergeProducts(list: Product[], extra: Product[]): Product[] {
    const ids = new Set(list.map((p) => p.id));
    return [...list, ...extra.filter((p) => !ids.has(p.id))];
}

/** Boosted products on sale, optionally in one category, so they can be shown even if a page's own query missed them. */
export async function fetchSponsored(categoryId?: string): Promise<Product[]> {
    const constraints: QueryConstraint[] = [where("boostedUntil", ">", Timestamp.now())];
    if (categoryId && categoryId !== "all") constraints.unshift(where("categoryId", "==", categoryId));
    const snap = await getDocs(query(collection(db, "products"), ...constraints, limit(20)));
    return snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) }) as Product)
        .filter((p) => SELLABLE.includes(p.status));
}

let maxSponsored: Promise<number> | null = null;
/** The admin's sponsored slots per page (platform_settings/boosts), read once per visit. */
export function loadMaxSponsored(): Promise<number> {
    maxSponsored ??= getDoc(doc(db, "platform_settings", "boosts"))
        .then((snap) => {
            const n = Number(snap.data()?.maxSponsoredPerPage);
            return Number.isInteger(n) && n >= 0 && n <= 20 ? n : DEFAULT_MAX_SPONSORED;
        })
        .catch(() => DEFAULT_MAX_SPONSORED);
    return maxSponsored;
}
