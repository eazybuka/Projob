// src/contexts/AuthContext.tsx
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { setErrorReportingUser } from "@/lib/sentry";
import {
    type User,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut as firebaseSignOut,
    createUserWithEmailAndPassword
} from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { toast } from 'sonner';
import { auth, db } from '../config/firebase';
import { flushSync } from 'react-dom';
import { BrandLoader } from "@/components/auth/BrandLoader";

interface AuthContextType {
    user: User | null;
    // Whether users/{uid} exists in Firestore. null when there's no session, or
    // while the check is in flight. A session with no profile doc means a first
    // Google sign-in whose profile (createUserCollections) is still being made,
    // so route guards must not treat it as a fully signed-up user.
    hasProfile: boolean | null;
    loading: boolean;
    /** Re-reads users/{uid} after the auth pages create the profile. */
    refreshProfile: () => Promise<void>;
    signIn: (email: string, password: string) => Promise<void>;
    signUp: (email: string, password: string) => Promise<void>;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (context === undefined) {
        return {
            user: null,
            hasProfile: null,
            loading: false,
            refreshProfile: async () => {},
            signIn: async () => {},
            signUp: async () => {},
            signOut: async () => {},
        };
    }
    return context;
};

interface AuthProviderProps {
    children: ReactNode;
}

export const AuthProvider = ({ children }: AuthProviderProps) => {
    const [user, setUser] = useState<User | null>(null);
    const [hasProfile, setHasProfile] = useState<boolean | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // Listen for auth state changes
        const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
            setErrorReportingUser(firebaseUser?.uid ?? null);
            setUser(firebaseUser);

            // Notify Service Worker of auth state change
            if (navigator.serviceWorker?.controller) {
                navigator.serviceWorker.controller.postMessage(
                    { type: 'authStateChanged', uid: firebaseUser?.uid || null },
                    [new MessageChannel().port2]
                );
            }

            if (firebaseUser) {
                try {
                    const snap = await getDoc(doc(db, "users", firebaseUser.uid));
                    // A profile for the other app (client vs provider) doesn't count:
                    // the auth pages must stay up to explain it, not bounce away.
                    setHasProfile(snap.exists() && snap.data()?.role === "client");
                } catch (error: any) {
                    console.error("Error checking user profile:", error);
                    // Unknown/failed check — don't assume "fully signed up" (that
                    // would bounce an in-progress signup out of the flow); this is
                    // a nav guard, not a security boundary, so the safe default
                    // is to treat it like signup is still in progress.
                    setHasProfile(false);
                }
            } else {
                setHasProfile(null);
            }

            setLoading(false);
        });

        // Cleanup subscription on unmount
        return unsubscribe;
    }, []);

    // An admin deleting the account (account-deletion.ts sets users/{uid}.deleted) doesn't end a
    // session already open: the login stays valid for up to an hour. Watch the profile and sign
    // out the moment it's marked deleted, so a deleted account can't keep using the app.
    const uid = user?.uid;
    useEffect(() => {
        if (!uid) return;
        return onSnapshot(doc(db, "users", uid), (snap) => {
            if (snap.data()?.deleted !== true) return;
            toast.error("This account has been deleted, so you've been signed out.");
            signOut().catch(() => undefined);
        }, () => undefined);
    }, [uid]);

    const refreshProfile = async () => {
        const current = auth.currentUser;
        if (!current) {
            setHasProfile(null);
            return;
        }
        try {
            const snap = await getDoc(doc(db, "users", current.uid));
            setHasProfile(snap.exists() && snap.data()?.role === "client");
        } catch (error) {
            console.error("Error re-checking user profile:", error);
        }
    };

    const signIn = async (email: string, password: string) => {
        try {
            await signInWithEmailAndPassword(auth, email, password);
        } catch (error) {
            console.error('Error signing in:', error);
            throw error;
        }
    };

    const signUp = async (email: string, password: string) => {
        try {
            await createUserWithEmailAndPassword(auth, email, password);
        } catch (error) {
            console.error('Error signing up:', error);
            throw error;
        }
    };

    const signOut = async () => {
        // Drop the user in React first, synchronously. Every Firestore listener
        // keys off useAuth().user, so they all unsubscribe (and signed-in pages
        // unmount) before Firebase forgets the session. Signing out first leaves
        // them listening without auth, and Firestore rejects each one with
        // "Missing or insufficient permissions".
        flushSync(() => {
            setUser(null);
            setHasProfile(null);
        });
        try {
            await firebaseSignOut(auth);
        } catch (error) {
            console.error('Error signing out:', error);
            // Still signed in: put the user back so the app keeps working.
            flushSync(() => setUser(auth.currentUser));
            throw error;
        }
    };

    const value = {
        user,
        hasProfile,
        loading,
        refreshProfile,
        signIn,
        signUp,
        signOut,
    };

    return (
        <AuthContext.Provider value={value}>
            {/* Keep a loader on screen while Firebase restores the session, not a blank page. */}
            {loading ? (
                <div className="flex h-screen justify-center items-center bg-[#FAFAFA]">
                    <BrandLoader size="lg" message="Loading EazyBuka..." />
                </div>
            ) : children}
    </AuthContext.Provider>
);
};