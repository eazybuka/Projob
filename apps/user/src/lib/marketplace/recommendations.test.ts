import { describe, expect, it, vi } from "vitest";
import type { Product } from "@easybuka/shared";

vi.mock("@/config/firebase", () => ({ db: {} }));
const { rankSimilar, inIdOrder } = await import("./recommendations");

const p = (id: string, extra: Partial<Product> = {}) =>
    ({ id, status: "active", categoryId: "phones", tags: [], rating: 0, soldCount: 0, ...extra }) as Product;

describe("rankSimilar", () => {
    const base = p("base", { subcategoryId: "android", tags: ["Samsung", "5G"], brand: "Samsung" });

    it("puts the same subcategory first, then shared tags, then brand", () => {
        const ranked = rankSimilar(base, [
            p("cat-only"),
            p("tags", { tags: ["samsung", "5g"] }),
            p("sub", { subcategoryId: "android" }),
            p("brand", { brand: "samsung " }),
        ]);
        expect(ranked.map((x) => x.id)).toEqual(["sub", "tags", "brand", "cat-only"]);
    });

    it("breaks ties by rating, then sales", () => {
        const ranked = rankSimilar(base, [p("low", { rating: 3 }), p("high", { rating: 5 }), p("popular", { rating: 3, soldCount: 40 })]);
        expect(ranked.map((x) => x.id)).toEqual(["high", "popular", "low"]);
    });

    it("drops the product itself, excluded ids, duplicates and anything not on sale", () => {
        const ranked = rankSimilar(base, [
            p("base"),
            p("a"),
            p("a"),
            p("hidden", { status: "draft" as Product["status"] }),
            p("skip"),
            p("oos", { status: "out_of_stock" as Product["status"] }),
        ], ["skip"]);
        expect(ranked.map((x) => x.id)).toEqual(["a", "oos"]);
    });

    it("returns at most the row size", () => {
        const many = Array.from({ length: 20 }, (_, i) => p(`x${i}`));
        expect(rankSimilar(base, many, [], 8)).toHaveLength(8);
    });
});

describe("inIdOrder", () => {
    it("keeps the requested order and drops missing or unsellable products", () => {
        const list = [p("b"), p("a"), p("gone", { status: "archived" as Product["status"] })];
        expect(inIdOrder(["a", "missing", "gone", "b"], list).map((x) => x.id)).toEqual(["a", "b"]);
    });
});

describe("top sellers", () => {
    it("badges a product only in its category's top 10, and only once it has sold", async () => {
        const { isTopSeller } = await import("./recommendations");
        const top = Array.from({ length: 12 }, (_, i) => p(`t${i}`, { soldCount: 100 - i }));
        expect(isTopSeller("t0", top)).toBe(true);
        expect(isTopSeller("t9", top)).toBe(true);
        expect(isTopSeller("t10", top)).toBe(false);
        expect(isTopSeller("new", [p("new", { soldCount: 0 })])).toBe(false);
    });
});
