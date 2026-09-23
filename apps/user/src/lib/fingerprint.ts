import FingerprintJS from "@fingerprintjs/fingerprintjs";

let visitorIdPromise: Promise<string> | null = null;

// Loads once per app session and caches the result — FingerprintJS's own load()
// is already memoized internally, but we also cache the resolved visitorId so
// callers don't re-await the whole agent on every OTP/email action.
export function getVisitorId(): Promise<string> {
    if (!visitorIdPromise) {
        visitorIdPromise = FingerprintJS.load()
            .then((fp) => fp.get())
            .then((result) => result.visitorId)
            .catch(() => ""); // fingerprint is a best-effort signal — never block the actual request on it
    }
    return visitorIdPromise;
}
