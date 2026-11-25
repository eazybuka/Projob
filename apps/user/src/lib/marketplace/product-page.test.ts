import { describe, expect, it } from "vitest";
import type { ProductVariant } from "@easybuka/shared";
import { arrivalWindow, filterReviews, firstAvailable, formatSold, optionStyle, percentOff, reviewPhotos, shipByPromise } from "./product-page";

const DAY = 24 * 3600_000;
const T0 = Date.UTC(2026, 10, 25, 9);
const variant = (o: Partial<ProductVariant>): ProductVariant => ({ id: "v", title: "V", price: 1000, stock: 1, attributes: {}, ...o });

describe("sold counts", () => {
    it("shows real numbers, rounded down, never inflated", () => {
        expect(formatSold(0)).toBeNull();
        expect(formatSold(undefined)).toBeNull();
        expect(formatSold(7)).toBe("7 sold");
        expect(formatSold(99)).toBe("99 sold");
        expect(formatSold(149)).toBe("100+ sold");
        expect(formatSold(999)).toBe("950+ sold");
        expect(formatSold(1000)).toBe("1K+ sold");
        expect(formatSold(1290)).toBe("1.2K+ sold");
        expect(formatSold(15_400)).toBe("15K+ sold");
    });
});

describe("arrival dates", () => {
    it("adds the seller's handling days to the courier's ETA", () => {
        expect(arrivalWindow(T0, 2, 1, 3)).toEqual({ from: T0 + 3 * DAY, to: T0 + 5 * DAY });
    });
    it("counts at least one handling day, and two when the seller hasn't set any", () => {
        expect(arrivalWindow(T0, 0, 1, 2)).toEqual({ from: T0 + 2 * DAY, to: T0 + 3 * DAY });
        expect(arrivalWindow(T0, null, 1, 2)).toEqual({ from: T0 + 3 * DAY, to: T0 + 4 * DAY });
    });
    it("says nothing without an ETA", () => {
        expect(arrivalWindow(T0, 2, null, null)).toBeNull();
        expect(arrivalWindow(T0, 2, 0, 0)).toBeNull();
    });
    it("promises shipping within a day to accept plus the handling days", () => {
        expect(shipByPromise(T0, 3)).toBe(T0 + 4 * DAY);
    });
});

describe("discounts", () => {
    it("only shows a real discount", () => {
        expect(percentOff(8000, 10000)).toBe(20);
        expect(percentOff(10000, 10000)).toBeNull();
        expect(percentOff(10000, 9000)).toBeNull();
        expect(percentOff(10000, null)).toBeNull();
        expect(percentOff(9990, 10000)).toBeNull();
    });
});

describe("reviews", () => {
    const at = (ms: number) => ({ toMillis: () => ms });
    const reviews = [
        { id: "a", rating: 5, images: [], createdAt: at(1) },
        { id: "b", rating: 2, images: ["p1", "p2"], createdAt: at(3) },
        { id: "c", rating: 5, images: ["p3"], createdAt: at(2) },
    ];
    it("filters by stars or photos, newest first", () => {
        expect(filterReviews(reviews, "all").map((r) => r.id)).toEqual(["b", "c", "a"]);
        expect(filterReviews(reviews, 5).map((r) => r.id)).toEqual(["c", "a"]);
        expect(filterReviews(reviews, "photos").map((r) => r.id)).toEqual(["b", "c"]);
        expect(filterReviews(reviews, 1)).toEqual([]);
    });
    it("collects customer photos for the strip", () => {
        expect(reviewPhotos(reviews)).toEqual(["p1", "p2", "p3"]);
        expect(reviewPhotos(reviews, 2)).toEqual(["p1", "p2"]);
    });
});

describe("options", () => {
    it("shows swatches only when every option has a photo", () => {
        expect(optionStyle([variant({ imageUrl: "a" }), variant({ imageUrl: "b" })])).toBe("swatch");
        expect(optionStyle([variant({ imageUrl: "a" }), variant({})])).toBe("chip");
        expect(optionStyle([])).toBe("chip");
    });
    it("preselects the first option in stock", () => {
        expect(firstAvailable([variant({ id: "x", stock: 0 }), variant({ id: "y", stock: 3 })])?.id).toBe("y");
        expect(firstAvailable([variant({ id: "x", stock: 0 })])?.id).toBe("x");
        expect(firstAvailable([])).toBeNull();
    });
});
