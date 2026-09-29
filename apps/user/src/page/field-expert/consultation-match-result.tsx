import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getFirestore, doc, onSnapshot, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { db, functions, auth } from "@/config/firebase.ts";
import { CLIENT_MATCH_TIMEOUT_MS } from "@/lib/consultation-pricing.ts";
import { Header } from "@/components/ui/header.tsx";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar.tsx";
import {
    Star,
    CheckCircle2,
    AlertCircle,
    Phone,
    Mail,
    Clock,
    Navigation,
    Frown,
    MapPin,
    ArrowRight,
    MessageSquare,
    Sparkles,
    Calendar,
    GraduationCap,
    Award,
    ShieldCheck,
} from "lucide-react";
import { SearchingRadarMap } from "@/components/map/searching-radar-map.tsx";

/* ── Constants ─────────────────────────────────────────────────── */

const ETA_AVG_SPEED_KMH = 25;

const formatPrice = (price: number) => `₦${price.toLocaleString("en-NG")}`;

/* ── Types ─────────────────────────────────────────────────────── */

interface ExpertExpertise {
    id: string;
    name: string;
}

interface MatchedExpert {
    expertId: string;
    expertName: string;
    expertEmail: string;
    expertPhone: string;
    expertProfileImage: string;
    expertRating: number;
    expertBio: string;
    expertEducation: string;
    expertExpertise: ExpertExpertise[];
    distance?: number;
    location?: { latitude: number; longitude: number } | null;
}

interface ConsultationRequestData {
    id: string;
    userId: string;
    userName: string;
    expertiseType: string;
    category?: string;
    preferences?: {
        reason?: string;
        experience?: string;
        hours?: number;
        sessionType?: "online" | "physical";
    };
    quotedAmount?: number;
    userLocation?: { latitude: number; longitude: number; address?: string } | null;
    status: MatchStatus;
    acceptedBy?: string;
}

type MatchStatus = "listening" | "pending" | "accepted" | "no_experts_available" | "error";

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

/* ── Waiting State (Bolt / inDrive Radar Map Experience) ────────── */

function WaitingState({
    userLocation,
    userAddress,
    expertiseType,
    quotedAmount,
    onCancel,
}: {
    userLocation?: { latitude: number; longitude: number } | null;
    userAddress?: string;
    expertiseType?: string;
    quotedAmount?: number;
    onCancel?: () => void;
}) {
    const consultationServices = [
        {
            subServiceName: `${expertiseType || "Field Expert"} Consultation`,
            serviceName: "Professional Advisory Session",
            subcategoryName: "Field Expert",
            price: quotedAmount || 0,
        },
    ];

    return (
        <div className="max-w-3xl mx-auto px-3 sm:px-4 md:px-6 pt-4 pb-20">
            <SearchingRadarMap
                userLocation={userLocation ?? null}
                userAddress={userAddress}
                services={consultationServices}
                totalAmount={quotedAmount || 0}
                searchType="field_expert"
                expertiseType={expertiseType}
                onCancel={onCancel}
            />
        </div>
    );
}

/* ── No Experts Available State ─────────────────────────────────── */

function NoExpertsState({ onGoBack }: { onGoBack: () => void }) {
    return (
        <div className="max-w-md mx-auto px-5 py-20 text-center">
            <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mx-auto mb-5 shadow-2xs">
                <Frown className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900 mb-3 tracking-tight">
                No field expert found
            </h2>
            <p className="text-sm text-slate-500 leading-relaxed mb-8">
                No field expert found within 15 km of your location.
                Experts come online throughout the day. Please try again shortly.
            </p>
            <div className="flex gap-3 justify-center flex-wrap">
                <Button variant="outline" className="rounded-xl cursor-pointer" onClick={onGoBack}>
                    Go Back
                </Button>
            </div>
        </div>
    );
}

/* ── Error State ───────────────────────────────────────────────── */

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
                We couldn't retrieve your consultation match status. The request may have expired or is invalid.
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

/* ── Expert Location Map (Carto Tiles + Polyline Route) ────────── */

