import { lazy, type ComponentType } from "react";

// Pages are split into separate files that download when first opened (UI-05). If that download
// fails, React shows the error screen. Two real causes:
//  - offline before the service worker has saved the files (first visit, or no service worker):
//    wait for the connection to come back;
//  - a new deploy removed the old files this tab still points to.
// Either way: try again once, and if that fails too, reload the app once (the browser remembers
// a failed page file, and a reload also picks up a new version). Guarded so a real outage can't
// cause a reload loop.
const RELOADED = "eazybuka:reloaded-for-new-version";

const online = () =>
    new Promise<void>((resolve) => {
        if (typeof navigator === "undefined" || navigator.onLine) return resolve();
        window.addEventListener("online", () => resolve(), { once: true });
    });

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function loadPage<T>(load: () => Promise<T>): Promise<T> {
    try {
        const page = await load();
        try { sessionStorage.removeItem(RELOADED); } catch { /* storage blocked */ }
        return page;
    } catch (first) {
        // Offline: wait for the connection. Otherwise give the network a moment.
        if (typeof navigator !== "undefined" && !navigator.onLine) await online();
        else await pause(1000);
        try {
            return await load();
        } catch {
            let reloaded = false;
            try { reloaded = sessionStorage.getItem(RELOADED) === "1"; sessionStorage.setItem(RELOADED, "1"); } catch { reloaded = true; }
            if (!reloaded) {
                window.location.reload();
                return new Promise<T>(() => {}); // the reload replaces this page
            }
            throw first;
        }
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
    return lazy(() => loadPage(load));
}
