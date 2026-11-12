import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

// Recent Node versions define their own global localStorage, which is unusable
// unless Node is started with --localstorage-file, and it shadows jsdom's.
// Give tests a plain in-memory one instead.
if (typeof globalThis.localStorage?.getItem !== "function") {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
        setItem: (k: string, v: string) => void data.set(k, String(v)),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: (i: number) => Array.from(data.keys())[i] ?? null,
        get length() {
            return data.size;
        },
    });
}

// Unmount React trees and reset mock state between tests so one test can't leak
// listeners or mock return values into the next.
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});
