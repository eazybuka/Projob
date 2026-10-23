import { doc, updateDoc, setDoc, GeoPoint } from "firebase/firestore";
import { db } from "@/config/firebase";
import { getAccuratePosition } from "@/lib/geolocation";

const MIN_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes minimum between Firestore writes
const SIGNIFICANT_MOVE_METERS = 80; // 80 metres threshold to count as meaningful displacement
const MAX_STALE_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes max before forced refresh

function calculateDistanceMeters(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
): number {
    const R = 6371000; // Earth radius in metres
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((lat1 * Math.PI) / 180) *
            Math.cos((lat2 * Math.PI) / 180) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

let isSyncInProgress = false;

interface SyncLocationOptions {
    userId: string;
    force?: boolean;
}

/**
 * Optimally and non-blockingly synchronizes the provider's current GPS location to Firestore.
 * Throttles writes using time-gating and distance-filtering to avoid slowing down the app or wasting quota.
 */
export async function syncProviderLocation({
    userId,
    force = false,
}: SyncLocationOptions): Promise<void> {
    if (!userId || typeof window === "undefined" || !navigator.geolocation) {
        return;
    }

    if (isSyncInProgress) {
        return;
    }

    const timeKey = `eazybuka_provider_loc_time_${userId}`;
    const latKey = `eazybuka_provider_loc_lat_${userId}`;
    const lngKey = `eazybuka_provider_loc_lng_${userId}`;

    // Fast check: check if permission is already explicitly denied
    try {
        if ("permissions" in navigator) {
            const perm = await navigator.permissions.query({
                name: "geolocation" as PermissionName,
            });
            if (perm.state === "denied") {
                return;
            }
        }
    } catch (_) {
        // Permissions API query unsupported on some older WebViews — proceed safely
    }

    // Time-based throttle: skip if synced recently unless forced
    const lastSyncTimeStr = sessionStorage.getItem(timeKey);
    const lastSyncTime = lastSyncTimeStr ? Number(lastSyncTimeStr) : 0;
    const now = Date.now();

    if (!force && lastSyncTime && now - lastSyncTime < MIN_SYNC_INTERVAL_MS) {
        return;
    }

    isSyncInProgress = true;

    try {
        // Fast convergence: up to 7s with 65m accuracy threshold
        let pos: { latitude: number; longitude: number; accuracy: number };

        try {
            pos = await getAccuratePosition({
                desiredAccuracyM: 65,
                timeoutMs: 7000,
            });
        } catch (_) {
            // Fallback to standard one-shot getCurrentPosition with maximumAge cache allowance
            pos = await new Promise((resolve, reject) => {
                navigator.geolocation.getCurrentPosition(
                    (p) =>
                        resolve({
                            latitude: p.coords.latitude,
                            longitude: p.coords.longitude,
                            accuracy: p.coords.accuracy,
                        }),
                    (err) => reject(err),
                    { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
                );
            });
        }

        const { latitude, longitude, accuracy } = pos;
        if (!latitude || !longitude || isNaN(latitude) || isNaN(longitude)) {
            return;
        }

        // Distance-based throttle: if provider hasn't moved > 80m and it's not stale (>30min), avoid write
        const lastLatStr = sessionStorage.getItem(latKey);
        const lastLngStr = sessionStorage.getItem(lngKey);
        if (!force && lastLatStr && lastLngStr) {
            const lastLat = Number(lastLatStr);
            const lastLng = Number(lastLngStr);
            if (!isNaN(lastLat) && !isNaN(lastLng)) {
                const distanceMeters = calculateDistanceMeters(lastLat, lastLng, latitude, longitude);
                if (distanceMeters < SIGNIFICANT_MOVE_METERS && now - lastSyncTime < MAX_STALE_INTERVAL_MS) {
                    sessionStorage.setItem(timeKey, now.toString());
                    return;
                }
            }
        }

        // Commit optimal write to Firestore users doc
        const userDocRef = doc(db, "users", userId);
        await updateDoc(userDocRef, {
            location: new GeoPoint(latitude, longitude),
            coordinates: {
                latitude,
                longitude,
            },
            locationAccuracy: Math.round(accuracy || 0),
            locationUpdatedAt: new Date().toISOString(),
            locationEnabled: true,
        });

        // Also update activeProviders with merge
        await setDoc(
            doc(db, "activeProviders", userId),
            {
                location: new GeoPoint(latitude, longitude),
                coordinates: {
                    latitude,
                    longitude,
                },
                locationAccuracy: Math.round(accuracy || 0),
                locationUpdatedAt: new Date().toISOString(),
                isOnline: true,
            },
            { merge: true }
        ).catch(() => {});

        // Store sync state in session storage
        sessionStorage.setItem(timeKey, now.toString());
        sessionStorage.setItem(latKey, latitude.toString());
        sessionStorage.setItem(lngKey, longitude.toString());
    } catch (err: any) {
        // Silent fail on permission denial or temporary position unavailability
    } finally {
        isSyncInProgress = false;
    }
}
