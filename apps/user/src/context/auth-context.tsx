// src/contexts/AuthContext.tsx
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
    type User,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut as firebaseSignOut,
    createUserWithEmailAndPassword
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { BrandLoader } from "@/components/auth/BrandLoader";

interface AuthContextType {
    user: User | null;
    // Whether users/{uid} exists in Firestore. null when there's no session, or
    // while the check is in flight. A session with no profile doc means signup
    // (phone OTP / Google) is still in progress — createUserCollections hasn't
    // run yet — so route guards must not treat it as a fully signed-up user.
    hasProfile: boolean | null;
    loading: boolean;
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
                    setHasProfile(snap.exists());
                } catch (error: any) {
                    // permission-denied here is expected/benign: the Google
                    // sign-up flow signs in, reads the profile, then immediately
                    // deletes that transient user (see handleGoogleSignUp) before
                    // the real account is created via phone OTP — this check can
                    // race against that deletion. Anything else is unexpected.
                    if (error?.code !== "permission-denied") {
                        console.error("Error checking user profile:", error);
                    }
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
        try {
            await firebaseSignOut(auth);
        } catch (error) {
            console.error('Error signing out:', error);
            throw error;
        }
    };

    const value = {
        user,
        hasProfile,
        loading,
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