import { describe, expect, it } from "vitest";
import type { CourseDocument, EventDocument, Product } from "@easybuka/shared";
import {
    availableTabs,
    FALLBACK_PROVIDER_NAME,
    providerProfilePath,
    resolveProviderIdentity,
    splitEvents,
    type PublicExpert,
} from "./provider-profile";

const product = (over: Partial<Product> = {}) =>
    ({ id: "p1", providerId: "u1", providerName: "Ada Stores", providerVerified: false, rating: 0, reviewCount: 0, ...over }) as Product;
const course = (over: Partial<CourseDocument> = {}) =>
    ({ id: "c1", providerId: "u1", providerName: "Ada the Teacher", ...over }) as CourseDocument;
const event = (over: Partial<EventDocument> = {}) =>
    ({ id: "e1", providerId: "u1", providerName: "Ada Events", ...over }) as EventDocument;
const expert = (over: Partial<PublicExpert> = {}): PublicExpert => ({
    id: "u1",
    userName: "Dr Ada",
    profileImage: "https://img/ada.png",
    verified: true,
    expertise: [{ id: "law", name: "Legal Advice" }],
    ...over,
});

const none = { expert: null, products: [], courses: [], events: [] };

describe("resolveProviderIdentity", () => {
    it("falls back to a generic name and an initials avatar with nothing public", () => {
        const id = resolveProviderIdentity(none);
        expect(id.name).toBe(FALLBACK_PROVIDER_NAME);
        expect(id.avatarIsFallback).toBe(true);
        expect(id.avatar).toContain("ui-avatars.com");
        expect(id.roles).toEqual([]);
        expect(id.verified).toBe(false);
        expect(id.rating).toBe(0);
    });

    it("prefers the verified expert's name and photo over listings", () => {
        const id = resolveProviderIdentity({
            ...none,
            expert: expert(),
            products: [product({ providerProfileImage: "https://img/store.png" })],
        });
        expect(id.name).toBe("Dr Ada");
        expect(id.avatar).toBe("https://img/ada.png");
        expect(id.avatarIsFallback).toBe(false);
    });

    it("ignores an expert who isn't verified or has no live field", () => {
        for (const e of [expert({ verified: false }), expert({ expertise: [] })]) {
            const id = resolveProviderIdentity({ ...none, expert: e, courses: [course()] });
            expect(id.name).toBe("Ada the Teacher");
            expect(id.roles).toEqual(["instructor"]);
            expect(id.verified).toBe(false);
        }
    });

    it("takes name and photo from products, then courses, then events, skipping blanks", () => {
        expect(
            resolveProviderIdentity({ ...none, products: [product({ providerName: "  " })], courses: [course()], events: [event()] }).name
        ).toBe("Ada the Teacher");
        expect(
            resolveProviderIdentity({ ...none, events: [event({ providerAvatar: "https://img/evt.png" })] }).avatar
        ).toBe("https://img/evt.png");
    });

    it("lists a role per kind of offering, in a fixed order", () => {
        const id = resolveProviderIdentity({ expert: expert(), products: [product()], courses: [course()], events: [event()] });
        expect(id.roles).toEqual(["seller", "instructor", "host", "expert"]);
    });

    it("is verified through the expert profile or a verified listing", () => {
        expect(resolveProviderIdentity({ ...none, products: [product({ providerVerified: true })] }).verified).toBe(true);
        expect(resolveProviderIdentity({ ...none, expert: expert() }).verified).toBe(true);
    });

    it("uses the expert's consultation rating when there is one", () => {
        const id = resolveProviderIdentity({
            ...none,
            expert: expert({ ratingSum: 41, ratingCount: 10 }),
            products: [product({ rating: 2, reviewCount: 50 })],
        });
        expect(id.rating).toBe(4.1);
        expect(id.ratingCount).toBe(10);
    });

    it("otherwise weights product ratings by review count", () => {
        const id = resolveProviderIdentity({
            ...none,
            products: [product({ rating: 5, reviewCount: 3 }), product({ id: "p2", rating: 3, reviewCount: 1 }), product({ id: "p3" })],
        });
        // (5*3 + 3*1) / 4 = 4.5
        expect(id.rating).toBe(4.5);
        expect(id.ratingCount).toBe(4);
    });

    it("shows the expert bio and a product's city as location", () => {
        const id = resolveProviderIdentity({
            ...none,
            expert: expert({ bio: "  Ten years in practice " }),
            products: [product({ location: { city: "Ikeja", state: "Lagos" } as Product["location"] })],
        });
        expect(id.bio).toBe("Ten years in practice");
        expect(id.location).toBe("Ikeja, Lagos");
    });
});

