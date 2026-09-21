import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { db } from "@/config/firebase.ts";
import { Header } from "@/components/ui/header.tsx";
import {
    Breadcrumb, BreadcrumbItem, BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar.tsx";
import { Separator } from "@/components/ui/separator.tsx";
import {
    Star, CheckCircle2, AlertCircle,
    Phone, Mail, Clock, Navigation, Frown,
    MapPin, ArrowRight,
} from "lucide-react";
import { SearchingRadarMap } from "@/components/map/searching-radar-map.tsx";

/* ── Constants ─────────────────────────────────────────────────── */

// Assumed average city travel speed (km/h) used to turn distance into a rough arrival
// estimate. Not a routed travel time — a display estimate only.
const ETA_AVG_SPEED_KMH = 25;

// If no provider has accepted within this window we stop waiting and show the
// "no providers" state, so the user is never stuck on a spinner forever.
const SAFETY_TIMEOUT_MS = 180000; // 3 minutes

const formatPrice = (price: number) => `₦${price.toLocaleString("en-NG")}`;

/* ── Types ─────────────────────────────────────────────────────── */

interface RequestService {
    serviceId: string;
    serviceName: string;
    subcategoryId: string;
    subcategoryName: string;
    subServiceId: string;
    subServiceName: string;
    price: number;
    duration: string;
    description?: string;
}

interface MatchedProvider {
    providerId: string;
    name: string;
    email: string;
    phone: string;
    profileImage: string;
    rating: number;
    distance: number;
}

interface MatchRequest {
    services: RequestService[];
    totalAmount: number;
    userLocation: { latitude: number; longitude: number } | null;
    provider: MatchedProvider;
}

type MatchStatus = "listening" | "pending" | "accepted" | "no_providers_available" | "error";

/* ── Rating stars ──────────────────────────────────────────────── */

function Stars({ rating, size = 16 }: { rating: number; size?: number }) {
    const rounded = Math.round(rating);
    return (
        <span className="inline-flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((s) => (
                <Star
                    key={s}
                    style={{ width: size, height: size }}
                    className={s <= rounded ? "fill-amber-400 text-amber-400" : "fill-slate-200 text-slate-200"}
                />
            ))}
        </span>
    );
}

/* ── Waiting state (Bolt / inDrive style Radar Search) ───────────── */

function WaitingState({
    userLocation,
    userAddress,
    services,
    totalAmount,
    onCancel,
}: {
    userLocation?: { latitude: number; longitude: number } | null;
    userAddress?: string;
    services?: Array<{
        subServiceName?: string;
        serviceName?: string;
        subcategoryName?: string;
        price?: number;
    }>;
    totalAmount?: number;
    onCancel?: () => void;
}) {
    return (
        <div className="max-w-3xl mx-auto px-3 sm:px-4 md:px-6 pt-4 pb-20">
            <SearchingRadarMap
                userLocation={userLocation ?? null}
                userAddress={userAddress}
                services={services}
                totalAmount={totalAmount}
                onCancel={onCancel}
            />
        </div>
    );
}

/* ── No providers state ────────────────────────────────────────── */

function NoProvidersState({ onRetry, onGoBack }: { onRetry: () => void; onGoBack: () => void }) {
    return (
        <div className="max-w-md mx-auto px-5 py-20 text-center">
            <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mx-auto mb-5 shadow-2xs">
                <Frown className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900 mb-3 tracking-tight">
                No providers available right now
            </h2>
            <p className="text-sm text-slate-500 leading-relaxed mb-8">
                No providers matching your request are available at the moment.
                Try again shortly — providers come online throughout the day.
            </p>
            <div className="flex gap-3 justify-center flex-wrap">
                <Button
                    className="bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-bold px-6 rounded-xl shadow-xs cursor-pointer"
                    onClick={onRetry}
                >
                    Try Again
                </Button>
                <Button variant="outline" className="rounded-xl" onClick={onGoBack}>
                    Go Back
                </Button>
            </div>
        </div>
    );
}

/* ── Error state ───────────────────────────────────────────────── */

function ErrorState({ onGoBack }: { onGoBack: () => void }) {
    return (
        <div className="max-w-md mx-auto px-5 py-20 text-center">
            <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center text-amber-500 mx-auto mb-5 shadow-2xs">
                <AlertCircle className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900 mb-3 tracking-tight">
                Something went wrong
            </h2>
            <p className="text-sm text-slate-500 leading-relaxed mb-8">
                We couldn't retrieve your match status. The request may be missing or the link
                may be invalid.
            </p>
            <Button
                className="bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-bold px-6 rounded-xl shadow-xs cursor-pointer"
                onClick={onGoBack}
            >
                Go Back
            </Button>
        </div>
    );
}

