import { useEffect, useState } from "react";
import { setErrorReportingUser } from "../lib/sentry";
import { AuthContext } from "./ContextExport";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { auth } from "../config/firebase";



const AuthContextProvider = ({ children }) => {

    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    // Session state is the Firebase SDK's own persisted auth state — no
    // separate cookie needed (a raw ID token in a long-lived cookie outlives
    // the token's real ~1hr validity and isn't checked by anything anyway).
    // `loading` stays true until Firebase resolves the persisted session once,
    // so route guards can wait instead of redirecting on the initial null.
    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (user) => {
            setErrorReportingUser(user?.uid ?? null);
            setUser(user);
            setLoading(false);
        });
        return () => unsubscribe();
    }, []);

    // Sign in function
    const signIn = async (email, password) => {
        try {
            const res = await signInWithEmailAndPassword(auth, email, password);

            // Get the ID token result which contains custom claims
            const idTokenResult = await res.user.getIdTokenResult(true);

            // Admins are recognised only by the `admin` custom claim, the same check the
            // Firestore/Storage rules and Cloud Functions make (grant it with
            // functions/scripts/grant-admin.cjs). Hard-coded accounts and emails used to
            // let people in here whom the rules then refused (any email containing "admin").
            const isAdmin = idTokenResult.claims.admin === true;

            if (!isAdmin) {
                // Sign out the user if they're not an admin
                await signOut(auth);
                throw new Error("You are not authorized as an admin");
            }

            setUser(res.user);
            return res;
        } catch (error) {
            throw new Error(error.message);
        }
    };

    const logOut = async () => {
        try {
            await signOut(auth);
            window.location.href = "/auth/login"
        } catch (error) {
            throw new Error(error.message);
        }
    };



    return (
        <AuthContext.Provider value={{ user, loading, signIn, logOut }}>
            {children}
        </AuthContext.Provider>
    );
};
export default AuthContextProvider;
