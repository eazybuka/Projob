// Products the shopper opened recently, newest first. Kept on the device
// (localStorage, works for guests) and, when signed in, in
// users/{uid}/recentlyViewed/products so it follows them to other devices.
// Only product ids are stored: prices and stock are always read fresh.
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/config/firebase";

export const MAX_RECENT = 30;
const KEY = "eb.recentlyViewed";

export interface RecentEntry {
    id: string;
    /** When it was last viewed, ms since epoch. */
    at: number;
}

function isEntry(e: unknown): e is RecentEntry {
    return !!e && typeof (e as RecentEntry).id === "string" && typeof (e as RecentEntry).at === "number";
}

/**
 * Merge lists of views: one entry per product (its latest view), newest first, at most MAX_RECENT.
 */
export function mergeRecent(...lists: RecentEntry[][]): RecentEntry[] {
    const latest = new Map<string, number>();
    for (const list of lists) {
        for (const e of list) {
            if (!isEntry(e) || !e.id) continue;
            latest.set(e.id, Math.max(latest.get(e.id) ?? 0, e.at));
        }
    }
    return [...latest.entries()]
        .map(([id, at]) => ({ id, at }))
        .sort((a, b) => b.at - a.at)
        .slice(0, MAX_RECENT);
}

export function loadLocalRecent(): RecentEntry[] {
    try {
        const raw = localStorage.getItem(KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list.filter(isEntry) : [];
    } catch {
        return [];
    }
}

function saveLocalRecent(list: RecentEntry[]): void {
    try {
        localStorage.setItem(KEY, JSON.stringify(list));
    } catch (err) {
        console.warn("Could not save recently viewed items on this device:", err);
    }
}

const remoteRef = (uid: string) => doc(db, "users", uid, "recentlyViewed", "products");

/** This device's list merged with the account's (when signed in). Never throws. */
export async function loadRecent(uid: string | null): Promise<RecentEntry[]> {
    const local = loadLocalRecent();
    if (!uid) return local;
    try {
        const snap = await getDoc(remoteRef(uid));
        const remote = snap.data()?.items;
        return mergeRecent(local, Array.isArray(remote) ? remote.filter(isEntry) : []);
    } catch (err) {
        console.warn("Could not load recently viewed items:", err);
        return local;
    }
}

/** Record that a product was viewed, on the device and (signed in) the account. Never throws. */
export async function recordView(productId: string, uid: string | null, now = Date.now()): Promise<void> {
    if (!productId) return;
    const local = mergeRecent([{ id: productId, at: now }], loadLocalRecent());
    saveLocalRecent(local);
    if (!uid) return;
    try {
        const merged = mergeRecent(local, await loadRecent(uid));
        await setDoc(remoteRef(uid), { items: merged, updatedAt: serverTimestamp() });
    } catch (err) {
        console.warn("Could not sync recently viewed items:", err);
    }
}
