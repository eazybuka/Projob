import { useEffect, useRef, useState, useCallback } from "react";
import { useParams } from "react-router-dom";
import { doc, onSnapshot, Timestamp } from "firebase/firestore";
import { db, functions } from "@/config/firebase";
import { httpsCallable } from "firebase/functions";
import {
    GoogleMap,
    useJsApiLoader,
    Marker,
    DirectionsRenderer,
} from "@react-google-maps/api";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge.tsx";
import { CheckCircle, Star, AlertTriangle, Lock } from "lucide-react";
import { toast } from "sonner";
import type { Order } from "@/page/order/order.tsx";


const GOOGLE_MAPS_LIBRARIES: ("places" | "geometry")[] = ["places", "geometry"];

const MAP_CONTAINER_STYLE = { width: "100%", height: "320px", borderRadius: "12px" };

// Live-tracking tuning. Named distinctly so tuning one never changes another
// (see spec 0003b). All client-side; no new secret.
const STALE_AFTER_MS = 30_000;        // no update within this → show a stale state
const ROUTE_RECOMPUTE_MS = 30_000;    // redraw the driving route at most this often
const STOPPED_SPEED_MPS = 1;          // below this, the provider reads as Stopped
const ARRIVED_RADIUS_M = 50;          // within this of the destination → Arrived
const ANIM_MS = 10_000;               // interpolate a hop over the ~10s update cadence

const ORDER_STEPS: { status: Order["orderStatus"]; title: string }[] = [
    { status: "confirmed", title: "Order Confirmed" },
    { status: "provider_en_route", title: "Provider En Route" },
    { status: "service_started", title: "Service Started" },
    { status: "completed", title: "Service Completed" },
    { status: "approved", title: "Order Approved" },
];

const STATUS_COLOR: Record<Order["orderStatus"], string> = {
    confirmed: "bg-yellow-100 text-yellow-800",
    provider_en_route: "bg-blue-100 text-blue-800",
    service_started: "bg-purple-100 text-purple-800",
    completed: "bg-green-100 text-green-800",
    approved: "bg-emerald-100 text-emerald-800",
    disputed: "bg-red-100 text-red-800",
    refunded: "bg-gray-100 text-gray-800",
};

const STATUS_LABEL: Record<Order["orderStatus"], string> = {
    confirmed: "Confirmed",
    provider_en_route: "En Route",
    service_started: "In Progress",
    completed: "Completed",
    approved: "Approved",
    disputed: "Disputed",
    refunded: "Refunded",
};


const formatDate = (ts: Timestamp | null, fallback?: string): string => {
    if (ts?.toDate)
        return ts.toDate().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    if (fallback) return fallback;
    return "—";
};

