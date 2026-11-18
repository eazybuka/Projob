import { httpsCallable as firebaseCallable, type Functions, type HttpsCallable, type HttpsCallableOptions } from "firebase/functions";

// Every call to the backend goes through here (PERF-03, BUG-065). When the connection is gone,
// Firebase reports a bare "internal" (or "unavailable" / "deadline-exceeded"), which forms then
// showed as is: a buyer pressing "Pay" offline saw "internal". Those become a plain message that
// says nothing was sent. A real reason from the server is passed on unchanged (a server crash
// arrives as "INTERNAL", upper case, and is left alone too).
export const CONNECTION_MESSAGE = "You're offline or your connection dropped, so nothing was sent. Check your connection and try again.";

const GENERIC = new Set(["internal", "unavailable", "deadline-exceeded"]);

export function isConnectionFailure(error: unknown): boolean {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const message = (error as { message?: unknown } | null)?.message;
    return offline || (typeof message === "string" && GENERIC.has(message));
}

/** The error a form should show: the connection message for a connection failure, else unchanged. */
export function friendlyCallableError(error: unknown): unknown {
    if (!isConnectionFailure(error)) return error;
    const original = error as { code?: string; details?: unknown } | null;
    return Object.assign(new Error(CONNECTION_MESSAGE), {
        code: original?.code || "functions/unavailable",
        details: original?.details,
        cause: error,
    });
}

/** Same as firebase/functions' httpsCallable, with connection failures explained. */
export function httpsCallable<RequestData = unknown, ResponseData = unknown>(
    functions: Functions,
    name: string,
    options?: HttpsCallableOptions
): HttpsCallable<RequestData, ResponseData> {
    const call = firebaseCallable<RequestData, ResponseData>(functions, name, options);
    const wrapped = async (data?: RequestData | null) => {
        try {
            return await call(data);
        } catch (error) {
            throw friendlyCallableError(error);
        }
    };
    return Object.assign(wrapped, { stream: (call as { stream?: unknown }).stream }) as HttpsCallable<RequestData, ResponseData>;
}
