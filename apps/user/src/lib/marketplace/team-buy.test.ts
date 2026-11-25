import { describe, expect, it } from "vitest";
import { canJoin, teamCheckoutPath, teamShareUrl } from "./team-buy";

const NOW = 1_000_000;
const g = { status: "forming" as const, expiresAt: { toMillis: () => NOW + 60_000 }, reserved: 1, size: 2 };

describe("team buying", () => {
    it("can be joined only while forming, before the deadline, with a place free", () => {
        expect(canJoin(g, NOW)).toBe(true);
        expect(canJoin({ ...g, reserved: 2 }, NOW)).toBe(false);
        expect(canJoin({ ...g, status: "complete" }, NOW)).toBe(false);
        expect(canJoin(g, NOW + 60_000)).toBe(false);
    });

    it("builds share and checkout links", () => {
        expect(teamShareUrl("https://x.app", "p1", "g1")).toBe("https://x.app/marketplace/product/p1?team=g1");
        expect(teamCheckoutPath("p1", "start")).toBe("/marketplace/checkout?team=start&product=p1");
    });
});
