import { vi } from "vitest";

/**
 * Give tests a working localStorage. Recent Node versions define their own
 * global localStorage that is unusable without a file, which shadows jsdom's.
 */
export function installMemoryLocalStorage(): void {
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
