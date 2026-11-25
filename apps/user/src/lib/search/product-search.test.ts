import { describe, expect, it, vi } from "vitest";
import type { Product } from "@easybuka/shared";

vi.mock("@/config/firebase", () => ({ db: {} }));
const { matchesFilters, priceBandOf, priceBandsFor, rankProducts, stateKeyOf } = await import("./product-search");

const product = (over: Partial<Product>): Product =>
    ({ id: "x", title: "", price: 20_000, stock: 1, status: "active", providerVerified: false, rating: 0, reviewCount: 0, ...over }) as Product;

describe("price bands", () => {
    it("bands match the server's edges", () => {
        expect(priceBandOf(9_999)).toBe(0);
        expect(priceBandOf(10_000)).toBe(1);
        expect(priceBandOf(1_000_000)).toBe(6);
    });

    it("turns a range into the bands it overlaps", () => {
        expect(priceBandsFor(undefined, 50_000)).toEqual([0, 1, 2, 3]);
        expect(priceBandsFor(50_000, 100_000)).toEqual([3, 4]);
        expect(priceBandsFor(100_000)).toEqual([4, 5, 6]);
        expect(priceBandsFor()).toBeNull();
        expect(priceBandsFor(0, undefined)).toBeNull();
    });
});

describe("matchesFilters", () => {
    it("checks state however it was typed", () => {
        expect(stateKeyOf("Abuja (FCT)")).toBe("abuja fct");
        expect(matchesFilters(product({ location: { state: "abuja fct", city: "" } }), { state: "Abuja (FCT)" })).toBe(true);
        expect(matchesFilters(product({ location: { state: "Lagos", city: "" } }), { state: "Abuja (FCT)" })).toBe(false);
    });

    it("checks the exact price, verified seller and rating", () => {
        const p = product({ price: 45_000, providerVerified: true, rating: 4.2, reviewCount: 3 });
        expect(matchesFilters(p, { minPrice: 40_000, maxPrice: 50_000, verifiedOnly: true, minRating: 4 })).toBe(true);
        expect(matchesFilters(p, { maxPrice: 44_999 })).toBe(false);
        expect(matchesFilters(product({ rating: 5, reviewCount: 0 }), { minRating: 4 })).toBe(false);
        expect(matchesFilters(product({ providerVerified: false }), { verifiedOnly: true })).toBe(false);
    });

    it("treats 'all' as no filter", () => {
        expect(matchesFilters(product({ categoryId: "phones" }), { categoryId: "all", state: "all", condition: "all" })).toBe(true);
    });
});

describe("rankProducts", () => {
    const list = [
        product({ id: "case", title: "Samsung phone case", categoryName: "Accessories", soldCount: 50 }),
        product({ id: "a15", title: "Samsung Galaxy A15", categoryName: "Phones", soldCount: 5 }),
        product({ id: "fan", title: "Standing fan", categoryName: "Home" }),
    ];

    it("needs every word, in any order, across title and category", () => {
        expect(rankProducts(list, "galaxy samsung").map((p) => p.id)).toEqual(["a15"]);
        expect(rankProducts(list, "samsung phones").map((p) => p.id)).toContain("a15");
    });

    it("tolerates typos", () => {
        expect(rankProducts(list, "samsnug galxy").map((p) => p.id)).toEqual(["a15"]);
        expect(rankProducts(list, "standng").map((p) => p.id)).toEqual(["fan"]);
    });

    it("puts title matches first, then best sellers", () => {
        expect(rankProducts(list, "samsung").map((p) => p.id)).toEqual(["case", "a15"]);
        expect(rankProducts(list, "phone")[0].id).toBe("case");
    });

    it("returns the list unchanged without text", () => {
        expect(rankProducts(list, "  ")).toBe(list);
    });
});
