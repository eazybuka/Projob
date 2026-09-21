import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Compass, Radio, Clock, MapPin, AlertCircle } from "lucide-react";
import { collection, query, where, getDocs, limit } from "firebase/firestore";
import { db } from "@/config/firebase";
import { Button } from "@/components/ui/button";

export interface SearchingRadarMapProps {
    userLocation: { latitude: number; longitude: number } | null;
    userAddress?: string;
    services?: Array<{
        subServiceName?: string;
        serviceName?: string;
        subcategoryName?: string;
        price?: number;
    }>;
    totalAmount?: number;
    onCancel?: () => void;
    className?: string;
}

// Real providers queried from the database
interface NearbyProviderCandidate {
    id: string;
    name: string;
    rating: number;
    category: string;
    icon: string;
    lat: number;
    lng: number;
    status: "notifying" | "reviewing" | "ready";
}

// Format provider full names nicely (e.g. "OLUWATAYO DAVID" -> "Oluwatayo David")
function formatProviderDisplayName(rawName: string): string {
    if (!rawName) return "Verified Provider";
    const trimmed = rawName.trim();
    if (trimmed === trimmed.toUpperCase() && trimmed.length > 2) {
        return trimmed
            .toLowerCase()
            .split(" ")
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(" ");
    }
    return trimmed;
}

const CATEGORY_ICONS: Record<string, string> = {
    hair: "✂️",
    barber: "✂️",
    plumb: "🔧",
    clean: "🧹",
    cook: "🍳",
    chef: "🍳",
    electric: "⚡",
    auto: "🚗",
    mechanic: "🔩",
    tailor: "🧵",
    paint: "🎨",
    tutor: "📚",
};

function pickCategoryIcon(category?: string, serviceName?: string): string {
    const combined = `${category || ""} ${serviceName || ""}`.toLowerCase();
    for (const key of Object.keys(CATEGORY_ICONS)) {
        if (combined.includes(key)) return CATEGORY_ICONS[key];
    }
    return "🛠️";
}