/* ── Provider location map (Leaflet with OpenStreetMap LGA/Place labels) ─ */

function ProviderMap({
    provider,
    userLocation,
}: {
    provider: { latitude: number; longitude: number } | null;
    userLocation: { latitude: number; longitude: number } | null;
}) {
    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapInstanceRef = useRef<L.Map | null>(null);

    useEffect(() => {
        if (!mapContainerRef.current || mapInstanceRef.current) return;
        if (!provider && !userLocation) return;

        try {
            const centerLat = provider?.latitude ?? userLocation?.latitude ?? 9.0765;
            const centerLng = provider?.longitude ?? userLocation?.longitude ?? 7.3986;

            const map = L.map(mapContainerRef.current, {
                center: [centerLat, centerLng],
                zoom: 13,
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

            const bounds: [number, number][] = [];

            // User Destination Pin
            if (userLocation) {
                const destIcon = L.divIcon({
                    className: "custom-dest-pin",
                    html: `
                        <div style="position: relative; display: flex; align-items: center; justify-content: center; transform: translate(-50%, -50%);">
                            <span style="position: absolute; width: 28px; height: 28px; border-radius: 9999px; background: rgba(16, 185, 129, 0.25); animation: ping 2s infinite;"></span>
                            <div style="width: 26px; height: 26px; border-radius: 9999px; background: #059669; border: 2.5px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center; color: white;">
                                <svg style="width: 14px; height: 14px; fill: currentColor;" viewBox="0 0 24 24">
                                    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                                </svg>
                            </div>
                        </div>
                    `,
                    iconSize: [26, 26],
                    iconAnchor: [13, 13],
                });
                L.marker([userLocation.latitude, userLocation.longitude], {
                    icon: destIcon,
                    title: "Your location",
                }).addTo(map);
                bounds.push([userLocation.latitude, userLocation.longitude]);
            }

            // Provider Vehicle Pin
            if (provider) {
                const provIcon = L.divIcon({
                    className: "custom-prov-pin",
                    html: `
                        <div style="position: relative; display: flex; align-items: center; justify-content: center; transform: translate(-50%, -50%);">
                            <div style="width: 34px; height: 34px; border-radius: 9999px; background: linear-gradient(135deg, #FFDB58 0%, #F59E0B 100%); border: 2.5px solid white; box-shadow: 0 4px 12px rgba(0,0,0,0.25); display: flex; align-items: center; justify-content: center; color: #0f172a;">
                                <svg style="width: 18px; height: 18px; fill: currentColor;" viewBox="0 0 24 24">
                                    <path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.04 3H5.81l1.04-3zM19 17H5v-4.66l.12-.34h13.77l.11.34V17z"/>
                                    <circle cx="7.5" cy="14.5" r="1.5"/>
                                    <circle cx="16.5" cy="14.5" r="1.5"/>
                                </svg>
                            </div>
                        </div>
                    `,
                    iconSize: [34, 34],
                    iconAnchor: [17, 17],
                });
                L.marker([provider.latitude, provider.longitude], {
                    icon: provIcon,
                    title: "Provider",
                }).addTo(map);
                bounds.push([provider.latitude, provider.longitude]);
            }

            // Connecting Polyline & OSRM Driving Route
            if (provider && userLocation) {
                // Dashed baseline
                L.polyline([
                    [provider.latitude, provider.longitude],
                    [userLocation.latitude, userLocation.longitude],
                ], {
                    color: "#F59E0B",
                    weight: 3,
                    dashArray: "6, 8",
                    opacity: 0.6,
                }).addTo(map);

                // Driving road geometry from OSRM
                const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${provider.longitude},${provider.latitude};${userLocation.longitude},${userLocation.latitude}?overview=full&geometries=geojson`;
                fetch(osrmUrl)
                    .then(res => res.json())
                    .then(data => {
                        if (data.routes && data.routes[0] && mapInstanceRef.current) {
                            const coords: [number, number][] = data.routes[0].geometry.coordinates.map(
                                ([lng, lat]: [number, number]) => [lat, lng]
                            );
                            L.polyline(coords, {
                                color: "#10B981",
                                weight: 5,
                                opacity: 0.9,
                            }).addTo(mapInstanceRef.current);
                        }
                    })
                    .catch(() => {});
            }

            if (bounds.length > 1) {
                map.fitBounds(L.latLngBounds(bounds), { padding: [40, 40], maxZoom: 15 });
            }

            mapInstanceRef.current = map;
        } catch (err) {
            console.warn("ProviderMap Leaflet init:", err);
        }

        return () => {
            if (mapInstanceRef.current) {
                mapInstanceRef.current.remove();
                mapInstanceRef.current = null;
            }
        };
    }, [provider, userLocation]);

    if (!provider && !userLocation) {
        return (
            <div className="w-full h-[240px] rounded-xl bg-slate-100 flex items-center justify-center text-sm text-slate-500">
                Location unavailable
            </div>
        );
    }

    return (
        <div className="relative w-full h-[240px] sm:h-[280px] rounded-xl overflow-hidden border border-slate-200 shadow-inner bg-slate-100">
            <div ref={mapContainerRef} className="w-full h-full z-10" />
            <div className="absolute top-2.5 right-2.5 z-20 bg-white/95 backdrop-blur-md px-2.5 py-1 rounded-full text-[11px] font-bold text-slate-800 shadow-2xs border border-slate-200 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Live Route Connected</span>
            </div>
        </div>
    );
}

/* ── Matched provider view (World-Class Bolt / Uber Experience) ──── */

function MatchedProviderView({
    request,
    providerLocation,
    reviewsCount,
    onProceed,
    onCancel,
}: {
    request: MatchRequest;
    providerLocation: { latitude: number; longitude: number } | null;
    reviewsCount: number;
    onProceed: () => void;
    onCancel: () => void;
}) {
    const { provider, services, totalAmount, userLocation } = request;

    const initials = provider.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();

    // Rough arrival estimate from the recorded distance (not a routed travel time).
    const arrivalMinutes =
        provider.distance > 0
            ? Math.max(1, Math.round((provider.distance / ETA_AVG_SPEED_KMH) * 60))
            : null;

    return (
        <div className="max-w-3xl mx-auto px-3.5 sm:px-6 pt-4 pb-36">
            {/* World-Class Success Banner */}
            <div className="relative overflow-hidden rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-500/10 via-amber-400/5 to-emerald-500/10 p-4 sm:p-5 mb-6 shadow-xs">
                <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-xs shrink-0">
                        <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                            <h3 className="font-extrabold text-base sm:text-lg text-slate-950">
                                Provider found!
                            </h3>
                            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                                Match Confirmed
                            </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-600 mt-0.5 leading-snug">
                            {provider.name} accepted your request and is ready to help.
                        </p>
                    </div>
                </div>
            </div>

            {/* Provider Identity Profile Card */}
            <Card className="rounded-2xl border-slate-200/90 shadow-2xs mb-5 overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-6">
                    <div className="flex items-start gap-4 sm:gap-5">
                        <div className="relative shrink-0">
                            <Avatar className="w-16 h-16 sm:w-20 sm:h-20 ring-4 ring-amber-100 shadow-xs">
                                <AvatarImage src={provider.profileImage} alt={provider.name} />
                                <AvatarFallback className="bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-black text-xl">
                                    {initials}
                                </AvatarFallback>
                            </Avatar>
                            <span className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-emerald-500 border-2 border-white shadow-2xs" />
                        </div>

                        <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h2 className="text-xl sm:text-2xl font-black text-slate-950 tracking-tight">
                                    {provider.name}
                                </h2>
                                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-bold gap-1 px-2.5 py-0.5">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                    Verified
                                </Badge>
                            </div>

                            {/* Ratings & Reviews */}
                            <div className="flex items-center gap-2 mt-2 flex-wrap">
                                <Stars rating={provider.rating} size={15} />
                                <span className="text-sm font-extrabold text-slate-900">
                                    {provider.rating.toFixed(1)}
                                </span>
                                <span className="text-xs text-slate-500">
                                    ({reviewsCount} {reviewsCount === 1 ? "review" : "reviews"})
                                </span>
                            </div>

                            {/* Distance & ETA chips */}
                            <div className="flex items-center gap-2 mt-3 flex-wrap">
                                {provider.distance > 0 && (
                                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 bg-amber-50/90 border border-amber-200/80 rounded-full px-3 py-1 shadow-2xs">
                                        <Navigation className="w-3.5 h-3.5 text-amber-600" />
                                        {provider.distance.toFixed(1)} km away
                                    </span>
                                )}
                                {arrivalMinutes !== null && (
                                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 bg-emerald-50/90 border border-emerald-200/80 rounded-full px-3 py-1 shadow-2xs">
                                        <Clock className="w-3.5 h-3.5 text-emerald-600" />
                                        ~{arrivalMinutes} min away
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* Direct Contact Card */}
            <Card className="rounded-2xl border-slate-200/90 shadow-2xs mb-5 overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-6">
                    <h3 className="font-extrabold text-slate-900 text-base mb-3.5 flex items-center gap-2">
                        <span>Contact</span>
                        <span className="text-xs font-normal text-slate-400">Direct provider connection</span>
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {provider.phone && (
                            <a
                                href={`tel:${provider.phone}`}
                                className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80 hover:bg-amber-50/60 hover:border-amber-300 transition-colors group"
                            >
                                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                                    <Phone className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[10px] uppercase font-bold text-slate-400">Phone</p>
                                    <p className="text-sm font-bold text-slate-900 truncate">{provider.phone}</p>
                                </div>
                            </a>
                        )}

                        {provider.email && (
                            <a
                                href={`mailto:${provider.email}`}
                                className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80 hover:bg-amber-50/60 hover:border-amber-300 transition-colors group"
                            >
                                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                                    <Mail className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[10px] uppercase font-bold text-slate-400">Email</p>
                                    <p className="text-sm font-bold text-slate-900 truncate">{provider.email}</p>
                                </div>
                            </a>
                        )}
                    </div>
                </CardContent>
            </Card>

            {/* Live Leaflet Route Map Card */}
            <Card className="rounded-2xl border-slate-200/90 shadow-2xs mb-5 overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-3">
                        <h3 className="font-extrabold text-slate-900 text-base">Location</h3>
                        <span className="text-xs text-slate-500 font-medium">GPS Dispatch Preview</span>
                    </div>

                    <ProviderMap provider={providerLocation} userLocation={userLocation} />

                    <p className="text-xs text-slate-500 mt-2.5 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                        Provider and your pinned service location.
                    </p>
                </CardContent>
            </Card>

            {/* Services Summary Card */}
            <Card className="rounded-2xl border-slate-200/90 shadow-2xs mb-5 overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-3.5">
                        <h3 className="font-extrabold text-slate-900 text-base">Services</h3>
                        <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-xs font-semibold">
                            {services.length} {services.length === 1 ? "Item" : "Items"}
                        </Badge>
                    </div>

                    <div className="space-y-3">
                        {services.map((item, index) => (
                            <div key={index} className="flex justify-between items-start gap-3 p-3 rounded-xl bg-slate-50/80 border border-slate-100">
                                <div className="min-w-0">
                                    <p className="font-bold text-slate-900 text-sm">{item.subServiceName}</p>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {item.subcategoryName} · {item.duration}
                                    </p>
                                </div>
                                <p className="font-black text-slate-900 text-sm whitespace-nowrap">
                                    {formatPrice(item.price)}
                                </p>
                            </div>
                        ))}
                    </div>

                    <Separator className="my-4" />

                    <div className="space-y-2">
                        <div className="flex justify-between items-center text-xs text-slate-500">
                            <span>Service Protection & Escrow</span>
                            <span className="font-bold text-emerald-600">Included</span>
                        </div>
                        <div className="flex justify-between items-center pt-1">
                            <span className="font-extrabold text-base text-slate-900">Total</span>
                            <span className="font-black text-xl text-emerald-600">
                                {formatPrice(totalAmount)}
                            </span>
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* Sticky Floating Action Bar */}
            <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-2xl px-4 sm:px-6 py-3.5">
                <div className="max-w-3xl mx-auto flex gap-3 items-center">
                    <Button
                        variant="outline"
                        className="h-12 px-5 rounded-xl border-slate-300 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        onClick={onCancel}
                    >
                        Cancel
                    </Button>
                    <Button
                        className="flex-1 h-12 rounded-xl bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-black text-base shadow-md cursor-pointer flex items-center justify-center gap-2"
                        onClick={onProceed}
                    >
                        <span>Proceed to Payment</span>
                        <ArrowRight className="w-4 h-4" />
                    </Button>
                </div>
            </div>
        </div>
    );
}

/* ── Main page ─────────────────────────────────────────────────── */

function ServiceMatchResult() {
    const { id } = useParams();
    const navigate = useNavigate();

    const [status, setStatus] = useState<MatchStatus>("listening");
    const [request, setRequest] = useState<MatchRequest | null>(null);
    const [providerLocation, setProviderLocation] = useState<{
        latitude: number;
        longitude: number;
    } | null>(null);
    const [reviewsCount, setReviewsCount] = useState<number>(0);
    const [cartIds, setCartIds] = useState<string[]>([]);
    const [pendingDetails, setPendingDetails] = useState<{
        userLocation: { latitude: number; longitude: number } | null;
        userAddress: string;
        services: any[];
        totalAmount: number;
    } | null>(null);

    const resolvedRef = useRef(false);

    useEffect(() => {
        if (!id) {
            setStatus("error");
            return;
        }

        resolvedRef.current = false;

        const unsubscribe = onSnapshot(
            doc(db, "serviceRequests", id),
            async (snapshot) => {
                if (!snapshot.exists()) {
                    setStatus("error");
                    return;
                }

                const data = snapshot.data();

                if (data) {
                    if (Array.isArray(data.cartIds)) {
                        setCartIds(data.cartIds);
                    }
                    setPendingDetails({
                        userLocation: data.userLocation
                            ? { latitude: data.userLocation.latitude, longitude: data.userLocation.longitude }
                            : null,
                        userAddress: data.userAddress || data.userLocation?.address || "",
                        services: data.services || [],
                        totalAmount: data.totalAmount || 0,
                    });
                }

                if (data.status === "accepted" && data.acceptedBy) {
                    resolvedRef.current = true;

                    setRequest({
                        services: data.services || [],
                        totalAmount: data.totalAmount || 0,
                        userLocation: data.userLocation
                            ? {
                                latitude: data.userLocation.latitude,
                                longitude: data.userLocation.longitude,
                            }
                            : null,
                        provider: {
                            providerId: data.acceptedBy,
                            name: data.acceptedByName || "Provider",
                            email: data.acceptedByEmail || "",
                            phone: data.acceptedByPhone || "",
                            profileImage: data.acceptedByProfileImage || "",
                            rating: data.acceptedByRating || 0,
                            distance: data.acceptedByDistance || 0,
                        },
                    });
                    setStatus("accepted");

                    try {
                        const providerDoc = await getDoc(doc(db, "users", data.acceptedBy));
                        if (providerDoc.exists()) {
                            const p = providerDoc.data();
                            if (p.location?.latitude && p.location?.longitude) {
                                setProviderLocation({
                                    latitude: p.location.latitude,
                                    longitude: p.location.longitude,
                                });
                            }
                            if (typeof p.rating === "number") {
                                setRequest((prev) =>
                                    prev ? { ...prev, provider: { ...prev.provider, rating: p.rating } } : prev
                                );
                            }
                            setReviewsCount(p.ratingCount ?? p.reviewsCount ?? 0);
                        }
                    } catch (error) {
                        console.error("ServiceMatchResult: failed to load provider doc:", error);
                    }
                } else if (data.status === "no_providers_available") {
                    resolvedRef.current = true;
                    setStatus("no_providers_available");
                } else if (data.status === "error") {
                    resolvedRef.current = true;
                    setStatus("error");
                } else {
                    setStatus("pending");
                }
            },
            (error) => {
                console.error("ServiceMatchResult: snapshot error:", error);
                setStatus("error");
            }
        );

        const timeoutId = setTimeout(() => {
            if (!resolvedRef.current) {
                setStatus("no_providers_available");
            }
        }, SAFETY_TIMEOUT_MS);

        return () => {
            unsubscribe();
            clearTimeout(timeoutId);
        };
    }, [id]);

    const cartQuery = useMemo(
        () => (cartIds.length ? `?cartIds=${cartIds.join(",")}` : ""),
        [cartIds]
    );

    const handleProceed = () => {
        navigate(`/services/payment-summary?requestId=${id}`);
    };

    const handleRetry = () => {
        navigate(`/services/book-service${cartQuery}`);
    };

    return (
        <div className="min-h-screen">
            <Header
                leftSide={
                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/services">Services</BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage>
                                    {status === "accepted" ? "Provider Matched" : "Finding Provider"}
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                }
                EnableProfile
            />

            {(status === "listening" || status === "pending") && (
                <WaitingState
                    userLocation={pendingDetails?.userLocation}
                    userAddress={pendingDetails?.userAddress}
                    services={pendingDetails?.services}
                    totalAmount={pendingDetails?.totalAmount}
                    onCancel={() => navigate("/services")}
                />
            )}

            {status === "accepted" && request && (
                <MatchedProviderView
                    request={request}
                    providerLocation={providerLocation}
                    reviewsCount={reviewsCount}
                    onProceed={handleProceed}
                    onCancel={() => navigate("/services")}
                />
            )}

            {status === "no_providers_available" && (
                <NoProvidersState onRetry={handleRetry} onGoBack={() => navigate("/services")} />
            )}

            {status === "error" && <ErrorState onGoBack={() => navigate("/services")} />}
        </div>
    );
}

export default ServiceMatchResult;
