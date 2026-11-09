import { collection, doc, getDocs, query, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "@/config/firebase";

export const STORE_NAME_MIN = 2;
export const STORE_NAME_MAX = 60;

/** An error message for a store name, or null when it's fine. */
export function storeNameError(name: string): string | null {
    const trimmed = name.trim();
    if (trimmed.length < STORE_NAME_MIN) return "Enter your store name (at least 2 characters)";
    if (trimmed.length > STORE_NAME_MAX) return `Store name must be at most ${STORE_NAME_MAX} characters`;
    return null;
}

/**
 * Save the seller's store name and show it on every listing they already have.
 * Product docs copy the seller name, so they are updated in batches.
 */
export async function saveStoreName(uid: string, name: string): Promise<void> {
    const businessName = name.trim();
    await updateDoc(doc(db, "users", uid), { businessName });

    const snap = await getDocs(query(collection(db, "products"), where("providerId", "==", uid)));
    const stale = snap.docs.filter((d) => d.data().providerName !== businessName);
    for (let i = 0; i < stale.length; i += 400) {
        const batch = writeBatch(db);
        stale.slice(i, i + 400).forEach((d) => batch.update(d.ref, { providerName: businessName }));
        await batch.commit();
    }
}
