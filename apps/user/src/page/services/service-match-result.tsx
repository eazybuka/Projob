import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { GoogleMap, useJsApiLoader, Marker } from "@react-google-maps/api";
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
    Loader2, Star, CheckCircle2, AlertCircle, MapPin,
    Phone, Mail, Clock, Navigation, Frown,
} from "lucide-react";

/* ── Constants ─────────────────────────────────────────────────── */

// Keep libraries identical everywhere useJsApiLoader is called, or the loader warns.
const GOOGLE_MAPS_LIBRARIES: ("places" | "geometry")[] = ["places", "geometry"];
const MAP_CONTAINER_STYLE = { width: "100%", height: "240px", borderRadius: "12px" };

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
                    className={s <= rounded ? "fill-[#FFDB58] text-[#FFDB58]" : "fill-gray-200 text-gray-200"}
                />
            ))}
        </span>
    );
}

/* ── Waiting state ─────────────────────────────────────────────── */

function WaitingState() {
    return (
        <div className="max-w-md mx-auto px-5 py-20 text-center">
            <div className="relative w-24 h-24 mx-auto mb-8">
                <Loader2 className="w-24 h-24 animate-spin text-[#FFDB58]" strokeWidth={1.5} />
                <MapPin className="absolute inset-0 m-auto w-8 h-8 text-amber-600" />
            </div>
            <h2 className="text-2xl font-extrabold text-gray-900 mb-2.5">
                Finding your provider…
            </h2>
            <p className="text-sm text-gray-500 leading-relaxed">
                We've notified available providers near your location.
                <br />
                Sit tight — this usually takes under 2 minutes.
            </p>
        </div>
    );
}

/* ── No providers state ────────────────────────────────────────── */

function NoProvidersState({ onRetry, onGoBack }: { onRetry: () => void; onGoBack: () => void }) {
    return (
        <div className="max-w-md mx-auto px-5 py-20 text-center">
            <Frown className="w-14 h-14 text-gray-400 mx-auto mb-5" />
            <h2 className="text-2xl font-extrabold text-gray-900 mb-3">
                No providers available right now
            </h2>
            <p className="text-sm text-gray-500 leading-relaxed mb-8">
                No providers matching your request are available at the moment.
                Try again shortly — providers come online throughout the day.
            </p>
            <div className="flex gap-3 justify-center flex-wrap">
                <Button
                    className="bg-[#FFDB58] text-gray-800 hover:bg-[#E6C34F] font-semibold"
                    onClick={onRetry}
                >
                    Try Again
                </Button>
                <Button variant="outline" onClick={onGoBack}>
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
            <AlertCircle className="w-14 h-14 text-amber-500 mx-auto mb-5" />
            <h2 className="text-2xl font-extrabold text-gray-900 mb-3">
                Something went wrong
            </h2>
            <p className="text-sm text-gray-500 leading-relaxed mb-8">
                We couldn't retrieve your match status. The request may be missing or the link
                may be invalid.
            </p>
            <Button
                className="bg-[#FFDB58] text-gray-800 hover:bg-[#E6C34F] font-semibold"
                onClick={onGoBack}
            >
                Go Back
            </Button>
        </div>
    );
}

/* ── Provider location map ─────────────────────────────────────── */

function ProviderMap({
    provider,
    userLocation,
}: {
    provider: { latitude: number; longitude: number } | null;
    userLocation: { latitude: number; longitude: number } | null;
}) {
    const { isLoaded } = useJsApiLoader({
        googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string,
        libraries: GOOGLE_MAPS_LIBRARIES,
    });

    // Centre on the provider when we have their pin, otherwise on the user.
    const center = provider
        ? { lat: provider.latitude, lng: provider.longitude }
        : userLocation
            ? { lat: userLocation.latitude, lng: userLocation.longitude }
            : null;

    if (!center) {
        return (
            <div className="w-full h-[240px] rounded-xl bg-gray-100 flex items-center justify-center text-sm text-gray-500">
                Location unavailable
            </div>
        );
    }

    if (!isLoaded) {
        return (
            <div className="w-full h-[240px] rounded-xl bg-gray-100 flex items-center justify-center text-sm text-gray-500">
                <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Loading map…
            </div>
        );
    }

    return (
        <GoogleMap
            mapContainerStyle={MAP_CONTAINER_STYLE}
            center={center}
            zoom={13}
            options={{
                disableDefaultUI: true,
                zoomControl: true,
                streetViewControl: false,
                mapTypeControl: false,
                fullscreenControl: false,
            }}
        >
            {provider && (
                <Marker
                    position={{ lat: provider.latitude, lng: provider.longitude }}
                    title="Provider"
                />
            )}
            {userLocation && (
                <Marker
                    position={{ lat: userLocation.latitude, lng: userLocation.longitude }}
                    title="Your location"
                />
            )}
        </GoogleMap>
    );
}

