import { describe, expect, it } from "vitest";
import type { Product } from "@easybuka/shared";
import { effectivePrice, formatCountdown, liveSale, percentSold, salePhase } from "./flash-sale";

const T = (ms: number) => ({ toMillis: () => ms });
const NOW = 1_000_000;
const sale = { id: "s1", salePrice: 800, regularPrice: 1000, quantity: 10, startsAt: T(NOW - 10), endsAt: T(NOW + 10) };
const product = { price: 1000, hasVariants: false, flashSale: sale } as unknown as Product;

describe("flash sale display", () => {
    it("knows when a sale is upcoming, live or over (it ends exactly at endsAt)", () => {
        expect(salePhase(sale, NOW - 20)).toBe("upcoming");
        expect(salePhase(sale, NOW)).toBe("live");
        expect(salePhase(sale, NOW + 10)).toBe("over");
        expect(salePhase(null, NOW)).toBe("over");
    });

    it("uses the sale price only while live, and never for products with options", () => {
        expect(effectivePrice(product, NOW)).toBe(800);
        expect(effectivePrice(product, NOW + 20)).toBe(1000);
        expect(liveSale({ ...product, hasVariants: true }, NOW)).toBeNull();
        expect(effectivePrice({ ...product, flashSale: undefined }, NOW)).toBe(1000);
    });

    it("formats countdowns and sold percentages", () => {
        expect(formatCountdown(3_723_000)).toBe("01:02:03");
        expect(formatCountdown(90_061_000)).toBe("1d 01:01:01");
        expect(formatCountdown(-5)).toBe("00:00:00");
        expect(percentSold(3, 10)).toBe(30);
        expect(percentSold(12, 10)).toBe(100);
        expect(percentSold(1, 0)).toBe(0);
    });
});
