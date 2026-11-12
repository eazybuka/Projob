// Shrink photos in the browser before uploading them: phone cameras produce
// 3–8 MB images that are slow to upload and download on mobile data, and are
// shown at a few hundred pixels anyway.
//
// Only for pictures people look at (products, profiles, banners, reviews…).
// NOT for KYC/ID documents, certificates or work proof: OCR reads expiry dates
// from those, and admins must be able to read the fine print.

const MAX_SIDE = 1600;
const QUALITY = 0.82;
const SKIP_UNDER_BYTES = 300 * 1024;
const COMPRESSIBLE = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

/** Whether a file is worth compressing: a photo format (not GIF/SVG) over 300 KB. */
export function shouldCompress(file: { type: string; size: number }): boolean {
    return COMPRESSIBLE.includes(file.type.toLowerCase()) && file.size >= SKIP_UNDER_BYTES;
}

/** The size to draw at: longest side at most 1600 px, never enlarged. */
export function targetSize(width: number, height: number): { width: number; height: number } {
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

const toBlob = (canvas: HTMLCanvasElement, type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));

/**
 * A smaller copy of an image as WebP (JPEG where the browser can't write WebP
 * and the photo has no transparency to lose). Returns the original file when
 * it isn't a photo, is already small, can't be decoded, or wouldn't shrink.
 * Never throws: worst case the original is uploaded, as before.
 */
export async function compressImage(file: File): Promise<File> {
    if (!shouldCompress(file)) return file;
    try {
        // Applies the photo's EXIF rotation, so phone pictures aren't sideways.
        const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        const { width, height } = targetSize(bitmap.width, bitmap.height);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d")?.drawImage(bitmap, 0, 0, width, height);
        bitmap.close();

        let blob = await toBlob(canvas, "image/webp");
        if (blob?.type !== "image/webp") {
            // No WebP encoder (older Safari). JPEG drops transparency, so only for JPEG sources.
            blob = file.type === "image/jpeg" ? await toBlob(canvas, "image/jpeg") : null;
        }
        if (!blob || blob.size >= file.size) return file;

        const ext = blob.type === "image/webp" ? "webp" : "jpg";
        const name = file.name.replace(/\.[^.]+$/, "") + "." + ext;
        return new File([blob], name, { type: blob.type, lastModified: Date.now() });
    } catch (err) {
        console.warn("compressImage: uploading the original:", err);
        return file;
    }
}
