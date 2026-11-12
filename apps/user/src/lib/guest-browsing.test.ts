import { afterEach, describe, expect, it, vi } from "vitest";
import { returnPathFrom, returnStateFor } from "@/lib/return-to";
import { clearPendingAction, savePendingAction, takePendingAction } from "@/lib/pending-action";

describe("returnPathFrom", () => {
    it("keeps the query string and hash", () => {
        const state = returnStateFor({ pathname: "/field-experts/book-consultation", search: "?id=7", hash: "#top" });
        expect(returnPathFrom(state)).toBe("/field-experts/book-consultation?id=7#top");
    });

    it("accepts the older pathname-only state", () => {
        expect(returnPathFrom({ from: { pathname: "/promote" } })).toBe("/promote");
    });

    it("never returns to an auth page, another site, or nothing", () => {
        expect(returnPathFrom({ from: { pathname: "/sign-in" } })).toBeNull();
        expect(returnPathFrom({ from: { pathname: "/sign-up" } })).toBeNull();
        expect(returnPathFrom({ from: { pathname: "//evil.example" } })).toBeNull();
        expect(returnPathFrom({ from: { pathname: "https://evil.example" } })).toBeNull();
        expect(returnPathFrom(null)).toBeNull();
        expect(returnPathFrom(undefined)).toBeNull();
    });
});

describe("pending action", () => {
    afterEach(() => {
        clearPendingAction();
        vi.useRealTimers();
    });

    it("is taken once, by the matching type only", () => {
        savePendingAction("cart-add", { productId: "p1" });
        expect(takePendingAction("wishlist-add")).toBeNull();
        expect(takePendingAction("cart-add")).toEqual({ productId: "p1" });
        expect(takePendingAction("cart-add")).toBeNull();
    });

    it("is dropped when cleared or stale", () => {
        savePendingAction("wishlist-add", { id: "p2" });
        clearPendingAction();
        expect(takePendingAction("wishlist-add")).toBeNull();

        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-11-12T10:00:00Z"));
        savePendingAction("wishlist-add", { id: "p3" });
        vi.setSystemTime(new Date("2026-11-12T11:00:00Z"));
        expect(takePendingAction("wishlist-add")).toBeNull();
    });
});
