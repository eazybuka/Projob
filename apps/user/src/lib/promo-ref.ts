// Promoter share links (spec 0007 §4.4): `?ref=CODE` on any page saves the
// code so checkout can apply it, for the admin's attribution window
// (platform_settings/promoters.attributionWindowDays, 7 days by default). Storage can be
// missing or blocked (private mode); then the link simply isn't remembered.
// Each code's visit is also reported once per browser (trackPromoClick), for
// the promoter's click count; that never gets in the visitor's way.

import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase";

const KEY = "eazybuka.promoRef";
const COUNTED_KEY = "eazybuka.promoRefCounted";
const countedThisLoad = new Set<string>();
const CODE_PATTERN = /^[A-Z0-9_-]{3,30}$/;

/** Save `?ref=CODE` from the current URL, if there is a valid one, and count the visit. */
export function captureRefFromUrl(): void {
    let code = "";
    try {
        code = new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase() || "";
    } catch {
        return;
    }
    if (!CODE_PATTERN.test(code)) return;
    try {
        localStorage.setItem(KEY, JSON.stringify({ code, savedAt: Date.now() }));
    } catch {
        // Storage unavailable: nothing to remember.
    }
    countClick(code);
}

/** Report a share-link visit once per browser (once per page load if storage is blocked). */
function countClick(code: string): void {
    if (countedThisLoad.has(code)) return;
    countedThisLoad.add(code);
    try {
        const counted = JSON.parse(localStorage.getItem(COUNTED_KEY) || "[]") as string[];
        if (counted.includes(code)) return;
        localStorage.setItem(COUNTED_KEY, JSON.stringify([...counted, code].slice(-50)));
    } catch {
        // Storage unavailable: counted once for this page load.
    }
    httpsCallable(functions, "trackPromoClick")({ code }).catch((err) => console.warn("Couldn't count promo link visit:", err));
}

/** The saved share-link code, or null if there is none or it's older than the window (in days). */
export function getSavedRefCode(windowDays = 7): string | null {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) || "null") as { code?: string; savedAt?: number } | null;
        const windowMs = windowDays * 24 * 60 * 60 * 1000;
        if (saved?.code && CODE_PATTERN.test(saved.code) && Date.now() - Number(saved.savedAt) < windowMs) return saved.code;
        localStorage.removeItem(KEY);
    } catch {
        // Storage unavailable or unreadable.
    }
    return null;
}

export function clearSavedRefCode(): void {
    try {
        localStorage.removeItem(KEY);
    } catch {
        // Storage unavailable.
    }
}