const formatTimestamp = (ts: Timestamp | null | undefined): string => {
    if (!ts?.toDate) return "";
    return ts.toDate().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

const formatCurrency = (n: number) => `₦${n.toLocaleString("en-NG")}`;

type LatLng = { lat: number; lng: number };

interface LiveMapProps {
    orderId: string;
    destination: LatLng;
    // Seed marker if the order still carries the retired providerLocation; the live
    // channel is the source of truth once points arrive.
    initialProvider?: LatLng | null;
}

// A genuinely live provider marker. Subscribes to liveLocations/{orderId}, glides
// between sparse points with requestAnimationFrame, rotates to the heading, and
// labels Moving / Stopped / Arrived. Reads only; it never writes location.
function LiveMap({ orderId, destination, initialProvider }: LiveMapProps) {
    const { isLoaded } = useJsApiLoader({
        googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string,
        libraries: GOOGLE_MAPS_LIBRARIES,
    });

    const [directions, setDirections] = useState<google.maps.DirectionsResult | null>(null);
    const [markerPos, setMarkerPos] = useState<LatLng | null>(initialProvider ?? null);
    const [heading, setHeading] = useState(0);
    const [movement, setMovement] = useState<"Moving" | "Stopped" | "Arrived">("Moving");
    const [lastUpdateMs, setLastUpdateMs] = useState<number | null>(null);
    const [nowMs, setNowMs] = useState(Date.now());

    const mapRef = useRef<google.maps.Map | null>(null);
    const displayRef = useRef<LatLng | null>(initialProvider ?? null);
    const prevPointRef = useRef<LatLng | null>(null);
    const rafRef = useRef<number | null>(null);
    const lastRouteAtRef = useRef(0);
    const fitDoneRef = useRef(false);

    const onMapLoad = useCallback((map: google.maps.Map) => {
        mapRef.current = map;
    }, []);

    // Glide the marker from where it currently sits to the newly received point.
    const animateTo = useCallback((target: LatLng) => {
        const start = displayRef.current ?? target;
        const startTime = performance.now();
        if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
        const step = (t: number) => {
            const p = Math.min(1, (t - startTime) / ANIM_MS);
            const lat = start.lat + (target.lat - start.lat) * p;
            const lng = start.lng + (target.lng - start.lng) * p;
            displayRef.current = { lat, lng };
            setMarkerPos({ lat, lng });
            if (p < 1) rafRef.current = requestAnimationFrame(step);
        };
        rafRef.current = requestAnimationFrame(step);
    }, []);

    // Recompute the driving route, throttled; fit the map to both points once.
    const recomputeRoute = useCallback((from: LatLng, to: LatLng) => {
        const now = Date.now();
        if (now - lastRouteAtRef.current < ROUTE_RECOMPUTE_MS && directions) return;
        lastRouteAtRef.current = now;
        const svc = new window.google.maps.DirectionsService();
        svc.route(
            { origin: from, destination: to, travelMode: window.google.maps.TravelMode.DRIVING },
            (result, status) => {
                if (status === "OK" && result) {
                    setDirections(result);
                    if (!fitDoneRef.current && mapRef.current) {
                        const bounds = new window.google.maps.LatLngBounds();
                        bounds.extend(from);
                        bounds.extend(to);
                        mapRef.current.fitBounds(bounds);
                        fitDoneRef.current = true;
                    }
                }
            }
        );
    }, [directions]);

    // Subscribe to the live channel.
    useEffect(() => {
        if (!isLoaded || !orderId) return;

        const unsub = onSnapshot(doc(db, "liveLocations", orderId), (snap) => {
            const data = snap.data();
            if (!snap.exists() || typeof data?.lat !== "number" || typeof data?.lng !== "number") {
                return; // no point yet → the waiting state stays
            }

            const point: LatLng = { lat: data.lat, lng: data.lng };
            // updatedAt is a resolved server Timestamp on the reader side; guard anyway.
            const updatedMs = data.updatedAt?.toMillis?.() ?? Date.now();
            setLastUpdateMs(updatedMs);

            const geom = window.google.maps.geometry.spherical;
            const prev = prevPointRef.current;

            // Heading: keep the previous bearing if the point did not move.
            if (prev && (prev.lat !== point.lat || prev.lng !== point.lng)) {
                setHeading(geom.computeHeading(prev, point));
            }

            // Movement label from speed (distance / time) and distance to destination.
            const distToDest = geom.computeDistanceBetween(point, destination);
            if (distToDest < ARRIVED_RADIUS_M) {
                setMovement("Arrived");
            } else if (prev && lastUpdateMs) {
                const dtSec = (updatedMs - lastUpdateMs) / 1000;
                if (dtSec > 0) {
                    const speed = geom.computeDistanceBetween(prev, point) / dtSec;
                    setMovement(speed < STOPPED_SPEED_MPS ? "Stopped" : "Moving");
                }
            }

            animateTo(point);
            recomputeRoute(point, destination);
            prevPointRef.current = point;
        });

        return () => {
            unsub();
            if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
        };
        // destination is stable for an order; animateTo/recomputeRoute are memoised.
    }, [isLoaded, orderId, destination, animateTo, recomputeRoute, lastUpdateMs]);

    // Staleness ticker.
    useEffect(() => {
        const t = setInterval(() => setNowMs(Date.now()), 5000);
        return () => clearInterval(t);
    }, []);

    const isStale = lastUpdateMs != null && nowMs - lastUpdateMs > STALE_AFTER_MS;
    const hasPoint = markerPos != null;

    if (!isLoaded) {
        return (
            <div className="w-full h-[320px] rounded-xl bg-gray-100 flex items-center justify-center text-sm text-gray-500">
                Loading map...
            </div>
        );
    }

    const badge = !hasPoint
        ? { text: "Waiting for provider location…", cls: "bg-gray-100 text-gray-600" }
        : isStale
            ? { text: "Location may be out of date", cls: "bg-amber-100 text-amber-800" }
            : movement === "Arrived"
                ? { text: "Arrived", cls: "bg-emerald-100 text-emerald-800" }
                : movement === "Stopped"
                    ? { text: "Stopped", cls: "bg-yellow-100 text-yellow-800" }
                    : { text: "Moving", cls: "bg-blue-100 text-blue-800" };

    return (
        <div className="space-y-2">
            <div className="flex items-center gap-2">
                <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${badge.cls}`}>{badge.text}</span>
                {hasPoint && !isStale && lastUpdateMs && (
                    <span className="text-xs text-gray-400">
                        updated {new Date(lastUpdateMs).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </span>
                )}
            </div>

            <GoogleMap
                mapContainerStyle={MAP_CONTAINER_STYLE}
                center={markerPos ?? destination}
                zoom={13}
                onLoad={onMapLoad}
                options={{
                    disableDefaultUI: false,
                    zoomControl: true,
                    streetViewControl: false,
                    mapTypeControl: false,
                    fullscreenControl: true,
                }}
            >
                {hasPoint && (
                    <Marker
                        position={markerPos!}
                        title="Your Provider"
                        icon={{
                            path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                            scale: 6,
                            fillColor: isStale ? "#9ca3af" : "#2563eb",
                            fillOpacity: 1,
                            strokeColor: "#ffffff",
                            strokeWeight: 2,
                            rotation: heading,
                        }}
                    />
                )}
                <Marker
                    position={destination}
                    title="Service Location"
                    icon={{
                        url: "https://maps.google.com/mapfiles/ms/icons/red-dot.png",
                        scaledSize: new window.google.maps.Size(40, 40),
                    }}
                />
                {directions && (
                    <DirectionsRenderer
                        directions={directions}
                        options={{ suppressMarkers: true, preserveViewport: true, polylineOptions: { strokeColor: "#3B82F6", strokeWeight: 4 } }}
                    />
                )}
            </GoogleMap>
        </div>
    );
}

// A tappable 1–5 star input.
function StarInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
    return (
        <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-gray-700">{label}</span>
            <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((s) => (
                    <button
                        key={s}
                        type="button"
                        onClick={() => onChange(s)}
                        aria-label={`${label}: ${s} star${s > 1 ? "s" : ""}`}
                        className="p-0.5"
                    >
                        <Star
                            className={`w-7 h-7 ${s <= value ? "fill-yellow-400 text-yellow-400" : "text-gray-300"}`}
                        />
                    </button>
                ))}
            </div>
        </div>
    );
}

function OrderDetailsPage() {
    const { id } = useParams<{ id: string }>();

    const [order, setOrder] = useState<(Order & { statusHistory?: Record<string, Timestamp> }) | null>(null);
    const [loading, setLoading] = useState(true);

    // Settlement (Approve / Report a problem).
    const [approving, setApproving] = useState(false);
    const [disputing, setDisputing] = useState(false);
    const [disputeReason, setDisputeReason] = useState("");
    const [showDispute, setShowDispute] = useState(false);

    // Review prompt.
    const [providerStars, setProviderStars] = useState(0);
    const [serviceStars, setServiceStars] = useState(0);
    const [comment, setComment] = useState("");
    const [submittingReview, setSubmittingReview] = useState(false);

    useEffect(() => {
        if (!id) return;

        const unsub = onSnapshot(doc(db, "orders", id), (snap) => {
            if (snap.exists()) {
                setOrder({ id: snap.id, ...snap.data() } as any);
            }
            setLoading(false);
        });

        return () => unsub();
    }, [id]);

    const handleApprove = async () => {
        if (!id) return;
        try {
            setApproving(true);
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({ orderId: id, newStatus: "approved" });
            toast.success("Service approved. Thank you!");
        } catch (err: any) {
            console.error("Failed to approve order:", err);
            toast.error(err?.message || "Could not approve the order. Please try again.");
        } finally {
            setApproving(false);
        }
    };

    const handleDispute = async () => {
        if (!id) return;
        if (!disputeReason.trim()) {
            toast.error("Please tell us what went wrong.");
            return;
        }
        try {
            setDisputing(true);
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({ orderId: id, newStatus: "disputed", disputeReason: disputeReason.trim() });
            toast.success("Problem reported. Our team will look into it.");
            setShowDispute(false);
        } catch (err: any) {
            console.error("Failed to dispute order:", err);
            toast.error(err?.message || "Could not report the problem. Please try again.");
        } finally {
            setDisputing(false);
        }
    };

    const handleSubmitReview = async () => {
        if (!id) return;
        if (providerStars < 1 || serviceStars < 1) {
            toast.error("Please rate both the provider and the service.");
            return;
        }
        try {
            setSubmittingReview(true);
            const submitReview = httpsCallable(functions, "submitReview");
            await submitReview({
                orderId: id,
                providerRating: providerStars,
                serviceRating: serviceStars,
                comment: comment.trim(),
            });
            toast.success("Thanks for your review!");
        } catch (err: any) {
            console.error("Failed to submit review:", err);
            toast.error(err?.message || "Could not submit your review. Please try again.");
        } finally {
            setSubmittingReview(false);
        }
    };

    const OrderTracker = () => {
        const currentStepIndex = ORDER_STEPS.findIndex((s) => s.status === order?.orderStatus);

        return (
            <div className="flex flex-col space-y-4 px-4">
                {ORDER_STEPS.map((step, index) => {
                    const isCompleted = index <= currentStepIndex;
                    const timestampForStep = order?.statusHistory?.[step.status];

                    return (
                        <div key={step.status} className="flex items-start space-x-4">
                            <div className="flex flex-col items-center">
                                <div
                                    className={`w-8 h-8 rounded-full flex items-center justify-center border-2 ${
                                        isCompleted
                                            ? "bg-green-500 border-green-500"
                                            : "bg-gray-200 border-gray-300"
                                    }`}
                                >
                                    {isCompleted && <CheckCircle className="w-5 h-5 text-white" />}
                                </div>
                                {index < ORDER_STEPS.length - 1 && (
                                    <div
                                        className={`w-px h-12 mt-2 ${
                                            isCompleted ? "bg-green-500" : "bg-gray-300"
                                        }`}
                                    />
                                )}
                            </div>

                            <div className="flex-1 pb-8">
                                <div className="flex flex-col space-y-1">
                                    <h4 className={`font-medium ${isCompleted ? "text-gray-900" : "text-gray-500"}`}>
                                        {step.title}
                                    </h4>
                                    <p className="text-sm text-gray-500">
                                        {timestampForStep
                                            ? formatTimestamp(timestampForStep)
                                            : isCompleted
                                                ? "—"
                                                : "Pending"}
                                    </p>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-48 text-muted-foreground">
                Loading order...
            </div>
        );
    }

    if (!order) {
        return (
            <div className="flex items-center justify-center h-48 text-muted-foreground">
                Order not found.
            </div>
        );
    }

    const showLiveMap =
        order.orderStatus === "provider_en_route" &&
        !!order.userLocation;

    const isCompleted = order.orderStatus === "completed";
    const isApproved = order.orderStatus === "approved";
    const isDisputed = order.orderStatus === "disputed";
    const canReview = isApproved && (order.rating == null);

    // Show the scheduled time and a locked hint before the job is due (the server
    // blocks an early "started"; this tells the user why nothing has moved yet).
    const dueMs = order.dueDate?.toDate ? order.dueDate.toDate().getTime() : null;
    const beforeDue = dueMs != null && Date.now() < dueMs;
    const showScheduleHint =
        (order.orderStatus === "confirmed" || order.orderStatus === "provider_en_route") && beforeDue;

    return (
        <div className="px-2.5 sm:px-4 md:px-6 pb-16">
            <div className="py-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/order">My Orders</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Order Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header
                leftSide={<p>Order Details</p>}
                rightSide={
                    <Sheet>
                        <SheetTrigger asChild>
                            <Button variant="outline" className="border-[#FFDB58] border-2 text-[#FFDB58]">
                                Track Order
                            </Button>
                        </SheetTrigger>
                        <SheetContent className="overflow-scroll scrollbar-hide">
                            <SheetHeader>
                                <SheetTitle className="text-xl font-semibold">Track Order</SheetTitle>
                            </SheetHeader>

                            <div className="py-2">
                                <OrderTracker />
                            </div>

                            <SheetFooter className="flex flex-col space-y-2">
                                <SheetClose asChild>
                                    <Button variant="outline" className="w-full">
                                        Close
                                    </Button>
                                </SheetClose>
                            </SheetFooter>
                        </SheetContent>
                    </Sheet>
                }
            />

            {showScheduleHint && (
                <div className="mb-6 lg:w-[65%] flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    <Lock className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>
                        Scheduled for {formatDate(order.dueDate, order.preferredDate)}
                        {order.preferredTime ? ` at ${order.preferredTime}` : ""}. The provider can only
                        start the service at its scheduled time.
                    </span>
                </div>
            )}

            {showLiveMap && (
                <div className="mb-8 lg:w-[65%]">
                    <p className="text-sm text-blue-600 font-medium mb-2 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse inline-block" />
                        Your provider is on the way — live location
                    </p>
                    <LiveMap
                        orderId={order.id}
                        destination={{
                            lat: order.userLocation!.latitude,
                            lng: order.userLocation!.longitude,
                        }}
                        initialProvider={
                            order.providerLocation
                                ? { lat: order.providerLocation.latitude, lng: order.providerLocation.longitude }
                                : null
                        }
                    />
                </div>
            )}

            {/* Settlement: prominent Approve + Report a problem, shown at completed. */}
            {isCompleted && (
                <div className="mb-8 lg:w-[65%] rounded-lg border-2 border-green-200 bg-green-50 p-4">
                    <h3 className="font-semibold text-gray-900 mb-1">Did you get the service?</h3>
                    <p className="text-sm text-gray-600 mb-4">
                        {order.providerName || "The provider"} marked this service complete. Please approve if
                        you are satisfied, or report a problem.
                    </p>

                    {!showDispute ? (
                        <div className="flex flex-col sm:flex-row gap-3">
                            <Button
                                className="flex-1 bg-green-600 hover:bg-green-700"
                                onClick={handleApprove}
                                disabled={approving || disputing}
                            >
                                {approving ? "Approving…" : "✅ Approve Service"}
                            </Button>
                            <Button
                                variant="outline"
                                className="flex-1 border-red-300 text-red-600 hover:bg-red-50"
                                onClick={() => setShowDispute(true)}
                                disabled={approving || disputing}
                            >
                                <AlertTriangle className="w-4 h-4 mr-1" /> Report a problem
                            </Button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3">
                            <Textarea
                                placeholder="Tell us what went wrong…"
                                value={disputeReason}
                                onChange={(e) => setDisputeReason(e.target.value)}
                                rows={3}
                            />
                            <div className="flex gap-3">
                                <Button
                                    variant="outline"
                                    className="flex-1"
                                    onClick={() => setShowDispute(false)}
                                    disabled={disputing}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    className="flex-1 bg-red-600 hover:bg-red-700"
                                    onClick={handleDispute}
                                    disabled={disputing}
                                >
                                    {disputing ? "Submitting…" : "Submit report"}
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {isDisputed && (
                <div className="mb-8 lg:w-[65%] flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-800">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>
                        You reported a problem with this order{order.disputeReason ? `: “${order.disputeReason}”` : ""}.
                        Our team has been notified and will resolve it shortly.
                    </span>
                </div>
            )}

            {order.orderStatus === "refunded" && (
                <div className="mb-8 lg:w-[65%] flex items-start gap-3 rounded-md border border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-800">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-gray-600" />
                    <div>
                        <p className="font-semibold text-gray-900">Order Refunded</p>
                        <p className="text-xs text-gray-600 mt-0.5">
                            {order.disputeResolution?.adminNotes
                                ? `Admin note: ${order.disputeResolution.adminNotes}`
                                : "This order was refunded. The payment has been returned to your account."}
                        </p>
                    </div>
                </div>
            )}

            {/* Review prompt: optional, only when approved and not yet rated. */}
            {canReview && (
                <div className="mb-8 lg:w-[65%] rounded-lg border-2 border-amber-200 bg-[#FFFEF9] p-4">
                    <h3 className="font-semibold text-gray-900 mb-1">Rate your experience</h3>
                    <p className="text-sm text-gray-600 mb-4">
                        Optional — help others by rating {order.providerName || "the provider"} and the service.
                    </p>
                    <div className="flex flex-col gap-4 sm:flex-row sm:gap-10">
                        <StarInput value={providerStars} onChange={setProviderStars} label="Provider" />
                        <StarInput value={serviceStars} onChange={setServiceStars} label="Service" />
                    </div>
                    <Textarea
                        className="mt-4"
                        placeholder="Add a comment (optional)…"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        rows={3}
                    />
                    <div className="mt-4">
                        <Button
                            className="bg-[#FFDB58] text-gray-800 hover:bg-[#ffd13d]"
                            onClick={handleSubmitReview}
                            disabled={submittingReview}
                        >
                            {submittingReview ? "Submitting…" : "Submit review"}
                        </Button>
                    </div>
                </div>
            )}

            {isApproved && order.rating != null && (
                <div className="mb-8 lg:w-[65%] flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-800">
                    <Star className="w-4 h-4 fill-emerald-500 text-emerald-500" />
                    <span>You rated this order {order.rating}/5. Thanks for your feedback!</span>
                </div>
            )}

            <div className="flex flex-col gap-10 lg:w-[65%] text-sm md:text-md lg:text-md">
                {/* Row 1 — Identifiers */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Booking ID</p>
                        <p>{order.bookingId}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Date Created</p>
                        <p>{formatDate(order.createdAt)}</p>
                    </div>
                </div>

                {/* Row 2 — Status */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Status</p>
                        <Badge className={STATUS_COLOR[order.orderStatus]}>
                            {STATUS_LABEL[order.orderStatus]}
                            {order.autoApproved && order.orderStatus === "approved" ? " (auto)" : ""}
                        </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Track Order</p>
                        <p>{order.trackOrderId}</p>
                    </div>
                </div>

                {/* Row 3 — Service details */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Services</p>
                        <p>{order.service?.serviceName || "—"}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Sub Categories</p>
                        <p>{order.service?.subcategoryName || "—"}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Price</p>
                        <p className="font-semibold">{formatCurrency(order.totalAmount)}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Service Date</p>
                        <p>
                            {formatDate(order.dueDate, order.preferredDate)}
                            {order.preferredTime ? ` at ${order.preferredTime}` : ""}
                        </p>
                    </div>
                </div>

                {/* Row 4 — Provider */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Provider Name</p>
                        <p>{order.providerName || "—"}</p>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default OrderDetailsPage;
