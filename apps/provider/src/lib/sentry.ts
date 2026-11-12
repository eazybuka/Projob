// Error tracking. Off unless VITE_SENTRY_DSN is set (Vercel env / .env.local),
// so local dev and preview builds send nothing until you opt in.
//
// Sentry.init already reports window errors and unhandled promise rejections;
// rootErrorHandlers (passed to createRoot in main.tsx) adds errors thrown while
// React renders, including ones an error boundary catches.
import * as Sentry from "@sentry/react";

const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;

if (dsn) {
    Sentry.init({
        dsn,
        environment: import.meta.env.MODE,
        // All three apps share one Sentry project; filter by this tag.
        initialScope: { tags: { app: "provider" } },
        release: import.meta.env.VITE_APP_VERSION as string | undefined,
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
        // Errors only for now; turn on tracing later if we want performance data.
        tracesSampleRate: 0,
        ignoreErrors: [
            // Browser noise that isn't a bug in the app.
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
 * @param uid The signed-in user's id, or null.
 */
export function setErrorReportingUser(uid: string | null): void {
    if (dsn) Sentry.setUser(uid ? { id: uid } : null);
}
