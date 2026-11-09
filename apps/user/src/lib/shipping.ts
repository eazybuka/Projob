import { useCallback, useEffect, useRef, useState } from "react";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import type { GeoRegion, QuoteShippingResponse } from "@easybuka/shared";
import { db, functions } from "@/config/firebase";
import { reverseGeocode } from "@/lib/utils";

// Checkout delivery quotes (docs/specs/0008-marketplace-shipping-rates.md §4.2).
// The server prices every order (placeProductOrder); this only shows the
// buyer the same numbers before they pay, via the quoteShipping callable.

/**
 * @param s A state or city name as typed.
 * @returns It lowercased, without "state" and punctuation (matches the server).
 */
function normalise(s: string): string {
    return s.toLowerCase().replace(/\bstate\b/g, "").replace(/[^a-z0-9]/g, "");
}

/** The state a saved address names, by code, name or alias. */
export function matchRegion(regions: GeoRegion[], stateText: string): GeoRegion | undefined {
    const name = normalise(stateText || "");
    if (!name) return undefined;
    return regions.find((r) => [r.code, r.name, ...(r.aliases || [])].some((n) => normalise(n) === name));
}

/** The listed city a saved address names, if any. */
export function matchCity(region: GeoRegion | undefined, cityText: string) {
    const name = normalise(cityText || "");
    if (!region || !name) return undefined;
    return region.cities.find((c) => normalise(c.name) === name);
}

/** Active states with their cities, loaded once, sorted by name. */
export function useGeoRegions() {
    const [regions, setRegions] = useState<GeoRegion[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        getDocs(query(collection(db, "geo_regions"), where("isActive", "==", true)))
            .then((snap) => {
                if (cancelled) return;
                setRegions(snap.docs
                    .map((d) => ({ ...(d.data() as GeoRegion), code: d.id }))
                    .sort((a, b) => a.name.localeCompare(b.name)));
            })
            .catch((err) => console.error("Error loading states:", err))
            .finally(() => !cancelled && setLoading(false));
        return () => {
            cancelled = true;
        };
    }, []);

    return { regions, loading };
}

export interface SavedDestination {
    stateCode: string;
    stateName: string;
    cityId: string;
    city: string;
}

/**
 * Where this user's deliveries most likely go: their saved profile address,
 * else the state/city of their synced GPS location. Null until known.
 */
export function useSavedDestination(uid: string | undefined, regions: GeoRegion[]): SavedDestination | null {
    const [place, setPlace] = useState<{ state: string; city: string; stateCode?: string; cityId?: string } | null>(null);

    useEffect(() => {
        if (!uid) return;
        let cancelled = false;
        (async () => {
            try {
                const data = (await getDoc(doc(db, "users", uid))).data() || {};
                if (data.state || data.stateCode) {
                    if (!cancelled) setPlace({ state: data.state || "", city: data.city || "", stateCode: data.stateCode, cityId: data.cityId });
                } else if (data.location?.latitude && data.location?.longitude) {
                    const found = await reverseGeocode(data.location.latitude, data.location.longitude);
                    if (!cancelled) setPlace({ state: found.state, city: found.city || "" });
                }
            } catch (err) {
                console.warn("Could not work out a delivery destination:", err);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [uid]);

    if (!place || regions.length === 0) return null;
    const region = regions.find((r) => r.code === place.stateCode) || matchRegion(regions, place.state);
    if (!region) return null;
    const city = region.cities.find((c) => c.id === place.cityId) || matchCity(region, place.city);
    return { stateCode: region.code, stateName: region.name, cityId: city?.id || "", city: city?.name || place.city };
}

type QuoteItem = { productId: string; variantId: string | null; quantity: number };

/**
 * Ask the server for each seller's delivery fee whenever the cart or the
 * destination changes. Debounced; a slower, older answer never overwrites a newer one.
 */
export function useShippingQuote(opts: {
    items: QuoteItem[];
    stateCode: string;
    cityId: string;
    city: string;
    enabled: boolean;
}) {
    const { items, stateCode, cityId, city, enabled } = opts;
    const [quote, setQuote] = useState<QuoteShippingResponse | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const latest = useRef(0);
    const itemsKey = JSON.stringify(items);

    useEffect(() => {
        if (!enabled || !stateCode || items.length === 0) {
            setQuote(null);
            setLoading(false);
            setError(null);
            return;
        }
        const request = ++latest.current;
        setLoading(true);
        setError(null);
        const timer = setTimeout(async () => {
            try {
                const quoteFn = httpsCallable<
                    { items: QuoteItem[]; address: { stateCode: string; cityId: string; city: string } },
                    QuoteShippingResponse
                >(functions, "quoteShipping");
                const res = await quoteFn({ items, address: { stateCode, cityId, city } });
                if (request === latest.current) setQuote(res.data);
            } catch (err) {
                console.error("quoteShipping error:", err);
                if (request === latest.current) {
                    setQuote(null);
                    setError(err instanceof Error ? err.message : "Couldn't work out delivery fees");
                }
            } finally {
                if (request === latest.current) setLoading(false);
            }
        }, 400);
        return () => clearTimeout(timer);
        // itemsKey stands in for items, which is a new array every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [itemsKey, stateCode, cityId, city, enabled, attempt]);

    const retry = useCallback(() => setAttempt((a) => a + 1), []);
    return { quote, loading, error, retry };
}
