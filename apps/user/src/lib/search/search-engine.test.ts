import { describe, expect, it } from "vitest";
import { editDistance, groupHits, search, type SearchDoc } from "./search-engine";

const index: SearchDoc[] = [
    { id: "p1", kind: "product", title: "iPhone 13 Pro Max", keywords: ["Apple", "Phones"], href: "/p1" },
    { id: "p2", kind: "product", title: "Samsung Galaxy A15", keywords: ["Phones"], href: "/p2" },
    { id: "p3", kind: "product", title: "Phone case", keywords: ["Accessories"], href: "/p3" },
    { id: "e1", kind: "event", title: "Lagos Tech Fest", subtitle: "Lagos", keywords: ["conference"], href: "/e1" },
    { id: "c1", kind: "course", title: "Solar Panel Installation", keywords: ["energy"], href: "/c1" },
    { id: "w", kind: "page", title: "Wallet", keywords: ["balance", "top up", "money"], href: "/wallet" },
];

describe("search engine", () => {
    it("ranks an exact title above partial and secondary matches", () => {
        expect(search(index, "phone case")[0].id).toBe("p3");
    });

    it("matches prefixes as the user types", () => {
        expect(search(index, "sams").map((h) => h.id)).toEqual(["p2"]);
    });

    it("tolerates small typos", () => {
        expect(search(index, "iphnoe").map((h) => h.id)).toContain("p1");
        expect(search(index, "instalation").map((h) => h.id)).toContain("c1");
    });

    it("requires every word to match", () => {
        expect(search(index, "samsung solar")).toHaveLength(0);
    });

    it("finds things by keywords and synonyms", () => {
        expect(search(index, "balance").map((h) => h.id)).toEqual(["w"]);
        expect(search(index, "conference").map((h) => h.id)).toEqual(["e1"]);
    });

    it("filters by kind and ignores accents and case", () => {
        expect(search(index, "LÁGOS", { kind: "event" }).map((h) => h.id)).toEqual(["e1"]);
        expect(search(index, "lagos", { kind: "product" })).toHaveLength(0);
    });

    it("does not fuzz very short words", () => {
        expect(search(index, "xy")).toHaveLength(0);
    });

    it("groups hits marketplace-first", () => {
        const groups = groupHits(search(index, "phone"), 1);
        expect(groups.map((g) => g.kind)).toEqual(["product"]);
        expect(groups[0].hits).toHaveLength(1);
    });

    it("computes edit distance with transpositions", () => {
        expect(editDistance("iphnoe", "iphone", 2)).toBe(1);
        expect(editDistance("abc", "xyz", 1)).toBe(2);
    });
});
