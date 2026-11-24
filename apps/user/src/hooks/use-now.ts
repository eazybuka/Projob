import { useEffect, useState } from "react";

/** The current time, updated every `intervalMs` (for countdowns). Pass 0 to stop ticking. */
export function useNow(intervalMs = 1000): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!intervalMs) return;
        const id = window.setInterval(() => setNow(Date.now()), intervalMs);
        return () => window.clearInterval(id);
    }, [intervalMs]);
    return now;
}