function ExpertMap({
    expertLocation,
    userLocation,
}: {
    expertLocation: { latitude: number; longitude: number } | null;
    userLocation: { latitude: number; longitude: number } | null;
}) {
    const mapContainerRef = useRef<HTMLDivElement | null>(null);
    const mapInstanceRef = useRef<L.Map | null>(null);

    useEffect(() => {
        if (!mapContainerRef.current || mapInstanceRef.current) return;
        if (!expertLocation && !userLocation) return;

        try {
            const centerLat = expertLocation?.latitude ?? userLocation?.latitude ?? 9.0765;
            const centerLng = expertLocation?.longitude ?? userLocation?.longitude ?? 7.3986;

            const map = L.map(mapContainerRef.current, {
                center: [centerLat, centerLng],
                zoom: 13,
                zoomControl: true,
                attributionControl: false,
            });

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

            // User pin
            if (userLocation) {
                const userIcon = L.divIcon({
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
                    icon: userIcon,
                    title: "Your location",
                }).addTo(map);
                bounds.push([userLocation.latitude, userLocation.longitude]);
            }

            // Expert pin
            if (expertLocation) {
                const expertIcon = L.divIcon({
                    className: "custom-expert-pin",
                    html: `
                        <div style="position: relative; display: flex; align-items: center; justify-content: center; transform: translate(-50%, -50%);">
                            <div style="width: 34px; height: 34px; border-radius: 9999px; background: linear-gradient(135deg, #FFDB58 0%, #F59E0B 100%); border: 2.5px solid white; box-shadow: 0 4px 12px rgba(0,0,0,0.25); display: flex; align-items: center; justify-content: center; color: #0f172a;">
                                <svg style="width: 18px; height: 18px; fill: currentColor;" viewBox="0 0 24 24">
                                    <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/>
                                </svg>
                            </div>
                        </div>
                    `,
                    iconSize: [34, 34],
                    iconAnchor: [17, 17],
                });
                L.marker([expertLocation.latitude, expertLocation.longitude], {
                    icon: expertIcon,
                    title: "Field Expert",
                }).addTo(map);
                bounds.push([expertLocation.latitude, expertLocation.longitude]);
            }

            if (expertLocation && userLocation) {
                L.polyline([
                    [expertLocation.latitude, expertLocation.longitude],
                    [userLocation.latitude, userLocation.longitude],
                ], {
                    color: "#F59E0B",
                    weight: 3,
                    dashArray: "6, 8",
                    opacity: 0.6,
                }).addTo(map);
            }

            if (bounds.length > 1) {
                map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
            }

            mapInstanceRef.current = map;
        } catch (e) {
            console.error("Leaflet map initialization error:", e);
        }

        return () => {
            if (mapInstanceRef.current) {
                mapInstanceRef.current.remove();
                mapInstanceRef.current = null;
            }
        };
    }, [expertLocation, userLocation]);

    return (
        <div
            ref={mapContainerRef}
            className="w-full h-52 sm:h-64 rounded-xl overflow-hidden shadow-inner border border-slate-200"
        />
    );
}

/* ── Matched Expert View (Identical High Standard to Service Match) ── */

