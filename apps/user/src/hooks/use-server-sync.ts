import { useCallback, useState } from "react";

/**
 * The app keeps a copy of what it has read on the device, so a list can first appear from that
 * copy (possibly missing the newest items) and fill in when the server answers. This tracks, per
 * listener, whether the server has confirmed it yet, so a page can say "Updating…" next to its
 * figures instead of showing a partial total as if it were final (UI-05). Listeners must pass
 * `{ includeMetadataChanges: true }` so the confirmation arrives even when nothing changed.
 */
export function useServerSync(keys: readonly string[]) {
    const [fromCache, setFromCache] = useState<Record<string, boolean>>(() => Object.fromEntries(keys.map((k) => [k, true])));
    const mark = useCallback((key: string, snap: { metadata: { fromCache: boolean } }) => {
        setFromCache((prev) => (prev[key] === snap.metadata.fromCache ? prev : { ...prev, [key]: snap.metadata.fromCache }));
    }, []);
    return { syncing: Object.values(fromCache).some(Boolean), mark };
}
