import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Button } from "@/components/ui/button.tsx";
import { LocateFixed, MapPin } from "lucide-react";
import { getAccuratePosition } from "@/lib/geolocation.ts";
import { reverseGeocode } from "@/lib/utils.ts";
import { MiniSpinner } from "@/components/ui/mini-spinner";

const DEFAULT_CENTER = { lat: 9.0765, lng: 7.3986 }; // Nigeria fallback (Abuja)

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
 * World-Class Leaflet-powered Location Picker with OpenStreetMap Nigerian LGA & street labels.
 * Allows clicking anywhere on the map or dragging the pin to set the exact service location.
 * Uses Nominatim reverse geocoding to resolve formatted Nigerian addresses.
 */
export function LocationPicker({
    value,
    onChange,
    autoLocateOnMount = true,
    disabled = false,
}: LocationPickerProps) {
    const [pos, setPos] = useState<{ lat: number; lng: number } | null>(
        value ? { lat: value.latitude, lng: value.longitude } : null
    );
    const [addressText, setAddressText] = useState<string>("");
    const [locating, setLocating] = useState(false);
    const [accuracy, setAccuracy] = useState<number | null>(null);

    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapInstanceRef = useRef<L.Map | null>(null);
    const markerRef = useRef<L.Marker | null>(null);
    const didAutoLocate = useRef(false);

    // Custom Draggable Pin Icon
    const createPinIcon = useCallback(() => {
        return L.divIcon({
            className: "custom-location-pin",
            html: `
                <div style="position: relative; display: flex; align-items: center; justify-content: center; transform: translate(-50%, -50%); cursor: grab;">
                    <span style="position: absolute; width: 34px; height: 34px; border-radius: 9999px; background: rgba(245, 158, 11, 0.25); animation: ping 2.5s cubic-bezier(0, 0, 0.2, 1) infinite;"></span>
                    <span style="position: absolute; width: 22px; height: 22px; border-radius: 9999px; background: rgba(245, 158, 11, 0.35);"></span>
                    <div style="position: relative; z-index: 10; width: 34px; height: 34px; border-radius: 9999px; background: linear-gradient(135deg, #FFDB58 0%, #F59E0B 100%); border: 2.5px solid #FFFFFF; box-shadow: 0 4px 14px rgba(0,0,0,0.25); display: flex; align-items: center; justify-content: center; color: #0f172a;">
                        <svg style="width: 17px; height: 17px; fill: currentColor;" viewBox="0 0 24 24">
                            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                        </svg>
                    </div>
                </div>
            `,
            iconSize: [34, 34],
            iconAnchor: [17, 17],
        });
    }, []);

    // Resolve address and notify parent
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

    // Move map and marker to location
    const updateMarkerPosition = useCallback((lat: number, lng: number) => {
        if (!mapInstanceRef.current) return;

        if (!markerRef.current) {
            const marker = L.marker([lat, lng], {
                icon: createPinIcon(),
                draggable: !disabled,
            }).addTo(mapInstanceRef.current);

            marker.on("dragend", () => {
                const newLatLng = marker.getLatLng();
                applyPosition(newLatLng.lat, newLatLng.lng);
            });

            markerRef.current = marker;
        } else {
            markerRef.current.setLatLng([lat, lng]);
        }
    }, [createPinIcon, disabled, applyPosition]);

    // Use GPS Location
    const useMyLocation = useCallback(async () => {
        setLocating(true);
        try {
            const best = await getAccuratePosition({ desiredAccuracyM: 50, timeoutMs: 12000 });
            if (mapInstanceRef.current) {
                mapInstanceRef.current.setView([best.latitude, best.longitude], 16, { animate: true });
            }
            updateMarkerPosition(best.latitude, best.longitude);
            await applyPosition(best.latitude, best.longitude, best.accuracy);
        } catch {
            // Keep existing position
        } finally {
            setLocating(false);
        }
    }, [applyPosition, updateMarkerPosition]);

    // Initialize Leaflet Map
    useEffect(() => {
        if (!mapContainerRef.current || mapInstanceRef.current) return;

        try {
            const initialCenter = pos ? [pos.lat, pos.lng] : [DEFAULT_CENTER.lat, DEFAULT_CENTER.lng];

            const map = L.map(mapContainerRef.current, {
                center: initialCenter as [number, number],
                zoom: pos ? 16 : 12,
                zoomControl: true,
                attributionControl: false,
            });

            // Carto (Voyager) tiles for a clean, minimal basemap
            const cartoKey = (import.meta.env.VITE_CARTO_API_KEY as string | undefined)?.trim();
            L.tileLayer(
                cartoKey
                    ? `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${cartoKey}`
                    : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
                {
                    subdomains: "abcd",
                    maxZoom: 19,
                    attribution: '&copy; <a href="https://carto.com/attributions">CARTO</a>',
                }
            ).addTo(map);

            mapInstanceRef.current = map;

            // If initial position provided, place marker
            if (pos) {
                const marker = L.marker([pos.lat, pos.lng], {
                    icon: createPinIcon(),
                    draggable: !disabled,
                    title: "Drag to exact spot",
                }).addTo(map);

                marker.on("dragend", () => {
                    const newLatLng = marker.getLatLng();
                    applyPosition(newLatLng.lat, newLatLng.lng);
                });

                markerRef.current = marker;
            }

            // Click map to set pin
            map.on("click", (e: L.LeafletMouseEvent) => {
                if (disabled) return;
                const { lat, lng } = e.latlng;
                updateMarkerPosition(lat, lng);
                applyPosition(lat, lng);
            });
        } catch (err) {
            console.warn("LocationPicker Leaflet init error (handled gracefully):", err);
        }

        return () => {
            if (mapInstanceRef.current) {
                mapInstanceRef.current.remove();
                mapInstanceRef.current = null;
                markerRef.current = null;
            }
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Sync value changes if passed dynamically from parent
    useEffect(() => {
        if (!value) return;
        setPos({ lat: value.latitude, lng: value.longitude });
        if (mapInstanceRef.current) {
            mapInstanceRef.current.setView([value.latitude, value.longitude], 16, { animate: true });
            updateMarkerPosition(value.latitude, value.longitude);
        }
    }, [value?.latitude, value?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

    // Auto-locate on first mount if requested
    useEffect(() => {
        if (!autoLocateOnMount || didAutoLocate.current) return;
        didAutoLocate.current = true;

        if (value) {
            applyPosition(value.latitude, value.longitude);
            return;
        }

        useMyLocation();
    }, [autoLocateOnMount, value, applyPosition, useMyLocation]);

    return (
        <div className="space-y-2.5">
            {/* Map Container */}
            <div className="relative w-full h-[280px] sm:h-[320px] rounded-2xl overflow-hidden border border-slate-200/90 shadow-xs bg-slate-100">
                <div
                    ref={mapContainerRef}
                    className="w-full h-full z-10"
                    style={{ minHeight: "260px" }}
                />

                {/* Floating GPS Target Guide */}
                <div className="absolute top-3 left-3 z-20 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-full shadow-xs border border-slate-200/80 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>Tap map or drag pin to your building entrance</span>
                </div>
            </div>

            {/* Address & GPS Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/80 border border-slate-200 text-xs">
                <p className="flex-1 min-w-[200px] text-slate-700 flex items-start gap-1.5 leading-snug">
                    <MapPin className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                    <span>
                        <span className="font-semibold text-slate-900">
                            {addressText || "Tap map or drag pin to set location"}
                        </span>
                        {accuracy !== null && (
                            <span className="text-slate-400 font-medium"> · GPS ±{Math.round(accuracy)}m</span>
                        )}
                    </span>
                </p>

                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-3 rounded-lg border-amber-300 bg-amber-50/80 hover:bg-amber-100 text-amber-900 font-bold text-xs shrink-0 cursor-pointer shadow-2xs"
                    onClick={useMyLocation}
                    disabled={disabled || locating}
                >
                    {locating ? (
                        <MiniSpinner size="xs" className="mr-1.5" />
                    ) : (
                        <LocateFixed className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
                    )}
                    Use My GPS Location
                </Button>
            </div>
        </div>
    );
}

export default LocationPicker;
