import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "eazybuka:hideBalance";

function readHidden(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
        return false;
    }
}

// One shared value for every component showing a balance (header chip,
// dashboard, ...), so hiding it in one place hides it everywhere at once.
let hidden = readHidden();
const listeners = new Set<() => void>();

function setHidden(next: boolean) {
    hidden = next;
    try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
        // Storage blocked (private mode) — the toggle still works for this session.
    }
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    // Keep other open tabs in step too.
    const onStorage = (e: StorageEvent) => {
        if (e.key !== STORAGE_KEY) return;
        hidden = e.newValue === "1";
        listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

/**
 * Show/hide the wallet balance, remembered per device so a hidden balance
 * stays hidden across reloads (e.g. when using the app in public).
 */
export function useBalanceVisibility() {
    const isHidden = useSyncExternalStore(subscribe, () => hidden, () => false);
    const toggle = useCallback(() => setHidden(!hidden), []);
    return { hidden: isHidden, toggle };
}
