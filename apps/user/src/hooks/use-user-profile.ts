import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";

/**
 * The signed-in user's display name and photo, from their Firestore profile
 * first, then Firebase Auth, then an initials avatar. One source so the top
 * bar and the sidebar always show the same picture.
 */
export function useUserProfile(fallbackName = "User") {
    const { user } = useAuth();
    const [profile, setProfile] = useState<{ name: string; photo: string; loaded: boolean }>({ name: "", photo: "", loaded: false });

    useEffect(() => {
        if (!user?.uid) return;
        const unsub = onSnapshot(
            doc(db, "users", user.uid),
            (snap) => {
                const data = snap.data() || {};
                setProfile({
                    name: data.fullName || data.name || data.displayName || "",
                    photo: data.photoURL || data.profileImage || "",
                    loaded: snap.exists(),
                });
            },
            (err) => console.error("Error listening to user profile:", err)
        );
        return () => unsub();
    }, [user?.uid]);

    const displayName = profile.name || user?.displayName || user?.email?.split("@")[0] || fallbackName;
    // Once the profile has loaded it decides: a removed photo stays removed even though the
    // sign-in account may still hold the old link (BUG-068).
    const photo =
        profile.photo ||
        (profile.loaded ? "" : user?.photoURL) ||
        `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=FFDB58&color=000&bold=true`;

    return { displayName, photo };
}