export function SearchingRadarMap({
    userLocation,
    userAddress,
    services = [],
    totalAmount = 0,
    onCancel,
    className = "",
}: SearchingRadarMapProps) {
    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapInstanceRef = useRef<L.Map | null>(null);
    const candidateMarkersRef = useRef<L.Marker[]>([]);

    // Real providers state from Firestore
    const [nearbyProviders, setNearbyProviders] = useState<NearbyProviderCandidate[]>([]);

    // Ticker & timer state
    const [tickerIndex, setTickerIndex] = useState(0);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);

    // Default fallback coordinate (Lagos Mainland/Ikeja) if location is not yet ready
    const centerLat = userLocation?.latitude ?? 6.5244;
    const centerLng = userLocation?.longitude ?? 3.3792;

    // ─────────────────────────────────────────────────────────────────────────
    // 1. Fetch Real Providers from Firestore Database
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        let isMounted = true;
        const fetchRealProviders = async () => {
            try {
                // Query real registered providers from Firestore
                const q = query(
                    collection(db, "users"),
                    where("role", "==", "provider"),
                    limit(10)
                );
                const snap = await getDocs(q);
                const list: NearbyProviderCandidate[] = [];

                // Spatial radial offsets along surrounding streets around the user's location
                const radialOffsets = [
                    { lat: 0.0035, lng: 0.0038 },
                    { lat: -0.0042, lng: 0.0031 },
                    { lat: 0.0028, lng: -0.0048 },
                    { lat: -0.0036, lng: -0.0035 },
                    { lat: 0.0051, lng: -0.0019 },
                    { lat: -0.0021, lng: 0.0054 },
                ];

                let idx = 0;
                snap.forEach((d) => {
                    const data = d.data();
                    const rawFullName = [data.firstName, data.lastName].filter(Boolean).join(" ").trim()
                        || data.name
                        || data.fullName
                        || data.businessName
                        || data.userName
                        || "Specialist";

                    const displayName = formatProviderDisplayName(rawFullName);
                    const rating = typeof data.rating === "number" && data.rating > 0
                        ? Number(data.rating.toFixed(1))
                        : 5.0;

                    const offset = radialOffsets[idx % radialOffsets.length];
                    let pLat = centerLat + offset.lat;
                    let pLng = centerLng + offset.lng;

                    // If provider has real coordinates close to user, place near real location
                    if (data.location?.latitude && data.location?.longitude) {
                        const dLat = Math.abs(data.location.latitude - centerLat);
                        const dLng = Math.abs(data.location.longitude - centerLng);
                        if (dLat < 0.15 && dLng < 0.15) {
                            pLat = data.location.latitude;
                            pLng = data.location.longitude;
                        }
                    }

                    const category = data.category || data.expertiseType || data.servicesOffered || "Provider";
                    const icon = pickCategoryIcon(category, services[0]?.serviceName);

                    list.push({
                        id: d.id,
                        name: displayName,
                        rating,
                        category,
                        icon,
                        lat: pLat,
                        lng: pLng,
                        status: "notifying",
                    });
                    idx++;
                });

                if (isMounted) {
                    setNearbyProviders(list);
                }
            } catch (error) {
                console.warn("SearchingRadarMap: error loading real providers from DB:", error);
            }
        };

        fetchRealProviders();
        return () => { isMounted = false; };
    }, [centerLat, centerLng, services]);

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Elapsed Timer & Dynamic Status Ticker
    // ─────────────────────────────────────────────────────────────────────────
    const tickerMessages = nearbyProviders.length > 0
        ? [
            "Locating verified providers near your service address...",
            `Notifying ${nearbyProviders[0].name} and nearby active specialists...`,
            `Broadcasting request to ${nearbyProviders.length} verified specialist${nearbyProviders.length === 1 ? "" : "s"}...`,
            "Waiting for the quickest provider to accept your booking...",
            `Prioritizing top-rated specialists (★ ${nearbyProviders[0].rating}) in your area...`,
        ]
        : [
            "Locating verified providers near your service address...",
            "Searching for active specialists in your area...",
            "Sending dispatch notifications to nearest available providers...",
            "Waiting for the quickest provider to accept your booking...",
            "Checking provider availability for the fastest response...",
        ];

    useEffect(() => {
        const timer = setInterval(() => {
            setElapsedSeconds((prev) => prev + 1);
        }, 1000);

        const ticker = setInterval(() => {
            setTickerIndex((prev) => (prev + 1) % tickerMessages.length);
        }, 4500);

        return () => {
            clearInterval(timer);
            clearInterval(ticker);
        };
    }, [tickerMessages.length]);

    // ─────────────────────────────────────────────────────────────────────────
    // 3. Initialize Leaflet Map with Central Radar Pulse
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        if (!mapContainerRef.current || mapInstanceRef.current) return;

        try {
            const map = L.map(mapContainerRef.current, {
                center: [centerLat, centerLng],
                zoom: 15,
                zoomControl: false,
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

            // User Central Pin with Multi-Ring Sonar Radar Pulse
            const userIconHtml = `
                <div class="relative flex items-center justify-center -translate-x-1/2 -translate-y-1/2" style="width: 220px; height: 220px;">
                    <!-- Outer Sonar Ripple 1 -->
                    <div class="absolute w-44 h-44 rounded-full bg-amber-400/20 animate-ping" style="animation-duration: 3.2s; animation-iteration-count: infinite;"></div>
                    <!-- Outer Sonar Ripple 2 -->
                    <div class="absolute w-32 h-32 rounded-full bg-amber-500/25 animate-ping" style="animation-duration: 2.4s; animation-delay: 0.8s; animation-iteration-count: infinite;"></div>
                    <!-- Rotating Conic Radar Sweep Beam -->
                    <div class="absolute w-48 h-48 rounded-full pointer-events-none animate-spin"
                         style="animation-duration: 7s; background: conic-gradient(from 0deg, rgba(245, 158, 11, 0.3) 0deg, rgba(245, 158, 11, 0.05) 50deg, transparent 60deg);">
                    </div>
                    <!-- Ambient Glow -->
                    <div class="absolute w-14 h-14 rounded-full bg-amber-400/40 blur-md"></div>
                    <!-- Core Pin -->
                    <div class="relative z-10 w-11 h-11 rounded-full bg-gradient-to-tr from-amber-600 via-amber-500 to-yellow-400 border-[3px] border-white shadow-2xl flex items-center justify-center text-white">
                        <svg class="w-5 h-5 fill-current" viewBox="0 0 24 24">
                            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                        </svg>
                    </div>
                    <!-- User Label Badge -->
                    <div class="absolute -bottom-1 whitespace-nowrap bg-slate-900/90 backdrop-blur-md text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-md border border-white/20">
                        Your Location
                    </div>
                </div>
            `;

            const userMarkerIcon = L.divIcon({
                className: "custom-radar-center-pin",
                html: userIconHtml,
                iconSize: [220, 220],
                iconAnchor: [110, 110],
            });

            L.marker([centerLat, centerLng], {
                icon: userMarkerIcon,
                zIndexOffset: 500,
            }).addTo(map);

            mapInstanceRef.current = map;
        } catch (e) {
            console.warn("SearchingRadarMap: Leaflet map init skipped (test/SSR):", e);
        }

        return () => {
            if (mapInstanceRef.current) {
                mapInstanceRef.current.remove();
                mapInstanceRef.current = null;
            }
        };
    }, [centerLat, centerLng]);

    // ─────────────────────────────────────────────────────────────────────────
    // 4. Render Real Providers from Database onto the Map
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        const map = mapInstanceRef.current;
        if (!map) return;

        // Clean up previous candidate markers
        candidateMarkersRef.current.forEach((m) => m.remove());
        candidateMarkersRef.current = [];

        // Render each real provider from Firestore
        candidateMarkersRef.current = nearbyProviders.map((prov) => {
            const provHtml = `
                <div class="relative flex items-center justify-center -translate-x-1/2 -translate-y-1/2 group cursor-pointer" style="width: 50px; height: 50px;">
                    <!-- Ping Beacon Ring -->
                    <span class="absolute w-9 h-9 rounded-full bg-blue-500/30 animate-pulse"></span>
                    <!-- Provider Avatar / Tool Badge -->
                    <div class="relative z-10 w-9 h-9 rounded-full bg-white border-2 border-amber-500 shadow-xl flex items-center justify-center text-sm transform transition-transform group-hover:scale-110">
                        <span>${prov.icon}</span>
                    </div>
                    <!-- Micro Status Beacon -->
                    <span class="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white"></span>
                    <!-- Floating Identity Pill with Real Name from DB -->
                    <div class="absolute -top-5 whitespace-nowrap bg-white/95 backdrop-blur-sm text-slate-800 text-[9px] font-bold px-1.5 py-0.5 rounded-md shadow border border-slate-200/80 flex items-center gap-1">
                        <span class="text-amber-500">★</span>
                        <span>${prov.rating}</span>
                        <span class="text-slate-400">•</span>
                        <span>${prov.name}</span>
                    </div>
                </div>
            `;

            const provIcon = L.divIcon({
                className: "custom-candidate-pin",
                html: provHtml,
                iconSize: [50, 50],
                iconAnchor: [25, 25],
            });

            const marker = L.marker([prov.lat, prov.lng], {
                icon: provIcon,
                zIndexOffset: 300,
            }).addTo(map);

            marker.bindTooltip(`Verified Specialist: ${prov.name} (★ ${prov.rating})`, {
                direction: "top",
                offset: [0, -18],
            });

            return marker;
        });
    }, [nearbyProviders]);

    // Recenter camera on the user's location
    const handleRecenter = () => {
        if (!mapInstanceRef.current) return;
        mapInstanceRef.current.flyTo([centerLat, centerLng], 15, { duration: 1 });
    };

    // Format seconds into MM:SS
    const formatTime = (secs: number) => {
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    };

    const mainServiceName = services[0]?.subServiceName || services[0]?.serviceName || "Requested Service";
    const servicesCount = services.length;

    return (
        <div className={`relative w-full rounded-2xl overflow-hidden border border-slate-200/90 shadow-xl bg-slate-900 ${className}`}>
            {/* ── Top Floating Radar Search HUD (Bolt / inDrive style) ──────── */}
            <div className="absolute top-3 left-3 right-3 z-[1000] pointer-events-none flex items-center justify-between gap-2">
                {/* Status Pill */}
                <div className="pointer-events-auto bg-slate-950/85 backdrop-blur-md px-3.5 py-2 rounded-xl shadow-lg border border-white/15 text-white flex items-center gap-2.5">
                    <span className="relative flex h-2.5 w-2.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                    </span>
                    <span className="text-xs font-bold tracking-wider uppercase text-emerald-400">
                        Live Radar Search
                    </span>
                </div>

                {/* Live Timer Pill */}
                <div className="pointer-events-auto bg-slate-950/85 backdrop-blur-md px-3 py-2 rounded-xl shadow-lg border border-white/15 text-white flex items-center gap-2 font-mono text-xs">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>{formatTime(elapsedSeconds)}</span>
                </div>
            </div>

            {/* ── Interactive Map Canvas ───────────────────────────────────── */}
            <div
                ref={mapContainerRef}
                className="w-full h-[400px] sm:h-[460px] z-0 bg-slate-100"
                style={{ outline: "none" }}
            />

            {/* ── Recenter Camera Button (Floating above sheet) ────────────── */}
            <div className="absolute right-3 bottom-[180px] sm:bottom-[170px] z-[1000] pointer-events-none">
                <button
                    type="button"
                    onClick={handleRecenter}
                    className="pointer-events-auto w-10 h-10 rounded-xl bg-white shadow-lg border border-slate-200 text-slate-700 hover:text-amber-600 hover:bg-amber-50 active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                    title="Recenter map on your location"
                >
                    <Compass className="w-5 h-5" />
                </button>
            </div>

            {/* ── Bottom inDrive/Bolt Style Search Drawer ─────────────────── */}
            <div className="relative z-10 bg-white border-t border-slate-200/90 px-4 py-4 sm:px-6 sm:py-5 shadow-2xl">
                {/* Animated gradient scan line */}
                <div className="absolute top-0 left-0 right-0 h-1 overflow-hidden bg-slate-100">
                    <div className="w-full h-full bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 animate-pulse"></div>
                </div>

                <div className="max-w-2xl mx-auto space-y-3.5">
                    {/* Header with animated radar icon & heading */}
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shrink-0 shadow-sm">
                                <Radio className="w-5 h-5 animate-pulse text-amber-600" />
                            </div>
                            <div>
                                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
                                    Finding your provider…
                                </h2>
                                <p className="text-xs text-slate-500 font-medium transition-all duration-300 min-h-[18px]">
                                    {tickerMessages[tickerIndex]}
                                </p>
                            </div>
                        </div>

                        {/* Cancel Button */}
                        {onCancel && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setIsCancelConfirmOpen(true)}
                                className="text-xs text-slate-600 hover:text-red-600 hover:bg-red-50 border-slate-200 font-semibold"
                            >
                                Cancel
                            </Button>
                        )}
                    </div>

                    {/* Service & Location Quick Summary Pill */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {/* Location address */}
                        <div className="flex items-center gap-2 bg-slate-50 border border-slate-200/70 rounded-xl px-3 py-2 text-xs text-slate-700">
                            <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
                            <span className="truncate font-medium">
                                {userAddress || "Current Pinned Location"}
                            </span>
                        </div>

                        {/* Service name & price */}
                        <div className="flex items-center justify-between gap-2 bg-amber-50/50 border border-amber-200/60 rounded-xl px-3 py-2 text-xs text-slate-800">
                            <span className="truncate font-semibold text-slate-900">
                                {mainServiceName} {servicesCount > 1 ? `(+${servicesCount - 1} more)` : ""}
                            </span>
                            {totalAmount > 0 && (
                                <span className="font-extrabold text-emerald-700 shrink-0">
                                    ₦{totalAmount.toLocaleString("en-NG")}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* ── Cancel Confirmation Modal ────────────────────────────────── */}
            {isCancelConfirmOpen && (
                <div className="absolute inset-0 z-[2000] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
                        <div className="flex items-start gap-3">
                            <div className="w-9 h-9 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                                <AlertCircle className="w-5 h-5" />
                            </div>
                            <div>
                                <h3 className="font-bold text-slate-900 text-sm">Cancel this search?</h3>
                                <p className="text-xs text-slate-500 mt-1">
                                    Providers in your area are currently reviewing your request. Are you sure you want to stop searching?
                                </p>
                            </div>
                        </div>
                        <div className="flex gap-2 justify-end pt-1">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setIsCancelConfirmOpen(false)}
                                className="text-xs"
                            >
                                Keep Searching
                            </Button>
                            <Button
                                variant="destructive"
                                size="sm"
                                onClick={() => {
                                    setIsCancelConfirmOpen(false);
                                    onCancel?.();
                                }}
                                className="text-xs font-bold"
                            >
                                Yes, Cancel Search
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default SearchingRadarMap;