function MatchedExpertView({
    expert,
    request,
    onProceed,
}: {
    expert: MatchedExpert;
    request: ConsultationRequestData;
    onProceed: () => void;
}) {
    const navigate = useNavigate();
    const initials = expert.expertName
        .split(" ")
        .map((n) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();

    const distance = expert.distance ?? 0;
    const arrivalMinutes = distance > 0 ? Math.max(1, Math.round((distance / ETA_AVG_SPEED_KMH) * 60)) : null;
    const hours = request.preferences?.hours || 1;
    const sessionType = request.preferences?.sessionType || "online";
    const totalAmount = request.quotedAmount || 0;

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
                                Field Expert Found!
                            </h3>
                            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                                Match Confirmed
                            </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-600 mt-0.5 leading-snug">
                            <strong>{expert.expertName}</strong> accepted your request and is ready for your consultation.
                        </p>
                    </div>
                </div>
            </div>

            {/* Expert Identity Card */}
            <Card className="rounded-2xl border-slate-200/90 shadow-2xs mb-5 overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-6">
                    <div className="flex items-start gap-4 sm:gap-5">
                        <div className="relative shrink-0">
                            <Avatar className="w-16 h-16 sm:w-20 sm:h-20 ring-4 ring-amber-100 shadow-xs">
                                <AvatarImage src={expert.expertProfileImage} alt={expert.expertName} />
                                <AvatarFallback className="bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-black text-xl">
                                    {initials}
                                </AvatarFallback>
                            </Avatar>
                            <span className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-emerald-500 border-2 border-white shadow-2xs" />
                        </div>

                        <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h2 className="text-xl sm:text-2xl font-black text-slate-950 tracking-tight">
                                    {expert.expertName}
                                </h2>
                                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-bold gap-1 px-2.5 py-0.5">
                                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                    Verified Expert
                                </Badge>
                            </div>

                            {/* Ratings */}
                            <div className="flex items-center gap-2 mt-2 flex-wrap">
                                <Stars rating={expert.expertRating || 5} size={15} />
                                <span className="text-sm font-extrabold text-slate-900">
                                    {(expert.expertRating || 5).toFixed(1)}
                                </span>
                                <span className="text-xs text-slate-500 font-medium">
                                    • Verified Reviews
                                </span>
                            </div>

                            {/* Expertise badges */}
                            <div className="flex items-center gap-1.5 mt-3 flex-wrap">
                                {expert.expertExpertise?.map((e) => (
                                    <span
                                        key={e.id}
                                        className="inline-flex items-center text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200"
                                    >
                                        {e.name}
                                    </span>
                                ))}
                                {distance > 0 && (
                                    <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 bg-slate-100 rounded-full px-2.5 py-0.5">
                                        <Navigation className="w-3 h-3 text-amber-600" />
                                        {distance.toFixed(1)} km away
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {expert.expertBio && (
                        <p className="mt-4 pt-4 border-t border-slate-100 text-xs sm:text-sm text-slate-600 leading-relaxed">
                            {expert.expertBio}
                        </p>
                    )}
                </CardContent>
            </Card>

            {/* Direct Contact Card */}
            <Card className="rounded-2xl border-slate-200/90 shadow-2xs mb-5 overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-6">
                    <h3 className="font-extrabold text-slate-900 text-base mb-3.5 flex items-center justify-between">
                        <span>Direct Communication</span>
                        <span className="text-xs font-medium text-slate-400">Available upon booking</span>
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                            type="button"
                            onClick={() => navigate(`/field-experts/message-expert?requestId=${request.id}`)}
                            className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 hover:bg-amber-50/60 hover:border-amber-300 transition-colors group cursor-pointer text-left"
                        >
                            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                                <MessageSquare className="w-5 h-5 text-amber-700" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-[10px] uppercase font-bold text-slate-400">In-App Chat</p>
                                <p className="text-sm font-bold text-slate-900 truncate">Message Expert</p>
                            </div>
                        </button>

                        {expert.expertPhone && (
                            <a
                                href={`tel:${expert.expertPhone}`}
                                className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 hover:bg-amber-50/60 hover:border-amber-300 transition-colors group text-left"
                            >
                                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                                    <Phone className="w-5 h-5 text-emerald-700" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[10px] uppercase font-bold text-slate-400">Voice Line</p>
                                    <p className="text-sm font-bold text-slate-900 truncate">{expert.expertPhone}</p>
                                </div>
                            </a>
                        )}
                    </div>
                </CardContent>
            </Card>

            {/* Map Preview for Physical Sessions or Proximity */}
            {(sessionType === "physical" || distance > 0) && (
                <Card className="rounded-2xl border-slate-200/90 shadow-2xs mb-5 overflow-hidden bg-white">
                    <CardContent className="p-5 sm:p-6">
                        <div className="flex items-center justify-between mb-3">
                            <h3 className="font-extrabold text-slate-900 text-base">Location & Proximity</h3>
                            <span className="text-xs text-slate-500 font-medium">
                                {sessionType === "physical" ? "Physical Consultation Meeting" : "Distance Preview"}
                            </span>
                        </div>
                        <ExpertMap expertLocation={expert.location ?? null} userLocation={request.userLocation ?? null} />
                    </CardContent>
                </Card>
            )}

            {/* Consultation Booking Summary Card */}
            <Card className="rounded-2xl border-slate-200/90 shadow-2xs mb-5 overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-6">
                    <div className="flex items-center justify-between mb-3.5 pb-3 border-b border-slate-100">
                        <h3 className="font-extrabold text-slate-900 text-base">Session Overview</h3>
                        <Badge
                            className={`text-xs font-bold capitalize ${
                                sessionType === "online"
                                    ? "bg-blue-50 text-blue-700 border-blue-200"
                                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
                            }`}
                        >
                            {sessionType} Session
                        </Badge>
                    </div>

                    <div className="space-y-3">
                        <div className="flex justify-between items-center text-sm py-1">
                            <span className="text-slate-500">Field / Topic:</span>
                            <span className="font-bold text-slate-900">{request.expertiseType}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm py-1">
                            <span className="text-slate-500">Duration:</span>
                            <span className="font-bold text-slate-900">{hours} {hours === 1 ? "hour" : "hours"}</span>
                        </div>
                        {request.preferences?.reason && (
                            <div className="flex justify-between items-start gap-4 text-sm py-1">
                                <span className="text-slate-500 shrink-0">Consultation Focus:</span>
                                <span className="font-medium text-slate-800 text-right">{request.preferences.reason}</span>
                            </div>
                        )}
                        <div className="flex justify-between items-center text-sm pt-3 border-t border-slate-100 font-black">
                            <span className="text-slate-900">Total Consultation Quote:</span>
                            <span className="text-lg text-emerald-600">{formatPrice(totalAmount)}</span>
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* Sticky Bottom Proceed to Payment CTA */}
            <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-4 sm:px-8 py-3.5 shadow-lg">
                <div className="max-w-3xl mx-auto flex items-center justify-between gap-4">
                    <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                            Secure Escrow Booking
                        </span>
                        <p className="text-xl sm:text-2xl font-black text-slate-900">
                            {formatPrice(totalAmount)}
                        </p>
                    </div>

                    <Button
                        className="h-12 px-8 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-black text-sm sm:text-base shadow-md hover:shadow-lg transition-all cursor-pointer flex items-center gap-2"
                        onClick={onProceed}
                    >
                        <span>Book & Complete Payment</span>
                        <ArrowRight className="w-5 h-5" />
                    </Button>
                </div>
            </div>
        </div>
    );
}

/* ── Main Component ─────────────────────────────────────────────── */

export default function ConsultationMatchResult() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [status, setStatus] = useState<MatchStatus>("listening");
    const [requestData, setRequestData] = useState<ConsultationRequestData | null>(null);
    const [matchedExpert, setMatchedExpert] = useState<MatchedExpert | null>(null);
    const [profileLocation, setProfileLocation] = useState<{
        latitude: number;
        longitude: number;
        address?: string;
    } | null>(null);
    const timedOutRef = useRef(false);

    // Proactively fetch user profile location so radar map immediately shows real coordinates
    useEffect(() => {
        const fetchUserProfileLocation = async () => {
            const currentUser = auth?.currentUser;
            if (!currentUser?.uid) return;
            try {
                const userDoc = await getDoc(doc(db, "users", currentUser.uid));
                if (userDoc.exists()) {
                    const uData = userDoc.data();
                    const loc = uData.location || uData.coordinates;
                    const lat = loc?.latitude ?? uData.latitude ?? uData.lat;
                    const lng = loc?.longitude ?? uData.longitude ?? uData.lng;
                    if (typeof lat === "number" && typeof lng === "number" && !isNaN(lat) && !isNaN(lng)) {
                        setProfileLocation({
                            latitude: lat,
                            longitude: lng,
                            address: loc?.address || uData.address || "",
                        });
                    }
                }
            } catch (e) {
                console.warn("Failed to load user profile location fallback:", e);
            }
        };
        fetchUserProfileLocation();
    }, []);

    useEffect(() => {
        if (!id) return;

        const timeoutId = setTimeout(() => {
            timedOutRef.current = true;
            setStatus((prev) =>
                prev === "listening" || prev === "pending" ? "no_experts_available" : prev
            );
        }, CLIENT_MATCH_TIMEOUT_MS);

        const unsubscribe = onSnapshot(
            doc(db, "consultationRequests", id),
            async (snapshot) => {
                if (!snapshot.exists()) {
                    setStatus("error");
                    return;
                }

                const data = snapshot.data();
                const req: ConsultationRequestData = {
                    id: snapshot.id,
                    userId: data.userId,
                    userName: data.userName || "",
                    expertiseType: data.expertiseType || "Field Expert",
                    category: data.category,
                    preferences: data.preferences,
                    quotedAmount: data.quotedAmount || 0,
                    userLocation: data.userLocation || null,
                    status: data.status || "pending",
                    acceptedBy: data.acceptedBy,
                };
                setRequestData(req);

                if (data.status === "accepted" && data.acceptedBy) {
                    // Try to read expert's doc for coordinates
                    let loc: { latitude: number; longitude: number } | null = null;
                    try {
                        const expertDoc = await getDoc(doc(db, "field-experts", data.acceptedBy));
                        if (expertDoc.exists()) {
                            const ed = expertDoc.data();
                            if (ed.location?.latitude && ed.location?.longitude) {
                                loc = ed.location;
                            }
                        }
                    } catch {
                        // ignore
                    }

                    setMatchedExpert({
                        expertId: data.acceptedBy,
                        expertName: data.acceptedByName || "Field Expert",
                        expertEmail: data.acceptedByEmail || "",
                        expertPhone: data.acceptedByPhone || "",
                        expertProfileImage: data.acceptedByProfileImage || "",
                        expertRating: data.acceptedByRating || 5,
                        expertBio: data.acceptedByBio || "",
                        expertEducation: data.acceptedByEducation || "",
                        expertExpertise: data.acceptedByExpertise || [],
                        distance: data.acceptedByDistance || 0,
                        location: loc,
                    });
                    setStatus("accepted");
                    timedOutRef.current = false;
                } else if (!timedOutRef.current) {
                    setStatus(data.status ?? "pending");
                }
            },
            (error) => {
                console.error("Snapshot error on consultation request:", error);
                setStatus("error");
            }
        );

        return () => {
            clearTimeout(timeoutId);
            unsubscribe();
        };
    }, [id]);

    const handleProceedToPayment = () => {
        if (!id) return;
        navigate(`/field-experts/book-consultation?requestId=${id}`);
    };

    const handleCancel = async () => {
        if (id) {
            try {
                await httpsCallable(functions, "cancelConsultationRequest")({ requestId: id });
            } catch (err) {
                console.error("Failed to cancel consultation request:", err);
            }
        }
        navigate("/field-experts");
    };

    return (
        <div className="min-h-screen bg-slate-50/50">
            <div className="w-full pb-4 px-2.5 sm:px-4 md:px-6">
                <Header
                    leftSide={
                        <Breadcrumb>
                            <BreadcrumbList>
                                <BreadcrumbItem>
                                    <BreadcrumbLink href="/services">Services</BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator />
                                <BreadcrumbItem>
                                    <BreadcrumbLink href="/field-experts">Field Experts</BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator />
                                <BreadcrumbItem>
                                    <BreadcrumbPage>
                                        {status === "accepted" ? "Expert Matched" : "Searching for Expert"}
                                    </BreadcrumbPage>
                                </BreadcrumbItem>
                            </BreadcrumbList>
                        </Breadcrumb>
                    }
                    EnableProfile
                />
            </div>

            {/* Waiting Radar Map State (Matches service-match-result exactly) */}
            {(status === "listening" || status === "pending") && (
                <WaitingState
                    userLocation={requestData?.userLocation || profileLocation}
                    userAddress={requestData?.userLocation?.address || profileLocation?.address}
                    expertiseType={requestData?.expertiseType}
                    quotedAmount={requestData?.quotedAmount}
                    onCancel={handleCancel}
                />
            )}

            {/* Accepted View */}
            {status === "accepted" && matchedExpert && requestData && (
                <MatchedExpertView
                    expert={matchedExpert}
                    request={{
                        ...requestData,
                        userLocation: requestData.userLocation || profileLocation,
                    }}
                    onProceed={handleProceedToPayment}
                />
            )}

            {/* Empty State */}
            {status === "no_experts_available" && (
                <NoExpertsState
                    onGoBack={() => navigate("/field-experts")}
                />
            )}

            {/* Error State */}
            {status === "error" && (
                <ErrorState onGoBack={() => navigate("/field-experts")} />
            )}
        </div>
    );
}