/* ── Matched provider view ─────────────────────────────────────── */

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
        <div className="max-w-3xl mx-auto px-2.5 sm:px-4 md:px-6 pt-6 pb-32">
            {/* Success banner */}
            <div className="flex items-center gap-3 rounded-2xl border border-[#FFDB58] bg-gradient-to-br from-amber-50 to-yellow-50 px-5 py-4 mb-6">
                <CheckCircle2 className="w-7 h-7 text-green-600 shrink-0" />
                <div>
                    <p className="font-bold text-gray-900">Provider found!</p>
                    <p className="text-sm text-gray-600">
                        {provider.name} accepted your request and is ready to help.
                    </p>
                </div>
            </div>

            {/* Provider identity */}
            <Card className="mb-5">
                <CardContent className="p-5">
                    <div className="flex items-start gap-4">
                        <Avatar className="w-16 h-16">
                            <AvatarImage src={provider.profileImage} alt={provider.name} />
                            <AvatarFallback className="bg-amber-100 text-amber-800 font-bold">
                                {initials}
                            </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h2 className="text-xl font-extrabold text-gray-900">{provider.name}</h2>
                                <Badge className="bg-blue-100 text-blue-700 border-transparent gap-1">
                                    <CheckCircle2 className="w-3 h-3" /> Verified
                                </Badge>
                            </div>
                            <div className="flex items-center gap-2 mt-1.5">
                                <Stars rating={provider.rating} />
                                <span className="text-sm font-semibold text-gray-700">
                                    {provider.rating.toFixed(1)}
                                </span>
                                <span className="text-xs text-gray-500">
                                    ({reviewsCount} {reviewsCount === 1 ? "review" : "reviews"})
                                </span>
                            </div>
                            <div className="flex items-center gap-2 mt-3 flex-wrap">
                                {provider.distance > 0 && (
                                    <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-700 bg-gray-100 rounded-full px-2.5 py-1">
                                        <Navigation className="w-3.5 h-3.5 text-amber-600" />
                                        {provider.distance.toFixed(1)} km away
                                    </span>
                                )}
                                {arrivalMinutes !== null && (
                                    <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-700 bg-gray-100 rounded-full px-2.5 py-1">
                                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                                        ~{arrivalMinutes} min away
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* Services being booked */}
            <Card className="mb-5">
                <CardContent className="p-5">
                    <h3 className="font-bold text-gray-900 mb-3">Services</h3>
                    <div className="space-y-3">
                        {services.map((item, index) => (
                            <div key={index} className="flex justify-between items-start gap-3">
                                <div className="min-w-0">
                                    <p className="font-medium text-gray-900">{item.subServiceName}</p>
                                    <p className="text-xs text-gray-500">
                                        {item.subcategoryName} · {item.duration}
                                    </p>
                                </div>
                                <p className="font-semibold text-gray-900 whitespace-nowrap">
                                    {formatPrice(item.price)}
                                </p>
                            </div>
                        ))}
                    </div>
                    <Separator className="my-4" />
                    <div className="flex justify-between items-center">
                        <span className="font-bold text-gray-900">Total</span>
                        <span className="font-extrabold text-lg text-green-600">
                            {formatPrice(totalAmount)}
                        </span>
                    </div>
                </CardContent>
            </Card>

            {/* Contact */}
            <Card className="mb-5">
                <CardContent className="p-5">
                    <h3 className="font-bold text-gray-900 mb-3">Contact</h3>
                    <div className="space-y-3">
                        {provider.phone && (
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg bg-amber-50 flex items-center justify-center shrink-0">
                                    <Phone className="w-4 h-4 text-amber-600" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[11px] uppercase tracking-wide text-gray-400">Phone</p>
                                    <p className="text-sm font-medium text-gray-900 truncate">{provider.phone}</p>
                                </div>
                            </div>
                        )}
                        {provider.email && (
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg bg-amber-50 flex items-center justify-center shrink-0">
                                    <Mail className="w-4 h-4 text-amber-600" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[11px] uppercase tracking-wide text-gray-400">Email</p>
                                    <p className="text-sm font-medium text-gray-900 truncate">{provider.email}</p>
                                </div>
                            </div>
                        )}
                    </div>
                </CardContent>
            </Card>

            {/* Map */}
            <Card className="mb-5">
                <CardContent className="p-5">
                    <h3 className="font-bold text-gray-900 mb-3">Location</h3>
                    <ProviderMap provider={providerLocation} userLocation={userLocation} />
                    <p className="text-xs text-gray-500 mt-2">
                        Provider and your pinned service location.
                    </p>
                </CardContent>
            </Card>

            {/* Sticky action bar */}
            <div className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-gray-100 shadow-[0_-4px_20px_rgba(0,0,0,0.07)] px-5 py-3.5">
                <div className="max-w-3xl mx-auto flex gap-3">
                    <Button variant="outline" className="flex-1" onClick={onCancel}>
                        Cancel
                    </Button>
                    <Button
                        className="flex-[2] bg-[#FFDB58] text-gray-800 hover:bg-[#E6C34F] font-bold"
                        onClick={onProceed}
                    >
                        Proceed to Payment
                    </Button>
                </div>
            </div>
        </div>
    );
}

