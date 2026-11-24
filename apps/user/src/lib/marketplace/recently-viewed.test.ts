import { beforeEach, describe, expect, it, vi } from "vitest";

const remote: { items?: unknown } = {};
const setDoc = vi.fn(async (_ref: unknown, data: { items: unknown }) => { remote.items = data.items; });
vi.mock("@/config/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
    doc: () => ({}),
    getDoc: async () => ({ data: () => (remote.items ? { items: remote.items } : undefined) }),
    setDoc: (ref: unknown, data: { items: unknown }) => setDoc(ref, data),
    serverTimestamp: () => "now",
}));
const { mergeRecent, loadLocalRecent, loadRecent, recordView, MAX_RECENT } = await import("./recently-viewed");

beforeEach(() => {
    localStorage.clear();
    delete remote.items;
    setDoc.mockClear();
});

describe("mergeRecent", () => {
    it("keeps each product's latest view, newest first", () => {
        expect(mergeRecent([{ id: "a", at: 1 }, { id: "b", at: 5 }], [{ id: "a", at: 9 }])).toEqual([
            { id: "a", at: 9 },
            { id: "b", at: 5 },
        ]);
    });

    it("caps the list and ignores malformed entries", () => {
        const many = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, at: i }));
        const merged = mergeRecent(many, [{ id: 3 } as never, null as never]);
        expect(merged).toHaveLength(MAX_RECENT);
        expect(merged[0].id).toBe("p39");
    });
});

describe("recordView", () => {
    it("works for guests on the device only", async () => {
        await recordView("a", null, 1);
        await recordView("b", null, 2);
        await recordView("a", null, 3);
        expect(loadLocalRecent().map((e) => e.id)).toEqual(["a", "b"]);
        expect(setDoc).not.toHaveBeenCalled();
    });

    it("merges the device and the account when signed in", async () => {
        remote.items = [{ id: "phone", at: 10 }];
        await recordView("shoe", "u1", 20);
        expect(setDoc).toHaveBeenCalledOnce();
        expect((await loadRecent("u1")).map((e) => e.id)).toEqual(["shoe", "phone"]);
    });

    it("survives broken device storage", async () => {
        localStorage.setItem("eb.recentlyViewed", "{not json");
        expect(loadLocalRecent()).toEqual([]);
        await recordView("a", null, 1);
        expect(loadLocalRecent().map((e) => e.id)).toEqual(["a"]);
    });
});
