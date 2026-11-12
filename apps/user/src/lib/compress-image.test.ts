import { describe, expect, it } from "vitest";
import { compressImage, shouldCompress, targetSize } from "./compress-image";

describe("shouldCompress", () => {
    it("compresses photos over 300 KB only", () => {
        expect(shouldCompress({ type: "image/jpeg", size: 4_000_000 })).toBe(true);
        expect(shouldCompress({ type: "image/png", size: 400_000 })).toBe(true);
        expect(shouldCompress({ type: "image/jpeg", size: 200_000 })).toBe(false);
    });

    it("leaves GIFs, SVGs, PDFs and videos alone", () => {
        for (const type of ["image/gif", "image/svg+xml", "application/pdf", "video/mp4"]) {
            expect(shouldCompress({ type, size: 5_000_000 })).toBe(false);
        }
    });
});

describe("targetSize", () => {
    it("fits the longest side into 1600 px, keeping the shape", () => {
        expect(targetSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
        expect(targetSize(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    });

    it("never enlarges a small image", () => {
        expect(targetSize(800, 600)).toEqual({ width: 800, height: 600 });
    });
});

describe("compressImage", () => {
    it("returns small and non-photo files untouched", async () => {
        const small = new File(["x"], "a.jpg", { type: "image/jpeg" });
        const pdf = new File([new Uint8Array(500_000)], "id.pdf", { type: "application/pdf" });
        expect(await compressImage(small)).toBe(small);
        expect(await compressImage(pdf)).toBe(pdf);
    });

    it("falls back to the original when the image can't be decoded", async () => {
        const broken = new File([new Uint8Array(500_000)], "photo.jpg", { type: "image/jpeg" });
        expect(await compressImage(broken)).toBe(broken);
    });
});
