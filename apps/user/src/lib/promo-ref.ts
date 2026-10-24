// Promoter share links (spec 0007 §4.4): `?ref=CODE` on any page saves the
// code so checkout can apply it, for the spec's attribution window
// (platform_settings/promoters.attributionWindowDays, 7 days). Storage can be
// missing or blocked (private mode); then the link simply isn't remembered.

const KEY = "eazybuka.promoRef";
const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const CODE_PATTERN = /^[A-Z0-9_-]{3,30}$/;

/** Save `?ref=CODE` from the current URL, if there is a valid one. */
export function captureRefFromUrl(): void {
    try {
        const code = new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase() || "";
        if (CODE_PATTERN.test(code)) localStorage.setItem(KEY, JSON.stringify({ code, savedAt: Date.now() }));
    } catch {
        // Storage unavailable: nothing to remember.
    }
}

/** The saved share-link code, or null if there is none or it's older than the window. */
export function getSavedRefCode(): string | null {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) || "null") as { code?: string; savedAt?: number } | null;
        if (saved?.code && CODE_PATTERN.test(saved.code) && Date.now() - Number(saved.savedAt) < WINDOW_MS) return saved.code;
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
