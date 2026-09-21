import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { doc, onSnapshot, Timestamp } from "firebase/firestore";
import { db, functions, auth } from "@/config/firebase";
import { httpsCallable } from "firebase/functions";
import { LiveTrackingMap } from "@/components/map/live-tracking-map.tsx";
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
} from "lucide-react";
import { toast } from "sonner";
import type { Order } from "@/page/order/order.tsx";
import { type CallPeer } from "@/components/call/service-call-screen";
import { OrderChatDrawer } from "@/components/order/order-chat-drawer.tsx";

const ORDER_STEPS: { status: Order["orderStatus"]; title: string }[] = [
    { status: "confirmed", title: "Order Confirmed" },
    { status: "provider_en_route", title: "Provider En Route" },
    { status: "service_started", title: "Service Started" },
    { status: "completed", title: "Service Completed" },
    { status: "approved", title: "Order Approved" },
];

const STATUS_COLOR: Record<Order["orderStatus"], string> = {
    confirmed: "bg-amber-100 text-amber-900 border-amber-300",
    provider_en_route: "bg-blue-100 text-blue-900 border-blue-300",
    service_started: "bg-purple-100 text-purple-900 border-purple-300",
    completed: "bg-emerald-100 text-emerald-900 border-emerald-300",
    approved: "bg-emerald-100 text-emerald-900 border-emerald-300",
    disputed: "bg-rose-100 text-rose-900 border-rose-300",
    refunded: "bg-slate-100 text-slate-900 border-slate-300",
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

// A tappable 1–5 star input.
function StarInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-slate-700">{label}</span>
            <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((s) => (
                    <button
                        key={s}
                        type="button"
                        onClick={() => onChange(s)}
                        aria-label={`${label}: ${s} star${s > 1 ? "s" : ""}`}
                        className="p-1 hover:scale-110 transition-transform cursor-pointer"
                    >
                        <Star
                            className={`w-7 h-7 ${s <= value ? "fill-amber-400 text-amber-400" : "text-slate-200"}`}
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

    // Calling & Messaging state
    const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
    const [copiedOtp, setCopiedOtp] = useState(false);
    const [startOtp, setStartOtp] = useState<string | null>(null);

    // Listen to order doc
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
            <div className="flex flex-col items-center justify-center min-h-[50vh] text-slate-500 space-y-3">
                <div className="w-10 h-10 border-4 border-amber-300 border-t-amber-600 rounded-full animate-spin" />
                <p className="text-sm font-semibold">Loading live order tracking...</p>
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
                                                {order.rating ? order.rating.toFixed(1) : "4.9"}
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

                    {/* Doorstep Verification Code (OTP) Card */}
                    {(order.orderStatus === "confirmed" || order.orderStatus === "provider_en_route") && startOtp && (
                        <div className="rounded-3xl border-2 border-amber-400 bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-100/60 p-5 sm:p-6 shadow-sm">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-start gap-3.5">
                                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 flex items-center justify-center font-black text-xl shadow-xs shrink-0">
                                        🔐
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h4 className="text-base font-black text-slate-950">
                                                Doorstep Verification Code
                                            </h4>
                                            <Badge className="bg-amber-200/80 text-amber-950 text-[10px] font-bold">
                                                Security Gate
                                            </Badge>
                                        </div>
                                        <p className="text-xs text-slate-600 mt-1 max-w-md leading-relaxed">
                                            Share this 6-digit code with <strong className="text-slate-900">{order.providerName || "your specialist"}</strong> only after they arrive at your door. They must enter this code in their app to begin the job.
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center sm:flex-col items-end sm:items-center justify-between gap-2 bg-white border-2 border-amber-400 rounded-2xl p-3 shadow-xs shrink-0">
                                    <div>
                                        <span className="font-mono text-3xl sm:text-4xl font-black tracking-widest text-amber-950 block text-center">
                                            {startOtp}
                                        </span>
                                        <p className="text-[10px] text-amber-700 font-bold uppercase tracking-wider text-center mt-0.5">
                                            Start Code
                                        </p>
                                    </div>
                                    <button
                                        onClick={handleCopyOtp}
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
                                        onClick={handleApprove}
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

                    {/* Review Form when Approved */}
                    {canReview && (
                        <Card className="rounded-3xl border-2 border-amber-300 bg-gradient-to-b from-amber-50/40 to-white shadow-sm overflow-hidden">
                            <CardContent className="p-5 sm:p-6">
                                <h3 className="font-black text-lg text-slate-950 mb-1">Rate your experience</h3>
                                <p className="text-xs text-slate-600 mb-4">
                                    Optional — help others by rating {order.providerName || "the provider"} and the service.
                                </p>
                                <div className="flex flex-col gap-4 sm:flex-row sm:gap-10">
                                    <StarInput value={providerStars} onChange={setProviderStars} label="Provider" />
                                    <StarInput value={serviceStars} onChange={setServiceStars} label="Service" />
                                </div>
                                <Textarea
                                    className="mt-4 rounded-xl border-slate-200 focus-visible:ring-amber-400 bg-white"
                                    placeholder="Add a comment (optional)…"
                                    value={comment}
                                    onChange={(e) => setComment(e.target.value)}
                                    rows={3}
                                />
                                <div className="mt-4">
                                    <Button
                                        className="h-11 px-6 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-black text-sm shadow-md cursor-pointer disabled:opacity-50"
                                        onClick={handleSubmitReview}
                                        disabled={submittingReview}
                                    >
                                        {submittingReview ? "Submitting…" : "Submit review"}
                                    </Button>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {isApproved && order.rating != null && (
                        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-900 shadow-2xs">
                            <Star className="w-4 h-4 fill-emerald-500 text-emerald-500" />
                            <span>You rated this order {order.rating}/5. Thanks for your feedback!</span>
                        </div>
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
                open={chatDrawerOpen && !isOrderLocked}
                onOpenChange={setChatDrawerOpen}
                orderId={order.id}
                locked={isOrderLocked}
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
        </div>
    );
}

export default OrderDetailsPage;
