import { useEffect, useState, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { db, functions, auth } from "@/config/firebase";
import { httpsCallable } from "firebase/functions";
import {
    AlertTriangle,
    ArrowLeft,
    Check,
    CheckCircle,
    CheckCircle2,
    Clock,
    ExternalLink,
    Hourglass,
    KeyRound,
    MapPin,
    MessageSquare,
    Navigation,
    Phone,
    ShieldAlert,
    ShieldCheck,
    Video,
    Volume2,
    Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { CancelConsultationButton } from "@/components/consultation/cancel-consultation-button";
import { otpCode } from "@/lib/validation";

// The server issues a 6-digit code (generateStartOtp); this box took 4, so no in-person
// consultation could be started (BUG-057).
const doorstepCode = otpCode(6, "Please enter the 6-digit Doorstep Code.");
import { watInstant } from "@easybuka/shared";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { ProviderTrackingMap } from "@/components/map/provider-tracking-map.tsx";
import { useProviderLocationTracker } from "@/hooks/useProviderLocationTracker.ts";
import { useAuth } from "@/context/auth-context.tsx";
import { resolveConsultationOrderId, subscribeToOrder } from "@/services/services.tsx";
import type { Order } from "@/pages/bookings/bookings.tsx";
import { DisputeRebuttalPanel } from "@/components/order/dispute-rebuttal-panel.tsx";

const ORDER_STEPS_PHYSICAL = [
    { status: "confirmed", title: "Order Confirmed" },
    { status: "provider_en_route", title: "Expert En Route" },
    { status: "service_started", title: "Session Started" },
    { status: "completed", title: "Session Completed" },
    { status: "approved", title: "Client Approved" },
];

const ORDER_STEPS_ONLINE = [
    { status: "confirmed", title: "Order Confirmed" },
    { status: "service_started", title: "Live Session Started" },
    { status: "completed", title: "Session Completed" },
    { status: "approved", title: "Client Approved" },
];

const STATUS_COLOR: Record<string, string> = {
    upcoming: "bg-amber-100 text-amber-900 border-amber-300",
    confirmed: "bg-amber-100 text-amber-900 border-amber-300",
    provider_en_route: "bg-blue-100 text-blue-900 border-blue-300",
    service_started: "bg-purple-100 text-purple-900 border-purple-300",
    completed: "bg-emerald-100 text-emerald-900 border-emerald-300",
    approved: "bg-emerald-100 text-emerald-900 border-emerald-300",
    disputed: "bg-rose-100 text-rose-900 border-rose-300",
    refunded: "bg-slate-200 text-slate-800 border-slate-300",
};

const STATUS_LABEL: Record<string, string> = {
    upcoming: "Confirmed",
    confirmed: "Confirmed",
    provider_en_route: "En Route to Client",
    service_started: "In Progress",
    completed: "Completed",
    approved: "Approved & Settled",
    disputed: "Disputed",
    refunded: "Refunded to Client",
};

const formatTimestamp = (ts: any): string => {
    if (!ts?.toDate) return "";
    return ts.toDate().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

export default function ConsultationDetailsPage() {
    const navigate = useNavigate();
    const { id } = useParams();
    const { user } = useAuth();
    const providerId = user?.uid;

    const [orderId, setOrderId] = useState<string | null>(null);
    const [order, setOrder] = useState<Order | null>(null);
    const [loading, setLoading] = useState(true);
    const [updatingStatus, setUpdatingStatus] = useState(false);
    const [providerLocation, setProviderLocation] = useState<{ lat: number; lng: number } | null>(null);

    // Doorstep OTP dialog
    const [otpModalOpen, setOtpModalOpen] = useState(false);
    const [enteredOtp, setEnteredOtp] = useState("");
    const [verifyingOtp, setVerifyingOtp] = useState(false);

    useEffect(() => {
        if (!id) return;
        let active = true;
        (async () => {
            const direct = await getDoc(doc(db, "orders", id));
            if (!active) return;
            if (direct.exists()) {
                setOrderId(id);
                setLoading(false);
                return;
            }
            const resolved = providerId ? await resolveConsultationOrderId(providerId, id) : null;
            if (active) {
                setOrderId(resolved);
                setLoading(false);
            }
        })();
        return () => {
            active = false;
        };
    }, [id, providerId]);

    useEffect(() => {
        if (!orderId) return;
        const unsub = subscribeToOrder(orderId, (o) => setOrder(o));
        return () => unsub();
    }, [orderId]);

    const isPhysical = order?.mode === "physical" || (order as any)?.sessionType === "physical";
    const currentStatus = order?.orderStatus || "confirmed";

    // Stream provider live coordinates when en route to physical client
    useProviderLocationTracker(order, isPhysical && currentStatus === "provider_en_route");

    // Destination LatLng - use actual user location from order
    const destinationLatLng = useMemo(() => {
        const loc = order?.userLocation as any;
        const lat = loc?.lat ?? loc?.latitude;
        const lng = loc?.lng ?? loc?.longitude;
        if (lat && lng) return { lat, lng };
        // Fallback only if no coordinates available - use Nigeria's center
        return { lat: 9.0765, lng: 8.6753 };
    }, [order?.userLocation]);

    const [reportingClientNoShow, setReportingClientNoShow] = useState(false);
    const [currentTime, setCurrentTime] = useState(Date.now());

    // Fetch provider's stored location for map initial position
    useEffect(() => {
        const fetchProviderLocation = async () => {
            const currentUser = auth?.currentUser;
            if (!currentUser?.uid) return;
            try {
                const userDoc = await getDoc(doc(db, "users", currentUser.uid));
                if (userDoc.exists()) {
                    const userData = userDoc.data();
                    const loc = userData.location || userData.coordinates;
                    const lat = loc?.latitude ?? loc?.lat ?? userData.latitude;
                    const lng = loc?.longitude ?? loc?.lng ?? userData.longitude;
                    if (typeof lat === "number" && typeof lng === "number" && !isNaN(lat) && !isNaN(lng)) {
                        setProviderLocation({ lat, lng });
                    }
                }
            } catch (e) {
                console.warn("Failed to load provider location:", e);
            }
        };
        fetchProviderLocation();
    }, []);

    useEffect(() => {
        const interval = setInterval(() => setCurrentTime(Date.now()), 10000);
        return () => clearInterval(interval);
    }, []);

    const startInstant = useMemo(() => {
        if (!order?.preferredDate || !order?.preferredTime) return null;
        return watInstant(order.preferredDate, order.preferredTime);
    }, [order?.preferredDate, order?.preferredTime]);

    // 15-minute wait calculation for provider reporting client no-show
    const providerCanReportNoShow = useMemo(() => {
        if (!isPhysical || !startInstant) return false;
        if (currentStatus !== "provider_en_route") return false;
        const noShowTime = startInstant.getTime() + 15 * 60 * 1000;
        return currentTime >= noShowTime;
    }, [isPhysical, startInstant, currentStatus, currentTime]);

    const providerNoShowRemainingSec = useMemo(() => {
        if (!isPhysical || !startInstant) return 0;
        const noShowTime = startInstant.getTime() + 15 * 60 * 1000;
        return Math.max(0, Math.ceil((noShowTime - currentTime) / 1000));
    }, [isPhysical, startInstant, currentTime]);

    const handleReportClientNoShow = async () => {
        if (!orderId) return;
        if (!navigator.geolocation) {
            toast.error("Geolocation is not supported by your browser to verify your on-site presence.");
            return;
        }

        setReportingClientNoShow(true);
        toast.info("Verifying your GPS location at the meetup destination...");

        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                try {
                    const resolvePhysicalConsultationNoShow = httpsCallable(functions, "resolvePhysicalConsultationNoShow");
                    await resolvePhysicalConsultationNoShow({
                        orderId,
                        providerLocation: {
                            latitude: pos.coords.latitude,
                            longitude: pos.coords.longitude,
                        },
                    });
                    toast.success("Client no-show confirmed. Full payout + transport allowance has been released to your wallet.");
                } catch (err: unknown) {
                    const message = err instanceof Error ? err.message : "";
                    console.error("Failed to report client no-show:", message);
                    toast.error(message || "Failed to submit client no-show report.");
                } finally {
                    setReportingClientNoShow(false);
                }
            },
            (geoErr) => {
                console.error("Geolocation error:", geoErr);
                toast.error("Please enable GPS location permissions on your device to confirm you are at the meetup location.");
                setReportingClientNoShow(false);
            },
            { enableHighAccuracy: true, timeout: 15000 }
        );
    };

    const requestId = order?.requestId || order?.bookingId || orderId;
    const clientName = order?.userName || "Client";
    const consultationName = order?.consultationName || order?.service?.serviceName || "Consultation";
    const canMessage = Boolean(requestId);

    const openChat = () => {
        if (!canMessage) return;
        navigate(`/bookings/message-client?requestId=${requestId}${orderId ? `&orderId=${orderId}` : ""}`);
    };

    const openCall = (mode: "audio" | "video") => {
        if (!orderId) return;
        navigate(`/bookings/consultation-call?orderId=${orderId}&mode=${mode}`);
    };

    const handleAdvanceSession = async (newStatus: "provider_en_route" | "service_started" | "completed") => {
        if (!orderId) return;
        try {
            setUpdatingStatus(true);
            const updateConsultationSessionStatus = httpsCallable(functions, "updateConsultationSessionStatus");
            await updateConsultationSessionStatus({ orderId, newStatus });

            const toastMessages: Record<string, string> = {
                provider_en_route: "Client notified that you are on the way.",
                service_started: "Consultation marked as started.",
                completed: "Consultation marked as completed.",
            };
            toast.success(toastMessages[newStatus] || "Status updated");
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : "";
            console.error("Failed to update consultation session:", message);
            toast.error(message || "Could not update status. Please try again.");
        } finally {
            setUpdatingStatus(false);
        }
    };

    // Verify doorstep OTP code
    const handleVerifyOtp = async () => {
        const parsedOtp = doorstepCode.safeParse(enteredOtp);
        if (!parsedOtp.success) {
            toast.error(parsedOtp.error.issues[0].message);
            return;
        }
        const cleanOtp = parsedOtp.data;
        if (!orderId) return;

        setVerifyingOtp(true);
        try {
            const updateConsultationSessionStatus = httpsCallable(functions, "updateConsultationSessionStatus");
            const result: any = await updateConsultationSessionStatus({
                orderId,
                newStatus: "service_started",
                startOtp: cleanOtp,
            });
            setOtpModalOpen(false);
            setEnteredOtp("");
            if (result?.data?.providerArrivedLate) {
                toast.warning(`Doorstep code verified. Note: Session started ${result?.data?.lateMinutes || 15} minutes late. Client has been offered an extension.`);
            } else {
                toast.success("Doorstep code verified! Consultation started.");
            }
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : "";
            console.error("Failed to verify OTP:", message);
            toast.error(message || "Invalid Doorstep Code. Please ask the client to check their screen.");
        } finally {
            setVerifyingOtp(false);
        }
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <BrandLoader size="md" message="Loading consultation details..." />
            </div>
        );
    }

    if (!order) {
        return (
            <div className="max-w-md mx-auto px-5 py-20 text-center">
                <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center text-amber-500 mx-auto mb-4 shadow-2xs">
                    <ShieldAlert className="w-8 h-8" />
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-950 mb-2 tracking-tight">
                    Consultation Not Found
                </h2>
                <p className="text-sm text-slate-500 mb-8 leading-relaxed">
                    This consultation order could not be located.
                </p>
                <Button
                    className="bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold px-6 py-3 rounded-xl shadow-xs"
                    onClick={() => navigate("/bookings")}
                >
                    Back to Bookings
                </Button>
            </div>
        );
    }

    const OrderTracker = () => {
        const steps = isPhysical ? ORDER_STEPS_PHYSICAL : ORDER_STEPS_ONLINE;
        let currentStepIndex = 0;
        if (currentStatus === "approved") {
            currentStepIndex = steps.length - 1;
        } else if (currentStatus === "completed" || currentStatus === "disputed" || currentStatus === "refunded") {
            // Disputed/refunded consultations already ran to completion before the
            // dispute was raised (only completed orders can be disputed) — freeze
            // the tracker at "Session Completed" rather than resetting to step 1.
            currentStepIndex = steps.findIndex((s) => s.status === "completed");
        } else if (currentStatus === "service_started") {
            currentStepIndex = steps.findIndex((s) => s.status === "service_started");
        } else if (currentStatus === "provider_en_route") {
            currentStepIndex = steps.findIndex((s) => s.status === "provider_en_route");
        } else {
            currentStepIndex = 0;
        }

        return (
            <div className="flex flex-col space-y-4 px-1">
                {steps.map((step, index) => {
                    const isDone = index <= currentStepIndex;
                    const isCur = index === currentStepIndex;
                    const timestampForStep =
                        step.status === "approved"
                            ? order.statusHistory?.approved
                            : step.status === "confirmed"
                            ? order.statusHistory?.confirmed || order.createdAt
                            : order.statusHistory?.[step.status];

                    return (
                        <div key={step.status} className="flex items-start gap-3.5">
                            <div className="flex flex-col items-center">
                                <div
                                    className={`w-7 h-7 rounded-full flex items-center justify-center border-2 transition-colors ${
                                        isDone
                                            ? "bg-emerald-500 border-emerald-500 text-white"
                                            : "bg-slate-100 border-slate-300 text-slate-400"
                                    }`}
                                >
                                    {isDone ? (
                                        <CheckCircle className="w-4 h-4" />
                                    ) : (
                                        <span className="text-xs font-semibold">{index + 1}</span>
                                    )}
                                </div>
                                {index < steps.length - 1 && (
                                    <div
                                        className={`w-0.5 h-8 my-1 ${
                                            index < currentStepIndex ? "bg-emerald-500" : "bg-slate-200"
                                        }`}
                                    />
                                )}
                            </div>

                            <div className="flex-1 pb-2">
                                <div className="flex items-center justify-between">
                                    <h4
                                        className={`text-sm ${
                                            isCur
                                                ? "text-slate-950 font-bold"
                                                : isDone
                                                ? "text-slate-800 font-semibold"
                                                : "text-slate-400 font-normal"
                                        }`}
                                    >
                                        {step.title}
                                    </h4>
                                    <span className="text-xs text-slate-400">
                                        {timestampForStep
                                            ? formatTimestamp(timestampForStep)
                                            : isDone
                                            ? "—"
                                            : "Pending"}
                                    </span>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    };

    return (
        <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pb-28 lg:pb-16 pt-2">
            {/* Top Navigation & Status Bar */}
            <div className="flex items-center justify-between py-3 mb-4">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate(-1)}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 transition-all shadow-2xs cursor-pointer group"
                        title="Go back"
                    >
                        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    </button>

                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/bookings" className="text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-900">
                                    Bookings
                                </BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage className="text-xs sm:text-sm font-bold text-slate-900">
                                    Consultation Details
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>

                <div className="flex items-center gap-2">
                    <Badge variant="outline" className={`text-xs font-bold px-3 py-1 border capitalize ${STATUS_COLOR[currentStatus] || "bg-slate-100 text-slate-800"}`}>
                        {STATUS_LABEL[currentStatus] || currentStatus}
                    </Badge>
                </div>
            </div>

            {/* Disputed Alert Banner */}
            {currentStatus === "disputed" && (
                <div className="mb-6 rounded-2xl border-2 border-rose-300 bg-rose-50/90 p-4 shadow-sm">
                    <div className="flex items-start gap-3">
                        <ShieldAlert className="w-5 h-5 text-rose-600 mt-0.5 shrink-0" />
                        <div>
                            <h4 className="font-bold text-rose-950 text-sm">Client Reported a Dispute</h4>
                            <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                                {order.disputeReason || "The client opened a dispute review for this consultation. Our mediation support team has put the escrow payout on temporary review."}
                            </p>
                        </div>
                    </div>
                    <DisputeRebuttalPanel
                        orderId={orderId || ""}
                        disputedAt={order.disputedAt}
                        disputeRebuttal={order.disputeRebuttal}
                    />
                </div>
            )}

            {/* Resolution & No-Show Banners */}
            {currentStatus === "refunded" && (
                order.subStatus === "provider_no_show" ? (
                    <div className="mb-6 rounded-2xl border-2 border-rose-300 bg-rose-50/90 p-4 shadow-sm flex items-start gap-3">
                        <ShieldAlert className="w-5 h-5 text-rose-600 mt-0.5 shrink-0" />
                        <div>
                            <h4 className="font-bold text-rose-950 text-sm">Consultation Cancelled: Provider No-Show</h4>
                            <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                                The client waited for more than 10 minutes, but you did not join the consultation room. In accordance with policy, the client was refunded 100% and no payout was released.
                            </p>
                        </div>
                    </div>
                ) : order.subStatus === "unattended_mutual_no_show" ? (
                    <div className="mb-6 rounded-2xl border-2 border-slate-300 bg-slate-50 p-4 shadow-sm flex items-start gap-3">
                        <Clock className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
                        <div>
                            <h4 className="font-bold text-slate-900 text-sm">Consultation Expired: Unattended Booking</h4>
                            <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                                Neither party joined the call room within the 10-minute grace window. The booking was safely closed and the client's escrow was refunded in full.
                            </p>
                        </div>
                    </div>
                ) : (
                    <div className="mb-6 rounded-2xl border-2 border-slate-300 bg-slate-50 p-4 shadow-sm flex items-start gap-3">
                        <ShieldAlert className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
                        <div>
                            <h4 className="font-bold text-slate-900 text-sm">Dispute Resolved: Refund Issued</h4>
                            <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                                An admin reviewed the client's dispute and refunded them{order.disputeResolution?.adminNotes ? `: ${order.disputeResolution.adminNotes}` : "."} No payout was released for this consultation.
                            </p>
                        </div>
                    </div>
                )
            )}

            {/* Client No-Show Payout Released Banner */}
            {(currentStatus === "completed" || currentStatus === "approved") && order.subStatus === "client_no_show" && (
                <div className="mb-6 rounded-2xl border-2 border-emerald-300 bg-emerald-50/90 p-4 shadow-sm flex items-start gap-3">
                    <Wallet className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
                    <div>
                        <h4 className="font-bold text-emerald-950 text-sm">Client No-Show: 100% Net Earnings Released!</h4>
                        <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
                            You were on time in the consultation room, but the client did not join within the 10-minute waiting window. In accordance with policy, the platform fee was retained and your 100% net earnings (₦{Number(order.providerPayout || order.pricing?.providerTotalPayout || 0).toLocaleString("en-NG")}) have been credited to your wallet balance.
                        </p>
                    </div>
                </div>
            )}

            {/* Late Arrival / 25% Refund Settlement Banner */}
            {(currentStatus === "completed" || currentStatus === "approved") && (order.subStatus === "provider_late_25_refund" || order.subStatus === "pro_rata_settled") && (
                <div className="mb-6 rounded-2xl border-2 border-blue-300 bg-blue-50/90 p-4 shadow-sm flex items-start gap-3">
                    <Clock className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
                    <div>
                        <h4 className="font-bold text-blue-950 text-sm">Late Arrival Settlement Applied</h4>
                        <p className="text-xs text-blue-800 mt-0.5 leading-relaxed">
                            Due to arriving 15+ minutes late, a 25% refund was returned to the client. After platform fee deduction, your remaining net earnings (₦{Number(order.providerPayout || 0).toLocaleString("en-NG")}) have been deposited to your wallet balance.
                        </p>
                    </div>
                </div>
            )}

            {/* Dispute Resolved in Provider's Favor Banner */}
            {currentStatus === "approved" && order.disputeResolution && (
                <div className="mb-6 rounded-2xl border-2 border-emerald-300 bg-emerald-50/90 p-4 shadow-sm flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
                    <div>
                        <h4 className="font-bold text-emerald-950 text-sm">Dispute Resolved: Payout Released</h4>
                        <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
                            An admin reviewed the client's dispute in your favor{order.disputeResolution.adminNotes ? `: ${order.disputeResolution.adminNotes}` : "."} Your escrow payout has been released.
                        </p>
                    </div>
                </div>
            )}

            {/* Cancel a paid booking before it starts (client refunded in full) */}
            {id && (currentStatus === "confirmed" || currentStatus === "provider_en_route") &&
                startInstant && Date.now() < startInstant.getTime() && (
                <div className="mb-6 flex justify-end">
                    <CancelConsultationButton orderId={id} />
                </div>
            )}

            {/* Main Content Layout: 2-Column Responsive Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                {/* Left Column (col-span-2): Live Map / Video Hub, Client Card & Progress Stepper */}
                <div className="lg:col-span-2 space-y-6 text-start">
                    {/* ── 1. MAP IF PHYSICAL, VIDEO CALL HUB IF ONLINE ── */}
                    {isPhysical ? (
                        <div className="space-y-4">
                            <Card className="rounded-3xl border-slate-200/90 shadow-sm bg-white overflow-hidden">
                                <CardContent className="p-4 sm:p-6 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <Navigation className="w-4 h-4 text-emerald-600 animate-pulse" />
                                            <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                                Client Location & Route Map
                                            </h3>
                                        </div>
                                        {order.address && (
                                            <a
                                                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.address)}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-1 text-xs text-amber-800 hover:text-amber-900 font-bold"
                                            >
                                                <span>Google Maps</span>
                                                <ExternalLink className="w-3.5 h-3.5" />
                                            </a>
                                        )}
                                    </div>

                                    {/* Provider Tracking Map Component */}
                                    <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-2xs h-80 sm:h-96">
                                        <ProviderTrackingMap
                                            destination={destinationLatLng}
                                            destinationAddress={order.address}
                                            initialProviderLocation={providerLocation}
                                            className="w-full h-full"
                                        />
                                    </div>
                                </CardContent>
                            </Card>

                            {/* Physical Action Control Bar */}
                            <Card className="rounded-3xl border-amber-300 bg-gradient-to-r from-amber-50/90 via-yellow-50/60 to-amber-50/40 shadow-xs overflow-hidden">
                                <CardContent className="p-5 sm:p-6 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <h4 className="font-black text-slate-950 text-base">
                                                Consultation Execution Actions
                                            </h4>
                                            <p className="text-xs text-slate-600 mt-0.5">
                                                Advance status as you travel to the client and conduct the meetup.
                                            </p>
                                        </div>
                                        <Badge className="bg-amber-200 text-amber-950 font-bold text-xs">
                                            Physical Flow
                                        </Badge>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-3 pt-2">
                                        {currentStatus === "upcoming" || currentStatus === "confirmed" ? (
                                            <Button
                                                onClick={() => handleAdvanceSession("provider_en_route")}
                                                disabled={updatingStatus}
                                                className="h-12 px-6 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-sm shadow-md"
                                            >
                                                🚗 I'm On My Way
                                            </Button>
                                        ) : currentStatus === "provider_en_route" ? (
                                            <>
                                                <Button
                                                    onClick={() => setOtpModalOpen(true)}
                                                    disabled={updatingStatus}
                                                    className="h-12 px-6 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-sm shadow-md flex items-center gap-2 cursor-pointer"
                                                >
                                                    <KeyRound className="w-4 h-4" />
                                                    <span>Start Session (Doorstep Code)</span>
                                                </Button>

                                                {providerCanReportNoShow && (
                                                    <Button
                                                        variant="outline"
                                                        onClick={handleReportClientNoShow}
                                                        disabled={reportingClientNoShow || updatingStatus}
                                                        className="h-12 px-5 rounded-xl border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold text-xs sm:text-sm shadow-2xs flex items-center gap-2 cursor-pointer"
                                                    >
                                                        <AlertTriangle className="w-4 h-4 text-rose-600" />
                                                        <span>{reportingClientNoShow ? "Verifying GPS..." : "Client Missing / No-Show at Location"}</span>
                                                    </Button>
                                                )}

                                                {!providerCanReportNoShow && startInstant && currentTime >= startInstant.getTime() && (
                                                    <p className="w-full text-[11px] font-semibold text-slate-500 flex items-center gap-1.5 mt-1">
                                                        <Hourglass className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                                        <span>Client wait timer: {Math.floor(providerNoShowRemainingSec / 60)}m {providerNoShowRemainingSec % 60}s before on-site no-show claim becomes available.</span>
                                                    </p>
                                                )}
                                            </>
                                        ) : currentStatus === "service_started" ? (
                                            <div className="w-full space-y-3">
                                                {(order as any)?.providerArrivedLate && (
                                                    (order as any)?.extensionChoicePending ? (
                                                        <div className="p-3.5 rounded-2xl bg-amber-100/90 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
                                                            <Clock className="w-4 h-4 text-amber-800 mt-0.5 shrink-0" />
                                                            <div>
                                                                <span className="font-bold">Late Arrival Recorded ({(order as any)?.lateMinutes || 15}m late):</span> The client is currently choosing whether to extend the session or keep the scheduled end time (with a 25% refund).
                                                            </div>
                                                        </div>
                                                    ) : (order as any)?.extensionAccepted === true ? (
                                                        <div className="p-3.5 rounded-2xl bg-emerald-100/90 border border-emerald-300 text-xs text-emerald-950 flex items-start gap-2.5">
                                                            <CheckCircle2 className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                                                            <div>
                                                                <span className="font-bold">Extension Active (+{(order as any)?.lateMinutes || 15} min):</span> Client accepted session extension. Please provide the extra {(order as any)?.lateMinutes || 15} minutes for 100% full payout release.
                                                            </div>
                                                        </div>
                                                    ) : (order as any)?.extensionAccepted === false ? (
                                                        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
                                                            <Wallet className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
                                                            <div>
                                                                <span className="font-bold">Original Schedule Retained:</span> Client elected to end on schedule. A 25% refund will be granted to the client, and the remaining net balance will be released to your wallet upon completion.
                                                            </div>
                                                        </div>
                                                    ) : null
                                                )}

                                                <Button
                                                    onClick={() => handleAdvanceSession("completed")}
                                                    disabled={updatingStatus}
                                                    className="h-12 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-md flex items-center gap-2 cursor-pointer"
                                                >
                                                    <CheckCircle2 className="w-4 h-4" />
                                                    <span>Mark Consultation Complete</span>
                                                </Button>
                                            </div>
                                        ) : currentStatus === "disputed" ? (
                                            <p className="text-xs font-bold text-rose-800 bg-rose-100/80 px-3 py-1.5 rounded-xl border border-rose-300 flex items-center gap-1.5">
                                                <ShieldAlert className="w-4 h-4" />
                                                Disputed — Under Admin Review
                                            </p>
                                        ) : currentStatus === "refunded" ? (
                                            (order as any)?.subStatus === "cancelled_en_route_transport_paid" ? (
                                                <p className="text-xs font-bold text-emerald-800 bg-emerald-100/80 px-3 py-1.5 rounded-xl border border-emerald-300 flex items-center gap-1.5">
                                                    <Wallet className="w-4 h-4 text-emerald-700" />
                                                    Client Cancelled Trip — Transport Allowance Credited to Wallet
                                                </p>
                                            ) : (order as any)?.subStatus === "provider_no_show" ? (
                                                <p className="text-xs font-bold text-rose-800 bg-rose-100/80 px-3 py-1.5 rounded-xl border border-rose-300 flex items-center gap-1.5">
                                                    <ShieldAlert className="w-4 h-4" />
                                                    Cancelled — Provider No-Show (Refunded to Client)
                                                </p>
                                            ) : (
                                                <p className="text-xs font-bold text-slate-700 bg-slate-100/80 px-3 py-1.5 rounded-xl border border-slate-300 flex items-center gap-1.5">
                                                    <ShieldAlert className="w-4 h-4" />
                                                    Consultation Cancelled & Refunded to Client
                                                </p>
                                            )
                                        ) : (
                                            (order as any)?.subStatus === "client_no_show" ? (
                                                <p className="text-xs font-bold text-emerald-800 bg-emerald-100/80 px-3 py-1.5 rounded-xl border border-emerald-300 flex items-center gap-1.5">
                                                    <Check className="w-4 h-4" />
                                                    Resolved — Client No-Show Compensated (Full earnings + transport credited to wallet)
                                                </p>
                                            ) : (order as any)?.subStatus === "provider_late_25_refund" ? (
                                                <p className="text-xs font-bold text-emerald-800 bg-emerald-100/80 px-3 py-1.5 rounded-xl border border-emerald-300 flex items-center gap-1.5">
                                                    <Check className="w-4 h-4" />
                                                    Completed — 25% Late Penalty Deducted (Net remainder released to wallet)
                                                </p>
                                            ) : (
                                                <p className="text-xs font-bold text-emerald-800 bg-emerald-100/80 px-3 py-1.5 rounded-xl border border-emerald-300 flex items-center gap-1.5">
                                                    <Check className="w-4 h-4" />
                                                    Session Completed & Ready for Payout
                                                </p>
                                            )
                                        )}
                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                    ) : (
                        /* Online Consultation Launch Hub */
                        <Card className={`rounded-3xl border shadow-md overflow-hidden transition-all ${
                            currentStatus === "service_started"
                                ? "border-emerald-400 bg-gradient-to-br from-emerald-50/90 via-white to-emerald-50/40 ring-1 ring-emerald-300"
                                : currentStatus === "completed" || currentStatus === "approved"
                                ? "border-slate-200 bg-gradient-to-br from-slate-50/90 via-white to-slate-50/40"
                                : currentStatus === "refunded"
                                ? "border-rose-200 bg-gradient-to-br from-rose-50/70 via-white to-rose-50/30"
                                : "border-amber-300 bg-gradient-to-br from-amber-50/90 via-white to-amber-50/40"
                        }`}>
                            <CardContent className="p-6 sm:p-8 space-y-5">
                                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                                    <div className="flex items-center gap-3">
                                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black shadow-md shrink-0 ${
                                            currentStatus === "service_started"
                                                ? "bg-gradient-to-tr from-emerald-400 to-green-300 text-slate-950"
                                                : currentStatus === "completed" || currentStatus === "approved"
                                                ? "bg-slate-200 text-slate-700"
                                                : currentStatus === "refunded"
                                                ? "bg-rose-100 text-rose-700"
                                                : "bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950"
                                        }`}>
                                            <Video className="w-6 h-6" />
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <h3 className="font-black text-slate-950 text-lg sm:text-xl">
                                                    Online Consultation Room
                                                </h3>
                                                {currentStatus === "service_started" ? (
                                                    <Badge className="bg-emerald-600 text-white border-emerald-500 font-bold text-xs animate-pulse">
                                                        Call Live
                                                    </Badge>
                                                ) : currentStatus === "completed" || currentStatus === "approved" ? (
                                                    <Badge className="bg-slate-100 text-slate-700 border-slate-300 font-bold text-xs">
                                                        Concluded
                                                    </Badge>
                                                ) : currentStatus === "refunded" ? (
                                                    <Badge className="bg-rose-100 text-rose-800 border-rose-300 font-bold text-xs">
                                                        Closed
                                                    </Badge>
                                                ) : (
                                                    <Badge className="bg-emerald-100 text-emerald-900 border-emerald-300 font-bold text-xs animate-pulse">
                                                        Stream Ready
                                                    </Badge>
                                                )}
                                            </div>
                                            <p className="text-xs text-slate-600 mt-0.5">
                                                {currentStatus === "service_started"
                                                    ? <>Call is currently <strong>in progress</strong> with <strong>{clientName}</strong>.</>
                                                    : currentStatus === "completed" || currentStatus === "approved"
                                                    ? <>Consultation session with <strong>{clientName}</strong> has completed.</>
                                                    : currentStatus === "refunded"
                                                    ? <>Consultation session cancelled and refunded.</>
                                                    : <>Direct interactive video & audio call with <strong>{clientName}</strong>.</>}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {currentStatus !== "completed" && currentStatus !== "approved" && currentStatus !== "refunded" ? (
                                    <div className="space-y-3">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <Button
                                                onClick={() => openCall("video")}
                                                className={`h-14 rounded-2xl font-black text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2.5 cursor-pointer ${
                                                    currentStatus === "service_started"
                                                        ? "bg-emerald-600 hover:bg-emerald-700 text-white animate-pulse"
                                                        : "bg-amber-400 hover:bg-amber-500 text-slate-950"
                                                }`}
                                            >
                                                <Video className="w-5 h-5" />
                                                <span>{currentStatus === "service_started" ? "Return to Live Call" : "Launch Video Call"}</span>
                                            </Button>

                                            <Button
                                                variant="outline"
                                                onClick={() => openCall("audio")}
                                                className="h-14 rounded-2xl border-slate-200 hover:border-amber-300 hover:bg-amber-50/60 font-bold text-slate-800 text-sm shadow-2xs transition-all flex items-center justify-center gap-2.5 cursor-pointer"
                                            >
                                                <Volume2 className="w-5 h-5 text-amber-700" />
                                                <span>Audio Only Call</span>
                                            </Button>
                                        </div>

                                        {currentStatus === "service_started" && (
                                            <Button
                                                onClick={() => handleAdvanceSession("completed")}
                                                disabled={updatingStatus}
                                                className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                                            >
                                                <CheckCircle2 className="w-4 h-4" />
                                                <span>{updatingStatus ? "Completing..." : "Conclude & Mark Consultation Complete"}</span>
                                            </Button>
                                        )}
                                    </div>
                                ) : (
                                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                                        <span className="text-xs font-semibold text-slate-600">
                                            {currentStatus === "refunded"
                                                ? "Video room is closed (Refunded/Cancelled)."
                                                : "Video session completed."}
                                        </span>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={openChat}
                                            disabled={!canMessage}
                                            className="text-xs font-bold rounded-xl"
                                        >
                                            <MessageSquare className="w-3.5 h-3.5 mr-1" />
                                            View Chat History
                                        </Button>
                                    </div>
                                )}

                                <div className="flex items-center justify-between pt-1">
                                    <button
                                        onClick={openChat}
                                        disabled={!canMessage}
                                        className="text-xs font-bold text-amber-800 hover:text-amber-900 flex items-center gap-1"
                                    >
                                        <MessageSquare className="w-4 h-4" />
                                        Open Client Chat
                                    </button>

                                    {currentStatus !== "completed" &&
                                        currentStatus !== "approved" &&
                                        currentStatus !== "disputed" &&
                                        currentStatus !== "refunded" && order.sessionEndsAt && (
                                        <p className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                                            <Clock className="w-3.5 h-3.5" />
                                            Auto-completes at {formatTimestamp(order.sessionEndsAt)}
                                        </p>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {/* ── 2. CLIENT PROFILE CARD ── */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                                <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                    Client Profile
                                </h3>
                                <Badge className="bg-slate-100 text-slate-700 border-slate-200 text-xs font-bold">
                                    Verified Client
                                </Badge>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-center gap-4">
                                    <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-800 font-black text-xl flex items-center justify-center ring-2 ring-amber-200 shadow-2xs shrink-0">
                                        {clientName.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                        <h4 className="font-black text-slate-950 text-base sm:text-lg truncate">
                                            {clientName}
                                        </h4>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            {consultationName}
                                        </p>
                                        {order.userPhone && (
                                            <p className="text-xs text-slate-600 font-medium flex items-center gap-1 mt-1">
                                                <Phone className="w-3 h-3 text-slate-400" />
                                                {order.userPhone}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-2">
                                    <Button
                                        variant="outline"
                                        onClick={openChat}
                                        disabled={!canMessage}
                                        className="rounded-xl border-slate-200 font-bold text-xs h-10 px-4"
                                    >
                                        <MessageSquare className="w-4 h-4 mr-1.5" />
                                        Chat
                                    </Button>
                                    {!isPhysical && (
                                        <Button
                                            onClick={() => openCall("video")}
                                            className="rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-xs h-10 px-4"
                                        >
                                            <Video className="w-4 h-4 mr-1.5" />
                                            Call
                                        </Button>
                                    )}
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* ── 3. BOOKING LOGISTICS CARD ── */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6 space-y-3.5">
                            <h3 className="font-extrabold text-base sm:text-lg text-slate-900 pb-3 border-b border-slate-100">
                                Consultation Details
                            </h3>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs sm:text-sm">
                                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                        <Clock className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Scheduled Date & Time</p>
                                        <p className="font-bold text-slate-900">
                                            {order.preferredDate || "—"} at {order.preferredTime || "10:00 AM"}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                        <ShieldCheck className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Duration & Format</p>
                                        <p className="font-bold text-slate-900 capitalize">
                                            {order.duration || `${order.hours || 1} hrs`} · {order.mode || "Virtual"}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {isPhysical && (
                                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs sm:text-sm">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                                        <MapPin className="w-4 h-4" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Meetup Location Address</p>
                                        <p className="font-bold text-slate-900 leading-snug">{order.address || "Not specified"}</p>
                                    </div>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {/* ── 4. CONSULTATION PROGRESS STEPPER ── */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6 space-y-4">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                                <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                    Consultation Lifecycle
                                </h3>
                                <Badge variant="secondary" className="capitalize text-xs font-semibold">
                                    {STATUS_LABEL[currentStatus] || currentStatus}
                                </Badge>
                            </div>
                            <OrderTracker />
                        </CardContent>
                    </Card>
                </div>

                {/* Right Column (col-span-1): Earnings Summary & Safety */}
                <div className="lg:col-span-1 space-y-5 text-start">
                    {/* Earnings Summary Card */}
                    <Card className="rounded-2xl border-slate-200 shadow-sm bg-white overflow-hidden">
                        <CardContent className="p-5 sm:p-6 space-y-4">
                            <h3 className="font-extrabold text-base sm:text-lg text-slate-900 pb-3 border-b border-slate-100">
                                Provider Earnings
                            </h3>

                            <div className="space-y-2.5 text-xs sm:text-sm">
                                <div className="flex justify-between text-slate-600">
                                    <span>Client Total</span>
                                    <span className="font-bold text-slate-900">
                                        ₦{(order.totalAmount || order.price || 0).toLocaleString()}
                                    </span>
                                </div>
                                <div className="flex justify-between text-slate-600">
                                    <span>Escrow Status</span>
                                    <span className="font-bold text-emerald-700">Secured</span>
                                </div>
                                <div className="pt-3 border-t border-slate-200 flex justify-between items-baseline font-black text-slate-950">
                                    <span className="text-sm">Net Payout</span>
                                    <span className="text-lg">
                                        ₦{(order.totalAmount || order.price || 0).toLocaleString()}
                                    </span>
                                </div>
                            </div>

                            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-950 space-y-1">
                                <div className="flex items-center gap-1.5 font-bold">
                                    <Wallet className="w-4 h-4 text-amber-700" />
                                    <span>Wallet Settlement</span>
                                </div>
                                <p className="text-[11px] text-amber-900/90 leading-tight">
                                    Funds will deposit automatically into your EazyBuka Provider Wallet once the client approves completion.
                                </p>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Support Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-5 text-xs text-slate-600 space-y-2">
                            <h4 className="font-bold text-slate-900">Need Assistance?</h4>
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                                If you experience any disputes or client unreachable scenarios, reach our support team immediately.
                            </p>
                            <Button
                                variant="outline"
                                className="w-full h-9 rounded-xl border-slate-200 text-xs font-bold mt-2"
                                onClick={() => navigate("/messages")}
                            >
                                Contact Support
                            </Button>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Doorstep Verification Modal (Physical Sessions) */}
            <Dialog open={otpModalOpen} onOpenChange={setOtpModalOpen}>
                <DialogContent className="sm:max-w-md rounded-3xl p-6">
                    <DialogHeader className="text-start space-y-2">
                        <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-900 flex items-center justify-center font-bold">
                            <KeyRound className="w-6 h-6 text-amber-700" />
                        </div>
                        <DialogTitle className="text-lg font-black text-slate-950">
                            Enter Doorstep Verification Code
                        </DialogTitle>
                        <DialogDescription className="text-xs text-slate-500">
                            Ask <strong>{clientName}</strong> for the 6-digit security code shown on their EazyBuka consultation screen.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="py-4 space-y-3">
                        <Input
                            type="text"
                            maxLength={6}
                            placeholder="••••••"
                            value={enteredOtp}
                            onChange={(e) => setEnteredOtp(e.target.value.replace(/\D/g, ""))}
                            className="h-14 text-center font-mono text-2xl tracking-widest rounded-2xl border-slate-200"
                        />
                    </div>

                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button
                            variant="outline"
                            onClick={() => setOtpModalOpen(false)}
                            className="rounded-xl font-bold text-xs"
                        >
                            Cancel
                        </Button>
                        <Button
                            onClick={handleVerifyOtp}
                            disabled={verifyingOtp || enteredOtp.length !== 6}
                            className="rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-xs"
                        >
                            {verifyingOtp ? "Verifying..." : "Verify & Begin Consultation"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
