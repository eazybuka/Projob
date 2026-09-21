import { useEffect, useRef, useState, useCallback } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Compass, ExternalLink, MapPin, Navigation } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";

export type LatLng = { lat: number; lng: number };

interface ProviderTrackingMapProps {
    destination: LatLng;
    destinationAddress?: string;
    initialProviderLocation?: LatLng | null;
    className?: string;
}

export function ProviderTrackingMap({
    destination,
    destinationAddress,
    initialProviderLocation,
    className = "",
}: ProviderTrackingMapProps) {
    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapInstanceRef = useRef<L.Map | null>(null);
    const providerMarkerRef = useRef<L.Marker | null>(null);
    const destinationMarkerRef = useRef<L.Marker | null>(null);
    const polylineRef = useRef<L.Polyline | null>(null);

    const [providerPos, setProviderPos] = useState<LatLng>(
        initialProviderLocation || {
            lat: destination.lat - 0.008,
            lng: destination.lng - 0.008,
        }
    );
    const [etaMinutes, setEtaMinutes] = useState<number | null>(null);
    const [distanceKm, setDistanceKm] = useState<number | null>(null);

    // Watch live provider position if available
    useEffect(() => {
        if (!navigator.geolocation) return;
        const watchId = navigator.geolocation.watchPosition(
            (pos) => {
                const newCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                setProviderPos(newCoords);
            },
            (err) => {
                console.warn("Provider map geolocation:", err.message);
            },
            { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
        );
        return () => navigator.geolocation.clearWatch(watchId);
    }, []);

    // Fetch OSRM driving route between provider and client destination
    const fetchRoute = useCallback(async (start: LatLng, end: LatLng) => {
        try {
            const url = `https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;
            const res = await fetch(url);
            if (!res.ok) throw new Error(`OSRM error: ${res.status}`);
            const data = await res.json();
            if (data.routes && data.routes.length > 0) {
                const route = data.routes[0];
                const coords: [number, number][] = route.geometry.coordinates.map(
                    ([lng, lat]: [number, number]) => [lat, lng]
                );
                if (route.duration) setEtaMinutes(Math.max(1, Math.round(route.duration / 60)));
                if (route.distance) setDistanceKm(Math.round((route.distance / 1000) * 10) / 10);
                return coords;
            }
        } catch (e) {
            console.warn("OSRM route fetch failed, fallback to straight line:", e);
        }
        return [
            [start.lat, start.lng] as [number, number],
            [end.lat, end.lng] as [number, number],
        ];
    }, []);

    // Initialize Map
    useEffect(() => {
        if (!mapContainerRef.current || mapInstanceRef.current) return;

        const map = L.map(mapContainerRef.current, {
            center: [destination.lat, destination.lng],
            zoom: 15,
            zoomControl: false,
        });

        const cartoKey = (import.meta.env.VITE_CARTO_API_KEY as string | undefined)?.trim();
        L.tileLayer(
            cartoKey
                ? `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${cartoKey}`
                : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
            {
                subdomains: "abcd",
                attribution: '&copy; <a href="https://carto.com/attributions">CARTO</a>',
                maxZoom: 19,
            }
        ).addTo(map);

        L.control.zoom({ position: "bottomright" }).addTo(map);

        // Custom Destination Icon (Red/Amber Target Pin)
        const destIcon = L.divIcon({
            className: "custom-dest-pin",
            html: `
                <div style="position: relative; display: flex; align-items: center; justify-content: center;">
                    <div style="position: absolute; width: 36px; height: 36px; border-radius: 9999px; background: rgba(239, 68, 68, 0.25); animation: ping 2s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
                    <div style="width: 32px; height: 32px; border-radius: 9999px; background: linear-gradient(135deg, #ef4444, #b91c1c); color: white; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 12px rgba(0,0,0,0.3); border: 2px solid white;">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                    </div>
                </div>
            `,
            iconSize: [36, 36],
            iconAnchor: [18, 18],
        });

        // Custom Provider Icon (Emerald Van/Vehicle Pin)
        const provIcon = L.divIcon({
            className: "custom-prov-pin",
            html: `
                <div style="position: relative; display: flex; align-items: center; justify-content: center;">
                    <div style="width: 36px; height: 36px; border-radius: 9999px; background: linear-gradient(135deg, #10b981, #047857); color: white; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 14px rgba(16,185,129,0.5); border: 2px solid white;">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>
                    </div>
                </div>
            `,
            iconSize: [36, 36],
            iconAnchor: [18, 18],
        });

        const destMarker = L.marker([destination.lat, destination.lng], { icon: destIcon }).addTo(map);
        if (destinationAddress) {
            destMarker.bindPopup(`<strong>Customer Location:</strong><br/>${destinationAddress}`);
        }
        destinationMarkerRef.current = destMarker;

        const provMarker = L.marker([providerPos.lat, providerPos.lng], { icon: provIcon }).addTo(map);
        providerMarkerRef.current = provMarker;

        mapInstanceRef.current = map;

        // Draw initial route
        fetchRoute(providerPos, destination).then((coords) => {
            if (!mapInstanceRef.current) return;
            const line = L.polyline(coords, {
                color: "#10b981",
                weight: 5,
                opacity: 0.85,
            }).addTo(mapInstanceRef.current);
            polylineRef.current = line;
            mapInstanceRef.current.fitBounds(line.getBounds(), { padding: [50, 50] });
        });

        return () => {
            map.remove();
            mapInstanceRef.current = null;
        };
    }, []);

    // Update markers and route when position changes
    useEffect(() => {
        if (!mapInstanceRef.current) return;

        if (providerMarkerRef.current) {
            providerMarkerRef.current.setLatLng([providerPos.lat, providerPos.lng]);
        }

        fetchRoute(providerPos, destination).then((coords) => {
            if (!mapInstanceRef.current) return;
            if (polylineRef.current) {
                polylineRef.current.setLatLngs(coords);
            }
        });
    }, [providerPos, destination, fetchRoute]);

    const handleRecenter = () => {
        if (!mapInstanceRef.current || !polylineRef.current) return;
        mapInstanceRef.current.fitBounds(polylineRef.current.getBounds(), { padding: [50, 50] });
    };

    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${destination.lat},${destination.lng}`;

    return (
        <div className={`relative w-full rounded-3xl overflow-hidden border border-slate-200 shadow-md ${className}`}>
            {/* Map Canvas */}
            <div ref={mapContainerRef} className="w-full h-72 sm:h-84 md:h-96 z-0" />

            {/* Floating Top Status HUD (Bolt / Uber Driver Style) */}
            <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none z-10">
                <div className="flex items-center gap-2 bg-slate-950/85 backdrop-blur-md text-white px-3.5 py-1.5 rounded-full shadow-lg pointer-events-auto border border-white/10 text-xs">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    <span className="font-bold text-white">
                        {distanceKm != null ? `${distanceKm} km away` : "Navigating"}
                    </span>
                    {etaMinutes != null && (
                        <span className="text-slate-300">· ~{etaMinutes} min</span>
                    )}
                </div>

                <a
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-3 py-1.5 rounded-full shadow-lg pointer-events-auto transition-colors"
                    title="Open in Google Maps Navigation"
                >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Open GPS Nav</span>
                    <ExternalLink className="w-3 h-3 opacity-75" />
                </a>
            </div>

            {/* Destination Address Pill at Bottom */}
            {destinationAddress && (
                <div className="absolute bottom-3 left-3 max-w-[70%] bg-white/95 backdrop-blur-md border border-slate-200 px-3 py-1.5 rounded-xl shadow-md z-10 flex items-center gap-2 text-xs text-slate-800 pointer-events-auto">
                    <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span className="truncate font-medium">{destinationAddress}</span>
                </div>
            )}

            {/* Recenter Button */}
            <Button
                size="icon"
                variant="secondary"
                onClick={handleRecenter}
                className="absolute bottom-3 right-14 w-9 h-9 rounded-xl bg-white/90 hover:bg-white shadow-md z-10 text-slate-700 pointer-events-auto"
                title="Fit Route to Screen"
            >
                <Compass className="w-4 h-4" />
            </Button>
        </div>
    );
}
