import { useEffect, useRef } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/config/firebase";

/**
 * useProviderLocationTracker
 *
 * Call this hook on the provider side when orderStatus === "provider_en_route".
 * It uses the browser Geolocation API to watch the provider's position and
 * writes { latitude, longitude } to orders/{orderId}.providerLocation every time
 * the position changes (or at minimum every ~10 seconds via watchPosition).
 *
 * The client's onSnapshot listener on the same order doc picks up every write
 * automatically, moving the blue pin on their map in realtime.
 *
 * Usage in your provider OrderDetailsPage:
 *
 *   useProviderLocationTracker(
 *     order.trackOrderId,
 *     order.orderStatus === "provider_en_route"   // only track when en route
 *   );
 *
 * The hook cleans up (stops watching + clears Firestore) automatically when
 * the component unmounts or when `active` becomes false.
 */
export function useProviderLocationTracker(orderId: string | undefined, active: boolean) {
    const watchIdRef = useRef<number | null>(null);

    useEffect(() => {
        if (!active || !orderId) return;

        if (!navigator.geolocation) {
            console.warn("Geolocation is not supported by this browser.");
            return;
        }
console.log("the credebtialssss...", orderId , active)
        const orderRef = doc(db, "orders", orderId);

        // watchPosition fires immediately with the current position,
        // then again every time the device moves (or ~10s on desktop).
        watchIdRef.current = navigator.geolocation.watchPosition(
            async (position) => {
                const { latitude, longitude, accuracy } = position.coords;
                // Ignore coarse fixes (Wi-Fi/cell/IP) so the client's live map
                // doesn't jump kilometres away from where the provider really is.
                if (accuracy > 200) {
                    console.warn(`Skipping coarse location fix (~${Math.round(accuracy)}m)`);
                    return;
                }
                try {
                    await updateDoc(orderRef, {
                        providerLocation: { latitude, longitude },

                    });
                    console.log("sent!!!!!!")

                } catch (err) {
                    console.error("Failed to update provider location:", err);
                }
            },
            (error) => {
                console.error("Geolocation error:", error.message);
            },
            {
                enableHighAccuracy: true,  // GPS accuracy
                maximumAge: 10_000,        // accept cached position up to 10s old
                timeout: 15_000,           // fail if no position within 15s
            }
        );

        return () => {
            // Stop watching when component unmounts or active becomes false
            if (watchIdRef.current !== null) {
                navigator.geolocation.clearWatch(watchIdRef.current);
                watchIdRef.current = null;
            }

            // Clear providerLocation from Firestore so the map hides on client
            updateDoc(doc(db, "orders", orderId), {
                providerLocation: null,
            }).catch(() => {});
        };
    }, [orderId, active]);
}