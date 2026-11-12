// A small in-memory cache for admin-managed reference data (shipping zones,
// promoter limits, payout policy). Each function instance keeps its own copy
// for a short TTL, so a burst of checkouts reads the settings once instead of
// once per request.
//
// Single-flight: while a value is loading, other callers for the same key wait
// for that load instead of starting their own (no stampede when it expires).
// A failed load isn't cached; the next caller tries again.
//
// Only for data where being up to `ttlMs` stale is fine. Never for balances,
// stock or anything a decision must read fresh (do those in a transaction).
//
// Off against the Firestore emulator (tests change settings mid-run and expect
// the next call to see them), unless a test turns it on with setCacheEnabled.

type Entry = {value?: unknown; expiresAt: number; pending?: Promise<unknown>};

const entries = new Map<string, Entry>();
const STALE_RETRY_MS = 5_000;
let enabledOverride: boolean | null = null;

const enabled = () => enabledOverride ?? !process.env.FIRESTORE_EMULATOR_HOST;

/**
 * @param {string} key What is cached, e.g. "shipping-reference".
 * @param {number} ttlMs How long a loaded value may be served.
 * @param {Function} load Reads the value fresh.
 * @param {number} [now] The current time (tests).
 * @return {Promise<T>} The cached or freshly loaded value.
 */
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>, now = Date.now()): Promise<T> {
  if (!enabled()) return load();
  const hit = entries.get(key);
  if (hit && "value" in hit && hit.expiresAt > now) return hit.value as T;
  if (hit?.pending) return hit.pending as Promise<T>;

  const pending = load().then(
    (value) => {
      entries.set(key, {value, expiresAt: Date.now() + ttlMs});
      return value;
    },
    (err) => {
      // A Firestore blip shouldn't fail checkouts: serve the last good value
      // for a few more seconds and try again then. With nothing to fall back on, fail.
      if (hit && "value" in hit) {
        entries.set(key, {value: hit.value, expiresAt: Date.now() + STALE_RETRY_MS});
        return hit.value as T;
      }
      entries.delete(key);
      throw err;
    },
  );
  entries.set(key, {...(hit || {expiresAt: 0}), pending});
  return pending;
}

/**
 * Forget one key, or everything. For tests, and for code that just wrote the value.
 * @param {string} [key] The key; all keys when omitted.
 */
export function clearCache(key?: string): void {
  if (key) entries.delete(key);
  else entries.clear();
}

/**
 * Force the cache on or off (tests); null goes back to the default.
 * @param {boolean | null} on Whether to cache.
 */
export function setCacheEnabled(on: boolean | null): void {
  enabledOverride = on;
}
