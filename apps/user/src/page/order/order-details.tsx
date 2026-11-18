import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { doc, getDoc, onSnapshot, Timestamp } from "firebase/firestore";
import { db, functions, auth } from "@/config/firebase";
import { httpsCallable } from "@/lib/callable";
import { LiveTrackingMap } from "@/components/map/live-tracking-map.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { PhotoCaptureModal, type CapturedPhoto } from "@/components/modals/photo-capture-modal";
import { uploadPhotosToStorage, type PhotoWithUrl } from "@/services/storage-service";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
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
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
    CheckCircle,
    Star,
    AlertTriangle,
    Lock,
    Phone,
    MessageSquare,
    Copy,
    ArrowLeft,
    Calendar,
    Clock,
    MapPin,
    ShieldCheck,
    CheckCircle2,
    Check,
    Sparkles,
    UserCheck,
    Award,
} from "lucide-react";
import { toast } from "sonner";
import { freeText } from "@/lib/validation";

const disputeReasonSchema = freeText(15, 2000, "Please tell us what went wrong (at least 15 characters).");
const reviewCommentSchema = freeText(0, 1000, "");
import type { Order } from "@/page/order/order.tsx";
import { type CallPeer } from "@/components/call/service-call-screen";
import { OrderChatDrawer } from "@/components/order/order-chat-drawer.tsx";
import { isServiceResolved, getResolutionMessage } from "@/lib/messaging-utils";
import { SERVICES_ENABLED } from "@/lib/features";

const ORDER_STEPS: { status: Order["orderStatus"]; title: string }[] = [
    { status: "confirmed", title: "Order Confirmed" },
    { status: "provider_en_route", title: "Provider En Route" },
    { status: "provider_arrived", title: "Provider Arrived" },
    { status: "service_started", title: "Service Started" },
    { status: "completed", title: "Service Completed" },
    { status: "approved", title: "Order Approved" },
];

const STATUS_COLOR: Record<Order["orderStatus"], string> = {
    confirmed: "bg-amber-100 text-amber-900 border-amber-300",
    provider_en_route: "bg-blue-100 text-blue-900 border-blue-300",
    provider_arrived: "bg-indigo-100 text-indigo-900 border-indigo-300",
    service_started: "bg-purple-100 text-purple-900 border-purple-300",
    completed: "bg-emerald-100 text-emerald-900 border-emerald-300",
    approved: "bg-emerald-100 text-emerald-900 border-emerald-300",
    disputed: "bg-rose-100 text-rose-900 border-rose-300",
    refunded: "bg-slate-100 text-slate-900 border-slate-300",
    cancelled_client_no_show: "bg-orange-100 text-orange-900 border-orange-300",
    cancelled_provider_no_show: "bg-rose-100 text-rose-900 border-rose-300",
    cancelled_by_client: "bg-slate-100 text-slate-800 border-slate-300",
    cancelled: "bg-slate-100 text-slate-800 border-slate-300",
};

