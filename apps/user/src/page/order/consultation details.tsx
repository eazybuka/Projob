import { useEffect, useState, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { doc, getDoc, onSnapshot, Timestamp } from "firebase/firestore";
import { db, functions, auth } from "@/config/firebase";
import { httpsCallable } from "firebase/functions";
import {
    AlertTriangle,
    ArrowLeft,
    Award,
    Calendar,
    Check,
    CheckCircle,
    CheckCircle2,
    Clock,
    Copy,
    Hourglass,
    Lock,
    MapPin,
    MessageSquare,
    Phone,
    ShieldAlert,
    ShieldCheck,
    Sparkles,
    Star,
    UserCheck,
    Video,
    Volume2,
    Wallet,
    XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { CancelConsultationButton } from "@/components/consultation/cancel-consultation-button";
import { freeText } from "@/lib/validation";

const disputeReasonSchema = freeText(15, 2000, "Please explain what went wrong (at least 15 characters).");
const reviewCommentSchema = freeText(0, 1000, "");
const cancelReasonSchema = freeText(0, 500, "");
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
import { Separator } from "@/components/ui/separator.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet.tsx";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { LiveTrackingMap } from "@/components/map/live-tracking-map.tsx";
import { OrderChatDrawer } from "@/components/order/order-chat-drawer.tsx";
import type { CallPeer } from "@/components/call/service-call-screen";
import { formatNaira } from "@/lib/consultation-pricing.ts";
import { watInstant } from "@easybuka/shared";

interface ConsultationOrder {
    id: string;
    bookingId?: string;
    requestId: string;
    trackOrderId?: string;
    orderType: "consultation" | "service" | string;
    orderStatus: "upcoming" | "confirmed" | "provider_en_route" | "service_started" | "completed" | "approved" | "disputed" | "refunded" | string;
    status?: string;
    userId: string;
    userName?: string;
    userPhone?: string;
    userProfileImage?: string;
    expertId: string;
    expertName: string;
    expertPhone: string;
    expertProfileImage?: string;
    expertiseType: string;
    consultationName: string;
    sessionType: "online" | "physical";
    mode?: "online" | "physical";
    hours: number;
    ratePerHour: number;
    subtotal: number;
    vat: number;
    totalAmount: number;
    preferredDate: string;
    preferredTime: string;
    address: string;
    location?: string;
    userLocation?: { lat?: number; lng?: number; latitude?: number; longitude?: number };
    providerLocation?: { latitude: number; longitude: number };
    providerDistance?: number;
    startOtp?: string;
    startOtpVerified?: boolean;
    providerArrivedLate?: boolean;
    lateMinutes?: number;
    extensionChoicePending?: boolean;
    extensionAccepted?: boolean | null;
    latePenaltyPercent?: number;
    subStatus?: string;
    clientRefund?: number;
    payoutAmount?: number;
    pricing?: {
        transportFee?: number;
        providerTransportEarnings?: number;
        platformCommissionRate?: number;
        providerTotalPayout?: number;
    };
    sessionEndsAt: Timestamp | null;
    rating: number | null;
    review: string | null;
    ratedAt?: Timestamp | null;
    createdAt?: Timestamp;
    statusHistory?: Record<string, Timestamp>;
    disputeReason?: string;
    disputeResolution?: { adminNotes?: string };
    autoApproved?: boolean;
}

const ORDER_STEPS_PHYSICAL: { status: string; title: string }[] = [
    { status: "confirmed", title: "Consultation Confirmed" },
    { status: "provider_en_route", title: "Expert En Route" },
    { status: "service_started", title: "Session In Progress" },
    { status: "completed", title: "Session Completed" },
    { status: "approved", title: "Consultation Approved" },
];

const ORDER_STEPS_ONLINE: { status: string; title: string }[] = [
    { status: "confirmed", title: "Consultation Confirmed" },
    { status: "service_started", title: "Live Session In Progress" },
    { status: "completed", title: "Session Completed" },
    { status: "approved", title: "Consultation Approved" },
];

const STATUS_COLOR: Record<string, string> = {
    upcoming: "bg-amber-100 text-amber-900 border-amber-300",
    confirmed: "bg-amber-100 text-amber-900 border-amber-300",
    provider_en_route: "bg-blue-100 text-blue-900 border-blue-300",
    service_started: "bg-purple-100 text-purple-900 border-purple-300",
    completed: "bg-emerald-100 text-emerald-900 border-emerald-300",
    approved: "bg-emerald-100 text-emerald-900 border-emerald-300",
    disputed: "bg-rose-100 text-rose-900 border-rose-300",
    refunded: "bg-slate-100 text-slate-900 border-slate-300",
};

const STATUS_LABEL: Record<string, string> = {
    upcoming: "Confirmed",
    confirmed: "Confirmed",
    provider_en_route: "Expert En Route",
    service_started: "In Progress",
    completed: "Completed",
    approved: "Approved",
    disputed: "Disputed",
    refunded: "Refunded",
};

const formatTimestamp = (ts: Timestamp | null | undefined): string => {
    if (!ts?.toDate) return "";
    return ts.toDate().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

const formatDate = (dateStr?: string, ts?: Timestamp | null): string => {
    if (ts?.toDate) {
        return ts.toDate().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    }
    if (dateStr) {
        const d = new Date(dateStr);
        if (!isNaN(d.getTime())) {
            return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
        }
        return dateStr;
    }
    return "—";
};

const RATING_DESCRIPTIONS = ["", "Disappointing", "Needs Improvement", "Good Experience", "Very Good", "Exceptional! 🌟"];

const REVIEW_TAGS = [
    "🧠 Deep Subject Expertise",
    "💡 Practical & Actionable",
    "💬 Great Communication",
    "⚡ Very Patient & Attentive",
    "🤝 High Value & Insightful",
    "💯 Highly Recommended",
];

// Interactive StarInput matching services order tracking
function StarInput({
    value,
    onChange,
    label,
    icon: Icon,
    hint,
}: {
    value: number;
    onChange: (n: number) => void;
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
    hint?: string;
}) {
    const [hovered, setHovered] = useState<number | null>(null);
    const active = hovered ?? value;

    return (
        <div className="flex flex-col gap-2 p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs hover:border-amber-300 transition-all">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    {Icon && (
                        <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
                            <Icon className="w-4 h-4" />
                        </div>
                    )}
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                        {label}
                    </span>
                </div>
                {active > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200 animate-in fade-in">
                        {RATING_DESCRIPTIONS[active]}
                    </span>
                )}
            </div>

            {hint && <p className="text-[11px] text-slate-500 leading-tight">{hint}</p>}

            <div className="flex items-center gap-1.5 pt-1" onMouseLeave={() => setHovered(null)}>
                {[1, 2, 3, 4, 5].map((s) => {
                    const isFilled = s <= active;
                    return (
                        <button
                            key={s}
                            type="button"
                            onClick={() => onChange(s)}
                            onMouseEnter={() => setHovered(s)}
                            aria-label={`Rate ${s} star${s > 1 ? "s" : ""}`}
                            className={`p-1 rounded-xl transition-all duration-150 cursor-pointer ${
                                isFilled
                                    ? "scale-105 text-amber-400 drop-shadow-[0_2px_8px_rgba(251,191,36,0.35)]"
                                    : "text-slate-200 hover:text-amber-300 hover:scale-110"
                            }`}
                        >
                            <Star
                                className={`w-7 h-7 sm:w-8 sm:h-8 transition-colors ${
                                    isFilled ? "fill-amber-400 text-amber-400" : "fill-transparent text-slate-200"
                                }`}
                            />
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export default function ConsultationDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [order, setOrder] = useState<ConsultationOrder | null>(null);

    // The expert's overall rating (running totals kept by submitConsultationReview).
    const expertId = order?.expertId;
    const [expertRating, setExpertRating] = useState<{ average: number; count: number } | null>(null);
    useEffect(() => {
        if (!expertId) return;
        let cancelled = false;
        getDoc(doc(db, "field-experts", expertId))
            .then((snap) => {
                const data = snap.data() || {};
                const count = Number(data.ratingCount) || 0;
                const average = count ? (Number(data.ratingSum) || 0) / count : 0;
                if (!cancelled) setExpertRating({ average, count });
            })
            .catch((err) => console.error("Error loading expert rating:", err));
        return () => {
            cancelled = true;
        };
    }, [expertId]);
    const [loading, setLoading] = useState(true);
    const [startOtp, setStartOtp] = useState<string | null>(null);

    // Review prompt state
    const [expertStars, setExpertStars] = useState(0);
    const [sessionStars, setSessionStars] = useState(0);
    const [comment, setComment] = useState("");
    const [submittingReview, setSubmittingReview] = useState(false);

    // Settlement state
    const [approving, setApproving] = useState(false);
    const [disputing, setDisputing] = useState(false);
    const [disputeReason, setDisputeReason] = useState("");
    const [showDispute, setShowDispute] = useState(false);

    // Calling & Messaging state
    const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
    const [copiedOtp, setCopiedOtp] = useState(false);

    // Real-time listener for consultation order
    useEffect(() => {
        if (!id) return;
        const unsub = onSnapshot(
            doc(db, "orders", id),
            (snap) => {
                if (snap.exists()) {
                    const data = snap.data();
                    // Bidirectional redirect: if a standard service order is opened here, forward to /order/:id
                    if (data.orderType === "service") {
                        navigate(`/order/${snap.id}`, { replace: true });
                        return;
                    }
                    setOrder({ id: snap.id, ...data } as ConsultationOrder);
                } else {
                    setOrder(null);
                }
                setLoading(false);
            },
            (err) => {
                console.error("Consultation order load error:", err);
                setLoading(false);
            }
        );
        return () => unsub();
    }, [id, navigate]);

    // Real-time listener for doorstep start code in orderSecrets
    useEffect(() => {
        if (!id) return;
        const unsub = onSnapshot(doc(db, "orderSecrets", id), (snap) => {
            if (snap.exists()) {
                setStartOtp(snap.data()?.startOtp || null);
            }
        });
        return () => unsub();
    }, [id]);

    const handleCopyOtp = (code: string) => {
        navigator.clipboard.writeText(code);
        setCopiedOtp(true);
        toast.success("Doorstep code copied to clipboard!");
        setTimeout(() => setCopiedOtp(false), 2500);
    };

    const handleApprove = async () => {
        if (!id) return;
        try {
            setApproving(true);
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({ orderId: id, newStatus: "approved" });
            toast.success("Consultation approved. Funds safely released to your expert!");
        } catch (err: any) {
            console.error("Approve error:", err);
            toast.error(err?.message || "Could not approve the consultation. Please try again.");
        } finally {
            setApproving(false);
        }
    };

    const handleDispute = async () => {
        if (!id) return;
        const parsedReason = disputeReasonSchema.safeParse(disputeReason);
        if (!parsedReason.success) {
            toast.error(parsedReason.error.issues[0].message);
            return;
        }
        try {
            setDisputing(true);
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({
                orderId: id,
                newStatus: "disputed",
                disputeReason: disputeReason.trim(),
            });
            setShowDispute(false);
            toast.success("Problem reported. Our support team will investigate.");
        } catch (err: any) {
            console.error("Dispute error:", err);
            toast.error(err?.message || "Failed to submit dispute.");
        } finally {
            setDisputing(false);
        }
    };

    const handleSubmitReview = async () => {
        if (!id) return;
        if (expertStars < 1 || sessionStars < 1) {
            toast.error("Please rate both the expert and the session quality.");
            return;
        }
        const parsedComment = reviewCommentSchema.safeParse(comment);
        if (!parsedComment.success) {
            toast.error(parsedComment.error.issues[0].message);
            return;
        }
        try {
            setSubmittingReview(true);
            const submitFn = httpsCallable(functions, "submitConsultationReview");
            const combinedRating = Math.round((expertStars + sessionStars) / 2);
            await submitFn({
                orderId: id,
                rating: combinedRating,
                providerRating: expertStars,
                serviceRating: sessionStars,
                comment: comment.trim(),
            });
            toast.success("Thanks for reviewing your field expert!");
        } catch (err: any) {
            console.error("Failed to submit review:", err);
            toast.error(err?.message || "Could not submit your review. Please try again.");
        } finally {
            setSubmittingReview(false);
        }
    };

    const handleToggleTag = (tag: string) => {
        if (comment.includes(tag)) {
            const next = comment.replace(tag, "").replace(/\s*,\s*,/g, ",").replace(/^\s*,\s*|\s*,\s*$/g, "").trim();
            setComment(next);
        } else {
            setComment((prev) => (prev.trim() ? `${prev.trim()}, ${tag}` : tag));
        }
    };

    // Physical consultation late extension / no-show / cancel state
    const [submittingExtensionChoice, setSubmittingExtensionChoice] = useState(false);
    const [claimingNoShow, setClaimingNoShow] = useState(false);
    const [cancellingEnRoute, setCancellingEnRoute] = useState(false);
    const [showCancelEnRouteDialog, setShowCancelEnRouteDialog] = useState(false);
    const [cancelReason, setCancelReason] = useState("");
    const [currentTime, setCurrentTime] = useState(Date.now());

    useEffect(() => {
        const interval = setInterval(() => setCurrentTime(Date.now()), 10000);
        return () => clearInterval(interval);
    }, []);

    const handleRespondToLateExtension = async (accept: boolean) => {
        if (!id) return;
        try {
            setSubmittingExtensionChoice(true);
            const respondFn = httpsCallable(functions, "respondToPhysicalLateExtension");
            await respondFn({ orderId: id, acceptExtension: accept });
            toast.success(
                accept
                    ? "Extension accepted! Your specialist has been notified to deliver the full session."
                    : "Scheduled end time kept. A 25% refund will be credited to your wallet once completed."
            );
        } catch (err: any) {
            console.error("Extension response error:", err);
            toast.error(err?.message || "Failed to submit extension choice.");
        } finally {
            setSubmittingExtensionChoice(false);
        }
    };

    const handleClaimNoShow = async () => {
        if (!id) return;
        try {
            setClaimingNoShow(true);
            const isPhys = order?.sessionType === "physical" || order?.mode === "physical";
            const functionName = isPhys ? "resolvePhysicalConsultationNoShow" : "resolveConsultationNoShow";
            const noShowFn = httpsCallable(functions, functionName);
            await noShowFn({ orderId: id });
            toast.success("No-show reported. 100% refund has been credited directly to your wallet.");
        } catch (err: any) {
            console.error("No-show claim error:", err);
            toast.error(err?.message || "Failed to claim no-show refund.");
        } finally {
            setClaimingNoShow(false);
        }
    };

    const handleCancelEnRoute = async () => {
        if (!id) return;
        try {
            setCancellingEnRoute(true);
            const cancelFn = httpsCallable(functions, "cancelPhysicalConsultationEnRoute");
            const parsedCancel = cancelReasonSchema.safeParse(cancelReason);
            if (!parsedCancel.success) {
                toast.error(parsedCancel.error.issues[0].message);
                return;
            }
            await cancelFn({ orderId: id, reason: parsedCancel.data || "Client cancelled trip" });
            setShowCancelEnRouteDialog(false);
            toast.success("Consultation cancelled. Transport allowance released to expert; remainder credited to your wallet.");
        } catch (err: any) {
            console.error("Cancel en-route error:", err);
            toast.error(err?.message || "Failed to cancel consultation.");
        } finally {
            setCancellingEnRoute(false);
        }
    };

    const isPhysical = order?.sessionType === "physical" || order?.mode === "physical";
    const currentStatus = order?.orderStatus || order?.status || "confirmed";
    const isCompleted = currentStatus === "completed";

    const startInstant = useMemo(() => {
        if (!order?.preferredDate || !order?.preferredTime) return null;
        return watInstant(order.preferredDate, order.preferredTime);
    }, [order?.preferredDate, order?.preferredTime]);

    // 15-minute wait calculation for physical no-show
    const physicalNoShowEligible = useMemo(() => {
        if (!isPhysical || !startInstant) return false;
        if (order?.orderStatus !== "confirmed" && order?.orderStatus !== "provider_en_route") return false;
        if (order?.startOtpVerified) return false;
        const noShowTime = startInstant.getTime() + 15 * 60 * 1000;
        return currentTime >= noShowTime;
    }, [isPhysical, startInstant, order?.orderStatus, order?.startOtpVerified, currentTime]);

    const physicalNoShowRemainingSec = useMemo(() => {
        if (!isPhysical || !startInstant) return 0;
        const noShowTime = startInstant.getTime() + 15 * 60 * 1000;
        return Math.max(0, Math.ceil((noShowTime - currentTime) / 1000));
    }, [isPhysical, startInstant, currentTime]);

    // 10-minute wait calculation for online video/call no-show
    const onlineNoShowEligible = useMemo(() => {
        if (isPhysical || !startInstant) return false;
        if (order?.orderStatus !== "confirmed" && order?.orderStatus !== "upcoming") return false;
        const noShowTime = startInstant.getTime() + 10 * 60 * 1000;
        return currentTime >= noShowTime;
    }, [isPhysical, startInstant, order?.orderStatus, currentTime]);

    const onlineNoShowRemainingSec = useMemo(() => {
        if (isPhysical || !startInstant) return 0;
        const noShowTime = startInstant.getTime() + 10 * 60 * 1000;
        return Math.max(0, Math.ceil((noShowTime - currentTime) / 1000));
    }, [isPhysical, startInstant, currentTime]);
    const isApproved = currentStatus === "approved";
    const isDisputed = currentStatus === "disputed";
    const isRefunded = currentStatus === "refunded";
    const canReview = isApproved && order?.rating == null;
    const isOrderLocked = isApproved || currentStatus === "refunded";

    // Doorstep code can be found in orderSecrets or on the order directly
    const effectiveOtp = startOtp || order?.startOtp;

    // Destination LatLng for physical tracking map
    const destinationLatLng = useMemo(() => {
        const loc = order?.userLocation;
        const lat = loc?.lat ?? loc?.latitude;
        const lng = loc?.lng ?? loc?.longitude;
        if (lat && lng) return { lat, lng };
        return { lat: 9.0765, lng: 7.3986 };
    }, [order?.userLocation]);

    const showLiveMap = isPhysical && (currentStatus === "provider_en_route" || !!order?.userLocation);

    const authUid = auth?.currentUser?.uid;
    const currentUserId = authUid || order?.userId || "anonymous_user";
    const currentUserName = order?.userName || auth?.currentUser?.displayName || "Client";
    const currentUserPhoto = order?.userProfileImage || auth?.currentUser?.photoURL || "";

    const peer: CallPeer = {
        id: order?.expertId || (order as any)?.providerId || (order as any)?.acceptedBy || "",
        name: order?.expertName || (order as any)?.providerName || "Field Expert",
        phone: (order as any)?.expertPhone || (order as any)?.providerPhone || "",
        photo: (order as any)?.expertProfileImage || (order as any)?.providerProfileImage || "",
        role: "provider",
    };

    const callRoute = `/field-experts/consultation-call?orderId=${id}`;

    // Timeline tracker matching order-details.tsx
    const OrderTracker = () => {
        if (!order) return null;
        const steps = isPhysical ? ORDER_STEPS_PHYSICAL : ORDER_STEPS_ONLINE;
        let currentStepIndex = 0;
        if (isApproved || order.rating != null) {
            currentStepIndex = steps.length - 1;
        } else if (currentStatus === "completed") {
            currentStepIndex = steps.findIndex((s) => s.status === "completed");
        } else if (currentStatus === "service_started") {
            currentStepIndex = steps.findIndex((s) => s.status === "service_started");
        } else if (currentStatus === "provider_en_route") {
            currentStepIndex = steps.findIndex((s) => s.status === "provider_en_route");
        } else {
            currentStepIndex = 0;
        }

        return (
            <div className="flex flex-col space-y-4 px-4 text-start">
                {steps.map((step, index) => {
                    const isStepCompleted = index <= currentStepIndex;
                    const timestampForStep =
                        step.status === "approved"
                            ? order.statusHistory?.approved
                            : step.status === "confirmed"
                            ? order.statusHistory?.confirmed || order.createdAt
                            : order.statusHistory?.[step.status];

                    return (
                        <div key={step.status} className="flex items-start space-x-4">
                            <div className="flex flex-col items-center">
                                <div
                                    className={`w-8 h-8 rounded-full flex items-center justify-center border-2 transition-colors ${
                                        isStepCompleted
                                            ? "bg-emerald-500 border-emerald-500 text-white"
                                            : "bg-slate-100 border-slate-300 text-slate-400"
                                    }`}
                                >
                                    {isStepCompleted ? (
                                        <CheckCircle className="w-5 h-5 text-white" />
                                    ) : (
                                        <span className="text-xs font-bold">{index + 1}</span>
                                    )}
                                </div>
                                {index < steps.length - 1 && (
                                    <div
                                        className={`w-0.5 h-12 mt-2 ${
                                            isStepCompleted ? "bg-emerald-500" : "bg-slate-200"
                                        }`}
                                    />
                                )}
                            </div>

                            <div className="flex-1 pb-6">
                                <div className="flex flex-col space-y-0.5">
                                    <h4 className={`text-sm font-bold ${isStepCompleted ? "text-slate-900" : "text-slate-400"}`}>
                                        {step.title}
                                    </h4>
                                    <p className="text-xs text-slate-500">
                                        {timestampForStep
                                            ? formatTimestamp(timestampForStep)
                                            : isStepCompleted
                                            ? "Completed"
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
            <div className="flex flex-col items-center justify-center min-h-[50vh]">
                <BrandLoader size="md" message="Loading live consultation tracking..." />
            </div>
        );
    }

    if (!order) {
        return (
            <div className="max-w-md mx-auto py-16 px-4 text-center">
                <div className="w-14 h-14 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-3">
                    <ShieldAlert className="w-7 h-7" />
                </div>
                <h3 className="text-lg font-bold text-slate-900">Consultation not found</h3>
                <p className="text-xs text-slate-500 mt-1 mb-4">We couldn't find details for this booking.</p>
                <Button variant="outline" className="rounded-xl" onClick={() => navigate("/order")}>
                    Back to Bookings
                </Button>
            </div>
        );
    }

    return (
        <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pb-24 pt-2">
            {/* Top Action & Breadcrumb Navigation Bar */}
            <div className="flex items-center justify-between py-3 mb-4">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate("/order")}
                        aria-label="Go back"
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 transition-all shadow-2xs cursor-pointer group"
                        title="Back to bookings"
                    >
                        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    </button>
                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/order" className="text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-900">
                                    My Orders
                                </BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage className="text-xs sm:text-sm font-bold text-slate-900">
                                    Consultation #{order.bookingId || order.id.slice(-6).toUpperCase()}
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>

                <div className="flex items-center gap-2">
                    <Badge variant="outline" className={`text-xs font-bold px-2.5 py-1 ${STATUS_COLOR[currentStatus] || "bg-slate-100 text-slate-800"}`}>
                        {currentStatus === "provider_en_route" && (
                            <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping mr-1.5" />
                        )}
                        {STATUS_LABEL[currentStatus] || currentStatus}
                        {order.autoApproved && currentStatus === "approved" ? " (auto)" : ""}
                    </Badge>

                    {/* Full Timeline Drawer Trigger */}
                    <Sheet>
                        <SheetTrigger asChild>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs font-bold rounded-xl border-amber-300 text-amber-950 bg-amber-50 hover:bg-amber-100 cursor-pointer shadow-2xs"
                            >
                                Track Consultation
                            </Button>
                        </SheetTrigger>
                        <SheetContent className="overflow-scroll scrollbar-hide">
                            <SheetHeader className="mb-4 text-start">
                                <SheetTitle className="text-xl font-black">Live Consultation Tracking</SheetTitle>
                            </SheetHeader>
                            <div className="py-2">
                                <OrderTracker />
                            </div>
                            <SheetFooter className="mt-4">
                                <SheetClose asChild>
                                    <Button variant="outline" className="w-full rounded-xl">
                                        Close
                                    </Button>
                                </SheetClose>
                            </SheetFooter>
                        </SheetContent>
                    </Sheet>
                </div>
            </div>

            {/* Scheduled Lock Hint */}
            {(order.preferredDate || order.preferredTime) && ["upcoming", "confirmed"].includes(currentStatus) && (
                <div className="mb-6 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs sm:text-sm text-amber-900 shadow-2xs">
                    <Lock className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
                    <span>
                        Scheduled for <strong>{formatDate(order.preferredDate)}</strong>
                        {order.preferredTime ? ` at ${order.preferredTime}` : ""}. {isPhysical
                            ? "Your field expert will head to your meetup location at the scheduled time."
                            : "Your encrypted 1-on-1 video room is pre-configured and ready."}
                    </span>
                </div>
            )}

            {/* 25% Refund Received Banner for Late Provider */}
            {((order as any)?.subStatus === "provider_late_25_refund") && (
                <div className="mb-6 rounded-2xl border-2 border-emerald-300 bg-emerald-50/90 p-4 shadow-sm flex items-start gap-3">
                    <Wallet className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
                    <div>
                        <h4 className="font-bold text-emerald-950 text-sm">25% Refund Credited to Your Wallet</h4>
                        <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
                            Your specialist joined over 15 minutes late and the session concluded on schedule. An automatic 25% refund of ₦{Number((order as any)?.clientRefund || (order.totalAmount * 0.25)).toLocaleString("en-NG")} has been credited to your wallet balance.
                        </p>
                    </div>
                </div>
            )}

            {/* Physical Consultation Late Arrival Hybrid Decision Banner */}
            {isPhysical && order.providerArrivedLate && order.extensionChoicePending && (
                <div className="mb-6 rounded-3xl border-2 border-amber-400 bg-gradient-to-r from-amber-500/10 via-amber-50 to-amber-100/60 p-5 sm:p-6 shadow-md text-start">
                    <div className="flex items-start gap-3.5">
                        <div className="w-10 h-10 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                            <Clock className="w-5 h-5" />
                        </div>
                        <div className="space-y-2 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge className="bg-amber-500 text-slate-950 font-black text-xs">
                                    Specialist Arrived Late (+{order.lateMinutes || 15} mins)
                                </Badge>
                                <span className="text-xs font-semibold text-amber-900">
                                    Fair Booking Protection
                                </span>
                            </div>
                            <h3 className="text-base sm:text-lg font-black text-slate-950">
                                Your Specialist Arrived {order.lateMinutes || 15} Minutes Past Scheduled Time
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                                Because your specialist arrived 15+ minutes late, you have the option to extend the session to ensure you receive your full booked time, or keep your original scheduled end time and receive an automatic 25% refund (₦{formatNaira(Math.round(order.totalAmount * 0.25))}) credited to your wallet upon completion.
                            </p>
                            <div className="pt-2 flex flex-col sm:flex-row gap-3">
                                <Button
                                    onClick={() => handleRespondToLateExtension(true)}
                                    disabled={submittingExtensionChoice}
                                    className="h-11 px-5 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-xs sm:text-sm shadow-md cursor-pointer"
                                >
                                    {submittingExtensionChoice ? "Saving..." : `Accept Extension (+${order.lateMinutes || 15} min)`}
                                </Button>
                                <Button
                                    variant="outline"
                                    onClick={() => handleRespondToLateExtension(false)}
                                    disabled={submittingExtensionChoice}
                                    className="h-11 px-5 rounded-xl border-amber-400/80 bg-white hover:bg-amber-50 text-slate-900 font-bold text-xs sm:text-sm shadow-2xs cursor-pointer"
                                >
                                    Keep Scheduled End (25% Refund)
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Extension Accepted Banner */}
            {isPhysical && order.extensionAccepted === true && (
                <div className="mb-6 rounded-2xl border border-emerald-300 bg-emerald-50/90 p-4 shadow-2xs flex items-start gap-3 text-start">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
                    <div>
                        <h4 className="font-bold text-emerald-950 text-sm">Session Extension Active (+{order.lateMinutes || 15} min)</h4>
                        <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
                            You accepted a {order.lateMinutes || 15}-minute extension. Your specialist will stay extra time to ensure you receive your full consultation.
                        </p>
                    </div>
                </div>
            )}

            {/* Extension Declined / 25% Refund Pending Banner */}
            {isPhysical && order.extensionAccepted === false && !isCompleted && !isApproved && !isRefunded && (
                <div className="mb-6 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 shadow-2xs flex items-start gap-3 text-start">
                    <Wallet className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
                    <div>
                        <h4 className="font-bold text-amber-950 text-sm">25% Refund Pending Upon Session Completion</h4>
                        <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                            You elected to keep the scheduled session end time. An automatic 25% refund (₦{formatNaira(Math.round(order.totalAmount * 0.25))}) will be released to your wallet once the session completes.
                        </p>
                    </div>
                </div>
            )}

            {/* Cancel a paid booking before it starts (terms come from the server) */}
            {id && currentStatus === "confirmed" &&
                startInstant && Date.now() < startInstant.getTime() && (
                <div className="mb-6 flex justify-end">
                    <CancelConsultationButton orderId={id} totalAmount={Number(order.totalAmount) || 0} />
                </div>
            )}

            {/* Physical No-Show Claim Card (15+ min past scheduled start and not verified) */}
            {isPhysical && (currentStatus === "confirmed" || currentStatus === "provider_en_route") && !order.startOtpVerified && (
                physicalNoShowEligible ? (
                    <div className="mb-6 rounded-3xl border-2 border-rose-300 bg-rose-50/90 p-5 sm:p-6 shadow-md text-start">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2">
                                    <Badge className="bg-rose-500 text-white font-black text-xs">
                                        Specialist No-Show Eligible
                                    </Badge>
                                    <span className="text-xs font-semibold text-rose-800">
                                        15+ Mins Past Start Time
                                    </span>
                                </div>
                                <h3 className="text-base sm:text-lg font-black text-slate-950">
                                    Specialist Has Not Arrived
                                </h3>
                                <p className="text-xs sm:text-sm text-slate-700 max-w-xl leading-relaxed">
                                    The scheduled start was <strong>{order.preferredTime || "earlier"}</strong>. Because 15 minutes have elapsed without the specialist arriving and entering your verification code, you are entitled to cancel and receive a 100% refund of your escrow balance.
                                </p>
                            </div>
                            <Button
                                onClick={handleClaimNoShow}
                                disabled={claimingNoShow}
                                className="h-12 px-6 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs sm:text-sm shadow-md cursor-pointer shrink-0"
                            >
                                {claimingNoShow ? "Processing Refund..." : `Claim 100% Refund (${formatNaira(order.totalAmount)})`}
                            </Button>
                        </div>
                    </div>
                ) : (
                    startInstant && currentTime >= startInstant.getTime() && (
                        <div className="mb-6 rounded-2xl border border-amber-300 bg-amber-50/80 p-4 shadow-2xs flex items-start gap-3 text-start">
                            <Hourglass className="w-5 h-5 text-amber-700 mt-0.5 shrink-0 animate-spin" />
                            <div>
                                <h4 className="font-bold text-amber-950 text-sm">
                                    Waiting for Specialist Arrival ({Math.floor(physicalNoShowRemainingSec / 60)}m {physicalNoShowRemainingSec % 60}s remaining)
                                </h4>
                                <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                                    If your specialist does not arrive within 15 minutes of the scheduled start time, you can cancel for a guaranteed 100% refund to your wallet.
                                </p>
                            </div>
                        </div>
                    )
                )
            )}

            {/* Online No-Show Claim Card (10+ min past scheduled start and expert absent) */}
            {!isPhysical && (currentStatus === "confirmed" || currentStatus === "upcoming") && (
                onlineNoShowEligible ? (
                    <div className="mb-6 rounded-3xl border-2 border-rose-300 bg-rose-50/90 p-5 sm:p-6 shadow-md text-start">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2">
                                    <Badge className="bg-rose-500 text-white font-black text-xs">
                                        Specialist No-Show Eligible
                                    </Badge>
                                    <span className="text-xs font-semibold text-rose-800">
                                        10+ Mins Past Start Time
                                    </span>
                                </div>
                                <h3 className="text-base sm:text-lg font-black text-slate-950">
                                    Specialist Has Not Joined Session
                                </h3>
                                <p className="text-xs sm:text-sm text-slate-700 max-w-xl leading-relaxed">
                                    The scheduled start was <strong>{order.preferredTime || "earlier"}</strong>. Because 10 minutes have elapsed without the specialist attending, you are entitled to claim an immediate 100% refund of your consultation fee.
                                </p>
                            </div>
                            <Button
                                onClick={handleClaimNoShow}
                                disabled={claimingNoShow}
                                className="h-12 px-6 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs sm:text-sm shadow-md cursor-pointer shrink-0"
                            >
                                {claimingNoShow ? "Processing Refund..." : `Claim 100% Refund (${formatNaira(order.totalAmount)})`}
                            </Button>
                        </div>
                    </div>
                ) : (
                    startInstant && currentTime >= startInstant.getTime() && (
                        <div className="mb-6 rounded-2xl border border-amber-300 bg-amber-50/80 p-4 shadow-2xs flex items-start gap-3 text-start">
                            <Hourglass className="w-5 h-5 text-amber-700 mt-0.5 shrink-0 animate-spin" />
                            <div>
                                <h4 className="font-bold text-amber-950 text-sm">
                                    Waiting for Expert to Attend ({Math.floor(onlineNoShowRemainingSec / 60)}m {onlineNoShowRemainingSec % 60}s remaining)
                                </h4>
                                <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                                    If your expert does not join within 10 minutes of the scheduled start time, you can claim a guaranteed 100% refund directly to your wallet.
                                </p>
                            </div>
                        </div>
                    )
                )
            )}

            {/* Cancel En Route Dialog */}
            <Dialog open={showCancelEnRouteDialog} onOpenChange={setShowCancelEnRouteDialog}>
                <DialogContent className="max-w-md rounded-3xl p-6 text-start">
                    <DialogHeader>
                        <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-2">
                            <XCircle className="w-6 h-6" />
                        </div>
                        <DialogTitle className="text-center text-lg font-black text-slate-950">
                            Cancel While Specialist is En Route?
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-slate-500">
                            Your specialist has already departed and is traveling to your meetup location.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-3.5 my-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs">
                        <div className="flex justify-between text-slate-600">
                            <span>Total Booking Amount</span>
                            <span className="font-bold text-slate-900">{formatNaira(order.totalAmount)}</span>
                        </div>
                        <div className="flex justify-between text-amber-800 font-medium">
                            <span>Guaranteed Travel Allowance to Expert</span>
                            <span className="font-bold">- {formatNaira(order.pricing?.transportFee || order.pricing?.providerTransportEarnings || Math.min(2000, Math.round(order.totalAmount * 0.2)))}</span>
                        </div>
                        <Separator />
                        <div className="flex justify-between text-emerald-700 font-black text-sm">
                            <span>Refund Credited to Your Wallet</span>
                            <span>{formatNaira(Math.max(0, order.totalAmount - (order.pricing?.transportFee || order.pricing?.providerTransportEarnings || Math.min(2000, Math.round(order.totalAmount * 0.2)))))}</span>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                            Reason for cancellation (Optional)
                        </label>
                        <Textarea
                            placeholder="Please let us know why you need to cancel..."
                            value={cancelReason}
                            onChange={(e) => setCancelReason(e.target.value)}
                            rows={2}
                            className="rounded-xl text-xs"
                        />
                    </div>

                    <DialogFooter className="mt-4 flex flex-col sm:flex-row gap-2">
                        <Button
                            variant="outline"
                            onClick={() => setShowCancelEnRouteDialog(false)}
                            className="flex-1 rounded-xl text-xs font-bold"
                        >
                            Keep My Booking
                        </Button>
                        <Button
                            onClick={handleCancelEnRoute}
                            disabled={cancellingEnRoute}
                            className="flex-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md cursor-pointer"
                        >
                            {cancellingEnRoute ? "Cancelling..." : "Confirm & Cancel"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* ── HERO BANNER: REFUNDED CARD IF REFUNDED, MAP IF PHYSICAL, VIDEO HUB IF ONLINE ── */}
            {isRefunded ? (
                /* Refunded Consultation Resolution Card (Physical & Online) */
                <div className="mb-6 rounded-3xl overflow-hidden border border-rose-300 shadow-md bg-gradient-to-r from-slate-950 via-slate-900 to-rose-950 text-white p-6 sm:p-8">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-2 text-start">
                            <div className="flex items-center gap-2">
                                <Badge className="bg-rose-500 text-white font-black text-[11px] px-2.5 py-0.5">
                                    {(order as any)?.subStatus === "provider_no_show"
                                        ? "Expert No-Show"
                                        : (order as any)?.subStatus === "cancelled_en_route_transport_paid"
                                        ? "Cancelled En Route"
                                        : (order as any)?.subStatus === "mutual_abandonment"
                                        ? "Mutual Abandonment"
                                        : (order as any)?.subStatus === "unattended_mutual_no_show"
                                        ? "Unattended Booking"
                                        : "Consultation Refunded"}
                                </Badge>
                                <span className="text-xs text-rose-200/80 font-medium">
                                    Wallet Credit Released
                                </span>
                            </div>
                            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                                {(order as any)?.subStatus === "provider_no_show"
                                    ? "Full Refund Credited (Expert No-Show)"
                                    : (order as any)?.subStatus === "cancelled_en_route_transport_paid"
                                    ? "Refund Credited (Transport Allowance Deducted)"
                                    : (order as any)?.subStatus === "mutual_abandonment"
                                    ? "100% Refund Credited (Unattended Consultation)"
                                    : (order as any)?.subStatus === "unattended_mutual_no_show"
                                    ? "Full Refund Credited (Unattended)"
                                    : "Refund Credited to Wallet"}
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-300 max-w-xl leading-relaxed">
                                {(order as any)?.subStatus === "cancelled_en_route_transport_paid"
                                    ? `₦${Number((order as any)?.clientRefund || (order.totalAmount - (order.pricing?.transportFee || 1500))).toLocaleString("en-NG")} was refunded to your wallet (transport allowance paid to expert).`
                                    : `₦${Number((order as any)?.clientRefund || order.totalAmount || (order as any)?.refundAmount || 0).toLocaleString("en-NG")} was refunded to your wallet. You can book another specialist immediately or withdraw the funds.`}
                            </p>
                        </div>
                        <Button
                            onClick={() => navigate("/wallet")}
                            className="h-12 px-6 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white font-black text-sm shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0"
                        >
                            <span>View Wallet Balance</span>
                        </Button>
                    </div>
                </div>
            ) : isPhysical ? (
                /* Physical Hero Live Tracking Map (Identical to Services Tracking) */
                showLiveMap && (
                    <div className="mb-6 rounded-3xl overflow-hidden border border-slate-200/90 shadow-sm bg-white">
                        <div className="px-4 py-3 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                                <p className="text-xs sm:text-sm font-bold tracking-wide">
                                    {currentStatus === "provider_en_route"
                                        ? "Your expert is on the way — live location & route"
                                        : "Meetup destination & scheduled GPS route"}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                {currentStatus === "provider_en_route" && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setShowCancelEnRouteDialog(true)}
                                        className="h-7 px-2.5 text-[11px] font-bold border-rose-400/60 bg-rose-950/40 text-rose-300 hover:bg-rose-900/60 hover:text-white rounded-lg cursor-pointer"
                                    >
                                        Cancel Trip
                                    </Button>
                                )}
                                <Badge variant="outline" className="text-[10px] text-emerald-400 border-emerald-500/50 bg-emerald-950/40">
                                    {currentStatus === "provider_en_route" ? "GPS Live" : "Destination Pin"}
                                </Badge>
                            </div>
                        </div>

                        <div className="h-[340px] sm:h-[400px] w-full relative">
                            <LiveTrackingMap
                                orderId={order.id}
                                destination={destinationLatLng}
                                destinationAddress={order.address || order.location}
                                initialProvider={
                                    order.providerLocation
                                        ? { lat: order.providerLocation.latitude, lng: order.providerLocation.longitude }
                                        : null
                                }
                            />
                        </div>
                    </div>
                )
            ) : (
                /* Online Hero Video Call Room Hub (Luxurious edge-to-edge call entrance) */
                <div className={`mb-6 rounded-3xl overflow-hidden border shadow-md transition-all text-white ${
                    currentStatus === "service_started"
                        ? "border-emerald-400 ring-2 ring-emerald-400/40 bg-gradient-to-r from-emerald-950 via-slate-900 to-slate-950 shadow-emerald-500/10"
                        : "border-amber-300 bg-gradient-to-r from-slate-950 via-slate-900 to-amber-950"
                }`}>
                    <div className="p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
                        <div className="space-y-2 text-start">
                            <div className="flex items-center gap-2">
                                <span className={`w-2.5 h-2.5 rounded-full ${currentStatus === "service_started" ? "bg-emerald-400 animate-ping" : "bg-amber-400"}`} />
                                <Badge className={`font-black text-[11px] px-2.5 py-0.5 ${
                                    currentStatus === "service_started" ? "bg-emerald-500 text-slate-950" : "bg-amber-400 text-slate-950"
                                }`}>
                                    {currentStatus === "service_started" ? "Live Session In Progress" : "HD Video Room"}
                                </Badge>
                                <span className="text-xs text-amber-200/80 font-medium">
                                    Encrypted 1-on-1 Stream Call
                                </span>
                            </div>
                            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                                {order.consultationName || `${order.expertiseType} Advisory Session`}
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-300 max-w-xl leading-relaxed">
                                {currentStatus === "service_started"
                                    ? `Session is currently live with ${order.expertName}. Tap below to join or return to your call.`
                                    : `Connect live with ${order.expertName}. Audio, video, and screen sharing are ready for your session.`}
                            </p>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
                            <Button
                                onClick={() => navigate(`${callRoute}&mode=video`)}
                                className={`h-13 px-6 rounded-2xl font-black text-sm shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
                                    currentStatus === "service_started"
                                        ? "bg-emerald-400 hover:bg-emerald-500 text-slate-950 animate-pulse"
                                        : "bg-amber-400 hover:bg-amber-500 text-slate-950"
                                }`}
                            >
                                <Video className="w-5 h-5" />
                                <span>{currentStatus === "service_started" ? "Enter Live Call" : "Join Video Consultation"}</span>
                            </Button>

                            <Button
                                variant="outline"
                                onClick={() => navigate(`${callRoute}&mode=audio`)}
                                className="h-13 px-5 rounded-2xl border-white/20 bg-white/10 hover:bg-white/20 text-white font-bold text-sm backdrop-blur-md flex items-center justify-center gap-2 cursor-pointer"
                            >
                                <Volume2 className="w-5 h-5 text-amber-300" />
                                <span>Audio Only</span>
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Main 2-Column Responsive Content Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start text-start">
                {/* Left Column (col-span-2): Expert, Doorstep OTP, Settlement, Reviews, Consultation Offering */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Specialist Identity & Real-time Communication Card (Bolt/inDrive style) */}
                    <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-5 sm:p-6">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-center gap-4">
                                    <div className="relative shrink-0">
                                        {peer.photo ? (
                                            <img
                                                src={peer.photo}
                                                alt={peer.name}
                                                className="w-16 h-16 rounded-2xl object-cover ring-2 ring-amber-300 shadow-2xs"
                                            />
                                        ) : (
                                            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-black text-2xl flex items-center justify-center ring-2 ring-amber-300 shadow-2xs">
                                                {(peer.name || "E").charAt(0).toUpperCase()}
                                            </div>
                                        )}
                                        <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                                    </div>

                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <h3 className="font-black text-slate-950 text-base sm:text-lg leading-tight truncate">
                                                {order.expertName || "Assigned Specialist"}
                                            </h3>
                                            <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold gap-0.5 px-1.5 py-0 h-4">
                                                <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                                                Verified Specialist
                                            </Badge>
                                        </div>

                                        <p className="text-xs text-slate-500 mt-0.5">
                                            Accredited {order.expertiseType} Expert
                                        </p>

                                        <div className="flex items-center gap-3 mt-1.5 text-xs">
                                            <span className="inline-flex items-center gap-1 font-bold text-slate-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                                                {expertRating?.count ? expertRating.average.toFixed(1) : "New"}
                                            </span>
                                            {order.providerDistance && (
                                                <span className="text-slate-500">
                                                    · {order.providerDistance.toFixed(1)} km away
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Bolt/inDrive One-Touch Communication Dock */}
                                {isOrderLocked ? (
                                    <div className="flex items-center gap-2 sm:self-center pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 text-xs text-slate-400 font-medium">
                                        <Lock className="w-3.5 h-3.5" />
                                        <span>Consultation closed — communication ended</span>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2.5 sm:self-center pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                                        <Button
                                            onClick={() => {
                                                if (isPhysical) {
                                                    if (!peer.phone) {
                                                        toast.error("No phone number available for this contact.");
                                                        return;
                                                    }
                                                    window.location.href = `tel:${peer.phone}`;
                                                } else {
                                                    navigate(`${callRoute}&mode=video`);
                                                }
                                            }}
                                            className="flex-1 sm:flex-initial h-11 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white font-bold text-xs gap-2 shadow-xs cursor-pointer"
                                        >
                                            {isPhysical ? <Phone className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                                            <span>{isPhysical ? "Call" : "Join Call"}</span>
                                        </Button>

                                        <Button
                                            onClick={() => setChatDrawerOpen(true)}
                                            variant="outline"
                                            className="flex-1 sm:flex-initial h-11 px-4 rounded-xl border-amber-300 text-amber-950 bg-amber-50 hover:bg-amber-100 font-bold text-xs gap-2 shadow-2xs cursor-pointer"
                                        >
                                            <MessageSquare className="w-4 h-4 text-amber-700" />
                                            <span>Message</span>
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>

                    {/* Doorstep Verification Code (OTP) Card (Physical Sessions) */}
                    {isPhysical && ["upcoming", "confirmed", "provider_en_route"].includes(currentStatus) && effectiveOtp && (
                        <div className="rounded-3xl border-2 border-amber-400 bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-100/60 p-5 sm:p-6 shadow-sm">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-start gap-3.5">
                                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 flex items-center justify-center font-black text-xl shadow-xs shrink-0">
                                        🔐
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h4 className="text-base font-black text-slate-950">
                                                Doorstep Arrival Code
                                            </h4>
                                            <Badge className="bg-amber-200/80 text-amber-950 text-[10px] font-bold">
                                                Security Gate
                                            </Badge>
                                        </div>
                                        <p className="text-xs text-slate-600 mt-1 max-w-md leading-relaxed">
                                            Share this 4-digit code with <strong className="text-slate-900">{order.expertName || "your specialist"}</strong> only after they arrive at your location. They must enter this code in their app to start the consultation.
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center sm:flex-col items-end sm:items-center justify-between gap-2 bg-white border-2 border-amber-400 rounded-2xl p-3 shadow-xs shrink-0">
                                    <div>
                                        <span className="font-mono text-3xl sm:text-4xl font-black tracking-widest text-amber-950 block text-center">
                                            {effectiveOtp}
                                        </span>
                                        <p className="text-[10px] text-amber-700 font-bold uppercase tracking-wider text-center mt-0.5">
                                            Start Code
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => handleCopyOtp(effectiveOtp)}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 hover:text-amber-950 bg-amber-50 hover:bg-amber-100 py-1 px-2.5 rounded-lg transition-colors cursor-pointer"
                                    >
                                        {copiedOtp ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                        <span>{copiedOtp ? "Copied" : "Copy"}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Doorstep Verification Confirmed Banner */}
                    {order.startOtpVerified && (
                        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center gap-3 text-xs sm:text-sm font-semibold text-emerald-900 shadow-2xs">
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                            <span>Doorstep verification confirmed: consultation started securely with verified code.</span>
                        </div>
                    )}

                    {/* Settlement Actions: Did you get the consultation? (at completed status) */}
                    {isCompleted && (
                        <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-5 sm:p-6 shadow-sm">
                            <h3 className="font-black text-lg text-slate-950 mb-1">
                                Did you get the consultation?
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-600 mb-5">
                                <strong>{order.expertName || "The specialist"}</strong> marked this advisory session complete. Please approve if
                                you are satisfied, or report a problem to our support team.
                            </p>

                            {!showDispute ? (
                                <div className="flex flex-col sm:flex-row gap-3">
                                    <Button
                                        className="flex-1 h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-md cursor-pointer"
                                        onClick={handleApprove}
                                        disabled={approving || disputing}
                                    >
                                        {approving ? "Approving…" : "Approve Consultation"}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        className="flex-1 h-12 rounded-xl border-rose-300 text-rose-600 hover:bg-rose-50 font-bold text-sm cursor-pointer"
                                        onClick={() => setShowDispute(true)}
                                        disabled={approving || disputing}
                                    >
                                        <AlertTriangle className="w-4 h-4 mr-1.5" /> Report a problem
                                    </Button>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    <Textarea
                                        placeholder="Tell us what went wrong…"
                                        value={disputeReason}
                                        onChange={(e) => setDisputeReason(e.target.value)}
                                        rows={3}
                                        className="rounded-xl border-rose-300 bg-white text-xs sm:text-sm"
                                    />
                                    <div className="flex gap-3">
                                        <Button
                                            variant="outline"
                                            className="flex-1 rounded-xl"
                                            onClick={() => setShowDispute(false)}
                                            disabled={disputing}
                                        >
                                            Cancel
                                        </Button>
                                        <Button
                                            className="flex-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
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

                    {/* Disputed Status Notice */}
                    {isDisputed && (
                        <div className="flex items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs sm:text-sm text-rose-900 shadow-2xs">
                            <AlertTriangle className="w-5 h-5 text-rose-600 mt-0.5 shrink-0" />
                            <div>
                                <p className="font-bold text-rose-950">Problem Reported</p>
                                <p className="mt-0.5">
                                    You reported an issue with this consultation{order.disputeReason ? `: “${order.disputeReason}”` : ""}.
                                    Our arbitration team has been notified and escrow funds remain safely locked.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Refunded Status Notice */}
                    {currentStatus === "refunded" && (
                        <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs sm:text-sm text-slate-800 shadow-2xs">
                            <AlertTriangle className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
                            <div>
                                <p className="font-bold text-slate-900">Consultation Refunded</p>
                                <p className="mt-0.5">
                                    {order.disputeResolution?.adminNotes
                                        ? `Admin note: ${order.disputeResolution.adminNotes}`
                                        : "This consultation was refunded. The payment has been returned to your wallet / bank account."}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Review Form when Approved (Matching Services Review Section) */}
                    {canReview && (
                        <Card className="rounded-3xl border-2 border-amber-300/80 bg-gradient-to-b from-amber-50/60 via-amber-50/20 to-white shadow-md overflow-hidden transition-all">
                            <CardContent className="p-5 sm:p-7">
                                <div className="flex items-start justify-between gap-4 mb-5">
                                    <div>
                                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100/80 border border-amber-200 text-amber-900 text-xs font-bold mb-2 shadow-2xs">
                                            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                                            Verified Feedback
                                        </div>
                                        <h3 className="font-black text-xl text-slate-950 tracking-tight">
                                            Rate your consultation experience
                                        </h3>
                                        <p className="text-xs sm:text-sm text-slate-600 mt-1">
                                            Help the community and reward accredited specialist excellence by rating <strong>{order.expertName || "the expert"}</strong> and session quality.
                                        </p>
                                    </div>
                                    <div className="hidden sm:flex w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-bold items-center justify-center shadow-xs shrink-0">
                                        <Star className="w-6 h-6 fill-slate-950 text-slate-950" />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <StarInput
                                        value={expertStars}
                                        onChange={setExpertStars}
                                        label="Specialist"
                                        icon={UserCheck}
                                        hint={`Rate ${order.expertName || "the specialist"}'s professionalism, knowledge & attentiveness`}
                                    />
                                    <StarInput
                                        value={sessionStars}
                                        onChange={setSessionStars}
                                        label="Advisory Session"
                                        icon={Award}
                                        hint={`Rate the value, depth and clarity of the ${order.expertiseType || "consultation"} session`}
                                    />
                                </div>

                                {/* Quick Highlights / Praise Chips */}
                                <div className="mt-5">
                                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-2">
                                        Quick Highlights (Tap to include)
                                    </label>
                                    <div className="flex flex-wrap gap-2">
                                        {REVIEW_TAGS.map((tag) => {
                                            const isSelected = comment.includes(tag);
                                            return (
                                                <button
                                                    key={tag}
                                                    type="button"
                                                    onClick={() => handleToggleTag(tag)}
                                                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                                                        isSelected
                                                            ? "bg-amber-400 text-slate-950 border-amber-400 shadow-xs scale-102"
                                                            : "bg-white text-slate-700 border-slate-200 hover:border-amber-300 hover:bg-amber-50/50"
                                                    }`}
                                                >
                                                    {tag}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="mt-4">
                                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1.5">
                                        Your Written Review
                                    </label>
                                    <Textarea
                                        className="rounded-2xl border-slate-200 focus-visible:ring-amber-400 bg-white p-3.5 text-sm placeholder:text-slate-400 transition-all shadow-2xs"
                                        placeholder="Add a comment (optional) — share key insights or highlights of your advisory session…"
                                        value={comment}
                                        onChange={(e) => setComment(e.target.value)}
                                        rows={3}
                                    />
                                </div>

                                <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100">
                                    <p className="text-[11px] text-slate-400">
                                        Both star ratings are required to publish. Your review will be publicly visible.
                                    </p>
                                    <Button
                                        className="w-full sm:w-auto h-11 px-8 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-black text-sm shadow-md hover:shadow-lg cursor-pointer transition-all disabled:opacity-50"
                                        onClick={handleSubmitReview}
                                        disabled={submittingReview}
                                    >
                                        {submittingReview ? (
                                            "Submitting…"
                                        ) : (
                                            <>
                                                <Sparkles className="w-4 h-4 mr-2" />
                                                Submit review
                                            </>
                                        )}
                                    </Button>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {/* Verified Review Display Card (when already rated) */}
                    {isApproved && order.rating != null && (
                        <Card className="rounded-3xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/80 via-white to-amber-50/30 p-5 sm:p-6 shadow-xs overflow-hidden">
                            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                                <div className="flex items-start sm:items-center gap-3.5">
                                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                                        <CheckCircle2 className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-100/90 px-2.5 py-0.5 rounded-full">
                                                Verified Review
                                            </span>
                                            <div className="flex items-center gap-1 text-amber-500 font-black text-xs sm:text-sm">
                                                <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                                                <span>{order.rating}.0 / 5.0</span>
                                            </div>
                                        </div>
                                        <p className="font-extrabold text-slate-900 text-sm sm:text-base mt-1">
                                            You rated this consultation {order.rating}/5. Thanks for your feedback!
                                        </p>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            Your rating helps {order.expertName || "the expert"} build verified reputation across EazyBuka.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </Card>
                    )}

                    {/* Booked Consultation Offering Card (Matching Booked Services List) */}
                    <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-5 sm:p-6">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                                <h3 className="font-extrabold text-base text-slate-900">
                                    Booked Offering
                                </h3>
                                <Badge variant="secondary" className="bg-amber-100 text-amber-900 font-bold text-xs capitalize">
                                    {order.sessionType || order.mode || "Advisory"} Session
                                </Badge>
                            </div>

                            <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                                <div>
                                    <h4 className="font-black text-slate-950 text-base">
                                        {order.consultationName || `${order.expertiseType} Advisory`}
                                    </h4>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {order.expertiseType} Specialist · {order.hours} {order.hours === 1 ? "hour" : "hours"} session ({formatNaira(order.ratePerHour)}/hr)
                                    </p>
                                </div>
                                <div className="text-right">
                                    <span className="font-black text-lg text-slate-950 block">
                                        {formatNaira(order.subtotal || (order.ratePerHour * order.hours))}
                                    </span>
                                    <span className="text-[11px] text-slate-400">Exclusive of VAT</span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Right Column: Sticky Booking Logistics & Financial Summary */}
                <div className="lg:col-span-1 space-y-6">
                    {/* Booking Logistics Card */}
                    <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-5 sm:p-6 space-y-4">
                            <h3 className="font-extrabold text-base text-slate-900 pb-3 border-b border-slate-100">
                                Session Logistics
                            </h3>

                            <div className="space-y-3 text-xs sm:text-sm">
                                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                        <Calendar className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Scheduled Date</p>
                                        <p className="font-bold text-slate-900">{formatDate(order.preferredDate)}</p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                        <Clock className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Time & Duration</p>
                                        <p className="font-bold text-slate-900">
                                            {order.preferredTime || "Flexible"} · {order.hours} {order.hours === 1 ? "hour" : "hours"}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                                        {isPhysical ? <MapPin className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[10px] uppercase font-bold text-slate-400">
                                            {isPhysical ? "Meetup Address" : "Session Format"}
                                        </p>
                                        <p className="font-bold text-slate-900 leading-snug">
                                            {isPhysical
                                                ? (order.address || order.location || "Client address provided")
                                                : "Online 1-on-1 HD Video Consultation"}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Financial Summary & Escrow Protection */}
                    <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-5 sm:p-6">
                            <h3 className="font-extrabold text-base text-slate-900 pb-3 border-b border-slate-100 mb-4">
                                Payment Summary
                            </h3>

                            <div className="space-y-2.5 text-xs sm:text-sm">
                                <div className="flex justify-between text-slate-600">
                                    <span>Consultation Rate ({order.hours} hr × ₦{(order.ratePerHour || 0).toLocaleString("en-NG")}/hr)</span>
                                    <span className="font-bold text-slate-900">{formatNaira(order.subtotal || (order.ratePerHour * order.hours))}</span>
                                </div>
                                <div className="flex justify-between text-slate-600">
                                    <span>VAT (7.5%)</span>
                                    <span className="font-bold text-slate-900">{formatNaira(order.vat)}</span>
                                </div>

                                <div className="flex justify-between text-slate-600">
                                    <div>
                                        <span>Service Fee (2.5%)</span>
                                        <span className="block text-[10px] text-slate-400 mt-0.5">Company maintenance</span>
                                    </div>
                                    <span className="font-bold text-slate-900">
                                        {formatNaira(Math.round((order.subtotal || (order.ratePerHour * order.hours)) * 0.025))}
                                    </span>
                                </div>

                                {(order.sessionType === "physical" || order.mode === "physical") && (
                                    <div className="flex justify-between text-slate-600">
                                        <div>
                                            <span>Transportation Fee</span>
                                            <span className="block text-[10px] text-slate-400 mt-0.5">Physical consultation</span>
                                        </div>
                                        <span className="font-bold text-slate-900">
                                            {formatNaira(order.pricing?.transportFee || 5000)}
                                        </span>
                                    </div>
                                )}

                                {(order.sessionType === "online" || order.mode === "online") && (
                                    <div className="flex justify-between items-center text-emerald-600 bg-emerald-50 p-2 rounded-lg">
                                        <span className="text-xs font-semibold">✓ No transport fee (online session)</span>
                                    </div>
                                )}

                                <Separator className="my-2.5" />

                                <div className="flex justify-between items-center pt-0.5">
                                    <span className="font-black text-sm text-slate-900">Total Paid</span>
                                    <span className="font-black text-xl text-emerald-600">
                                        {formatNaira(order.totalAmount)}
                                    </span>
                                </div>
                            </div>

                            {/* Escrow Guarantee Badge */}
                            <div className="mt-5 rounded-2xl bg-emerald-50/80 border border-emerald-200 p-3 flex items-center gap-2.5 text-xs text-emerald-900">
                                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                                <div>
                                    <p className="font-bold">Funds In Escrow</p>
                                    <p className="text-[11px] text-emerald-700">Released to specialist upon your approval.</p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Need Assistance Card */}
                    <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-5 text-xs text-slate-600 space-y-2">
                            <h4 className="font-bold text-slate-900">Need Assistance?</h4>
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                                Our support team is available 24/7 to resolve any scheduling, call quality, or expert arrival concerns.
                            </p>
                            <Button
                                variant="outline"
                                className="w-full h-9 rounded-xl border-slate-200 text-xs font-bold mt-2"
                                onClick={() => navigate("/settings?tab=support")}
                            >
                                Contact Support
                            </Button>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* In-App Chat Drawer (Bolt/inDrive style) */}
            <OrderChatDrawer
                open={chatDrawerOpen && !isOrderLocked}
                onOpenChange={setChatDrawerOpen}
                orderId={order.requestId || order.id}
                locked={isOrderLocked}
                currentUser={{
                    uid: currentUserId,
                    displayName: currentUserName,
                    photoURL: currentUserPhoto,
                }}
                peer={peer}
                onStartCall={() => {
                    setChatDrawerOpen(false);
                    if (isPhysical) {
                        if (!peer.phone) {
                            toast.error("No phone number available for this contact.");
                            return;
                        }
                        window.location.href = `tel:${peer.phone}`;
                    } else {
                        navigate(`${callRoute}&mode=video`);
                    }
                }}
            />
        </div>
    );
}
