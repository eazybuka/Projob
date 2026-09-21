import { useEffect, useRef, useState, useCallback } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";
import { Compass, Clock, ShieldCheck, Radio, Layers } from "lucide-react";

export type LatLng = { lat: number; lng: number };

interface LiveTrackingMapProps {
    orderId: string;
    destination: LatLng;
    destinationAddress?: string;
    initialProvider?: LatLng | null;
    className?: string;
}

// Calculate bearing angle between two LatLng points in degrees (0 = North, 90 = East)
function calculateBearing(start: LatLng, end: LatLng): number {
    const startLat = (start.lat * Math.PI) / 180;
    const startLng = (start.lng * Math.PI) / 180;
    const endLat = (end.lat * Math.PI) / 180;
    const endLng = (end.lng * Math.PI) / 180;
    const dLng = endLng - startLng;

    const y = Math.sin(dLng) * Math.cos(endLat);
    const x =
        Math.cos(startLat) * Math.sin(endLat) -
        Math.sin(startLat) * Math.cos(endLat) * Math.cos(dLng);
    const brng = (Math.atan2(y, x) * 180) / Math.PI;
    return (brng + 360) % 360;
}

// Great circle distance in meters
function calculateDistanceMeters(p1: LatLng, p2: LatLng): number {
    const R = 6371e3;
    const φ1 = (p1.lat * Math.PI) / 180;
    const φ2 = (p2.lat * Math.PI) / 180;
    const Δφ = ((p2.lat - p1.lat) * Math.PI) / 180;
    const Δλ = ((p2.lng - p1.lng) * Math.PI) / 180;

    const a =
        Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
        Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

export type MapStyleKey = "osm" | "esri" | "carto";

export interface MapStyleOption {
    id: MapStyleKey;
    label: string;
    description: string;
    icon: string;
    url: (cartoKey?: string) => string;
    subdomains?: string;
    maxZoom: number;
    attribution: string;
}

const MAP_STYLES: Record<MapStyleKey, MapStyleOption> = {
    osm: {
        id: "osm",
        label: "Detailed Places & LGAs",
        description: "Full local coverage: States, LGAs, towns, districts & streets",
        icon: "📍",
        url: () => "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        subdomains: "abc",
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
    esri: {
        id: "esri",
        label: "Administrative (World Street)",
        description: "Official LGA boundaries, major roads & landmarks",
        icon: "🏛️",
        url: () => "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
        maxZoom: 19,
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ',
    },
    carto: {
        id: "carto",
        label: "Minimal Clean (Carto)",
        description: "Soft pastel background with muted text",
        icon: "🎨",
        url: (cartoKey) =>
            cartoKey
                ? `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${cartoKey}`
                : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
        subdomains: "abcd",
        maxZoom: 19,
        attribution: '&copy; <a href="https://carto.com/attributions">CARTO</a>',
    },
};

export function LiveTrackingMap({
    orderId,
    destination,
    destinationAddress,
    initialProvider,
    className = "",
}: LiveTrackingMapProps) {
    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapInstanceRef = useRef<L.Map | null>(null);
    const activeTileLayerRef = useRef<L.TileLayer | null>(null);
    const providerMarkerRef = useRef<L.Marker | null>(null);
    const destinationMarkerRef = useRef<L.Marker | null>(null);
    const routePolylineRef = useRef<L.Polyline | null>(null);
    const routeOutlineRef = useRef<L.Polyline | null>(null);

    // Coordinate & animation refs
    const currentPosRef = useRef<LatLng | null>(initialProvider ?? null);
    const prevPosRef = useRef<LatLng | null>(null);
    const currentHeadingRef = useRef<number>(0);
    const animFrameRef = useRef<number | null>(null);
    const hasFittedBoundsRef = useRef(false);
    const lastRouteFetchRef = useRef<number>(0);

    // Live display state
    const [etaMinutes, setEtaMinutes] = useState<number | null>(null);
    const [distanceKm, setDistanceKm] = useState<number | null>(null);
    const [speedKmH, setSpeedKmH] = useState<number>(0);
    const [movementStatus, setMovementStatus] = useState<"moving" | "traffic" | "arrived" | "waiting">("waiting");
    const [lastUpdatedText, setLastUpdatedText] = useState<string>("Connecting live feed...");
    const [isMapReady, setIsMapReady] = useState(false);
    const [currentStyle, setCurrentStyle] = useState<MapStyleKey>("carto");
    const [isLayersMenuOpen, setIsLayersMenuOpen] = useState(false);

    // Switch map tile style on the fly
    const handleSelectStyle = useCallback((styleKey: MapStyleKey) => {
        if (!mapInstanceRef.current) return;
        const style = MAP_STYLES[styleKey];
        if (activeTileLayerRef.current) {
            mapInstanceRef.current.removeLayer(activeTileLayerRef.current);
        }
        const cartoKey = (import.meta.env.VITE_CARTO_API_KEY as string | undefined)?.trim();
        const newLayer = L.tileLayer(style.url(cartoKey), {
            subdomains: style.subdomains || "abc",
            maxZoom: style.maxZoom,
            attribution: style.attribution,
        }).addTo(mapInstanceRef.current);
        newLayer.bringToBack();
        activeTileLayerRef.current = newLayer;
        setCurrentStyle(styleKey);
        setIsLayersMenuOpen(false);
    }, []);

    // ─────────────────────────────────────────────────────────────────────────
    // 1. Initialize Leaflet Map
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        if (!mapContainerRef.current || mapInstanceRef.current) return;

        const initialCenter: [number, number] = initialProvider
            ? [initialProvider.lat, initialProvider.lng]
            : [destination.lat, destination.lng];

        const map = L.map(mapContainerRef.current, {
            center: initialCenter,
            zoom: 14,
            zoomControl: false, // We render modern custom controls
            attributionControl: false,
        });

        // Initialize with selected style (OSM default for full LGAs & local places)
        const initialStyle = MAP_STYLES[currentStyle];
        const cartoKey = (import.meta.env.VITE_CARTO_API_KEY as string | undefined)?.trim();
        const tileLayer = L.tileLayer(initialStyle.url(cartoKey), {
            subdomains: initialStyle.subdomains || "abc",
            maxZoom: initialStyle.maxZoom,
            attribution: initialStyle.attribution,
        }).addTo(map);
        activeTileLayerRef.current = tileLayer;

        // Destination Marker (Pulsating Bolt-style Target Pin)
        const destIcon = L.divIcon({
            className: "custom-dest-pin",
            html: `
                <div class="relative flex items-center justify-center -translate-x-1/2 -translate-y-1/2">
                    <span class="absolute w-10 h-10 rounded-full bg-emerald-500/25 animate-ping"></span>
                    <span class="absolute w-6 h-6 rounded-full bg-emerald-500/30"></span>
                    <div class="relative z-10 w-7 h-7 rounded-full bg-emerald-600 border-2 border-white shadow-lg flex items-center justify-center text-white">
                        <svg class="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                        </svg>
                    </div>
                </div>
            `,
            iconSize: [28, 28],
            iconAnchor: [14, 14],
        });

        destinationMarkerRef.current = L.marker([destination.lat, destination.lng], {
            icon: destIcon,
            title: destinationAddress || "Destination",
        }).addTo(map);

        destinationMarkerRef.current.bindPopup(`
            <div style="font-family: sans-serif; min-width: 160px; padding: 2px;">
                <div style="font-size: 11px; font-weight: 700; color: #059669; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 2px;">
                    Service Destination
                </div>
                <div style="font-size: 13px; font-weight: 600; color: #0f172a; margin-bottom: 4px;">
                    ${destinationAddress || "Client Location"}
                </div>
                <div style="font-size: 11px; color: #64748b;">
                    Lat: ${destination.lat.toFixed(4)}, Lng: ${destination.lng.toFixed(4)}
                </div>
            </div>
        `);

        if (destinationAddress) {
            destinationMarkerRef.current.bindTooltip(destinationAddress, {
                direction: "top",
                offset: [0, -14],
            });
        }

        mapInstanceRef.current = map;
        setIsMapReady(true);

        return () => {
            if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
            map.remove();
            mapInstanceRef.current = null;
        };
    }, [destination.lat, destination.lng, destinationAddress, initialProvider]);

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Fetch High-Speed Driving Route via OSRM
    // ─────────────────────────────────────────────────────────────────────────
    const fetchRoute = useCallback(async (start: LatLng, end: LatLng) => {
        const now = Date.now();
        // Throttle route re-computations to at most once every 12 seconds
        if (now - lastRouteFetchRef.current < 12_000) return;
        lastRouteFetchRef.current = now;

        try {
            const url = `https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;
            const res = await fetch(url);
            if (!res.ok) throw new Error("OSRM routing network error");
            const data = await res.json();

            if (data.routes && data.routes.length > 0) {
                const route = data.routes[0];
                const coords: [number, number][] = route.geometry.coordinates.map(
                    ([lng, lat]: [number, number]) => [lat, lng]
                );

                const durMin = Math.max(1, Math.round(route.duration / 60));
                const distKm = parseFloat((route.distance / 1000).toFixed(1));
                setEtaMinutes(durMin);
                setDistanceKm(distKm);

                if (!mapInstanceRef.current) return;

                // Remove existing polylines
                if (routeOutlineRef.current) mapInstanceRef.current.removeLayer(routeOutlineRef.current);
                if (routePolylineRef.current) mapInstanceRef.current.removeLayer(routePolylineRef.current);

                // Outer white casing for glowing elevation effect
                routeOutlineRef.current = L.polyline(coords, {
                    color: "#ffffff",
                    weight: 8,
                    opacity: 0.85,
                    lineCap: "round",
                    lineJoin: "round",
                }).addTo(mapInstanceRef.current);

                // Inner high-contrast emerald-cyan route
                routePolylineRef.current = L.polyline(coords, {
                    color: "#059669",
                    weight: 5,
                    opacity: 0.95,
                    lineCap: "round",
                    lineJoin: "round",
                }).addTo(mapInstanceRef.current);

                // Auto-fit bounds on initial load
                if (!hasFittedBoundsRef.current && coords.length > 0) {
                    const bounds = L.latLngBounds(coords);
                    mapInstanceRef.current.fitBounds(bounds, {
                        padding: [50, 50],
                        maxZoom: 16,
                    });
                    hasFittedBoundsRef.current = true;
                }
                return;
            }
        } catch {
            // Graceful fallback to direct line if OSRM is momentarily busy
            if (mapInstanceRef.current) {
                const fallbackCoords: [number, number][] = [
                    [start.lat, start.lng],
                    [end.lat, end.lng],
                ];
                if (!routePolylineRef.current) {
                    routePolylineRef.current = L.polyline(fallbackCoords, {
                        color: "#059669",
                        weight: 4,
                        dashArray: "6, 8",
                    }).addTo(mapInstanceRef.current);
                } else {
                    routePolylineRef.current.setLatLngs(fallbackCoords);
                }
            }
        }
    }, []);

    // ─────────────────────────────────────────────────────────────────────────
    // 3. Smooth Vehicle Marker Motion & Heading Rotation
    // ─────────────────────────────────────────────────────────────────────────
    const updateVehicleMarker = useCallback((pos: LatLng, heading: number) => {
        if (!mapInstanceRef.current) return;

        const vehicleHtml = `
            <div class="relative flex items-center justify-center -translate-x-1/2 -translate-y-1/2" style="width: 44px; height: 44px;">
                <!-- Glowing halo -->
                <div class="absolute inset-0 rounded-full bg-blue-500/20 blur-[2px] animate-pulse"></div>
                <!-- Vehicle container with smooth 360-degree heading rotation -->
                <div class="relative z-10 w-10 h-10 rounded-full bg-gradient-to-tr from-blue-700 to-blue-500 border-2 border-white shadow-xl flex items-center justify-center text-white transition-transform duration-300 ease-out"
                     style="transform: rotate(${Math.round(heading)}deg);">
                    <!-- Directional Nose Arrow -->
                    <div class="absolute -top-1.5 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-b-[6px] border-b-white"></div>
                    <!-- Car Icon -->
                    <svg class="w-5 h-5 fill-current" viewBox="0 0 24 24">
                        <path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.04 3H5.81l1.04-3zM19 17H5v-4.66l.12-.34h13.77l.11.34V17z"/>
                        <circle cx="7.5" cy="14.5" r="1.5"/>
                        <circle cx="16.5" cy="14.5" r="1.5"/>
                    </svg>
                </div>
            </div>
        `;

        if (!providerMarkerRef.current) {
            const vehicleIcon = L.divIcon({
                className: "custom-vehicle-marker",
                html: vehicleHtml,
                iconSize: [44, 44],
                iconAnchor: [22, 22],
            });
            providerMarkerRef.current = L.marker([pos.lat, pos.lng], {
                icon: vehicleIcon,
                zIndexOffset: 1000,
            }).addTo(mapInstanceRef.current);
            providerMarkerRef.current.bindTooltip("Provider en route", {
                direction: "top",
                offset: [0, -22],
            });
        } else {
            providerMarkerRef.current.setLatLng([pos.lat, pos.lng]);
            const icon = providerMarkerRef.current.getIcon() as L.DivIcon;
            if (icon && icon.options) {
                icon.options.html = vehicleHtml;
                providerMarkerRef.current.setIcon(icon);
            }
        }
    }, []);

    // Glide smoothly from start to target over durationMs using requestAnimationFrame
    const animateVehicleGlide = useCallback(
        (from: LatLng, to: LatLng, targetHeading: number, durationMs = 3000) => {
            if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
            const startTime = performance.now();

            const step = (currentTime: number) => {
                const elapsed = currentTime - startTime;
                const progress = Math.min(1, elapsed / durationMs);

                // Smooth quadratic ease-out
                const ease = 1 - Math.pow(1 - progress, 2);

                const currentLat = from.lat + (to.lat - from.lat) * ease;
                const currentLng = from.lng + (to.lng - from.lng) * ease;
                const currentPos: LatLng = { lat: currentLat, lng: currentLng };

                currentPosRef.current = currentPos;
                updateVehicleMarker(currentPos, targetHeading);

                if (progress < 1) {
                    animFrameRef.current = requestAnimationFrame(step);
                } else {
                    currentPosRef.current = to;
                    updateVehicleMarker(to, targetHeading);
                }
            };

            animFrameRef.current = requestAnimationFrame(step);
        },
        [updateVehicleMarker]
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 4. Subscribe to Realtime Location Channel (Firestore)
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        if (!orderId || !isMapReady) return;

        const locDocRef = doc(db, "liveLocations", orderId);
        const unsubscribe = onSnapshot(
            locDocRef,
            (snapshot) => {
                if (!snapshot.exists()) {
                    setMovementStatus("waiting");
                    setLastUpdatedText("Waiting for provider to start moving...");
                    return;
                }

                const data = snapshot.data();
                if (typeof data?.lat !== "number" || typeof data?.lng !== "number") {
                    setMovementStatus("waiting");
                    return;
                }

                const newTarget: LatLng = { lat: data.lat, lng: data.lng };
                const prev = prevPosRef.current || currentPosRef.current || newTarget;

                // Compute dynamic bearing
                let bearing = currentHeadingRef.current;
                if (typeof data.heading === "number" && !isNaN(data.heading)) {
                    bearing = data.heading;
                } else if (prev && (prev.lat !== newTarget.lat || prev.lng !== newTarget.lng)) {
                    bearing = calculateBearing(prev, newTarget);
                }
                currentHeadingRef.current = bearing;

                // Compute speed and arrival radius
                const distToDest = calculateDistanceMeters(newTarget, destination);
                if (distToDest <= 60) {
                    setMovementStatus("arrived");
                    setEtaMinutes(0);
                    setDistanceKm(0);
                } else {
                    let calculatedSpeed = 0;
                    if (typeof data.speed === "number" && !isNaN(data.speed)) {
                        calculatedSpeed = Math.round(data.speed * 3.6); // m/s to km/h
                    } else if (prev && prevPosRef.current) {
                        const distM = calculateDistanceMeters(prev, newTarget);
                        calculatedSpeed = Math.min(90, Math.round((distM / 5) * 3.6));
                    }
                    setSpeedKmH(calculatedSpeed);
                    setMovementStatus(calculatedSpeed < 3 ? "traffic" : "moving");
                }

                // Smoothly glide marker
                if (currentPosRef.current) {
                    animateVehicleGlide(currentPosRef.current, newTarget, bearing, 3000);
                } else {
                    currentPosRef.current = newTarget;
                    updateVehicleMarker(newTarget, bearing);
                }

                // Update road route
                fetchRoute(newTarget, destination);

                prevPosRef.current = newTarget;
                const updateDate = data.updatedAt?.toDate?.() || new Date();
                setLastUpdatedText(
                    `Updated ${updateDate.toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                    })}`
                );
            },
            (error) => {
                console.error("Error reading live location stream:", error);
            }
        );

        return () => {
            unsubscribe();
        };
    }, [orderId, isMapReady, destination, animateVehicleGlide, updateVehicleMarker, fetchRoute]);

    // ─────────────────────────────────────────────────────────────────────────
    // 5. Camera Recenter Action
    // ─────────────────────────────────────────────────────────────────────────
    const handleRecenter = () => {
        if (!mapInstanceRef.current) return;
        const currentLoc = currentPosRef.current;
        if (currentLoc) {
            const bounds = L.latLngBounds(
                [currentLoc.lat, currentLoc.lng],
                [destination.lat, destination.lng]
            );
            mapInstanceRef.current.flyToBounds(bounds, {
                padding: [60, 60],
                maxZoom: 16,
                duration: 1.2,
            });
        } else {
            mapInstanceRef.current.flyTo([destination.lat, destination.lng], 15, {
                duration: 1.2,
            });
        }
    };

    return (
        <div className={`relative w-full rounded-2xl overflow-hidden border border-slate-200/80 shadow-md bg-white ${className}`}>
            {/* ── Floating Bolt-Style HUD Header ───────────────────────────── */}
            <div className="absolute top-3 left-3 right-3 z-[1000] pointer-events-none flex flex-wrap items-center justify-between gap-2">
                {/* Left ETA Pill */}
                <div className="pointer-events-auto bg-white/95 backdrop-blur-md px-3.5 py-2 rounded-xl shadow-lg border border-slate-200/70 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        {movementStatus === "arrived" ? (
                            <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        ) : (
                            <Clock className="w-4 h-4" />
                        )}
                    </div>
                    <div>
                        <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-slate-900">
                                {movementStatus === "arrived"
                                    ? "Arrived at Doorstep"
                                    : etaMinutes != null
                                    ? `~${etaMinutes} mins away`
                                    : movementStatus === "waiting"
                                    ? "Provider En Route"
                                    : "Calculating route..."}
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500 font-medium">
                            {distanceKm != null
                                ? `${distanceKm} km away`
                                : movementStatus === "waiting"
                                ? "Connecting to provider's live GPS..."
                                : destinationAddress || "Heading to your location"}
                        </p>
                    </div>
                </div>

                {/* Right Status Badge */}
                <div className="pointer-events-auto flex items-center gap-1.5">
                    {movementStatus === "moving" && (
                        <div className="bg-emerald-600/90 text-white px-3 py-1.5 rounded-full text-xs font-semibold shadow-md backdrop-blur-md flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                            <span>Moving {speedKmH > 0 ? `• ${speedKmH} km/h` : ""}</span>
                        </div>
                    )}
                    {movementStatus === "traffic" && (
                        <div className="bg-amber-500/90 text-white px-3 py-1.5 rounded-full text-xs font-semibold shadow-md backdrop-blur-md flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-white" />
                            <span>In Traffic</span>
                        </div>
                    )}
                    {movementStatus === "arrived" && (
                        <div className="bg-emerald-600 text-white px-3 py-1.5 rounded-full text-xs font-semibold shadow-md flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-white" />
                            <span>Arrived</span>
                        </div>
                    )}
                    {movementStatus === "waiting" && (
                        <div className="bg-slate-800/80 text-white px-3 py-1.5 rounded-full text-xs font-medium shadow-md backdrop-blur-md flex items-center gap-1.5">
                            <Radio className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                            <span>Locating Provider</span>
                        </div>
                    )}
                </div>
            </div>

            {/* ── Leaflet Map Container ────────────────────────────────────── */}
            <div
                ref={mapContainerRef}
                className="w-full h-[360px] sm:h-[400px] z-0 bg-slate-100"
                style={{ outline: "none" }}
            />

            {/* ── Floating Controls & Footer ───────────────────────────────── */}
            <div className="absolute bottom-3 left-3 right-3 z-[1000] pointer-events-none flex items-center justify-between">
                {/* Status Timestamp Pill */}
                <div className="pointer-events-auto bg-white/90 backdrop-blur-md px-2.5 py-1 rounded-lg text-[10px] text-slate-500 shadow-sm border border-slate-200/60 font-mono">
                    {lastUpdatedText}
                </div>

                <div className="pointer-events-auto flex items-center gap-2 relative">
                    {/* Map Layers Menu Popover */}
                    {isLayersMenuOpen && (
                        <div className="absolute bottom-12 right-0 w-64 bg-white/95 backdrop-blur-md rounded-xl shadow-2xl border border-slate-200 p-2 text-slate-800 animate-in fade-in slide-in-from-bottom-2 duration-150">
                            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-2 py-1">
                                Map Layer & Labels
                            </div>
                            <div className="space-y-1 mt-1">
                                {(Object.keys(MAP_STYLES) as MapStyleKey[]).map((key) => {
                                    const opt = MAP_STYLES[key];
                                    const isActive = currentStyle === key;
                                    return (
                                        <button
                                            key={key}
                                            type="button"
                                            onClick={() => handleSelectStyle(key)}
                                            className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors flex items-start gap-2.5 cursor-pointer ${
                                                isActive
                                                    ? "bg-emerald-50 text-emerald-900 font-semibold border border-emerald-200"
                                                    : "hover:bg-slate-100 text-slate-700"
                                            }`}
                                        >
                                            <span className="text-base shrink-0">{opt.icon}</span>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between">
                                                    <span className="truncate">{opt.label}</span>
                                                    {isActive && <span className="text-[10px] bg-emerald-600 text-white rounded px-1.5 py-0.5">Active</span>}
                                                </div>
                                                <p className="text-[10px] text-slate-500 font-normal mt-0.5 line-clamp-1">{opt.description}</p>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Layers Toggle Button */}
                    <button
                        type="button"
                        onClick={() => setIsLayersMenuOpen((prev) => !prev)}
                        className={`w-10 h-10 rounded-xl shadow-lg border transition-all flex items-center justify-center cursor-pointer active:scale-95 ${
                            isLayersMenuOpen
                                ? "bg-emerald-600 text-white border-emerald-700"
                                : "bg-white text-slate-700 hover:text-emerald-600 hover:bg-emerald-50 border-slate-200/80"
                        }`}
                        title="Toggle map layers and place labels"
                    >
                        <Layers className="w-5 h-5" />
                    </button>

                    {/* Recenter Button */}
                    <button
                        type="button"
                        onClick={handleRecenter}
                        className="w-10 h-10 rounded-xl bg-white shadow-lg border border-slate-200/80 text-slate-700 hover:text-emerald-600 hover:bg-emerald-50 active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                        title="Recenter camera to see provider & destination"
                    >
                        <Compass className="w-5 h-5" />
                    </button>
                </div>
            </div>
        </div>
    );
}

export default LiveTrackingMap;
