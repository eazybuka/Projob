/** Where the sign-in and sign-up pages live. "/" is the guest dashboard. */
export const SIGN_IN_PATH = "/sign-in";
export const SIGN_UP_PATH = "/sign-up";

interface FromLocation {
    pathname?: string;
    search?: string;
    hash?: string;
}

/** Router state carried to the auth pages so they can send the visitor back. */
export interface ReturnState {
    from?: FromLocation;
}

/** State that brings the visitor back to `location` after signing in. */
export const returnStateFor = (location: FromLocation): ReturnState => ({
    from: { pathname: location.pathname, search: location.search, hash: location.hash },
});

/**
 * The path to go back to after signing in, query string included (so
 * `/field-experts/book-consultation?id=…` survives the trip). Never an auth
 * page itself, and only same-app paths.
 */
export const returnPathFrom = (state: unknown): string | null => {
    const from = (state as ReturnState | null)?.from;
    const pathname = from?.pathname;
    if (!pathname || !pathname.startsWith("/") || pathname.startsWith("//")) return null;
    if (pathname === SIGN_IN_PATH || pathname === SIGN_UP_PATH || pathname === "/forgot-password") return null;
    return `${pathname}${from?.search || ""}${from?.hash || ""}`;
};
