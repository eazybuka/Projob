import { useCallback, useState } from "react";

const STORAGE_KEY = "eazybuka:hideBalance";

function readHidden(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
        return false;
    }
}

/**
 * Show/hide the wallet balance, remembered per device so a hidden balance
 * stays hidden across reloads (e.g. when using the app in public).
 */
export function useBalanceVisibility() {
    const [hidden, setHidden] = useState<boolean>(readHidden);

    const toggle = useCallback(() => {
        setHidden((prev) => {
            const next = !prev;
            try {
                localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
            } catch {
                // Storage blocked (private mode) — the toggle still works for this session.
            }
            return next;
        });
    }, []);

    return { hidden, toggle };
}
