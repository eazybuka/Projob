import { useEffect, useRef } from "react";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/config/firebase";
import type { Order } from "@/pages/bookings/bookings.tsx";

/**
 * useProviderLocationTracker
 *
 * Call this hook on the provider side when orderStatus === "provider_en_route".
 * It uses the browser Geolocation API to watch the provider's position and
 * writes { orderId, providerId, userId, lat, lng, active, updatedAt } to
 * liveLocations/{orderId} every time the position changes (or at minimum every ~10 seconds).
 *
 * The client's onSnapshot listener on liveLocations/{orderId} picks up every write
 * automatically, moving the blue pin on their map in realtime.
 */
export function useProviderLocationTracker(
    order: (Order & { statusHistory?: Record<string, any> }) | null | undefined,
    active: boolean
) {
    const watchIdRef = useRef<number | null>(null);

    useEffect(() => {
        const orderId = order?.id || order?.trackOrderId;
        const userId = order?.userId;
        const providerId = order?.providerId;

        if (!active || !orderId || !userId || !providerId) return;

        if (!navigator.geolocation) {
            console.warn("Geolocation is not supported by this browser.");
            return;
        }

        const locRef = doc(db, "liveLocations", orderId);

        const publishLocation = async (position: GeolocationPosition) => {
            const { latitude, longitude, accuracy, heading, speed } = position.coords;
            // Only skip wildly inaccurate fixes (> 2500m); accept fixes indoors and on laptops
            if (accuracy > 2500) {
                console.warn(`Skipping extremely coarse location fix (~${Math.round(accuracy)}m)`);
                return;
            }
            try {
                const updatePayload: Record<string, any> = {
                    orderId,
                    providerId,
                    userId,
                    lat: latitude,
                    lng: longitude,
                    accuracy: Math.round(accuracy || 0),
                    active: true,
                    updatedAt: serverTimestamp(),
                };
                if (typeof heading === "number" && !isNaN(heading)) {
                    updatePayload.heading = heading;
                }
                if (typeof speed === "number" && !isNaN(speed)) {
                    updatePayload.speed = speed;
                }
                await setDoc(locRef, updatePayload, { merge: true });
            } catch (err) {
                console.error("Failed to update provider location in liveLocations:", err);
            }
        };

        // Fire an immediate one-off location check
        navigator.geolocation.getCurrentPosition(
            publishLocation,
            (err) => console.warn("Initial geolocation check warning:", err.message),
            { enableHighAccuracy: true, timeout: 10_000, maximumAge: 10_000 }
        );

        // watchPosition fires every time the device moves
        watchIdRef.current = navigator.geolocation.watchPosition(
            publishLocation,
            (error) => {
                console.error("Geolocation watch error:", error.message);
            },
            {
                enableHighAccuracy: true,  // GPS accuracy
                maximumAge: 5_000,
                timeout: 15_000,
            }
        );

        return () => {
            // Stop watching when component unmounts or active becomes false
            if (watchIdRef.current !== null) {
                navigator.geolocation.clearWatch(watchIdRef.current);
                watchIdRef.current = null;
            }

            // Mark inactive in liveLocations
            setDoc(
                locRef,
                {
                    orderId,
                    providerId,
                    userId,
                    active: false,
                    updatedAt: serverTimestamp(),
                },
                { merge: true }
            ).catch(() => {});
        };
    }, [order?.id, order?.trackOrderId, order?.userId, order?.providerId, active]);
}