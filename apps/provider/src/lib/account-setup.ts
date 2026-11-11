import { signOut, type User } from "firebase/auth";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { auth, db, functions } from "@/config/firebase";

// What a provider account needs once Firebase Auth has signed someone in, shared
// by the sign-in and sign-up pages so both behave the same way: Google always
// "just works", whether or not the person has been here before.

export type ProfileOutcome = "existing" | "created";

/** Thrown when the signed-in account can't use this app (wrong role, no profile). */
export class AccountAccessError extends Error {}

/**
 * Checks the signed-in user's profile is a provider account and stamps the sign-in.
 * Signs out and throws AccountAccessError if it isn't usable here.
 */
export async function requireProviderProfile(user: User): Promise<void> {
    const userRef = doc(db, "users", user.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
        await signOut(auth);
        throw new AccountAccessError("We couldn't find an account for this sign-in. Create one to continue.");
    }
    if (snap.data()?.role !== "provider") {
        await signOut(auth);
        throw new AccountAccessError(`${user.email || "This account"} is registered as a customer account, so it can't sign in to the Provider Portal. Use it on the EazyBuka app, or create a provider account with a different email or Google account.`);
    }
    updateDoc(userRef, { lastSignIn: new Date().toISOString() }).catch((err) => {
        console.warn("Could not record lastSignIn:", err);
    });
}

/** Splits a Google display name into first and last name. */
function splitName(displayName: string | null): { firstName: string; lastName: string } {
    const parts = (displayName || "").trim().split(/\s+/).filter(Boolean);
    return {
        firstName: parts[0] || "EazyBuka",
        lastName: parts.slice(1).join(" "),
    };
}

/**
 * After a Google sign-in: use the existing profile, or create one on the spot.
 * Google has already verified the email, so there is nothing else to collect.
 */
export async function finishGoogleSignIn(user: User, referralCode?: string | null): Promise<ProfileOutcome> {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists()) {
        await requireProviderProfile(user);
        return "existing";
    }

    try {
        const createCollections = httpsCallable(functions, "createUserCollections");
        await createCollections({
            ...splitName(user.displayName),
            referralCode: referralCode || null,
            role: "provider",
        });
        return "created";
    } catch (err) {
        // Don't leave a half-made session behind; trying Google again starts clean.
        await signOut(auth).catch(() => {});
        throw err;
    }
}

/** The referral code from a `?ref=` link, if any. */
export function referralFromUrl(search: string): string {
    try {
        return (new URLSearchParams(search).get("ref") || "").trim().toUpperCase().slice(0, 40);
    } catch {
        return "";
    }
}