const STATUS_LABEL: Record<Order["orderStatus"], string> = {
    confirmed: "Confirmed",
    provider_en_route: "En Route",
    provider_arrived: "Provider Arrived",
    service_started: "In Progress",
    completed: "Completed",
    approved: "Approved",
    disputed: "Disputed",
    refunded: "Refunded",
    cancelled_client_no_show: "Cancelled (Client No-Show)",
    cancelled_provider_no_show: "Cancelled (Provider No-Show)",
    cancelled_by_client: "Cancelled by Client",
    cancelled: "Cancelled",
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

const RATING_DESCRIPTIONS = ["", "Disappointing", "Needs Improvement", "Good Experience", "Very Good", "Exceptional! 🌟"];

const REVIEW_TAGS = [
    "⚡ On Time & Punctual",
    "✨ Neat & Professional",
    "💬 Great Communication",
    "🔧 Top-Quality Work",
    "🤝 Friendly & Courteous",
    "💯 Highly Recommended",
];

// A polished, interactive 1–5 star input with hover animations and feedback.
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
        <div className="flex-1 rounded-2xl bg-white/95 p-4 sm:p-5 border border-slate-200/90 shadow-2xs hover:border-amber-300 transition-all duration-200">
            <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                    {Icon && (
                        <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-700 flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4" />
                        </div>
                    )}
                    <span className="text-sm font-bold text-slate-900">{label}</span>
                </div>
                {active > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200 animate-in fade-in">
                        {RATING_DESCRIPTIONS[active]}
                    </span>
                )}
            </div>
            {hint && <p className="text-xs text-slate-500 mb-3">{hint}</p>}

            <div
                className="flex items-center gap-1.5 pt-1"
                onMouseLeave={() => setHovered(null)}
            >
                {[1, 2, 3, 4, 5].map((s) => {
                    const isFilled = s <= active;
                    return (
                        <button
                            key={s}
                            type="button"
                            onClick={() => onChange(s)}
                            onMouseEnter={() => setHovered(s)}
                            aria-label={`${label}: ${s} star${s > 1 ? "s" : ""}`}
                            className={`p-1.5 rounded-xl transition-all duration-150 cursor-pointer ${
                                isFilled
                                    ? "scale-105 text-amber-400 drop-shadow-[0_2px_8px_rgba(251,191,36,0.35)]"
                                    : "text-slate-200 hover:text-amber-300 hover:scale-110"
                            }`}
                        >
                            <Star
                                className={`w-7 h-7 sm:w-8 sm:h-8 transition-colors ${
                                    isFilled
                                        ? "fill-amber-400 text-amber-400"
                                        : "fill-transparent text-slate-200"
                                }`}
                            />
                        </button>
                    );
                })}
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
    const [showPhotoModal, setShowPhotoModal] = useState(false);
    const [photoMode, setPhotoMode] = useState<"approve" | "dispute">("approve");

    // Review prompt.
    const [providerStars, setProviderStars] = useState(0);
    const [serviceStars, setServiceStars] = useState(0);
    const [comment, setComment] = useState("");
    const [submittingReview, setSubmittingReview] = useState(false);

    // Calling & Messaging state
    const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
    const [copiedOtp, setCopiedOtp] = useState(false);
    const [startOtp, setStartOtp] = useState<string | null>(null);

    // Listen to order doc
    useEffect(() => {
        if (!id) return;

        const unsub = onSnapshot(doc(db, "orders", id), (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                if (data.orderType === "consultation") {
                    if (typeof window !== "undefined") {
                        window.location.replace(`/order/consultation/${snap.id}`);
                    }
                    return;
                }
                setOrder({ id: snap.id, ...data } as any);
            }
            setLoading(false);
        });

        return () => unsub();
    }, [id]);

    // The provider's overall rating (running totals kept by submitReview).
    const providerId = order?.providerId;
    const [providerRating, setProviderRating] = useState<{ average: number; count: number } | null>(null);
    useEffect(() => {
        if (!providerId) return;
        let cancelled = false;
        getDoc(doc(db, "users", providerId))
            .then((snap) => {
                const data = snap.data() || {};
                const count = Number(data.ratingCount) || 0;
                const average = count ? (Number(data.ratingSum) || 0) / count : 0;
                if (!cancelled) setProviderRating({ average, count });
            })
            .catch((err) => console.error("Error loading provider rating:", err));
        return () => {
            cancelled = true;
        };
    }, [providerId]);

    // The doorstep start code lives in its own collection (orderSecrets), not
    // on the order doc, so the assigned provider — who can also read the
    // order doc — can't read the code meant to gate their own on-site claim.
    // Only the customer (this listener) and admin can read it.
    useEffect(() => {
        if (!id) return;

        const unsub = onSnapshot(doc(db, "orderSecrets", id), (snap) => {
            setStartOtp(snap.exists() ? (snap.data().startOtp as string) : null);
        });

        return () => unsub();
    }, [id]);

    const handleApprove = async () => {
        if (!id) return;
        setShowPhotoModal(true);
    };

    const handlePhotosCapture = async (photos: CapturedPhoto[]) => {
        if (!id || !auth.currentUser) return;

        try {
            if (photoMode === "approve") {
                setApproving(true);
            } else {
                setDisputing(true);
            }

            // Upload photos to Firebase Storage
            const uploadedPhotos: PhotoWithUrl[] = await uploadPhotosToStorage(
                id,
                auth.currentUser.uid,
                false, // isProvider = false (user is approving/disputing, not provider completing)
                photos,
            );

            // Call Cloud Function to update order status with photo URLs
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");

            if (photoMode === "approve") {
                await updateOrderStatus({
                    orderId: id,
                    newStatus: "approved",
                    userApprovalPhotos: uploadedPhotos.map((photo) => ({
                        url: photo.url,
                        timestamp: photo.timestamp,
                        deviceSource: photo.deviceSource,
                        location: photo.location,
                        sequenceNumber: photo.sequenceNumber,
                    })),
                });
                toast.success("Service approved. Thank you!");
            } else {
                await updateOrderStatus({
                    orderId: id,
                    newStatus: "disputed",
                    disputeReason: disputeReason.trim(),
                    disputePhotos: uploadedPhotos.map((photo) => ({
                        url: photo.url,
                        timestamp: photo.timestamp,
                        deviceSource: photo.deviceSource,
                        location: photo.location,
                        sequenceNumber: photo.sequenceNumber,
                    })),
                });
                toast.success("Problem reported. Our team will look into it.");
                setShowDispute(false);
            }
            setShowPhotoModal(false);
        } catch (err: any) {
            console.error("Failed to process photos:", err);
            toast.error(err?.message || "Could not process your request. Please try again.");
        } finally {
            setApproving(false);
            setDisputing(false);
        }
    };

    const handleDispute = async () => {
        if (!id) return;
        const parsedReason = disputeReasonSchema.safeParse(disputeReason);
        if (!parsedReason.success) {
            toast.error(parsedReason.error.issues[0].message);
            return;
        }
        setPhotoMode("dispute");
        setShowPhotoModal(true);
    };

    const handleSubmitReview = async () => {
        if (!id) return;
        if (providerStars < 1 || serviceStars < 1) {
            toast.error("Please rate both the provider and the service.");
            return;
        }
        const parsedComment = reviewCommentSchema.safeParse(comment);
        if (!parsedComment.success) {
            toast.error(parsedComment.error.issues[0].message);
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

    const handleToggleTag = (tag: string) => {
        if (comment.includes(tag)) {
            const next = comment.replace(tag, "").replace(/\s*,\s*,/g, ",").replace(/^\s*,\s*|\s*,\s*$/g, "").trim();
            setComment(next);
        } else {
            setComment((prev) => (prev.trim() ? `${prev.trim()}, ${tag}` : tag));
        }
    };

    const [cancellingProviderNoShow, setCancellingProviderNoShow] = useState(false);
    const handleCancelProviderNoShow = async () => {
        if (!id) return;
        if (!confirm("Are you sure you want to cancel this order? The provider has failed to arrive within 30 minutes of scheduled start time. You will receive an immediate 100% full refund.")) {
            return;
        }
        try {
            setCancellingProviderNoShow(true);
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({ orderId: id, newStatus: "cancelled_provider_no_show" });
            toast.success("Order cancelled. 100% full refund has been returned to your wallet.");
        } catch (err: any) {
            toast.error(err?.message || "Failed to cancel order.");
        } finally {
            setCancellingProviderNoShow(false);
        }
    };

    // Client waiting timer & provider lateness checks
    const [nowMs, setNowMs] = useState(Date.now());
    useEffect(() => {
        const interval = setInterval(() => setNowMs(Date.now()), 5000);
        return () => clearInterval(interval);
    }, []);

    const arrivalMs = order?.providerArrivedAt?.toDate?.()?.getTime();
    const clientWaitSeconds = arrivalMs ? Math.max(0, Math.floor((nowMs - arrivalMs) / 1000)) : 0;
    const clientWaitMinutes = Math.floor(clientWaitSeconds / 60);
    const clientInGracePeriod = clientWaitMinutes < 5;
    const clientBillableMinutes = Math.min(20, Math.max(0, clientWaitMinutes - 5));
    const accruedClientLateFee = clientBillableMinutes * 100;

    const resolvedDueMs = order?.dueDate?.toDate?.()?.getTime() || (order?.preferredDate ? new Date(order.preferredDate).getTime() : null);
    const providerIsOver30MinLate = typeof resolvedDueMs === "number" && !arrivalMs && ["confirmed", "provider_en_route"].includes(order?.orderStatus || "") && (nowMs > resolvedDueMs + 30 * 60 * 1000);

    const handleCopyOtp = () => {
        if (!startOtp) return;
        navigator.clipboard.writeText(startOtp);
        setCopiedOtp(true);
        toast.success("Doorstep code copied to clipboard!");
        setTimeout(() => setCopiedOtp(false), 2500);
    };

    const OrderTracker = () => {
        const currentStepIndex = ORDER_STEPS.findIndex((s) => s.status === order?.orderStatus);

        return (
            <div className="flex flex-col space-y-4 px-4">
                {ORDER_STEPS.map((step, index) => {
                    const isStepCompleted = index <= currentStepIndex;
                    const timestampForStep = order?.statusHistory?.[step.status];

                    return (
                        <div key={step.status} className="flex items-start space-x-4">
                            <div className="flex flex-col items-center">
                                <div
                                    className={`w-8 h-8 rounded-full flex items-center justify-center border-2 ${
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
                                {index < ORDER_STEPS.length - 1 && (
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
                <BrandLoader size="md" message="Loading live order tracking..." />
            </div>
        );
    }

    if (!order) {
        return (
            <div className="max-w-md mx-auto py-16 px-4 text-center">
                <div className="w-14 h-14 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-3">
                    <AlertTriangle className="w-7 h-7" />
                </div>
                <h3 className="text-lg font-bold text-slate-900">Order not found</h3>
                <p className="text-xs text-slate-500 mt-1 mb-4">We couldn't find details for this booking.</p>
                <a href="/order">
                    <Button variant="outline" className="rounded-xl">
                        Back to Bookings
                    </Button>
                </a>
            </div>
        );
    }

    // Services are paused for launch (Phase 7): an old link to a service booking explains that
    // instead of showing the booking and its actions.
    if (!SERVICES_ENABLED) {
        return (
            <div className="max-w-md mx-auto py-16 px-4 text-center">
                <div className="w-14 h-14 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-3">
                    <AlertTriangle className="w-7 h-7" />
                </div>
                <h3 className="text-lg font-bold text-slate-900">Service bookings are paused</h3>
                <p className="text-xs text-slate-500 mt-1 mb-4">On-demand services aren't available right now. Your marketplace orders, tickets and consultations are in My Orders.</p>
                <a href="/order">
                    <Button variant="outline" className="rounded-xl">
                        Go to My Orders
                    </Button>
                </a>
            </div>
        );
    }

    const showLiveMap = order.orderStatus === "provider_en_route" && !!order.userLocation;
    const isCompleted = order.orderStatus === "completed";
    const isApproved = order.orderStatus === "approved";
    const isDisputed = order.orderStatus === "disputed";
    const canReview = isApproved && (order.rating == null);
    // Once the order is settled (approved & paid out, or refunded) there's no more
    // business between customer and provider, so calling/messaging is locked.
    // Firestore rules enforce this server-side too — see isOrderClosed() in firestore.rules.
    const isOrderLocked = order.orderStatus === "approved" || (order.orderStatus as string) === "refunded";

    // Show the scheduled time and a locked hint before the job is due
    const dueMs = order.dueDate?.toDate ? order.dueDate.toDate().getTime() : null;
    const beforeDue = dueMs != null && Date.now() < dueMs;
    const showScheduleHint =
        (order.orderStatus === "confirmed" || order.orderStatus === "provider_en_route") && beforeDue;

    const authUid = auth?.currentUser?.uid;
    const isCurrentUserProvider = Boolean(authUid && authUid === order.providerId);

    const currentUserId = authUid || order.userId || "anonymous_user";
    const currentUserName = isCurrentUserProvider
        ? (order.providerName || auth?.currentUser?.displayName || "Provider")
        : (order.userName || auth?.currentUser?.displayName || "Customer");
    const currentUserPhoto = auth?.currentUser?.photoURL || "";

    const peer: CallPeer = isCurrentUserProvider
        ? {
            id: order.userId || "customer",
            name: order.userName || "Customer",
            phone: order.userPhone || "",
            photo: order.userProfileImage || "",
            role: "customer",
        }
        : {
            id: order.providerId || "unknown_provider",
            name: order.providerName || "Service Specialist",
            phone: order.providerPhone || "",
            photo: order.providerProfileImage || "",
            role: "provider",
        };

    return (
        <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pb-24 pt-2">
            {/* Top Action & Breadcrumb Navigation Bar */}
            <div className="flex items-center justify-between py-3 mb-4">
                <div className="flex items-center gap-3">
                    <a
                        href="/order"
                        aria-label="Go back"
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 transition-all shadow-2xs cursor-pointer group"
                        title="Back to bookings"
                    >
                        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    </a>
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
                                    Order #{order.bookingId || order.id.slice(-6).toUpperCase()}
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>

                <div className="flex items-center gap-2">
                    <Badge variant="outline" className={`text-xs font-bold px-2.5 py-1 ${STATUS_COLOR[order.orderStatus]}`}>
                        {order.orderStatus === "provider_en_route" && (
                            <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping mr-1.5" />
                        )}
                        {STATUS_LABEL[order.orderStatus]}
                        {order.autoApproved && order.orderStatus === "approved" ? " (auto)" : ""}
                    </Badge>

                    {/* Full Timeline Drawer Trigger */}
                    <Sheet>
                        <SheetTrigger asChild>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs font-bold rounded-xl border-amber-300 text-amber-950 bg-amber-50 hover:bg-amber-100 cursor-pointer shadow-2xs"
                            >
                                Track Order
                            </Button>
                        </SheetTrigger>
                        <SheetContent className="overflow-scroll scrollbar-hide">
                            <SheetHeader className="mb-4">
                                <SheetTitle className="text-xl font-black">Live Order Tracking</SheetTitle>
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
            {showScheduleHint && (
                <div className="mb-6 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs sm:text-sm text-amber-900 shadow-2xs">
                    <Lock className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
                    <span>
                        Scheduled for <strong>{formatDate(order.dueDate, order.preferredDate)}</strong>
                        {order.preferredTime ? ` at ${order.preferredTime}` : ""}. The provider can only
                        start the service at its scheduled time.
                    </span>
                </div>
            )}

            {/* Hero Live Tracking Map (when provider is en route) */}
            {showLiveMap && (
                <div className="mb-6 rounded-3xl overflow-hidden border border-slate-200/90 shadow-sm bg-white">
                    <div className="px-4 py-3 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                            <p className="text-xs sm:text-sm font-bold tracking-wide">
                                Your provider is on the way — live location
                            </p>
                        </div>
                        <Badge variant="outline" className="text-[10px] text-emerald-400 border-emerald-500/50 bg-emerald-950/40">
                            GPS Live
                        </Badge>
                    </div>

                    <div className="h-[340px] sm:h-[400px] w-full relative">
                        <LiveTrackingMap
                            orderId={order.id}
                            destination={{
                                lat: order.userLocation!.latitude,
                                lng: order.userLocation!.longitude,
                            }}
                            destinationAddress={order.location}
                            initialProvider={
                                order.providerLocation
                                    ? { lat: order.providerLocation.latitude, lng: order.providerLocation.longitude }
                                    : null
                            }
                        />
                    </div>
                </div>
            )}

            {/* Main 2-Column Responsive Content Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                {/* Left Column (col-span-2): Provider, Doorstep OTP, Settlement, Reviews */}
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
                                                {(peer.name || "P").charAt(0).toUpperCase()}
                                            </div>
                                        )}
                                        <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                                    </div>

                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <h3 className="font-black text-slate-950 text-base sm:text-lg leading-tight truncate">
                                                {order.providerName || "Assigned Specialist"}
                                            </h3>
                                            <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold gap-0.5 px-1.5 py-0 h-4">
                                                <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                                                Verified
                                            </Badge>
                                        </div>

                                        <p className="text-xs text-slate-500 mt-0.5">
                                            {order.service?.serviceName || "Certified Home Specialist"}
                                        </p>

                                        <div className="flex items-center gap-3 mt-1.5 text-xs">
                                            <span className="inline-flex items-center gap-1 font-bold text-slate-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                                                {providerRating?.count ? providerRating.average.toFixed(1) : "New"}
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
                                        <span>Order closed — calling & messaging disabled</span>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2.5 sm:self-center pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                                        <Button
                                            onClick={() => {
                                                if (!peer.phone) {
                                                    toast.error("No phone number available for this contact.");
                                                    return;
                                                }
                                                window.location.href = `tel:${peer.phone}`;
                                            }}
                                            className="flex-1 sm:flex-initial h-11 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white font-bold text-xs gap-2 shadow-xs cursor-pointer"
                                        >
                                            <Phone className="w-4 h-4" />
                                            <span>Call</span>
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

                    {/* Security Notice for Verification Code */}
                    {(order.orderStatus === "confirmed" || order.orderStatus === "provider_en_route" || order.orderStatus === "provider_arrived") && startOtp && (
                        <div className="rounded-3xl border-2 border-orange-300 bg-orange-50 p-5 sm:p-6 shadow-sm mb-4">
                            <div className="flex items-start gap-3.5">
                                <div className="w-10 h-10 rounded-2xl bg-orange-600 text-white flex items-center justify-center font-black text-lg shrink-0">
                                    ⚠️
                                </div>
                                <div>
                                    <h4 className="text-base font-black text-orange-950">
                                        Keep Your Verification Code Private
                                    </h4>
                                    <p className="text-sm text-orange-900 mt-1.5 leading-relaxed">
                                        <strong>Important Security Notice:</strong> Do not share this verification code with the service provider until you have <strong>physically met them in person at your location</strong>. This code proves you are receiving the service and prevents unauthorized access to your account.
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Doorstep Verification Code (OTP) Card (when en route or arrived) */}
                    {(order.orderStatus === "confirmed" || order.orderStatus === "provider_en_route" || order.orderStatus === "provider_arrived") && startOtp && (
                        <div className={`rounded-3xl border-2 p-5 sm:p-6 shadow-sm ${order.orderStatus === "provider_arrived" ? "border-indigo-400 bg-gradient-to-br from-indigo-50 via-slate-50 to-purple-50" : "border-amber-400 bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-100/60"}`}>
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-start gap-3.5">
                                    <div className={`w-12 h-12 rounded-2xl text-slate-950 flex items-center justify-center font-black text-xl shadow-xs shrink-0 ${order.orderStatus === "provider_arrived" ? "bg-indigo-600 text-white" : "bg-gradient-to-tr from-amber-400 to-yellow-300"}`}>
                                        {order.orderStatus === "provider_arrived" ? "📍" : "🔐"}
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h4 className="text-base font-black text-slate-950">
                                                {order.orderStatus === "provider_arrived" ? `${order.providerName || "Your Specialist"} Has Arrived!` : "Doorstep Verification Code"}
                                            </h4>
                                            <Badge className={order.orderStatus === "provider_arrived" ? "bg-indigo-600 text-white text-[10px] font-bold" : "bg-amber-200/80 text-amber-950 text-[10px] font-bold"}>
                                                {order.orderStatus === "provider_arrived" ? "At Doorstep" : "Security Gate"}
                                            </Badge>
                                        </div>
                                        <p className="text-xs text-slate-600 mt-1 max-w-md leading-relaxed">
                                            {order.orderStatus === "provider_arrived"
                                                ? `Share this 6-digit code with ${order.providerName || "your specialist"} to begin work. Bookings include a 5-minute free grace period.`
                                                : `Share this 6-digit code with ${order.providerName || "your specialist"} only after they arrive at your door.`}
                                        </p>
                                    </div>
                                </div>

                                <div className={`flex items-center sm:flex-col items-end sm:items-center justify-between gap-2 bg-white border-2 rounded-2xl p-3 shadow-xs shrink-0 ${order.orderStatus === "provider_arrived" ? "border-indigo-400" : "border-amber-400"}`}>
                                    <div>
                                        <span className={`font-mono text-3xl sm:text-4xl font-black tracking-widest block text-center ${order.orderStatus === "provider_arrived" ? "text-indigo-950" : "text-amber-950"}`}>
                                            {startOtp}
                                        </span>
                                        <p className={`text-[10px] font-bold uppercase tracking-wider text-center mt-0.5 ${order.orderStatus === "provider_arrived" ? "text-indigo-700" : "text-amber-700"}`}>
                                            Start Code
                                        </p>
                                    </div>
                                    <button
                                        onClick={handleCopyOtp}
                                        className={`inline-flex items-center gap-1 text-[11px] font-bold py-1 px-2.5 rounded-lg transition-colors cursor-pointer ${order.orderStatus === "provider_arrived" ? "text-indigo-800 bg-indigo-50 hover:bg-indigo-100" : "text-amber-800 bg-amber-50 hover:bg-amber-100"}`}
                                    >
                                        {copiedOtp ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                        <span>{copiedOtp ? "Copied" : "Copy"}</span>
                                    </button>
                                </div>
                            </div>

                            {/* Arrival Grace Period Tracker Banner */}
                            {order.orderStatus === "provider_arrived" && (
                                <div className="mt-4 pt-3 border-t border-indigo-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                                    <div className="flex items-center gap-2">
                                        <Clock className="w-4 h-4 text-indigo-600 shrink-0" />
                                        <span className="text-slate-700">
                                            {clientInGracePeriod
                                                ? `5-minute free grace period active (${5 - clientWaitMinutes}m remaining).`
                                                : `Late window active (₦${accruedClientLateFee.toLocaleString("en-NG")} fee applies). Marked as no-show at 25m.`}
                                        </span>
                                    </div>
                                    <span className="font-mono font-bold text-xs bg-indigo-100 text-indigo-950 px-2 py-0.5 rounded-md self-start sm:self-auto">
                                        Wait Time: {Math.floor(clientWaitSeconds / 60)}:{(clientWaitSeconds % 60).toString().padStart(2, "0")}
                                    </span>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Provider > 30 min Late Auto-Cancel / Full Refund Alert */}
                    {providerIsOver30MinLate && (
                        <div className="rounded-3xl border-2 border-rose-300 bg-rose-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
                            <div>
                                <h4 className="font-bold text-rose-950 text-sm">Provider Over 30 Minutes Late</h4>
                                <p className="text-xs text-rose-800 mt-0.5">
                                    Services are automatically cancelled if providers fail to arrive within 30 minutes of scheduled start time. You are eligible for an immediate 100% full refund.
                                </p>
                            </div>
                            <Button
                                onClick={handleCancelProviderNoShow}
                                disabled={cancellingProviderNoShow}
                                className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs h-11 px-5 rounded-xl shadow-xs shrink-0 cursor-pointer"
                            >
                                {cancellingProviderNoShow ? "Cancelling..." : "Cancel & 100% Refund"}
                            </Button>
                        </div>
                    )}

                    {/* Provider Lateness 10% Discount Refund Badge */}
                    {order.providerLateFineApplied && (
                        <div className="rounded-2xl border border-emerald-300 bg-emerald-50/80 p-4 text-xs text-emerald-950 flex items-start gap-3 shadow-2xs">
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                            <div>
                                <p className="font-bold">Provider Lateness Credit (10% Discount)</p>
                                <p className="text-emerald-800 mt-0.5">
                                    Your provider arrived after their 2-minute free waiting window ({order.providerLateMinutes} minutes late). A 10% compensation of ₦{order.providerLateFineAmount?.toLocaleString("en-NG")} is credited back to your wallet.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Cancellation Banners */}
                    {order.orderStatus === "cancelled_provider_no_show" && (
                        <div className="rounded-3xl border border-rose-300 bg-rose-50 p-5 flex items-start gap-3.5">
                            <AlertTriangle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
                            <div>
                                <h4 className="font-bold text-rose-950 text-sm">Service Cancelled: Provider No-Show</h4>
                                <p className="text-xs text-rose-800 mt-1 leading-relaxed">
                                    The provider failed to arrive within 30 minutes of the scheduled start time. 100% of your payment (₦{(order.refundAmount || order.totalAmount).toLocaleString("en-NG")}) has been refunded to your wallet.
                                </p>
                            </div>
                        </div>
                    )}

                    {order.orderStatus === "cancelled_client_no_show" && (
                        <div className="rounded-3xl border border-orange-300 bg-orange-50 p-5 flex items-start gap-3.5">
                            <AlertTriangle className="w-6 h-6 text-orange-600 shrink-0 mt-0.5" />
                            <div>
                                <h4 className="font-bold text-orange-950 text-sm">Service Cancelled: Client No-Show</h4>
                                <p className="text-xs text-orange-800 mt-1 leading-relaxed">
                                    You were more than 25 minutes late after provider arrival without communication. Per policy, transport and late waiting fees were forfeited to the provider. Any remaining balance was refunded to your wallet.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Doorstep Verification Confirmed Banner */}
                    {order.startOtpVerified && (
                        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center gap-3 text-xs sm:text-sm font-semibold text-emerald-900 shadow-2xs">
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                            <span>Doorstep verification confirmed: service started securely with verified code.</span>
                        </div>
                    )}

                    {/* Settlement Actions: Did you get the service? (at completed status) */}
                    {isCompleted && (
                        <div className="rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-5 sm:p-6 shadow-sm">
                            <h3 className="font-black text-lg text-slate-950 mb-1">
                                Did you get the service?
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-600 mb-5">
                                <strong>{order.providerName || "The provider"}</strong> marked this service complete. Please approve if
                                you are satisfied, or report a problem.
                            </p>

                            {!showDispute ? (
                                <div className="flex flex-col sm:flex-row gap-3">
                                    <Button
                                        className="flex-1 h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-md cursor-pointer"
                                        onClick={() => {
                                            setPhotoMode("approve");
                                            setShowPhotoModal(true);
                                        }}
                                        disabled={approving || disputing}
                                    >
                                        {approving ? "Approving…" : "Approve Service"}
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
                                        className="rounded-xl border-rose-300 bg-white"
                                    />
                                    <p className="text-xs text-rose-700 font-semibold">📸 Photos are required to support your claim</p>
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
                                            {disputing ? "Adding photos…" : "Next: Add evidence"}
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
                                    You reported a problem with this order{order.disputeReason ? `: “${order.disputeReason}”` : ""}.
                                    Our support team has been notified and will mediate.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Refunded Status Notice */}
                    {order.orderStatus === "refunded" && (
                        <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs sm:text-sm text-slate-800 shadow-2xs">
                            <AlertTriangle className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
                            <div>
                                <p className="font-bold text-slate-900">Order Refunded</p>
                                <p className="mt-0.5">
                                    {order.disputeResolution?.adminNotes
                                        ? `Admin note: ${order.disputeResolution.adminNotes}`
                                        : "This order was refunded. The payment has been returned to your account."}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Dispute Resolved in Provider's Favor Notice */}
                    {isApproved && order.disputeResolution && (
                        <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs sm:text-sm text-slate-800 shadow-2xs">
                            <CheckCircle2 className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
                            <div>
                                <p className="font-bold text-slate-900">Dispute Resolved</p>
                                <p className="mt-0.5">
                                    Our team reviewed the problem you reported and approved this order; payment was released to the provider.
                                    {order.disputeResolution.adminNotes
                                        ? ` Admin note: ${order.disputeResolution.adminNotes}`
                                        : ""}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Review Form when Approved */}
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
                                            Rate your experience
                                        </h3>
                                        <p className="text-xs sm:text-sm text-slate-600 mt-1">
                                            Help the community and reward great service by rating <strong>{order.providerName || "the provider"}</strong> and the service.
                                        </p>
                                    </div>
                                    <div className="hidden sm:flex w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-bold items-center justify-center shadow-xs shrink-0">
                                        <Star className="w-6 h-6 fill-slate-950 text-slate-950" />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <StarInput
                                        value={providerStars}
                                        onChange={setProviderStars}
                                        label="Provider"
                                        icon={UserCheck}
                                        hint={`Rate ${order.providerName || "the provider"}'s professionalism & timeliness`}
                                    />
                                    <StarInput
                                        value={serviceStars}
                                        onChange={setServiceStars}
                                        label="Service"
                                        icon={Award}
                                        hint={`Rate the quality of ${order.service?.subServiceName || order.service?.serviceName || "the completed service"}`}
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
                                        placeholder="Add a comment (optional) — share highlights of your experience…"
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
                                            You rated this order {order.rating}/5. Thanks for your feedback!
                                        </p>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            Your rating helps {order.providerName || "the provider"} build verified reputation across EazyBuka.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </Card>
                    )}

                    {/* Booked Services List */}
                    <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-5 sm:p-6">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                                <h3 className="font-extrabold text-base text-slate-900">
                                    Booked Items ({order.services?.length || 1})
                                </h3>
                                <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-xs">
                                    {order.service?.serviceName || "Service"}
                                </Badge>
                            </div>

                            {order.services && order.services.length > 0 ? (
                                <div className="space-y-3">
                                    {order.services.map((item, idx) => (
                                        <div
                                            key={idx}
                                            className="flex justify-between items-start gap-3 p-3.5 rounded-xl bg-slate-50/80 border border-slate-100"
                                        >
                                            <div className="min-w-0">
                                                <h4 className="font-bold text-slate-900 text-sm">
                                                    {item.subServiceName || item.serviceName || "Service Item"}
                                                </h4>
                                                <p className="text-xs text-slate-500 mt-0.5">
                                                    {[item.subcategoryName || item.serviceName, item.duration].filter(Boolean).join(" · ")}
                                                </p>
                                            </div>
                                            <p className="font-black text-slate-950 text-sm whitespace-nowrap">
                                                {formatCurrency(item.price)}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-100 flex justify-between items-center">
                                    <div>
                                        <p className="font-bold text-slate-900 text-sm">{order.service?.subServiceName || "Service"}</p>
                                        <p className="text-xs text-slate-500">{order.service?.subcategoryName}</p>
                                    </div>
                                    <p className="font-black text-slate-950 text-sm">{formatCurrency(order.totalAmount)}</p>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>

                {/* Right Column: Sticky Booking Logistics & Financial Summary */}
                <div className="lg:col-span-1 space-y-6">
                    {/* Booking Logistics Card */}
                    <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-5 sm:p-6 space-y-4">
                            <h3 className="font-extrabold text-base text-slate-900 pb-3 border-b border-slate-100">
                                Booking Logistics
                            </h3>

                            <div className="space-y-3 text-xs sm:text-sm">
                                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                        <Calendar className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Scheduled Date</p>
                                        <p className="font-bold text-slate-900">{formatDate(order.dueDate, order.preferredDate)}</p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                        <Clock className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Time</p>
                                        <p className="font-bold text-slate-900">{order.preferredTime || "Flexible"}</p>
                                    </div>
                                </div>

                                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                                        <MapPin className="w-4 h-4" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Service Location</p>
                                        <p className="font-bold text-slate-900 leading-snug">{order.location || "Client address"}</p>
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
                                {order.pricing ? (
                                    <>
                                        <div className="flex justify-between text-slate-600">
                                            <span>Services Subtotal</span>
                                            <span className="font-bold text-slate-900">{formatCurrency(order.pricing.servicesSubtotal)}</span>
                                        </div>
                                        <div className="flex justify-between text-slate-600">
                                            <span>Transport Allowance</span>
                                            <span className="font-bold text-slate-900">{formatCurrency(order.pricing.transportFee)}</span>
                                        </div>
                                        <div className="flex justify-between text-slate-600">
                                            <span>VAT (7.5%)</span>
                                            <span className="font-bold text-slate-900">{formatCurrency(order.pricing.vatAmount)}</span>
                                        </div>
                                    </>
                                ) : (
                                    <div className="flex justify-between text-slate-600">
                                        <span>Total Amount</span>
                                        <span className="font-bold text-slate-900">{formatCurrency(order.totalAmount)}</span>
                                    </div>
                                )}

                                <Separator className="my-2.5" />

                                <div className="flex justify-between items-center pt-0.5">
                                    <span className="font-black text-sm text-slate-900">Total Paid</span>
                                    <span className="font-black text-xl text-emerald-600">
                                        {formatCurrency(order.pricing?.grossTotal || order.totalAmount)}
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
                </div>
            </div>

            {/* In-App Chat Drawer (Bolt/inDrive style) */}
            <OrderChatDrawer
                open={chatDrawerOpen && !isOrderLocked && !isServiceResolved(order.orderStatus) && !order.resolvedAt}
                onOpenChange={setChatDrawerOpen}
                orderId={order.id}
                locked={isOrderLocked || isServiceResolved(order.orderStatus) || !!order.resolvedAt}
                currentUser={{
                    uid: currentUserId,
                    displayName: currentUserName,
                    photoURL: currentUserPhoto,
                }}
                peer={peer}
                onStartCall={() => {
                    setChatDrawerOpen(false);
                    if (!peer.phone) {
                        toast.error("No phone number available for this contact.");
                        return;
                    }
                    window.location.href = `tel:${peer.phone}`;
                }}
            />

            {/* Photo Capture Modal for Service Approval */}
            <PhotoCaptureModal
                isOpen={showPhotoModal}
                isProvider={false}
                onPhotosCapture={handlePhotosCapture}
                onClose={() => setShowPhotoModal(false)}
            />
        </div>
    );
}

export default OrderDetailsPage;
