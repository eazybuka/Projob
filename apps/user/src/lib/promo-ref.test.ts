import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Promoter share links (spec 0007 §4.4): `?ref=CODE` is remembered for the attribution
 * window and applied at checkout. The server re-checks every code, so these tests cover
 * what the browser decides: which codes are kept, for how long, which link wins, and that
 * a visit is counted once per browser.
 */

const h = vi.hoisted(() => ({ clicks: [] as unknown[] }));

vi.mock("@/config/firebase", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({
    httpsCallable: () => (payload: unknown) => {
        h.clicks.push(payload);
        return Promise.resolve({ data: { counted: true } });
    },
}));

const DAY = 24 * 60 * 60 * 1000;

/** Load the module fresh (it remembers counted codes per page load) with `search` as the URL query. */
async function visit(search: string) {
    window.history.replaceState(null, "", `/marketplace${search}`);
    const mod = await import("./promo-ref");
    mod.captureRefFromUrl();
    return mod;
}

describe("promo share links", () => {
    beforeEach(() => {
        localStorage.clear();
        h.clicks = [];
        vi.resetModules();
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2027-01-10T09:00:00Z"));
    });
    afterEach(() => vi.useRealTimers());

    it("remembers a valid code in upper case and counts the visit", async () => {
        const mod = await visit("?ref=tolu-amaka");
        expect(mod.getSavedRefCode()).toBe("TOLU-AMAKA");
        expect(h.clicks).toEqual([{ code: "TOLU-AMAKA" }]);
    });

    it("ignores links whose code isn't a plausible promo code", async () => {
        for (const bad of ["?ref=", "?ref=ab", "?ref=<script>", "?ref=" + "A".repeat(31), "?other=TOLU-AMAKA"]) {
            const mod = await visit(bad);
            expect(mod.getSavedRefCode()).toBeNull();
        }
        expect(h.clicks).toEqual([]);
    });

    it("forgets the code once the attribution window has passed", async () => {
        const mod = await visit("?ref=TOLU-AMAKA");
        vi.setSystemTime(Date.now() + 6 * DAY);
        expect(mod.getSavedRefCode(7)).toBe("TOLU-AMAKA");
        vi.setSystemTime(Date.now() + 2 * DAY);
        expect(mod.getSavedRefCode(7)).toBeNull();
        expect(localStorage.getItem("eazybuka.promoRef")).toBeNull();
    });

    it("uses the admin's window length when it's shorter", async () => {
        const mod = await visit("?ref=TOLU-AMAKA");
        vi.setSystemTime(Date.now() + 2 * DAY);
        expect(mod.getSavedRefCode(1)).toBeNull();
    });

    it("lets the most recent link win when a buyer follows two promoters' links", async () => {
        await visit("?ref=TOLU-AMAKA");
        const mod = await visit("?ref=KEMI-AMAKA");
        expect(mod.getSavedRefCode()).toBe("KEMI-AMAKA");
    });

    it("counts each code's visit once per browser, however often the link is opened", async () => {
        await visit("?ref=TOLU-AMAKA");
        await visit("?ref=TOLU-AMAKA");
        await visit("?ref=tolu-amaka");
        expect(h.clicks).toEqual([{ code: "TOLU-AMAKA" }]);
    });

    it("drops the code after checkout uses it", async () => {
        const mod = await visit("?ref=TOLU-AMAKA");
        mod.clearSavedRefCode();
        expect(mod.getSavedRefCode()).toBeNull();
    });

    it("still works, without remembering, when storage is blocked", async () => {
        // setup.ts may replace localStorage with a plain object, so stub the instance itself.
        const setItem = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
            throw new Error("blocked");
        });
        const mod = await visit("?ref=TOLU-AMAKA");
        expect(mod.getSavedRefCode()).toBeNull();
        expect(h.clicks).toEqual([{ code: "TOLU-AMAKA" }]);
        setItem.mockRestore();
    });
});
