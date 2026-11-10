import { useSyncExternalStore } from "react";
import type { SearchDoc } from "@/lib/search/search-engine";

// Open state for the app-wide search, so the header, the dashboard hero and the
// keyboard shortcut all drive the same search window.
let state: { open: boolean; initialQuery: string } = { open: false, initialQuery: "" };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openGlobalSearch(initialQuery = "") {
    state = { open: true, initialQuery };
    emit();
}

export function closeGlobalSearch() {
    state = { ...state, open: false };
    emit();
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export function useGlobalSearch() {
    return useSyncExternalStore(subscribe, () => state, () => state);
}

// Recently opened results, kept on this device only.
const RECENT_KEY = "eazybuka:recentSearches";
const RECENT_MAX = 8;
export type RecentItem = Pick<SearchDoc, "id" | "kind" | "title" | "subtitle" | "image" | "href">;

export function readRecentSearches(): RecentItem[] {
    try {
        const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
        return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r.href === "string" && typeof r.title === "string") : [];
    } catch {
        return [];
    }
}

export function writeRecentSearches(items: RecentItem[]) {
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(items.slice(0, RECENT_MAX)));
    } catch {
        // Private mode or storage full: recents are a convenience, so skip quietly.
    }
}

export function rememberSearch(doc: RecentItem): RecentItem[] {
    const item: RecentItem = { id: doc.id, kind: doc.kind, title: doc.title, subtitle: doc.subtitle, image: doc.image, href: doc.href };
    const next = [item, ...readRecentSearches().filter((r) => !(r.id === item.id && r.kind === item.kind))].slice(0, RECENT_MAX);
    writeRecentSearches(next);
    return next;
}
