// Error tracking. Off unless VITE_SENTRY_DSN is set (Vercel env / .env.local).
// Sentry.init reports window errors and unhandled rejections; rootErrorHandlers
// (passed to createRoot in main.jsx) adds errors thrown while React renders.
import * as Sentry from "@sentry/react";

const dsn = import.meta.env.VITE_SENTRY_DSN;

if (dsn) {
    Sentry.init({
        dsn,
        environment: import.meta.env.MODE,
        // All three apps share one Sentry project; filter by this tag.
        initialScope: { tags: { app: "admin" } },
        release: import.meta.env.VITE_APP_VERSION,
        // Send the error and stack trace only: no user details, cookies, headers,
        // request bodies or URL query strings (they can hold payment or KYC data).
        // The user id set on sign-in is enough to find who hit an error.
        dataCollection: {
            userInfo: false,
            cookies: false,
            httpHeaders: false,
            httpBodies: [],
            urlQueryParams: false,
        },
        tracesSampleRate: 0,
        ignoreErrors: [
            "ResizeObserver loop limit exceeded",
            "ResizeObserver loop completed with undelivered notifications",
            /Failed to fetch dynamically imported module/,
            /Load failed/,
        ],
    });
}

export const rootErrorHandlers = dsn ? {
    onUncaughtError: Sentry.reactErrorHandler(),
    onCaughtError: Sentry.reactErrorHandler(),
} : {};

/**
 * Tag reports with who saw them (id only), or clear it on sign-out.
 * @param {string | null} uid The signed-in admin's id, or null.
 */
export function setErrorReportingUser(uid) {
    if (dsn) Sentry.setUser(uid ? { id: uid } : null);
}
