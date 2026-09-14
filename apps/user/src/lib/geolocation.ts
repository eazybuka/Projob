// Accurate geolocation capture.
//
// A single navigator.geolocation.getCurrentPosition() call returns the FIRST
// fix the device produces. On laptops (no GPS) and phones whose GPS hasn't
// locked yet, that first fix comes from Wi-Fi / cell-tower / IP triangulation
// and can be off by kilometres. GPS only converges after a few seconds.
//
// getAccuratePosition() instead watches the position for a short window,
// keeps the reading with the smallest `accuracy` (radius in metres), and
// resolves as soon as the fix is "good enough" (or when the time budget runs
// out). This makes two devices sitting next to each other report coordinates
// that are actually close, instead of one returning a stale coarse fix.

export interface AccuratePosition {
    latitude: number;
    longitude: number;
    accuracy: number; // radius of 68% confidence, in metres (smaller = better)
}

export interface AccuratePositionOptions {
    /** Resolve early once a reading is at least this accurate (metres). Default 50. */
    desiredAccuracyM?: number;
    /** Total time to wait for the fix to converge (ms). Default 12000. */
    timeoutMs?: number;
    /** Reject if the best reading is still worse than this (metres). Default: accept anything. */
    maxAcceptableM?: number;
}

export function getAccuratePosition(
    options: AccuratePositionOptions = {}
): Promise<AccuratePosition> {
    const desiredAccuracyM = options.desiredAccuracyM ?? 50;
    const timeoutMs = options.timeoutMs ?? 12000;
    const maxAcceptableM = options.maxAcceptableM ?? Infinity;

    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("Geolocation is not supported by this browser"));
            return;
        }

        let best: GeolocationPosition | null = null;
        let watchId: number | null = null;
        let settled = false;

        const clear = () => {
            if (watchId !== null) navigator.geolocation.clearWatch(watchId);
            clearTimeout(timer);
        };

        const finish = () => {
            if (settled) return;
            settled = true;
            clear();

            if (best && best.coords.accuracy <= maxAcceptableM) {
                resolve({
                    latitude: best.coords.latitude,
                    longitude: best.coords.longitude,
                    accuracy: best.coords.accuracy,
                });
            } else if (best) {
                reject(
                    new Error(
                        `Could not get an accurate location (best was ~${Math.round(
                            best.coords.accuracy
                        )}m). Please move to an open area and try again.`
                    )
                );
            } else {
                reject(
                    new Error(
                        "Unable to determine your location. Please ensure location services are enabled and try again."
                    )
                );
            }
        };

        const timer = setTimeout(finish, timeoutMs);

        watchId = navigator.geolocation.watchPosition(
            (position) => {
                if (!best || position.coords.accuracy < best.coords.accuracy) {
                    best = position;
                }
                // Good enough — stop early instead of burning the whole budget.
                if (best.coords.accuracy <= desiredAccuracyM) {
                    finish();
                }
            },
            (error) => {
                // Only fail hard if we have nothing yet; if we already have a
                // reading, keep waiting for the timeout to use the best one.
                if (!best && !settled) {
                    settled = true;
                    clear();
                    reject(error);
                }
            },
            { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs }
        );
    });
}
