import { useEffect, useRef, useState, useMemo } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Compass, Radio, Clock, MapPin, AlertCircle } from "lucide-react";
import { collection, query, where, getDocs, doc, getDoc, limit } from "firebase/firestore";
import { db } from "@/config/firebase";
import { Button } from "@/components/ui/button";

export interface SearchingRadarMapProps {
    userLocation: { latitude: number; longitude: number } | null;
    userAddress?: string;
    services?: Array<{
        serviceId?: string;
        subcategoryId?: string;
        subServiceId?: string;
        subServiceName?: string;
        serviceName?: string;
        subcategoryName?: string;
        price?: number;
    }>;
    totalAmount?: number;
    searchType?: "service" | "field_expert";
    expertiseType?: string;
    onCancel?: () => void;
    className?: string;
}

// Genuine providers/experts queried from Firestore (strictly verified, real coordinates only)
interface GenuineCandidate {
    id: string;
    name: string;
    rating: number;
    category: string;
    icon: string;
    lat: number;
    lng: number;
    distanceKm: number;
    verified: boolean;
}

// Haversine formula for genuine spherical distance (km)
function calculateHaversineDistanceKm(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
): number {
    const R = 6371; // Earth's mean radius in km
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

// Format provider full names nicely (e.g. "OLUWATAYO DAVID" -> "Oluwatayo David")
function formatProviderDisplayName(rawName: string): string {
    if (!rawName) return "Verified Specialist";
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
    solar: "☀️",
    ac: "❄️",
    carpenter: "🪚",
    expert: "🎓",
    legal: "⚖️",
    finance: "💼",
    medical: "🩺",
};

function pickCategoryIcon(category?: string, serviceName?: string): string {
    const combined = `${category || ""} ${serviceName || ""}`.toLowerCase();
    for (const key of Object.keys(CATEGORY_ICONS)) {
        if (combined.includes(key)) return CATEGORY_ICONS[key];
    }
    return "🛠️";
}

function checkVerifiedServiceMatch(
    requestedServices: SearchingRadarMapProps["services"],
    verifiedServices: any[]
): boolean {
    if (!requestedServices || requestedServices.length === 0) return true;
    if (!verifiedServices || !Array.isArray(verifiedServices) || verifiedServices.length === 0) return false;

    return requestedServices.some((req) => {
        const reqServiceId = req.serviceId || "";
        const reqSubServiceId = req.subServiceId || "";
        const reqNames = [req.subServiceName, req.serviceName, req.subcategoryName]
            .filter(Boolean)
            .map((s) => s!.toLowerCase().trim());

        return verifiedServices.some((vs: any) => {
            // 1. Direct ID match if IDs are available
            if (reqServiceId && vs.id && reqServiceId === vs.id) {
                if (!reqSubServiceId) return true;
                const subcats = Array.isArray(vs.subcategories) ? vs.subcategories : [];
                return subcats.some((sc: any) => {
                    const subServices = Array.isArray(sc.subServices) ? sc.subServices : [];
                    return subServices.some((ss: any) => (ss.id || "") === reqSubServiceId);
                });
            }

            // 2. Name / category / subcategory text match
            const vsNames = [vs.name, vs.serviceName, vs.category]
                .filter(Boolean)
                .map((s) => String(s).toLowerCase().trim());
            return reqNames.some((rn) =>
                vsNames.some((vn) => vn.includes(rn) || rn.includes(vn))
            );
        });
    });
}

function checkExpertiseCoverage(
    targetExpertise: string | undefined,
    requestedServices: SearchingRadarMapProps["services"],
    expertData: any
): boolean {
    const queryExp = (
        targetExpertise ||
        requestedServices?.[0]?.subServiceName ||
        requestedServices?.[0]?.serviceName ||
        ""
    ).toLowerCase().trim();
    if (!queryExp) return true;

    const expertCategory = (expertData.category || "").toLowerCase();
    const expertiseType = (expertData.expertiseType || "").toLowerCase();
    const expertises: any[] = Array.isArray(expertData.expertise) ? expertData.expertise : [];

    if (expertCategory && (expertCategory.includes(queryExp) || queryExp.includes(expertCategory))) {
        return true;
    }
    if (expertiseType && (expertiseType.includes(queryExp) || queryExp.includes(expertiseType))) {
        return true;
    }

    return expertises.some((e: any) => {
        const eName = (typeof e === "string" ? e : e?.name || e?.title || "").toLowerCase().trim();
        const eId = (typeof e === "object" ? e?.id || "" : "").toLowerCase().trim();
        return (
            (eName && (eName.includes(queryExp) || queryExp.includes(eName))) ||
            (eId && (eId === queryExp || eId.includes(queryExp)))
        );
    });
}

function matchesServiceOrExpertise(
    providerData: any,
    searchType: "service" | "field_expert",
    requestedServices: SearchingRadarMapProps["services"],
    targetExpertise?: string
): boolean {
    if (searchType === "field_expert") {
        return checkExpertiseCoverage(targetExpertise, requestedServices, providerData);
    }

    // For regular services:
    if (!requestedServices || requestedServices.length === 0) return true;
    const reqNames = requestedServices
        .flatMap((s) => [s.subServiceName, s.serviceName, s.subcategoryName])
        .filter(Boolean)
        .map((s) => s!.toLowerCase().trim());

    const provCategory = (providerData.category || "").toLowerCase();
    const provServices = Array.isArray(providerData.services)
        ? providerData.services.map((s: any) =>
              (typeof s === "string" ? s : s?.name || s?.subServiceName || s?.serviceName || "").toLowerCase()
          )
        : [];
    const provServicesOffered = Array.isArray(providerData.servicesOffered)
        ? providerData.servicesOffered.map((s: any) => String(s).toLowerCase())
        : typeof providerData.servicesOffered === "string"
        ? [providerData.servicesOffered.toLowerCase()]
        : [];

    return reqNames.some(
        (req) =>
            provCategory.includes(req) ||
            req.includes(provCategory) ||
            provServices.some((ps: string) => ps.includes(req) || req.includes(ps)) ||
            provServicesOffered.some((pso: string) => pso.includes(req) || req.includes(pso))
    );
}

export function SearchingRadarMap({
    userLocation,
    userAddress,
    services = [],
    totalAmount = 0,
    searchType = "service",
    expertiseType,
    onCancel,
    className = "",
}: SearchingRadarMapProps) {
    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapInstanceRef = useRef<L.Map | null>(null);
    const radiusCircleRef = useRef<L.Circle | null>(null);
    const userMarkerRef = useRef<L.Marker | null>(null);
    const candidateMarkersRef = useRef<L.Marker[]>([]);

    // Progressive radius search state: strictly 10km initially, auto-expanding to 15km
    const [searchRadiusKm, setSearchRadiusKm] = useState<10 | 15>(10);
    const [hasExpandedRadius, setHasExpandedRadius] = useState<boolean>(false);

    // Genuine candidates fetched from Firestore (no hardcoding, verified only, real coordinates)
    const [allDiscoveredCandidates, setAllDiscoveredCandidates] = useState<GenuineCandidate[]>([]);
    const [isSearchingDb, setIsSearchingDb] = useState<boolean>(true);

    // Elapsed timer & dynamic ticker
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [tickerIndex, setTickerIndex] = useState(0);
    const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);

    // Authoritative user location coordinates (defaults to Lagos if resolving or unsupplied)
    const centerLat = userLocation?.latitude ?? 6.5244;
    const centerLng = userLocation?.longitude ?? 3.3792;

    // ─────────────────────────────────────────────────────────────────────────
    // 1. Fetch Genuine, Verified Candidates from Firestore
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        let isMounted = true;
        setIsSearchingDb(true);

        const fetchCandidates = async () => {
            try {
                const list: GenuineCandidate[] = [];

                if (searchType === "field_expert") {
                    // Query field-experts collection
                    const qExperts = query(
                        collection(db, "field-experts"),
                        limit(50)
                    );
                    const snapExperts = await getDocs(qExperts).catch(() => null);

                    if (snapExperts && !snapExperts.empty) {
                        const expertDocs = snapExperts.docs;
                        await Promise.all(
                            expertDocs.map(async (docSnap) => {
                                const expertData = docSnap.data();
                                const isVerified =
                                    expertData.verified === true ||
                                    expertData.isVerified === true ||
                                    expertData.verificationStatus === "verified";
                                if (!isVerified) return;

                                if (expertData.offersConsultation === false) return;
                                if (expertData.isAvailableForConsultations === false) return;

                                if (!checkExpertiseCoverage(expertiseType, services, expertData)) {
                                    return;
                                }

                                // Location: field-experts doc or fallback to users/{docSnap.id}
                                let loc = expertData.location || expertData.coordinates;
                                let lat = loc?.latitude ?? loc?._latitude;
                                let lng = loc?.longitude ?? loc?._longitude;

                                let userData: any = null;
                                if (typeof lat !== "number" || typeof lng !== "number" || isNaN(lat) || isNaN(lng)) {
                                    try {
                                        const userSnap = await getDoc(doc(db, "users", docSnap.id));
                                        if (userSnap.exists()) {
                                            userData = userSnap.data();
                                            const uLoc = userData.location || userData.coordinates;
                                            lat = uLoc?.latitude ?? uLoc?._latitude;
                                            lng = uLoc?.longitude ?? uLoc?._longitude;
                                        }
                                    } catch (_) {}
                                }

                                if (typeof lat !== "number" || typeof lng !== "number" || isNaN(lat) || isNaN(lng)) {
                                    return;
                                }

                                const distanceKm = calculateHaversineDistanceKm(centerLat, centerLng, lat, lng);
                                if (distanceKm > 15) return;

                                const rawName =
                                    [userData?.firstName, userData?.lastName].filter(Boolean).join(" ").trim() ||
                                    userData?.name ||
                                    expertData.userName ||
                                    expertData.name ||
                                    expertData.fullName ||
                                    "Field Expert";

                                const rating =
                                    typeof expertData.rating === "number" && expertData.rating > 0
                                        ? Number(expertData.rating.toFixed(1))
                                        : 5.0;

                                const category = expertData.category || expertData.expertiseType || expertiseType || "Field Expert";
                                const icon = pickCategoryIcon(category, expertiseType);

                                list.push({
                                    id: docSnap.id,
                                    name: formatProviderDisplayName(rawName),
                                    rating,
                                    category,
                                    icon,
                                    lat,
                                    lng,
                                    distanceKm: Number(distanceKm.toFixed(1)),
                                    verified: true,
                                });
                            })
                        );
                    }
                } else {
                    // Regular service providers: query users collection
                    const q = query(
                        collection(db, "users"),
                        where("role", "==", "provider"),
                        limit(50)
                    );
                    const snap = await getDocs(q);

                    await Promise.all(
                        snap.docs.map(async (docSnap) => {
                            const userData = docSnap.data();
                            if (userData.locationEnabled === false) return;

                            const loc = userData.location || userData.coordinates;
                            const lat = loc?.latitude ?? loc?._latitude;
                            const lng = loc?.longitude ?? loc?._longitude;
                            if (typeof lat !== "number" || typeof lng !== "number" || isNaN(lat) || isNaN(lng)) {
                                return;
                            }

                            const distanceKm = calculateHaversineDistanceKm(centerLat, centerLng, lat, lng);
                            if (distanceKm > 15) return;

                            // Fetch provider's verified services from services/{docSnap.id}
                            let sData: any = null;
                            try {
                                const sSnap = await getDoc(doc(db, "services", docSnap.id));
                                if (sSnap.exists()) {
                                    sData = sSnap.data();
                                }
                            } catch (_) {}

                            // Verification check: services doc or user doc
                            const isVerified =
                                sData?.verified === true ||
                                userData.verified === true ||
                                userData.isVerified === true ||
                                userData.verificationStatus === "verified";
                            if (!isVerified) return;

                            const verifiedServices = sData?.verifiedServices || [];
                            const matches =
                                checkVerifiedServiceMatch(services, verifiedServices) ||
                                matchesServiceOrExpertise(userData, "service", services);
                            if (!matches) return;

                            const rawName =
                                [userData.firstName, userData.lastName].filter(Boolean).join(" ").trim() ||
                                userData.name ||
                                userData.fullName ||
                                userData.businessName ||
                                userData.userName ||
                                "Service Provider";

                            const rating =
                                typeof userData.rating === "number" && userData.rating > 0
                                    ? Number(userData.rating.toFixed(1))
                                    : 5.0;

                            const category = sData?.category || userData.category || userData.servicesOffered || "Provider";
                            const icon = pickCategoryIcon(category, services[0]?.serviceName);

                            list.push({
                                id: docSnap.id,
                                name: formatProviderDisplayName(rawName),
                                rating,
                                category,
                                icon,
                                lat,
                                lng,
                                distanceKm: Number(distanceKm.toFixed(1)),
                                verified: true,
                            });
                        })
                    );
                }

                // Sort by nearest genuine distance
                list.sort((a, b) => a.distanceKm - b.distanceKm);

                if (isMounted) {
                    setAllDiscoveredCandidates(list);
                    setIsSearchingDb(false);

                    // If candidates exist within 15km but none within 10km, immediately expand radius
                    const countWithin10Km = list.filter((c) => c.distanceKm <= 10).length;
                    if (countWithin10Km === 0 && list.length > 0) {
                        setSearchRadiusKm(15);
                        setHasExpandedRadius(true);
                    }
                }
            } catch (err) {
                console.warn("SearchingRadarMap: error querying verified providers:", err);
                if (isMounted) setIsSearchingDb(false);
            }
        };

        fetchCandidates();
        return () => {
            isMounted = false;
        };
    }, [centerLat, centerLng, services, searchType, expertiseType]);

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Active Candidates Filtered by Current Radius (10km or 15km)
    // ─────────────────────────────────────────────────────────────────────────
    const activeCandidates = useMemo(() => {
        return allDiscoveredCandidates.filter((c) => c.distanceKm <= searchRadiusKm);
    }, [allDiscoveredCandidates, searchRadiusKm]);

    // Progressive expansion timer: if after 15s we are still at 10km, expand to 15km
    useEffect(() => {
        const expansionTimer = setTimeout(() => {
            if (searchRadiusKm === 10) {
                setSearchRadiusKm(15);
                setHasExpandedRadius(true);
            }
        }, 15000);

        return () => clearTimeout(expansionTimer);
    }, [searchRadiusKm]);

    // ─────────────────────────────────────────────────────────────────────────
    // 3. Elapsed Timer & Dynamic Status Ticker
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        const timer = setInterval(() => {
            setElapsedSeconds((prev) => prev + 1);
        }, 1000);

        return () => clearInterval(timer);
    }, []);

    const tickerMessages = useMemo(() => {
        const label = searchType === "field_expert" ? "field expert" : "service provider";
        const labelPlural = searchType === "field_expert" ? "field experts" : "service providers";

        if (isSearchingDb) {
            return [
                `Locating verified ${labelPlural} within ${searchRadiusKm} km...`,
                "Verifying credentials and live locations...",
                `Scanning ${searchRadiusKm} km coverage perimeter...`,
            ];
        }

        if (activeCandidates.length === 0) {
            if (searchRadiusKm === 10) {
                return [
                    `No verified ${labelPlural} found within 10 km. Expanding to 15 km...`,
                    "Scanning wider 15 km area for active specialists...",
                    "Checking availability of verified specialists nearby...",
                ];
            }
            return [
                `No verified ${label} found within 15 km.`,
                "Broadcasting request to active specialists in range...",
                "Waiting for an available specialist to come online...",
            ];
        }

        return [
            `Broadcasting request to ${activeCandidates.length} verified ${activeCandidates.length === 1 ? label : labelPlural} within ${searchRadiusKm} km...`,
            `Prioritizing closest specialist (${activeCandidates[0].distanceKm} km away)...`,
            `Waiting for ${activeCandidates[0].name} or nearby specialist to accept...`,
            "Live dispatch active — fastest available specialist will be assigned...",
        ];
    }, [isSearchingDb, activeCandidates, searchRadiusKm, searchType]);

    useEffect(() => {
        const ticker = setInterval(() => {
            setTickerIndex((prev) => (prev + 1) % tickerMessages.length);
        }, 4000);

        return () => clearInterval(ticker);
    }, [tickerMessages.length]);

    // ─────────────────────────────────────────────────────────────────────────
    // 4. Initialize Leaflet Map with Central Radar & Search Radius Circle
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        if (!mapContainerRef.current || mapInstanceRef.current) return;

        try {
            const map = L.map(mapContainerRef.current, {
                center: [centerLat, centerLng],
                zoom: 13,
                zoomControl: false,
                attributionControl: false,
            });

            // Clean Carto Voyager basemap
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

            // Search Radius Circle on Map (Visualizes 10km / 15km boundary)
            const circle = L.circle([centerLat, centerLng], {
                radius: searchRadiusKm * 1000,
                color: "#f59e0b",
                fillColor: "#f59e0b",
                fillOpacity: 0.07,
                weight: 1.5,
                dashArray: "6, 6",
            }).addTo(map);
            radiusCircleRef.current = circle;

            // User Central Pin with Sonar Radar Pulse
            const userIconHtml = `
                <div class="relative flex items-center justify-center -translate-x-1/2 -translate-y-1/2" style="width: 180px; height: 180px;">
                    <div class="absolute w-36 h-36 rounded-full bg-amber-400/20 animate-ping" style="animation-duration: 3s; animation-iteration-count: infinite;"></div>
                    <div class="absolute w-28 h-28 rounded-full bg-amber-500/25 animate-ping" style="animation-duration: 2.2s; animation-delay: 0.6s; animation-iteration-count: infinite;"></div>
                    <div class="absolute w-12 h-12 rounded-full bg-amber-400/40 blur-md"></div>
                    <div class="relative z-10 w-10 h-10 rounded-full bg-gradient-to-tr from-amber-600 via-amber-500 to-yellow-400 border-[3px] border-white shadow-2xl flex items-center justify-center text-white">
                        <svg class="w-5 h-5 fill-current" viewBox="0 0 24 24">
                            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                        </svg>
                    </div>
                    <div class="absolute -bottom-1 whitespace-nowrap bg-slate-900/90 backdrop-blur-md text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-md border border-white/20">
                        Your Location
                    </div>
                </div>
            `;

            const userMarkerIcon = L.divIcon({
                className: "custom-radar-center-pin",
                html: userIconHtml,
                iconSize: [180, 180],
                iconAnchor: [90, 90],
            });

            const userMarker = L.marker([centerLat, centerLng], {
                icon: userMarkerIcon,
                zIndexOffset: 500,
            }).addTo(map);
            userMarkerRef.current = userMarker;

            mapInstanceRef.current = map;
        } catch (e) {
            console.warn("SearchingRadarMap: Leaflet map init skipped (test/SSR):", e);
        }

        return () => {
            if (mapInstanceRef.current) {
                mapInstanceRef.current.remove();
                mapInstanceRef.current = null;
            }
            userMarkerRef.current = null;
            radiusCircleRef.current = null;
        };
    }, []);

    // ─────────────────────────────────────────────────────────────────────────
    // 5. Update Center Position & Search Radius Circle (10km -> 15km)
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        if (!mapInstanceRef.current) return;

        // 1. Move user marker to authentic user coordinates
        if (userMarkerRef.current) {
            userMarkerRef.current.setLatLng([centerLat, centerLng]);
        }

        // 2. Move search radius circle to authentic coordinates and update radius
        if (radiusCircleRef.current) {
            radiusCircleRef.current.setLatLng([centerLat, centerLng]);
            radiusCircleRef.current.setRadius(searchRadiusKm * 1000);
        }

        // 3. Re-center & fly map camera to user location
        const targetZoom = searchRadiusKm === 10 ? 12 : 11;
        mapInstanceRef.current.flyTo([centerLat, centerLng], targetZoom, { duration: 1.2 });
    }, [searchRadiusKm, centerLat, centerLng]);

    // ─────────────────────────────────────────────────────────────────────────
    // 6. Render Verified Provider/Expert Markers on Real Coordinates
    // ─────────────────────────────────────────────────────────────────────────
    useEffect(() => {
        const map = mapInstanceRef.current;
        if (!map) return;

        // Clean up previous candidate markers
        candidateMarkersRef.current.forEach((m) => m.remove());
        candidateMarkersRef.current = [];

        // Render each genuine candidate
        candidateMarkersRef.current = activeCandidates.map((prov) => {
            const provHtml = `
                <div class="relative flex items-center justify-center -translate-x-1/2 -translate-y-1/2 group cursor-pointer" style="width: 50px; height: 50px;">
                    <!-- Pulse Beacon Ring -->
                    <span class="absolute w-9 h-9 rounded-full bg-blue-500/25 animate-pulse"></span>
                    <!-- Provider Avatar Badge -->
                    <div class="relative z-10 w-9 h-9 rounded-full bg-white border-2 border-amber-500 shadow-xl flex items-center justify-center text-sm transform transition-transform group-hover:scale-110">
                        <span>${prov.icon}</span>
                    </div>
                    <!-- Verified Status Beacon -->
                    <span class="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white shadow-xs"></span>
                    <!-- Floating Identity Pill -->
                    <div class="absolute -top-5 whitespace-nowrap bg-white/95 backdrop-blur-sm text-slate-800 text-[9px] font-bold px-1.5 py-0.5 rounded-md shadow border border-slate-200/80 flex items-center gap-1">
                        <span class="text-amber-500">★</span>
                        <span>${prov.rating}</span>
                        <span class="text-slate-400">•</span>
                        <span>${prov.name}</span>
                        <span class="text-amber-600 font-semibold">(${prov.distanceKm}km)</span>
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

            marker.bindTooltip(
                `<b>${prov.name}</b><br/>Verified Specialist • ★ ${prov.rating}<br/>${prov.distanceKm} km from you`,
                { direction: "top", offset: [0, -18] }
            );

            return marker;
        });
    }, [activeCandidates]);

    const handleRecenter = () => {
        if (!mapInstanceRef.current) return;
        const targetZoom = searchRadiusKm === 10 ? 12 : 11;
        mapInstanceRef.current.flyTo([centerLat, centerLng], targetZoom, { duration: 0.8 });
    };

    const formatTime = (secs: number) => {
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    };

    const mainServiceName =
        services[0]?.subServiceName ||
        services[0]?.serviceName ||
        (searchType === "field_expert" ? "Expert Consultation" : "Requested Service");
    const servicesCount = services.length;

    return (
        <div className={`relative w-full rounded-2xl overflow-hidden border border-slate-200/90 shadow-xl bg-slate-900 ${className}`}>
            {/* ── Top Floating Radar Search HUD ───────────────────────────── */}
            <div className="absolute top-3 left-3 right-3 z-[1000] pointer-events-none flex items-center justify-between gap-2 flex-wrap">
                {/* Search Radius Pill (10km -> 15km) */}
                <div className="pointer-events-auto bg-slate-950/85 backdrop-blur-md px-3 py-1.5 rounded-xl shadow-lg border border-white/15 text-white flex items-center gap-2 text-xs">
                    <span className="relative flex h-2.5 w-2.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                    </span>
                    <span className="font-bold text-emerald-400">
                        Radius: {searchRadiusKm} km
                    </span>
                    {hasExpandedRadius && (
                        <span className="text-[10px] text-amber-300 font-medium px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/30">
                            Auto-Extended
                        </span>
                    )}
                </div>

                {/* Live Timer Pill */}
                <div className="pointer-events-auto bg-slate-950/85 backdrop-blur-md px-3 py-1.5 rounded-xl shadow-lg border border-white/15 text-white flex items-center gap-2 font-mono text-xs">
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

            {/* ── Recenter Camera Button ──────────────────────────────────── */}
            <div className="absolute right-3 bottom-[185px] sm:bottom-[175px] z-[1000] pointer-events-none">
                <button
                    type="button"
                    onClick={handleRecenter}
                    className="pointer-events-auto w-10 h-10 rounded-xl bg-white shadow-lg border border-slate-200 text-slate-700 hover:text-amber-600 hover:bg-amber-50 active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                    title="Recenter map on your location"
                >
                    <Compass className="w-5 h-5" />
                </button>
            </div>

            {/* ── Bottom Search Status Drawer ─────────────────────────────── */}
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
                                    {searchType === "field_expert"
                                        ? "Locating Field Expert…"
                                        : "Locating Service Provider…"}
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
                                {userAddress || "Pinned Location"}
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
                                    Specialists in your area are currently reviewing your request. Are you sure you want to stop searching?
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
