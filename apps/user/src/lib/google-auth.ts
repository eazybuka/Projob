import { GoogleAuthProvider, getRedirectResult, signInWithPopup, signInWithRedirect, type User } from "firebase/auth";
import { auth } from "@/config/firebase";

// Google sign-in for the auth pages. Phones and tablets get a full-page
// redirect, since their browsers (and in-app browsers) often block popups;
// desktop gets a popup, falling back to a redirect if it's blocked.
//
// Safari, Firefox and recent Chrome block the cross-site storage a redirect
// needs unless authDomain is this site's own host, with /__/auth/* proxied to
// Firebase (vercel.json rewrite + VITE_FIREBASE_AUTH_DOMAIN). Until that's
// set, phones keep the popup rather than a redirect that comes back signed out.

const RETURN_TO_KEY = "googleAuthReturnTo";

/** True on a phone or tablet when redirects can work here. */
export function shouldRedirectForGoogle(): boolean {
    const ua = navigator.userAgent;
    const phoneOrTablet = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)
        // iPadOS 13+ reports itself as a Mac; only the iPad has a touch screen.
        || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    return phoneOrTablet && auth.config.authDomain === window.location.host;
}

/**
 * Starts Google sign-in. Resolves with the user after a popup, or null when
 * the page is leaving for Google: the user then comes back through
 * takeGoogleRedirectResult() when this page loads again. returnTo is kept for
 * the trip, since router state doesn't survive it.
 */
export async function signInWithGoogle(returnTo?: string): Promise<User | null> {
    const provider = new GoogleAuthProvider();
    if (!shouldRedirectForGoogle()) {
        try {
            return (await signInWithPopup(auth, provider)).user;
        } catch (e) {
            if ((e as { code?: string }).code !== "auth/popup-blocked") throw e;
        }
    }
    try {
        if (returnTo) sessionStorage.setItem(RETURN_TO_KEY, returnTo);
    } catch {
        // Storage blocked: they land on the default page instead.
    }
    await signInWithRedirect(auth, provider);
    return null;
}

/** The user back from a Google redirect, or null if this load isn't one. */
export async function takeGoogleRedirectResult(): Promise<User | null> {
    try {
        return (await getRedirectResult(auth))?.user ?? null;
    } finally {
        try {
            sessionStorage.removeItem(RETURN_TO_KEY);
        } catch {
            // Nothing stored.
        }
    }
}

/** The returnTo saved before a redirect, read once when the page mounts. */
export function peekGoogleReturnTo(): string | null {
    try {
        return sessionStorage.getItem(RETURN_TO_KEY);
    } catch {
        return null;
    }
}
