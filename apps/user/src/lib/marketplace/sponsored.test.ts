import { describe, expect, it, vi } from "vitest";
import type { Product } from "@easybuka/shared";

vi.mock("@/config/firebase", () => ({ db: {} }));
const { isBoosted, mergeProducts, withSponsored } = await import("./sponsored");

const NOW = 10_000_000;
const p = (id: string, boostedMs = 0) => ({ id, boostedUntil: boostedMs ? { toMillis: () => boostedMs } : undefined }) as Product;

describe("sponsored placement", () => {
    it("counts a product as boosted only until its boost ends", () => {
        expect(isBoosted(p("a", NOW + 1), NOW)).toBe(true);
        expect(isBoosted(p("a", NOW), NOW)).toBe(false);
        expect(isBoosted(p("a"), NOW)).toBe(false);
    });

    it("moves at most `max` boosted products to the top and keeps the rest in order", () => {
        const list = [p("a"), p("b", NOW + 5), p("c"), p("d", NOW + 5), p("e", NOW + 5)];
        const out = withSponsored(list, NOW, 2, 1);
        expect(out).toHaveLength(5);
        expect(out.slice(0, 2).every((x) => isBoosted(x, NOW))).toBe(true);
        expect(out.slice(2).map((x) => x.id).filter((id) => ["a", "c"].includes(id))).toEqual(["a", "c"]);
    });

    it("rotates which boosted products go first, and does nothing with no slots", () => {
        const list = ["b", "d", "e", "f", "g", "h"].map((id) => p(id, NOW + 5));
        const firsts = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => withSponsored(list, NOW, 1, seed)[0].id));
        expect(firsts.size).toBeGreaterThan(1);
        expect(withSponsored(list, NOW, 0)).toBe(list);
    });

    it("merges extra products without duplicates", () => {
        expect(mergeProducts([p("a"), p("b")], [p("b"), p("c")]).map((x) => x.id)).toEqual(["a", "b", "c"]);
    });
});
