import { useCallback, useEffect, useRef, useState } from "react";
import { GoogleMap, useJsApiLoader, Marker } from "@react-google-maps/api";
import { Button } from "@/components/ui/button.tsx";
import { Loader2, LocateFixed, MapPin } from "lucide-react";
import { getAccuratePosition } from "@/lib/geolocation.ts";
import { reverseGeocode } from "@/lib/utils.ts";

// Keep libraries identical everywhere useJsApiLoader is called, or the loader warns.
const GOOGLE_MAPS_LIBRARIES: ("places" | "geometry")[] = ["places", "geometry"];
const MAP_CONTAINER_STYLE = { width: "100%", height: "260px", borderRadius: "12px" };
const DEFAULT_CENTER = { lat: 9.0765, lng: 7.3986 }; // Abuja fallback

export interface PickedLocation {
    latitude: number;
    longitude: number;
    address: string;
}

interface LocationPickerProps {
    /** Initial pin position, e.g. the user's stored profile location. */
    value?: { latitude: number; longitude: number } | null;
    /** Fires whenever the confirmed pin changes (drag, click, or "use my location"). */
    onChange: (loc: PickedLocation) => void;
    /** Auto-request an accurate GPS fix on mount when there's no `value`. Default true. */
    autoLocateOnMount?: boolean;
    disabled?: boolean;
}

/**
 * Map with a draggable pin so the user can confirm/correct their exact location.
 * Auto-geolocation is only a starting point — on laptops/weak-GPS phones it can be
 * km off, so the pin lets the user place the real spot. Reverse-geocoding (free,
 * Nominatim) shows the address for the current pin.
 */
export function LocationPicker({
    value,
    onChange,
    autoLocateOnMount = true,
    disabled = false,
}: LocationPickerProps) {
    const { isLoaded } = useJsApiLoader({
        googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string,
        libraries: GOOGLE_MAPS_LIBRARIES,
    });

    const [pos, setPos] = useState<{ lat: number; lng: number } | null>(
        value ? { lat: value.latitude, lng: value.longitude } : null
    );
    const [addressText, setAddressText] = useState<string>("");
    const [locating, setLocating] = useState(false);
    const [accuracy, setAccuracy] = useState<number | null>(null);
    const mapRef = useRef<google.maps.Map | null>(null);
    const didAutoLocate = useRef(false);

    // Resolve the address for a coordinate and notify the parent.
    const applyPosition = useCallback(
        async (lat: number, lng: number, acc?: number) => {
            setPos({ lat, lng });
            if (typeof acc === "number") setAccuracy(acc);
            let address = "";
            try {
                const result = await reverseGeocode(lat, lng);
                address = result.formattedAddress;
                setAddressText(address);
            } catch {
                setAddressText("Address unavailable");
            }
            onChange({ latitude: lat, longitude: lng, address });
        },
        [onChange]
    );

    const useMyLocation = useCallback(async () => {
        setLocating(true);
        try {
            const best = await getAccuratePosition({ desiredAccuracyM: 50, timeoutMs: 12000 });
            mapRef.current?.panTo({ lat: best.latitude, lng: best.longitude });
            await applyPosition(best.latitude, best.longitude, best.accuracy);
        } catch {
            // Keep whatever pin we have; user can still drag it manually.
        } finally {
            setLocating(false);
        }
    }, [applyPosition]);

    // On first load with no starting value, try to get an accurate fix.
    useEffect(() => {
        if (!autoLocateOnMount || didAutoLocate.current) return;
        if (value) {
            didAutoLocate.current = true;
            // Resolve address for the provided starting point.
            applyPosition(value.latitude, value.longitude);
            return;
        }
        didAutoLocate.current = true;
        useMyLocation();
    }, [autoLocateOnMount, value, applyPosition, useMyLocation]);

    const onMapLoad = useCallback((map: google.maps.Map) => {
        mapRef.current = map;
    }, []);

    const onMarkerDragEnd = useCallback(
        (e: google.maps.MapMouseEvent) => {
            if (!e.latLng) return;
            applyPosition(e.latLng.lat(), e.latLng.lng());
        },
        [applyPosition]
    );

    if (!isLoaded) {
        return (
            <div className="w-full h-[260px] rounded-xl bg-gray-100 flex items-center justify-center text-sm text-gray-500">
                <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Loading map…
            </div>
        );
    }

    return (
        <div className="space-y-2">
            <GoogleMap
                mapContainerStyle={MAP_CONTAINER_STYLE}
                center={pos ?? DEFAULT_CENTER}
                zoom={pos ? 16 : 11}
                onLoad={onMapLoad}
                onClick={(e) => {
                    if (disabled || !e.latLng) return;
                    applyPosition(e.latLng.lat(), e.latLng.lng());
                }}
                options={{
                    disableDefaultUI: false,
                    zoomControl: true,
                    streetViewControl: false,
                    mapTypeControl: false,
                    fullscreenControl: false,
                    draggableCursor: disabled ? "default" : "crosshair",
                }}
            >
                {pos && (
                    <Marker
                        position={pos}
                        draggable={!disabled}
                        onDragEnd={onMarkerDragEnd}
                        title="Drag to your exact location"
                    />
                )}
            </GoogleMap>

            <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-gray-600 flex items-start gap-1 min-h-[1rem]">
                    <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-gray-500" />
                    <span>
                        {addressText || "Tap the map or drag the pin to set your location"}
                        {accuracy !== null && (
                            <span className="text-gray-400"> · GPS ±{Math.round(accuracy)}m</span>
                        )}
                    </span>
                </p>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={useMyLocation}
                    disabled={disabled || locating}
                >
                    {locating ? (
                        <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                    ) : (
                        <LocateFixed className="w-4 h-4 mr-1" />
                    )}
                    Use my location
                </Button>
            </div>
        </div>
    );
}

export default LocationPicker;