/* ── Main page ─────────────────────────────────────────────────── */

function ServiceMatchResult() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [status, setStatus] = useState<MatchStatus>("listening");
    const [request, setRequest] = useState<MatchRequest | null>(null);
    // Captured from every snapshot (not just the accepted one) so Retry can carry the
    // same cart back to the booking form even when the request ends in no providers.
    const [cartIds, setCartIds] = useState<string[]>([]);
    const [providerLocation, setProviderLocation] =
        useState<{ latitude: number; longitude: number } | null>(null);
    const [reviewsCount, setReviewsCount] = useState(0);

    // Guard so a late snapshot can't flip us back out of a resolved state.
    const resolvedRef = useRef(false);

    useEffect(() => {
        if (!id) {
            setStatus("error");
            return;
        }

        resolvedRef.current = false;

        // onSnapshot fires immediately with the current value, then again on every change,
        // so landing on an already-accepted request renders the matched state at once.
        const unsubscribe = onSnapshot(
            doc(db, "serviceRequests", id),
            async (snapshot) => {
                if (!snapshot.exists()) {
                    setStatus("error");
                    return;
                }

                const data = snapshot.data();

                // Keep the cart ids from whatever snapshot we see, so Retry always has them.
                if (Array.isArray(data.cartIds)) {
                    setCartIds(data.cartIds);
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

                    // Read the provider user doc once, for the map pin and live review count.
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
                            // Prefer the provider's real aggregated rating (written by
                            // submitReview) over the acceptedByRating snapshot copied at
                            // accept time. Fall back to the snapshot for legacy providers.
                            if (typeof p.rating === "number") {
                                setRequest((prev) =>
                                    prev ? { ...prev, provider: { ...prev.provider, rating: p.rating } } : prev
                                );
                            }
                            setReviewsCount(p.ratingCount ?? p.reviewsCount ?? 0);
                        }
                    } catch (error) {
                        // The map pin and review count are enhancements; a failure here must
                        // not break the matched view, so we log and carry on.
                        console.error("ServiceMatchResult: failed to load provider doc:", error);
                    }
                } else if (data.status === "no_providers_available") {
                    resolvedRef.current = true;
                    setStatus("no_providers_available");
                } else if (data.status === "error") {
                    resolvedRef.current = true;
                    setStatus("error");
                } else {
                    // pending or any pre-accept state: keep waiting.
                    setStatus("pending");
                }
            },
            (error) => {
                console.error("ServiceMatchResult: snapshot error:", error);
                setStatus("error");
            }
        );

        // Safety net: if nobody accepts in time, stop waiting rather than spin forever.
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

    // Retry returns to the booking form with the same cart so a fresh request is created.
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

            {(status === "listening" || status === "pending") && <WaitingState />}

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