describe("resolveProviderIdentity with the public record", () => {
    const joined = new Date(Date.UTC(2025, 2, 14));
    const record = {
        displayName: "Ada Gadgets",
        photoURL: "https://img/record.png",
        coverImage: "https://img/cover.png",
        bio: "Phones and repairs",
        city: "Ikeja",
        state: "Lagos",
        verified: true,
        memberSince: { toDate: () => joined },
    };

    it("prefers the record over the expert profile and listings", () => {
        const id = resolveProviderIdentity({
            ...none,
            record,
            expert: expert({ bio: "Expert bio" }),
            products: [product({ location: { city: "Aba", state: "Abia" } as Product["location"] })],
        });
        expect(id.name).toBe("Ada Gadgets");
        expect(id.avatar).toBe("https://img/record.png");
        expect(id.bio).toBe("Phones and repairs");
        expect(id.location).toBe("Ikeja, Lagos");
        expect(id.coverImage).toBe("https://img/cover.png");
        expect(id.memberSince).toEqual(joined);
        expect(id.verified).toBe(true);
    });

    it("falls back field by field when the record leaves something empty", () => {
        const id = resolveProviderIdentity({
            ...none,
            record: { displayName: "", photoURL: "", bio: "", city: "", state: "", verified: false, memberSince: null },
            expert: expert({ bio: "Expert bio" }),
            products: [product({ location: { city: "Aba", state: "Abia" } as Product["location"] })],
        });
        expect(id.name).toBe("Dr Ada");
        expect(id.bio).toBe("Expert bio");
        expect(id.location).toBe("Aba, Abia");
        expect(id.coverImage).toBe("");
        expect(id.memberSince).toBeNull();
        expect(id.verified).toBe(true);
    });

    it("looks as before when there's no record yet", () => {
        const withNone = resolveProviderIdentity({ ...none, record: null, products: [product()] });
        const without = resolveProviderIdentity({ ...none, products: [product()] });
        expect(withNone).toEqual(without);
        expect(without.coverImage).toBe("");
        expect(without.memberSince).toBeNull();
    });
});

describe("splitEvents", () => {
    const ended = (e: { id: string }) => e.id.startsWith("past");
    it("puts upcoming soonest first and past most recent first", () => {
        const events = [
            { id: "up-late", startDateTime: "2030-05-01T10:00:00Z", endDateTime: "" },
            { id: "past-old", startDateTime: "2020-01-01T10:00:00Z", endDateTime: "" },
            { id: "up-soon", startDateTime: "2030-01-01T10:00:00Z", endDateTime: "" },
            { id: "past-recent", startDateTime: "2024-01-01T10:00:00Z", endDateTime: "" },
            { id: "up-undated", startDateTime: "", endDateTime: "" },
        ];
        const { upcoming, past } = splitEvents(events, ended);
        expect(upcoming.map((e) => e.id)).toEqual(["up-soon", "up-late", "up-undated"]);
        expect(past.map((e) => e.id)).toEqual(["past-recent", "past-old"]);
    });
});

describe("availableTabs", () => {
    it("always has overview, then only the tabs with content", () => {
        expect(availableTabs([])).toEqual(["overview"]);
        expect(availableTabs(["expert", "seller"])).toEqual(["overview", "products", "consultations"]);
        expect(availableTabs(["seller", "instructor", "host", "expert"])).toEqual([
            "overview",
            "products",
            "courses",
            "events",
            "consultations",
        ]);
    });
});

describe("providerProfilePath", () => {
    it("adds the tab, except overview", () => {
        expect(providerProfilePath("u1")).toBe("/providers/u1");
        expect(providerProfilePath("u1", "overview")).toBe("/providers/u1");
        expect(providerProfilePath("u1", "events")).toBe("/providers/u1?tab=events");
    });
});
