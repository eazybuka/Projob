import { describe, expect, it, vi } from "vitest";

vi.mock("@/config/firebase", () => ({ db: {} }));
const { DEFAULT_MIN_ORDER_AMOUNT, minOrderProgress, parseMinOrderAmount } = await import("./min-order");

describe("minimum order", () => {
    it("is ₦10,000 unless the admin sets it, and 0 turns it off", () => {
        expect(DEFAULT_MIN_ORDER_AMOUNT).toBe(10000);
        expect(parseMinOrderAmount(undefined)).toBe(10000);
        expect(parseMinOrderAmount({ minOrderAmount: 15000 })).toBe(15000);
        expect(parseMinOrderAmount({ minOrderAmount: 0 })).toBe(0);
        for (const bad of [-1, 2500.5, "5000", null, 1_000_001]) expect(parseMinOrderAmount({ minOrderAmount: bad })).toBe(10000);
    });

    it("says how much more to add", () => {
        expect(minOrderProgress(4000, 10000)).toEqual({ minimum: 10000, met: false, short: 6000, percent: 40 });
        expect(minOrderProgress(9999, 10000)).toMatchObject({ met: false, short: 1, percent: 99 });
    });

    it("is met at or above the minimum, or when there is none", () => {
        expect(minOrderProgress(10000, 10000)).toMatchObject({ met: true, short: 0, percent: 100 });
        expect(minOrderProgress(25000, 10000)).toMatchObject({ met: true, percent: 100 });
        expect(minOrderProgress(500, 0)).toMatchObject({ met: true, short: 0 });
    });
});
