import { z } from "zod";

// Shared zod pieces for forms. The server re-checks everything; these give
// the same answers before a request is sent, so the limits here must match
// functions/src/payments (wallet-callables.ts, withdrawal-callables.ts).

export const TOP_UP_MIN = 100;
export const WITHDRAWAL_MIN = 1000;
export const AMOUNT_MAX = 10_000_000;

const fmt = (n: number) => `₦${n.toLocaleString("en-NG")}`;

/**
 * A naira amount typed into a text/number input.
 * @param opts min/max in naira; maxMessage overrides the "too much" message.
 */
export function nairaAmount(opts: { min: number; max?: number; maxMessage?: string }) {
    const max = opts.max ?? AMOUNT_MAX;
    return z
        .string()
        .trim()
        .min(1, "Enter an amount")
        .transform(Number)
        .pipe(
            z
                .number({ error: "Enter a valid amount" })
                .int("Use a whole naira amount (no kobo)")
                .min(opts.min, `Minimum is ${fmt(opts.min)}`)
                .max(max, opts.maxMessage ?? `Maximum is ${fmt(max)}`),
        );
}

/** A Nigerian NUBAN account number. */
export const nubanAccountNumber = z.string().regex(/^\d{10}$/, "Enter the 10-digit account number");

/**
 * Turn zod issues into one message per field, keyed by dotted path.
 * @param error A failed safeParse's error.
 */
export function fieldErrors(error: z.ZodError): Record<string, string> {
    const out: Record<string, string> = {};
    for (const issue of error.issues) {
        const key = issue.path.join(".");
        if (!out[key]) out[key] = issue.message;
    }
    return out;
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** A picked photo: an image, at most 5MB (storage.rules sets no limit of its own). */
export const imageFile = z
    .instanceof(File)
    .refine((f) => f.type.startsWith("image/"), "Only image files (PNG, JPG, WEBP) can be uploaded")
    .refine((f) => f.size <= MAX_IMAGE_BYTES, "Each photo must be 5MB or smaller");

/**
 * @param files Files from an <input type="file">.
 * @returns The first problem, or null if every file is a valid photo.
 */
export function imageFilesError(files: Iterable<File>): string | null {
    for (const file of files) {
        const parsed = imageFile.safeParse(file);
        if (!parsed.success) return `${file.name}: ${parsed.error.issues[0].message}`;
    }
    return null;
}

export const personName = z
    .string()
    .trim()
    .min(2, "Enter the full name")
    .max(80, "Name must be at most 80 characters");

export const emailAddress = z.string().trim().pipe(z.email("Enter a valid email address"));

/** A Nigerian mobile number: 080…, +23480…, with or without spaces/dashes. */
export const nigerianPhone = z
    .string()
    .trim()
    .transform((s) => s.replace(/[\s()-]/g, ""))
    .pipe(z.string().regex(/^(\+?234|0)[789][01]\d{8}$/, "Enter a valid Nigerian phone number, e.g. 0801 234 5678"));

/** Optional version: empty is fine, anything typed must be valid. */
export const optionalNigerianPhone = z.union([z.literal(""), nigerianPhone]);

const DOCUMENT_TYPES = ["image/jpeg", "image/jpg", "image/png", "application/pdf"];

/** An ID, certificate or bill upload: JPG, PNG or PDF, at most 5MB. */
export const documentFile = z
    .instanceof(File)
    .refine((f) => DOCUMENT_TYPES.includes(f.type), "Please upload a valid image (JPG, PNG) or PDF document.")
    .refine((f) => f.size <= MAX_IMAGE_BYTES, "File exceeds 5MB size limit. Please upload a smaller file.");

/** A file the form needs before it can be submitted. */
export const requiredFile = (message: string) => z.instanceof(File, { error: message });

const YOUTUBE_ID = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;

/** A YouTube video link (watch, youtu.be, shorts, embed or live). */
export const youtubeUrl = z.string().trim().regex(YOUTUBE_ID, "Please enter a valid YouTube link showcasing your work.");

const startOfToday = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
};

/** A yyyy-mm-dd date that must be after today (e.g. an ID's expiry). */
export const futureDate = (required: string, past: string) =>
    z.string().min(1, required).refine((s) => new Date(s) > startOfToday(), past);

/** A yyyy-mm-dd date that can't be in the future (e.g. when a bill was issued). */
export const notFutureDate = (required: string, future: string) =>
    z.string().min(1, required).refine((s) => new Date(s) <= new Date(), future);

export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

/** A course video: any video type, at most 500MB. */
export const videoFile = z
    .instanceof(File)
    .refine((f) => f.type.startsWith("video/"), "Please choose a video file (MP4, MOV, WEBM)")
    .refine((f) => f.size <= MAX_VIDEO_BYTES, "Videos must be 500MB or smaller");

/** A chat message: not blank, at most 2,000 characters. */
export const chatMessage = z
    .string()
    .trim()
    .min(1, "Type a message")
    .max(2000, "Messages must be at most 2,000 characters");

/** A one-time code of exactly `length` digits. */
export const otpCode = (length: number, message = `Enter the ${length}-digit code`) =>
    z.string().trim().regex(new RegExp(`^\\d{${length}}$`), message);

/** Free text such as a reason or comment, with a length range. */
export const freeText = (min: number, max: number, minMessage: string) =>
    z.string().trim().min(min, minMessage).max(max, `Please keep it under ${max.toLocaleString("en-NG")} characters`);
