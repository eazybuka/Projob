import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Public profile settings: validation and what gets written to users/{uid}.
 * Boundaries mocked: Firestore, Storage, image compression.
 */

const h = vi.hoisted(() => ({
    setDoc: vi.fn(),
    uploadBytes: vi.fn(),
    deleteObject: vi.fn(),
    getDownloadURL: vi.fn(),
}));

vi.mock("@/config/firebase", () => ({ db: {}, storage: {} }));
vi.mock("@/lib/compress-image", () => ({ compressImage: async (f: File) => f }));
vi.mock("firebase/firestore", () => ({
    doc: (_db: unknown, ...path: string[]) => path.join("/"),
    serverTimestamp: () => "now",
    setDoc: h.setDoc,
}));
vi.mock("firebase/storage", () => ({
    ref: (_s: unknown, path: string) => path,
    uploadBytes: h.uploadBytes,
    deleteObject: h.deleteObject,
    getDownloadURL: h.getDownloadURL,
}));

import {
    PUBLIC_BIO_MAX,
    publicProfileSchema,
    publicProfileUrl,
    publicProfileValuesFrom,
    removeCoverImage,
    savePublicProfile,
    uploadCoverImage,
} from "./public-profile";

beforeEach(() => {
    for (const fn of Object.values(h)) fn.mockReset();
});

describe("publicProfileSchema", () => {
    const valid = { publicBio: "Phones and repairs", publicCity: "Ikeja", publicState: "Lagos" };

    it("accepts a filled or empty profile", () => {
        expect(publicProfileSchema.safeParse(valid).success).toBe(true);
        expect(publicProfileSchema.safeParse({ publicBio: "", publicCity: "", publicState: "" }).success).toBe(true);
    });

    it("caps the bio at 500 characters after trimming", () => {
        expect(publicProfileSchema.safeParse({ ...valid, publicBio: `  ${"a".repeat(PUBLIC_BIO_MAX)}  ` }).success).toBe(true);
        const tooLong = publicProfileSchema.safeParse({ ...valid, publicBio: "a".repeat(PUBLIC_BIO_MAX + 1) });
        expect(tooLong.success).toBe(false);
        expect(tooLong.error?.issues[0].message).toMatch(/500 characters/);
    });

    it("caps the city and only takes states from the list", () => {
        expect(publicProfileSchema.safeParse({ ...valid, publicCity: "c".repeat(61) }).success).toBe(false);
        expect(publicProfileSchema.safeParse({ ...valid, publicState: "Lagoss" }).success).toBe(false);
        expect(publicProfileSchema.safeParse({ ...valid, publicState: "FCT (Abuja)" }).success).toBe(true);
    });
});

describe("publicProfileValuesFrom", () => {
    it("fills blanks for a provider who hasn't set anything", () => {
        expect(publicProfileValuesFrom(null)).toEqual({ publicBio: "", publicCity: "", publicState: "" });
        expect(publicProfileValuesFrom({ publicCity: "Aba" })).toEqual({ publicBio: "", publicCity: "Aba", publicState: "" });
    });
});

describe("saving", () => {
    it("writes the trimmed fields to the provider's users doc", async () => {
        await savePublicProfile("u1", { publicBio: "  Hello  ", publicCity: " Aba ", publicState: "Abia" });
        expect(h.setDoc).toHaveBeenCalledWith(
            "users/u1",
            { publicBio: "Hello", publicCity: "Aba", publicState: "Abia", updatedAt: "now" },
            { merge: true }
        );
    });

    it("uploads the cover to the provider's own path and saves its URL", async () => {
        h.getDownloadURL.mockResolvedValue("https://cdn/cover.jpg");
        const file = new File(["x"], "cover.jpg", { type: "image/jpeg" });
        expect(await uploadCoverImage("u1", file)).toBe("https://cdn/cover.jpg");
        expect(h.uploadBytes).toHaveBeenCalledWith("users/u1/profile-cover", file);
        expect(h.setDoc).toHaveBeenCalledWith("users/u1", { coverImage: "https://cdn/cover.jpg", updatedAt: "now" }, { merge: true });
    });

    it("clears the cover even when the file was already gone, but not on other errors", async () => {
        h.deleteObject.mockRejectedValueOnce({ code: "storage/object-not-found" });
        await removeCoverImage("u1");
        expect(h.setDoc).toHaveBeenCalledWith("users/u1", { coverImage: null, updatedAt: "now" }, { merge: true });

        h.setDoc.mockReset();
        h.deleteObject.mockRejectedValueOnce({ code: "storage/unauthorized" });
        await expect(removeCoverImage("u1")).rejects.toEqual({ code: "storage/unauthorized" });
        expect(h.setDoc).not.toHaveBeenCalled();
    });
});

describe("publicProfileUrl", () => {
    it("links to the user app's provider page", () => {
        expect(publicProfileUrl("u 1")).toMatch(/\/providers\/u%201$/);
    });
});
