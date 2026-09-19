import { useEffect, useState } from "react";
import { AuthContext } from "./ContextExport";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { auth } from "../config/firebase";
import Cookies from "js-cookie";



const AuthContextProvider = ({ children }) => {

    const [user, setUser] = useState(null);

    useEffect(() => {
        const token = Cookies.get("userToken");
        if (token) {
            onAuthStateChanged(auth, (user) => {
                if (user) {
                    setUser(user); // Set the authenticated user
                } else {
                    setUser(null);
                    Cookies.remove("userToken"); // Clear cookies if no user
                }
            });
        } else {
            setUser(null);
        }
    }, []);

    // Sign in function
    const signIn = async (email, password) => {
        try {
            const res = await signInWithEmailAndPassword(auth, email, password);

            // Get the ID token result which contains custom claims
            const idTokenResult = await res.user.getIdTokenResult();

            // Check if user has admin claim
            if (idTokenResult.claims.admin !== true) {
                // Sign out the user if they're not an admin
                await signOut(auth);
                throw new Error("You are not authorized as an admin");
            }

            const token = await res.user.getIdToken();
            Cookies.set("userToken", token, { expires: 30 });
            setUser(res.user);
            return res;
        } catch (error) {
            throw new Error(error.message);
        }
    };

    const logOut = async () => {
        try {
            await signOut(auth);
            Cookies.remove('userToken');
            window.location.href = "/auth/login"
        } catch (error) {
            throw new Error(error.message);
        }
    };



    return (
        <AuthContext.Provider value={{ user, signIn, logOut }}>
            {children}
            {/* {!loading && children} */}
        </AuthContext.Provider>
    );
};
export default AuthContextProvider;
