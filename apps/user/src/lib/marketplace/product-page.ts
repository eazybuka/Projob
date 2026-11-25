// Product page (spec 0009, Phase 2 item 10): the numbers the page shows, worked out
// from real data only (no invented counts). Pure, so it is unit tested.
import type { ProductVariant } from "@easybuka/shared";

const DAY = 24 * 3600_000;

/** "12 sold", "950+ sold", "1.2K+ sold", "15K+ sold"; nothing for 0. */
export function formatSold(count: number | null | undefined): string | null {
    const n = Math.floor(Number(count) || 0);
    if (n <= 0) return null;
    if (n < 100) return `${n} sold`;
    if (n < 1000) return `${Math.floor(n / 50) * 50}+ sold`;
    if (n < 10_000) return `${(Math.floor(n / 100) / 10).toFixed(1).replace(/\.0$/, "")}K+ sold`;
    return `${Math.floor(n / 1000)}K+ sold`;
}

/**
 * When an order placed now should arrive: the seller's handling days (at least one, as the
 * server gives every accepted order) plus the courier's ETA range. Null without an ETA.
 */
export function arrivalWindow(
    nowMs: number, handlingDays: number | null | undefined, etaMinDays: number | null | undefined, etaMaxDays: number | null | undefined
): { from: number; to: number } | null {
    if (!(Number(etaMaxDays) > 0)) return null;
    const handling = Math.max(1, Number.isInteger(handlingDays) ? Number(handlingDays) : 2);
    const min = Math.max(0, Number(etaMinDays) || Number(etaMaxDays));
    return { from: nowMs + (handling + min) * DAY, to: nowMs + (handling + Number(etaMaxDays)) * DAY };
}

/** The ship-by promise for an order placed now: the seller accepts within a day, then ships within their handling days. */
export function shipByPromise(nowMs: number, handlingDays: number | null | undefined, acceptHours = 24): number {
    const handling = Math.max(1, Number.isInteger(handlingDays) ? Number(handlingDays) : 2);
    return nowMs + acceptHours * 3600_000 + handling * DAY;
}

/** Discount off the regular price, as a whole percent; null when there's no real discount. */
export function percentOff(price: number, regular: number | null | undefined): number | null {
    const was = Number(regular) || 0;
    if (!(was > price) || !(price > 0)) return null;
    const pct = Math.round(((was - price) / was) * 100);
    return pct >= 1 ? pct : null;
}

export type ReviewFilter = "all" | "photos" | 1 | 2 | 3 | 4 | 5;

export interface ReviewLike {
    rating?: number;
    images?: string[];
    createdAt?: { toMillis?: () => number } | null;
}

/** Reviews for a filter, newest first. */
export function filterReviews<T extends ReviewLike>(reviews: T[], filter: ReviewFilter): T[] {
    const at = (r: T) => (r.createdAt?.toMillis ? r.createdAt.toMillis() : 0);
    return reviews
        .filter((r) => {
            if (filter === "all") return true;
            if (filter === "photos") return Array.isArray(r.images) && r.images.length > 0;
            return Math.round(Number(r.rating) || 0) === filter;
        })
        .sort((a, b) => at(b) - at(a));
}

/** Every customer photo, newest review first, for the strip above the reviews. */
export function reviewPhotos<T extends ReviewLike>(reviews: T[], max = 12): string[] {
    return filterReviews(reviews, "photos").flatMap((r) => r.images || []).slice(0, max);
}

/** How the option picker shows the options: picture swatches when they have photos, else chips. */
export function optionStyle(variants: ProductVariant[]): "swatch" | "chip" {
    return variants.length > 0 && variants.every((v) => !!v.imageUrl) ? "swatch" : "chip";
}

/** An option that can't be bought: none left. */
export const soldOut = (v: Pick<ProductVariant, "stock">) => !(Number(v.stock) > 0);

/** The first option still in stock (the one to preselect), else the first. */
export function firstAvailable(variants: ProductVariant[]): ProductVariant | null {
    return variants.find((v) => !soldOut(v)) || variants[0] || null;
}
