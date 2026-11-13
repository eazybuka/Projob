import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { z } from "zod";
import { NIGERIAN_STATES } from "@easybuka/shared";
import { db, storage } from "@/config/firebase";
import { compressImage } from "@/lib/compress-image";

// Public profile fields the provider sets on users/{uid}. The syncPublicProfile
// Cloud Function copies them (cleaned) to publicProfiles/{uid}, which is what
// the user app's /providers/:id page shows. Limits match firestore.rules.
export const PUBLIC_BIO_MAX = 500;
export const PUBLIC_PLACE_MAX = 60;

export const publicProfileSchema = z.object({
    publicBio: z.string().trim().max(PUBLIC_BIO_MAX, `Keep your bio to ${PUBLIC_BIO_MAX} characters`),
    publicCity: z.string().trim().max(PUBLIC_PLACE_MAX, `City must be at most ${PUBLIC_PLACE_MAX} characters`),
    publicState: z
        .string()
        .refine((s) => s === "" || (NIGERIAN_STATES as readonly string[]).includes(s), "Choose a state from the list"),
});

export type PublicProfileValues = z.infer<typeof publicProfileSchema>;

/** The form's starting values from the saved users doc. */
export function publicProfileValuesFrom(user: {
    publicBio?: string;
    publicCity?: string;
    publicState?: string;
} | null | undefined): PublicProfileValues {
    return {
        publicBio: user?.publicBio ?? "",
        publicCity: user?.publicCity ?? "",
        publicState: user?.publicState ?? "",
    };
}

/** Save the bio, city and state on users/{uid}. Throws on failure. */
export async function savePublicProfile(uid: string, values: PublicProfileValues): Promise<void> {
    await setDoc(
        doc(db, "users", uid),
        {
            publicBio: values.publicBio.trim(),
            publicCity: values.publicCity.trim(),
            publicState: values.publicState,
            updatedAt: serverTimestamp(),
        },
        { merge: true }
    );
}

const coverRef = (uid: string) => ref(storage, `users/${uid}/profile-cover`);

/** Upload a new cover photo and save its URL. Returns the URL. Throws on failure. */
export async function uploadCoverImage(uid: string, file: File): Promise<string> {
    const target = coverRef(uid);
    await uploadBytes(target, await compressImage(file));
    const url = await getDownloadURL(target);
    await setDoc(doc(db, "users", uid), { coverImage: url, updatedAt: serverTimestamp() }, { merge: true });
    return url;
}

/** Remove the cover photo. A file that's already gone is fine. Throws on other failures. */
export async function removeCoverImage(uid: string): Promise<void> {
    try {
        await deleteObject(coverRef(uid));
    } catch (err) {
        if ((err as { code?: string })?.code !== "storage/object-not-found") throw err;
    }
    await setDoc(doc(db, "users", uid), { coverImage: null, updatedAt: serverTimestamp() }, { merge: true });
}

/** Where buyers see this provider. Set VITE_USER_APP_URL per environment. */
export function publicProfileUrl(uid: string): string {
    const origin = (import.meta.env.VITE_USER_APP_URL || "https://projob-user.vercel.app").replace(/\/+$/, "");
    return `${origin}/providers/${encodeURIComponent(uid)}`;
}
