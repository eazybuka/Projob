import { useEffect, useState, useMemo } from "react";
import { useParams } from "react-router-dom";
import { doc, onSnapshot, Timestamp, getDoc } from "firebase/firestore";
import { db, auth } from "@/config/firebase.ts";
import { getFunctions } from "firebase/functions";
import { httpsCallable } from "@/lib/callable";
import { useOfflineSync } from "@/hooks/use-offline-sync";
import { callOfflineAware, isOfflineQueuedResult } from "@/lib/offline-callable";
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
import { BrandLoader } from "@/components/auth/BrandLoader";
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
import { Input } from "@/components/ui/input.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import {
    Lock,
    AlertTriangle,
    KeyRound,
    ShieldCheck,
    Phone,
    MessageSquare,
    ArrowLeft,
    Calendar,
    Clock,
    MapPin,
    ExternalLink,
    Wallet,
    ShieldAlert,
    CheckCheck,
    Check,
} from "lucide-react";
import { toast } from "sonner";
import { otpCode } from "@/lib/validation";

const completionCode = otpCode(6, "Please enter the 6-digit code provided by the customer.");
import type { Order } from "@/pages/bookings/bookings.tsx";
import { useProviderLocationTracker } from "@/hooks/useProviderLocationTracker.ts";
import { ProviderTrackingMap } from "@/components/map/provider-tracking-map.tsx";
import { type CallPeer } from "@/components/call/service-call-screen";
import { OrderChatDrawer } from "@/components/order/order-chat-drawer.tsx";
import { DisputeRebuttalPanel } from "@/components/order/dispute-rebuttal-panel.tsx";
import { PhotoCaptureModal, type CapturedPhoto } from "@/components/modals/photo-capture-modal";
import { uploadPhotosToStorage, type PhotoWithUrl } from "@/services/storage-service";
import { isServiceResolved, getResolutionMessage } from "@/lib/messaging-utils";

// Each step maps to a Firestore orderStatus value.
const ORDER_STEPS: { status: Order["orderStatus"]; title: string }[] = [
    { status: "confirmed", title: "Order Confirmed" },
    { status: "provider_en_route", title: "Provider En Route" },
    { status: "provider_arrived", title: "Provider Arrived" },
    { status: "service_started", title: "Service Started" },
    { status: "completed", title: "Service Completed" },
    { status: "approved", title: "Order Approved" },
];

// What status comes next for the provider to advance to
const NEXT_STATUS: Partial<Record<Order["orderStatus"], Order["orderStatus"]>> = {
    confirmed: "provider_en_route",
    provider_en_route: "provider_arrived",
    provider_arrived: "service_started",
    service_started: "completed",
};

const NEXT_STATUS_LABEL: Partial<Record<Order["orderStatus"], string>> = {
    confirmed: "I'm On My Way",
    provider_en_route: "I've Arrived at Customer Location",
    provider_arrived: "Start Service (Doorstep Code)",
    service_started: "Mark as Completed",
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

const resolveDueDate = (order: Order): Date | null => {
    if (order.dueDate?.toDate) return order.dueDate.toDate();
    if (order.preferredDate) {
        const d = new Date(order.preferredDate);
        if (!isNaN(d.getTime())) return d;
    }
    return null;
};

const SERVICE_START_GRACE_MS = 60 * 60 * 1000;

const earliestServiceStart = (order: Order): Date | null => {
    const due = resolveDueDate(order);
    if (!due) return null;
    return new Date(due.getTime() - SERVICE_START_GRACE_MS);
};

const canStartServiceNow = (order: Order): boolean => {
    const earliest = earliestServiceStart(order);
    if (!earliest) return true;
    return Date.now() >= earliest.getTime();
};

const STATUS_COLOR: Record<Order["orderStatus"], string> = {
    upcoming: "bg-yellow-100 text-yellow-800 border-yellow-300",
    confirmed: "bg-amber-100 text-amber-900 border-amber-300",
    provider_en_route: "bg-blue-100 text-blue-900 border-blue-300",
    provider_arrived: "bg-indigo-100 text-indigo-900 border-indigo-300",
    service_started: "bg-purple-100 text-purple-900 border-purple-300",
    completed: "bg-emerald-100 text-emerald-900 border-emerald-300",
    approved: "bg-emerald-100 text-emerald-900 border-emerald-300",
    disputed: "bg-rose-100 text-rose-900 border-rose-300",
    refunded: "bg-slate-200 text-slate-800 border-slate-300",
    cancelled_client_no_show: "bg-orange-100 text-orange-900 border-orange-300",
    cancelled_provider_no_show: "bg-rose-100 text-rose-900 border-rose-300",
    cancelled_by_client: "bg-slate-200 text-slate-800 border-slate-300",
    cancelled: "bg-slate-200 text-slate-800 border-slate-300",
};

const STATUS_LABEL: Record<Order["orderStatus"], string> = {
    upcoming: "Upcoming",
    confirmed: "Confirmed",
    provider_en_route: "En Route to Customer",
    provider_arrived: "Arrived at Doorstep",
    service_started: "Service In Progress",
    completed: "Service Completed",
    approved: "Approved & Settled",
    disputed: "Disputed",
    refunded: "Refunded to Customer",
    cancelled_client_no_show: "Cancelled (Client No-Show)",
    cancelled_provider_no_show: "Cancelled (Provider No-Show)",
    cancelled_by_client: "Cancelled by Client",
    cancelled: "Cancelled",
};

const ADVANCE_TOAST: Partial<Record<Order["orderStatus"], string>> = {
    provider_en_route: "Customer notified that you're en route.",
    provider_arrived: "Customer notified that you have arrived at their doorstep.",
    service_started: "Service marked as started — customer notified.",
    completed: "Service completed! Customer notified to approve and release escrow.",
};

function OrderDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const { queueCallable } = useOfflineSync();
    const [order, setOrder] = useState<(Order & { statusHistory?: Record<string, Timestamp> }) | null>(null);
    const [loading, setLoading] = useState(true);
    const [updating, setUpdating] = useState(false);
    const [providerLocation, setProviderLocation] = useState<{ lat: number; lng: number } | null>(null);

    // Doorstep code modal state
    const [otpModalOpen, setOtpModalOpen] = useState(false);
    const [otpInput, setOtpInput] = useState("");
    const [verifyingOtp, setVerifyingOtp] = useState(false);

    // Photo capture modal state
    const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);

    // Calling and Chat state
    const [chatDrawerOpen, setChatDrawerOpen] = useState(false);

    // Live provider location broadcaster
    useProviderLocationTracker(
        order,
        order?.orderStatus === "provider_en_route"
    );

    // 1. Stream order updates from Firestore
    useEffect(() => {
        if (!id) return;

        const unsub = onSnapshot(doc(db, "orders", id), (snap) => {
            if (snap.exists()) {
                const orderData = { id: snap.id, ...snap.data() } as Order & { statusHistory?: Record<string, Timestamp> };
                console.log('📦 Order updated:', {
                    orderStatus: orderData.orderStatus,
                    resolvedAt: orderData.resolvedAt,
                    isResolved: isServiceResolved(orderData.orderStatus),
                });
                setOrder(orderData);
            }
            setLoading(false);
        });

        return () => unsub();
    }, [id]);

    // 2. Fetch provider's stored location for map initial position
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

    // Advance status logic
    const handleAdvanceStatus = async () => {
        if (!order || !id) return;

        const nextStatus = NEXT_STATUS[order.orderStatus];
        if (!nextStatus) return;

        // Intercept service_started to verify customer's 6-digit Doorstep Code
        if (nextStatus === "service_started") {
            setOtpInput("");
            setOtpModalOpen(true);
            return;
        }

        // Intercept completed to capture evidence photos
        if (nextStatus === "completed") {
            setIsPhotoModalOpen(true);
            return;
        }

        try {
            setUpdating(true);
            const res = await callOfflineAware(
                "updateOrderStatus",
                { orderId: id, newStatus: nextStatus },
                queueCallable
            );
            if (isOfflineQueuedResult(res)) {
                toast.success(`Action saved offline! Status will update to "${STATUS_LABEL[nextStatus] || nextStatus}" once reconnected.`);
            } else {
                toast.success(ADVANCE_TOAST[nextStatus] ?? "Order updated.");
            }
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : "";
            console.error("Failed to update order status:", message);
            toast.error(message || "Couldn't update the order. Please try again.");
        } finally {
            setUpdating(false);
        }
    };

    // Handle photo capture and service completion
    const handlePhotosCapture = async (photos: CapturedPhoto[]) => {
        if (!order || !id) return;

        try {
            setUpdating(true);

            const currentUser = auth.currentUser;
            if (!currentUser?.uid) {
                throw new Error("User not authenticated");
            }

            // Upload photos to Firebase Storage
            const photosWithUrls = await uploadPhotosToStorage(id, currentUser.uid, true, photos);

            // Call Cloud Function to update order status with photos
            const functions = getFunctions();
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({
                orderId: id,
                newStatus: "completed",
                providerCompletionPhotos: photosWithUrls.map((p) => ({
                    url: p.url,
                    timestamp: p.timestamp,
                    deviceSource: p.deviceSource,
                    location: p.location,
                    sequenceNumber: p.sequenceNumber,
                })),
            });

            toast.success(ADVANCE_TOAST.completed ?? "Service marked as completed with photos!");
            setIsPhotoModalOpen(false);
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : "";
            console.error("Failed to complete service with photos:", message);
            toast.error(message || "Couldn't complete the service. Please try again.");
        } finally {
            setUpdating(false);
        }
    };

    const handleVerifyOtpAndStart = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!order || !id) return;

        const parsedOtp = completionCode.safeParse(otpInput);
        if (!parsedOtp.success) {
            toast.error(parsedOtp.error.issues[0].message);
            return;
        }
        const cleanOtp = parsedOtp.data;

        try {
            setVerifyingOtp(true);
            const functions = getFunctions();
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({
                orderId: id,
                newStatus: "service_started",
                startOtp: cleanOtp,
            });
            setOtpModalOpen(false);
            toast.success("Doorstep code verified! Service marked as started.");
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : "";
            console.error("Failed to verify OTP:", message);
            toast.error(message || "Invalid Doorstep Code. Please ask the client to check their app screen.");
        } finally {
            setVerifyingOtp(false);
        }
    };

    const handleDeclareClientNoShow = async () => {
        if (!order || !id) return;
        if (!confirm("Are you sure you want to declare client no-show? Clients have a 25-minute grace/late window. Your transport fee and accrued waiting fee will be paid out to your wallet.")) {
            return;
        }

        try {
            setUpdating(true);
            const functions = getFunctions();
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({
                orderId: id,
                newStatus: "cancelled_client_no_show",
            });
            toast.success("Client marked as no-show. Transport & waiting fees credited to your wallet.");
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : "";
            toast.error(message || "Failed to declare client no-show.");
        } finally {
            setUpdating(false);
        }
    };

    // Client waiting timer state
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
    const isClientNoShowEligible = clientWaitMinutes >= 25;

    // Calculate Destination LatLng - use actual user location from order
    const destinationLatLng = useMemo(() => {
        const loc = order?.userLocation as any;
        const lat = loc?.lat ?? loc?.latitude;
        const lng = loc?.lng ?? loc?.longitude;
        if (lat && lng) return { lat, lng };
        // Fallback only if no coordinates available - use Nigeria's center
        return { lat: 9.0765, lng: 8.6753 };
    }, [order?.userLocation]);

    // Tracker milestone component
    const OrderTracker = () => {
        const isDisputed = order?.orderStatus === "disputed";
        const steps: { status: string; title: string }[] = isDisputed
            ? [...ORDER_STEPS.slice(0, 4), { status: "disputed", title: "Problem Reported" }]
            : ORDER_STEPS;
        const currentStepIndex = isDisputed
            ? steps.length - 1
            : ORDER_STEPS.findIndex((s) => s.status === order?.orderStatus);

        return (
            <div className="flex flex-col space-y-4 px-2">
                {steps.map((step, index) => {
                    const isReached = index <= currentStepIndex;
                    const isDisputeNode = step.status === "disputed";
                    const timestampForStep = order?.statusHistory?.[step.status];

                    return (
                        <div key={step.status} className="flex items-start space-x-3.5">
                            <div className="flex flex-col items-center">
                                <div
                                    className={`w-8 h-8 rounded-full flex items-center justify-center border-2 ${
                                        isDisputeNode
                                            ? "bg-rose-500 border-rose-500 text-white"
                                            : isReached
                                                ? "bg-emerald-500 border-emerald-500 text-white"
                                                : "bg-slate-100 border-slate-300 text-slate-400"
                                    }`}
                                >
                                    {isDisputeNode ? (
                                        <AlertTriangle className="w-4 h-4 text-white" />
                                    ) : isReached ? (
                                        <Check className="w-4 h-4 text-white stroke-[3]" />
                                    ) : (
                                        <span className="text-xs font-bold">{index + 1}</span>
                                    )}
                                </div>
                                {index < steps.length - 1 && (
                                    <div
                                        className={`w-0.5 h-10 mt-1.5 ${
                                            isReached ? "bg-emerald-500" : "bg-slate-200"
                                        }`}
                                    />
                                )}
                            </div>

                            <div className="flex-1 pb-4">
                                <div className="flex flex-col space-y-0.5">
                                    <h4 className={`text-sm font-bold ${
                                        isDisputeNode ? "text-rose-700" : isReached ? "text-slate-900" : "text-slate-400"
                                    }`}>
                                        {step.title}
                                    </h4>
                                    <p className="text-xs text-slate-500">
                                        {timestampForStep
                                            ? formatTimestamp(timestampForStep)
                                            : isReached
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
                <BrandLoader size="md" message="Loading job details & route..." />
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
                <a href="/bookings">
                    <Button variant="outline" className="rounded-xl">
                        Back to Bookings
                    </Button>
                </a>
            </div>
        );
    }

    const nextStatus = NEXT_STATUS[order.orderStatus];
    const nextStatusLabel = NEXT_STATUS_LABEL[order.orderStatus];
    // Once the order is settled (approved & paid out, or refunded) there's no more
    // business between provider and customer, so calling/messaging is locked.
    // Firestore rules enforce this server-side too — see isOrderClosed() in firestore.rules.
    const isOrderLocked = order.orderStatus === "approved" || order.orderStatus === "refunded";
    const startTooEarly = nextStatus === "service_started" && !canStartServiceNow(order);
    const earliestStart = earliestServiceStart(order);

    const dueMs = order.dueDate?.toDate ? order.dueDate.toDate().getTime() : null;
    const beforeDue = dueMs != null && Date.now() < dueMs;
    const showScheduleHint =
        (order.orderStatus === "confirmed" || order.orderStatus === "provider_en_route") && beforeDue;

    const currentUserId = auth?.currentUser?.uid || order.providerId || "provider";
    const currentUserName = order.providerName || auth?.currentUser?.displayName || "Service Specialist";
    const currentUserPhoto = auth?.currentUser?.photoURL || "";

    const peer: CallPeer = {
        id: order.userId || "customer",
        name: order.userName || "Customer",
        phone: order.userPhone || "",
        photo: (order as any).userProfileImage || "",
        role: "customer",
    };

    return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pb-24 pt-2">
            {/* Top Action & Breadcrumb Navigation Bar */}
            <div className="flex items-center justify-between py-3 mb-4">
                <div className="flex items-center gap-3">
                    <a
                        href="/bookings"
                        aria-label="Back to Bookings"
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 transition-all shadow-2xs cursor-pointer group"
                        title="Back to Bookings"
                    >
                        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    </a>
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
                                    Order #{order.bookingId || order.id.slice(-6).toUpperCase()}
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>

                <div className="flex items-center gap-2">
                    <Badge variant="outline" className={`text-xs font-bold px-2.5 py-1 ${STATUS_COLOR[order.orderStatus]}`}>
                        {(order.orderStatus === "provider_en_route" || order.orderStatus === "service_started") && (
                            <span className="w-2 h-2 rounded-full bg-emerald-600 animate-ping mr-1.5" />
                        )}
                        {STATUS_LABEL[order.orderStatus]}
                        {order.autoApproved && order.orderStatus === "approved" ? " (auto)" : ""}
                    </Badge>

                    {/* Timeline Sheet Trigger */}
                    <Sheet>
                        <SheetTrigger asChild>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs font-bold rounded-xl border-emerald-300 text-emerald-950 bg-emerald-50 hover:bg-emerald-100 cursor-pointer shadow-2xs"
                            >
                                Track Flow
                            </Button>
                        </SheetTrigger>
                        <SheetContent className="overflow-scroll scrollbar-hide">
                            <SheetHeader className="mb-4">
                                <SheetTitle className="text-xl font-black">Job Lifecycle Timeline</SheetTitle>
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
                        {order.preferredTime ? ` at ${order.preferredTime}` : ""}.
                        {startTooEarly && earliestStart && (
                            <span className="block mt-1 text-amber-800 font-semibold">
                                Early start lock active: You can start this service starting {formatTimestamp(Timestamp.fromDate(earliestStart))}.
                            </span>
                        )}
                    </span>
                </div>
            )}

            {/* Disputed Alert Banner */}
            {order.orderStatus === "disputed" && (
                <div className="mb-6 rounded-2xl border-2 border-rose-300 bg-rose-50/90 p-4 shadow-sm">
                    <div className="flex items-start gap-3">
                        <ShieldAlert className="w-5 h-5 text-rose-600 mt-0.5 shrink-0" />
                        <div>
                            <h4 className="font-bold text-rose-950 text-sm">Customer Reported a Dispute</h4>
                            <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                                {order.disputeReason || "The customer opened a dispute review for this booking. Our mediation support team has put the escrow payout on temporary review."}
                            </p>
                        </div>
                    </div>
                    <DisputeRebuttalPanel
                        orderId={order.id}
                        disputedAt={order.disputedAt}
                        disputeRebuttal={order.disputeRebuttal}
                    />
                </div>
            )}

            {/* Refunded (Dispute Resolved in Customer's Favor) Banner */}
            {order.orderStatus === "refunded" && (
                <div className="mb-6 rounded-2xl border-2 border-slate-300 bg-slate-50 p-4 shadow-sm flex items-start gap-3">
                    <ShieldAlert className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
                    <div>
                        <h4 className="font-bold text-slate-900 text-sm">Dispute Resolved: Refund Issued</h4>
                        <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                            An admin reviewed the customer's dispute and refunded them{order.disputeResolution?.adminNotes ? `: ${order.disputeResolution.adminNotes}` : "."} No payout was released for this order.
                        </p>
                    </div>
                </div>
            )}

            {/* Main 2-Column Responsive Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* ── Left Column (Live Route Map, Customer Hub, Doorstep Code & Action Dock) ── */}
                <div className="lg:col-span-7 space-y-6">
                    {/* 1. Live Navigation Route Map */}
                    <div className="relative">
                        <ProviderTrackingMap
                            destination={destinationLatLng}
                            destinationAddress={order.location || order.address}
                            initialProviderLocation={providerLocation}
                        />
                    </div>

                    {/* 2. Customer Identity & Direct Communication Card */}
                    <Card className="rounded-3xl border border-slate-200 shadow-xs bg-white overflow-hidden">
                        <CardContent className="p-5 sm:p-6">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex items-center gap-3.5">
                                    <div className="relative">
                                        {(order as any).userProfileImage ? (
                                            <img
                                                src={(order as any).userProfileImage}
                                                alt={order.userName}
                                                className="w-14 h-14 rounded-2xl object-cover ring-2 ring-emerald-400 shadow-xs shrink-0"
                                            />
                                        ) : (
                                            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-400 text-slate-950 font-black text-xl flex items-center justify-center ring-2 ring-emerald-400 shadow-xs shrink-0">
                                                {(order.userName || "C").charAt(0).toUpperCase()}
                                            </div>
                                        )}
                                        <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 ring-2 ring-white flex items-center justify-center">
                                            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                                        </span>
                                    </div>

                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h3 className="text-base font-black text-slate-900">
                                                {order.userName}
                                            </h3>
                                            <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px] font-bold">
                                                Customer
                                            </Badge>
                                        </div>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            {order.userPhone || "Verified client account"}
                                        </p>
                                        <p className="text-[11px] text-slate-400 mt-0.5 truncate max-w-xs sm:max-w-sm">
                                            📍 {order.location || order.address || "Service address pinned"}
                                        </p>
                                    </div>
                                </div>

                                {/* Bolt/Uber Driver Communication Buttons */}
                                {isOrderLocked ? (
                                    <div className="flex items-center gap-2 sm:self-center pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 text-xs text-slate-400 font-medium">
                                        <Lock className="w-3.5 h-3.5" />
                                        <span>Order closed — calling & messaging disabled</span>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2.5 sm:self-center pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                                        <Button
                                            type="button"
                                            onClick={() => {
                                                if (!peer.phone) {
                                                    toast.error("No phone number available for this contact.");
                                                    return;
                                                }
                                                window.location.href = `tel:${peer.phone}`;
                                            }}
                                            className="flex-1 sm:flex-initial h-11 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs gap-2 shadow-xs cursor-pointer"
                                        >
                                            <Phone className="w-4 h-4" />
                                            <span>Call Client</span>
                                        </Button>

                                        <Button
                                            type="button"
                                            onClick={() => setChatDrawerOpen(true)}
                                            variant="outline"
                                            className="flex-1 sm:flex-initial h-11 px-4 rounded-xl border-emerald-300 text-emerald-950 bg-emerald-50 hover:bg-emerald-100 font-bold text-xs gap-2 shadow-2xs cursor-pointer"
                                        >
                                            <MessageSquare className="w-4 h-4 text-emerald-700" />
                                            <span>Message</span>
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>

                    {/* 3. Doorstep Arrival & OTP Verification Card */}
                    <div className={`rounded-3xl border-2 p-5 sm:p-6 shadow-xs transition-colors ${
                        order.startOtpVerified
                            ? "border-emerald-300 bg-emerald-50/70"
                            : "border-amber-300 bg-gradient-to-br from-amber-50 via-yellow-50 to-amber-100/60"
                    }`}>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-start gap-3.5">
                                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-xl shadow-xs shrink-0 ${
                                    order.startOtpVerified
                                        ? "bg-emerald-600 text-white"
                                        : "bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950"
                                }`}>
                                    {order.startOtpVerified ? <ShieldCheck className="w-6 h-6" /> : "🔐"}
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h4 className="text-base font-black text-slate-950">
                                            {order.startOtpVerified ? "Doorstep Arrival Verified" : "Doorstep Verification Required"}
                                        </h4>
                                        <Badge className={order.startOtpVerified ? "bg-emerald-600 text-white text-[10px]" : "bg-amber-200 text-amber-950 text-[10px]"}>
                                            {order.startOtpVerified ? "Code Confirmed" : "Security Gate"}
                                        </Badge>
                                    </div>
                                    <p className="text-xs text-slate-600 mt-1 max-w-md leading-relaxed">
                                        {order.startOtpVerified
                                            ? "You verified the client's 6-digit code. Work is in progress under escrow security."
                                            : "Ask the customer for the 6-digit code displayed on their app screen when you reach their doorstep to start the job."}
                                    </p>
                                </div>
                            </div>

                            {(!order.startOtpVerified && (order.orderStatus === "provider_en_route" || order.orderStatus === "provider_arrived")) && (
                                <Button
                                    onClick={() => {
                                        setOtpInput("");
                                        setOtpModalOpen(true);
                                    }}
                                    className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs h-11 px-4 rounded-xl shadow-xs shrink-0 cursor-pointer"
                                >
                                    <KeyRound className="w-4 h-4 mr-1.5" />
                                    <span>Enter Doorstep Code</span>
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Doorstep Client Waiting Policy Card (when provider has arrived) */}
                    {order.orderStatus === "provider_arrived" && (
                        <div className="rounded-3xl border-2 border-indigo-300 bg-gradient-to-br from-indigo-50/90 via-slate-50 to-purple-50/70 p-5 sm:p-6 shadow-sm space-y-4">
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-black text-xl shadow-xs shrink-0">
                                        📍
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h4 className="text-base font-black text-slate-950">You Have Arrived at Client Location</h4>
                                            <Badge className="bg-indigo-600 text-white text-[10px]">Doorstep Waiting</Badge>
                                        </div>
                                        <p className="text-xs text-slate-600 mt-0.5">
                                            Waiting for client to arrive / provide doorstep start code.
                                        </p>
                                    </div>
                                </div>
                                <div className="text-right">
                                    <span className="font-mono text-xl sm:text-2xl font-black text-slate-900 block">
                                        {Math.floor(clientWaitSeconds / 60)}:{(clientWaitSeconds % 60).toString().padStart(2, "0")}
                                    </span>
                                    <span className="text-[10px] text-slate-500 font-bold uppercase">Wait Time</span>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                <div className={`p-3 rounded-2xl border text-xs ${clientInGracePeriod ? 'bg-emerald-50 border-emerald-200 text-emerald-950' : 'bg-amber-50 border-amber-200 text-amber-950'}`}>
                                    <div className="font-bold flex items-center justify-between">
                                        <span>Client Grace Period:</span>
                                        <span>{clientInGracePeriod ? `${5 - clientWaitMinutes}m remaining` : "Expired"}</span>
                                    </div>
                                    <p className="text-[11px] text-slate-600 mt-1">
                                        Service bookings include a 5-minute free grace period for arriving clients.
                                    </p>
                                </div>

                                <div className="p-3 rounded-2xl border bg-white border-slate-200 text-xs text-slate-900">
                                    <div className="font-bold flex items-center justify-between">
                                        <span>Accruing Late Fee:</span>
                                        <span className="text-emerald-700 font-black">₦{accruedClientLateFee.toLocaleString("en-NG")}</span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 mt-1">
                                        ₦100/min after 5-min grace (up to ₦2,000 max). Paid to you.
                                    </p>
                                </div>
                            </div>

                            {isClientNoShowEligible && (
                                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div>
                                        <h5 className="font-bold text-rose-900 text-xs sm:text-sm">Client 25-Minute Limit Exceeded</h5>
                                        <p className="text-[11px] text-rose-700 mt-0.5">
                                            Client failed to arrive within 25 minutes. Client forfeits transport and late fee to you.
                                        </p>
                                    </div>
                                    <Button
                                        onClick={handleDeclareClientNoShow}
                                        disabled={updating}
                                        className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs h-10 px-4 rounded-xl shadow-xs shrink-0 cursor-pointer"
                                    >
                                        Declare Client No-Show
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Provider Lateness Notice Card (if arrived > 2 min late) */}
                    {order.providerLateFineApplied && (
                        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex items-start gap-3">
                            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                            <div>
                                <p className="font-bold">Provider Lateness Fine Applied (10%)</p>
                                <p className="text-amber-800 mt-0.5">
                                    Arrival was after the 2-minute free waiting window ({order.providerLateMinutes} minutes late). A 10% late fee fine of ₦{order.providerLateFineAmount?.toLocaleString("en-NG")} is deducted from your service fee upon settlement and refunded to the client.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Cancellation Outcome Cards */}
                    {order.orderStatus === "cancelled_client_no_show" && (
                        <div className="rounded-3xl border border-orange-300 bg-orange-50 p-5 flex items-start gap-3.5">
                            <AlertTriangle className="w-6 h-6 text-orange-600 shrink-0 mt-0.5" />
                            <div>
                                <h4 className="font-bold text-orange-950 text-sm">Order Cancelled: Client No-Show</h4>
                                <p className="text-xs text-orange-800 mt-1 leading-relaxed">
                                    The customer failed to arrive within the 25-minute grace/late window. Per execution policy, the customer forfeited their transport fee and late fees to you ({formatCurrency(order.payoutAmount || 0)} credited to your wallet).
                                </p>
                            </div>
                        </div>
                    )}

                    {order.orderStatus === "cancelled_provider_no_show" && (
                        <div className="rounded-3xl border border-rose-300 bg-rose-50 p-5 flex items-start gap-3.5">
                            <AlertTriangle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
                            <div>
                                <h4 className="font-bold text-rose-950 text-sm">Order Cancelled: Provider No-Show</h4>
                                <p className="text-xs text-rose-800 mt-1 leading-relaxed">
                                    Provider failed to arrive within 30 minutes of the scheduled start time. The customer received a 100% full refund and a strike has been recorded.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* 4. Primary Job Action Card */}
                    {nextStatus && (
                        <Card className="rounded-3xl border border-slate-200 shadow-sm bg-gradient-to-br from-white to-slate-50 p-5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div>
                                    <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Next Step</p>
                                    <h4 className="text-base font-black text-slate-900 mt-0.5">
                                        {nextStatusLabel}
                                    </h4>
                                    <p className="text-xs text-slate-600 mt-0.5">
                                        {nextStatus === "provider_en_route" && "Notify the client and start streaming live GPS location."}
                                        {nextStatus === "service_started" && "Verify customer's 6-digit code to begin working."}
                                        {nextStatus === "completed" && "Mark job complete to request customer approval and release of payment."}
                                    </p>
                                </div>

                                <Button
                                    disabled={updating || startTooEarly}
                                    onClick={handleAdvanceStatus}
                                    className="h-12 px-6 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-sm shadow-md cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                    {updating ? "Updating..." : nextStatusLabel}
                                </Button>
                            </div>
                        </Card>
                    )}

                    {order.orderStatus === "completed" && (
                        <div className="rounded-3xl border border-emerald-200 bg-emerald-50/80 p-5 flex items-center gap-3.5">
                            <CheckCheck className="w-6 h-6 text-emerald-600 shrink-0" />
                            <div>
                                <h4 className="font-bold text-emerald-950 text-sm">Service Marked as Completed</h4>
                                <p className="text-xs text-emerald-800 mt-0.5">
                                    The client has been notified to inspect the work and approve the service. Once approved, your net payout will be disbursed immediately.
                                </p>
                            </div>
                        </div>
                    )}

                    {order.orderStatus === "approved" && (
                        <div className="rounded-3xl border border-emerald-300 bg-emerald-50 p-5 flex items-center gap-3.5">
                            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold text-lg shrink-0">
                                💰
                            </div>
                            <div>
                                <h4 className="font-bold text-emerald-950 text-sm">
                                    {order.disputeResolution ? "Dispute Resolved · Payout Released" : "Service Approved · Payout Released"}
                                </h4>
                                <p className="text-xs text-emerald-800 mt-0.5">
                                    {order.disputeResolution
                                        ? `An admin reviewed the dispute in your favor. Your escrow payout of ${formatCurrency(order.payoutAmount || order.pricing?.providerTotalPayout || 0)} has been released to your EazyBuka wallet.`
                                        : `Client approved the service! Your escrow payout of ${formatCurrency(order.payoutAmount || order.pricing?.providerTotalPayout || 0)} has been released to your EazyBuka wallet.`}
                                </p>
                            </div>
                        </div>
                    )}
                </div>

                {/* ── Right Column (Financial Earnings, Logistics & Itemized Order) ── */}
                <div className="lg:col-span-5 space-y-6">
                    {/* 1. Net Escrow Payout Card */}
                    <Card className="rounded-3xl border border-slate-200 shadow-xs bg-white overflow-hidden">
                        <CardContent className="p-5 sm:p-6 space-y-4">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                                <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                                        <Wallet className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <h3 className="font-black text-slate-900 text-sm">Your Net Payout</h3>
                                        <p className="text-[11px] text-slate-500">Held securely in Escrow</p>
                                    </div>
                                </div>
                                <Badge className={order.paymentStatus === "paid" ? "bg-emerald-100 text-emerald-800 border-emerald-200" : "bg-amber-100 text-amber-800"}>
                                    {order.paymentStatus === "paid" ? "Paid by Client" : "Pending"}
                                </Badge>
                            </div>

                            <div className="space-y-2 text-xs text-slate-600">
                                {order.pricing ? (
                                    <>
                                        <div className="flex justify-between">
                                            <span>Services Subtotal</span>
                                            <span className="font-semibold text-slate-900">{formatCurrency(order.pricing.servicesSubtotal)}</span>
                                        </div>
                                        <div className="flex justify-between text-slate-500">
                                            <span>Platform Commission (15%)</span>
                                            <span>- {formatCurrency(Math.round(order.pricing.servicesSubtotal * 0.15))}</span>
                                        </div>
                                        <div className="flex justify-between text-emerald-700">
                                            <span>100% Transport Allowance</span>
                                            <span className="font-semibold">+ {formatCurrency(order.pricing.transportFee)}</span>
                                        </div>
                                        {Boolean(order.providerLateFineAmount) && (
                                            <div className="flex justify-between text-rose-600">
                                                <span>Provider Lateness Fine (10%)</span>
                                                <span className="font-semibold">- {formatCurrency(order.providerLateFineAmount || 0)}</span>
                                            </div>
                                        )}
                                        {Boolean(order.clientLateFee) && (
                                            <div className="flex justify-between text-emerald-700">
                                                <span>Client Wait Late Fee</span>
                                                <span className="font-semibold">+ {formatCurrency(order.clientLateFee || 0)}</span>
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <div className="flex justify-between">
                                        <span>Gross Booking Total</span>
                                        <span className="font-semibold text-slate-900">{formatCurrency(order.totalAmount)}</span>
                                    </div>
                                )}

                                <div className="pt-3 border-t border-slate-100 flex items-baseline justify-between">
                                    <span className="font-black text-slate-950 text-sm">Net Payout to You</span>
                                    <span className="font-black text-emerald-700 text-2xl tracking-tight">
                                        {formatCurrency(order.payoutAmount || order.pricing?.providerTotalPayout || Math.round(order.totalAmount * 0.85))}
                                    </span>
                                </div>
                            </div>

                            <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 p-3 flex items-center gap-2.5 text-xs text-emerald-900">
                                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span className="text-[11px] leading-relaxed">
                                    Funds are held safely in EazyBuka Escrow and disbursed directly upon client satisfaction.
                                </span>
                            </div>
                        </CardContent>
                    </Card>

                    {/* 2. Schedule & Delivery Logistics Card */}
                    <Card className="rounded-3xl border border-slate-200 shadow-xs bg-white">
                        <CardContent className="p-5 sm:p-6 space-y-4">
                            <h3 className="font-black text-slate-900 text-sm">Booking Logistics</h3>

                            <div className="space-y-3 text-xs">
                                <div className="flex items-start gap-3">
                                    <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                                        <Calendar className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-slate-400 text-[11px] uppercase tracking-wider font-semibold">Scheduled Date</p>
                                        <p className="font-bold text-slate-900 mt-0.5">
                                            {formatDate(order.dueDate, order.preferredDate)}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-start gap-3">
                                    <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                                        <Clock className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-slate-400 text-[11px] uppercase tracking-wider font-semibold">Time</p>
                                        <p className="font-bold text-slate-900 mt-0.5">
                                            {order.preferredTime ? `${order.preferredTime}` : "Flexible schedule"}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-start gap-3">
                                    <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                                        <MapPin className="w-4 h-4" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-slate-400 text-[11px] uppercase tracking-wider font-semibold">Customer Address</p>
                                        <p className="font-bold text-slate-900 mt-0.5 break-words">
                                            {order.location || order.address || "Address in booking notes"}
                                        </p>
                                        <a
                                            href={`https://www.google.com/maps/dir/?api=1&destination=${destinationLatLng.lat},${destinationLatLng.lng}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:text-blue-700 font-semibold mt-1"
                                        >
                                            <span>Open in Google Maps</span>
                                            <ExternalLink className="w-3 h-3" />
                                        </a>
                                    </div>
                                </div>

                                {order.notes && (
                                    <div className="p-3 rounded-2xl bg-amber-50/80 border border-amber-200/80 mt-2">
                                        <p className="text-[10px] uppercase font-bold text-amber-900 tracking-wider">Client Notes:</p>
                                        <p className="text-xs text-amber-950 mt-0.5">{order.notes}</p>
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>

                    {/* 3. Itemized Booked Services Card */}
                    <Card className="rounded-3xl border border-slate-200 shadow-xs bg-white">
                        <CardContent className="p-5 sm:p-6 space-y-3">
                            <div className="flex items-center justify-between">
                                <h3 className="font-black text-slate-900 text-sm">
                                    Booked Services ({order.services?.length || 1})
                                </h3>
                                <span className="text-xs text-slate-400 font-medium">Service Scope</span>
                            </div>

                            <div className="divide-y divide-slate-100">
                                {order.services && order.services.length > 0 ? (
                                    order.services.map((svc, idx) => (
                                        <div key={idx} className="py-2.5 flex items-center justify-between text-xs first:pt-0 last:pb-0">
                                            <div>
                                                <p className="font-bold text-slate-900">
                                                    {svc.name || svc.serviceName || svc.subServiceName || "Service Item"}
                                                </p>
                                                <p className="text-[11px] text-slate-400">
                                                    {svc.categoryName || svc.duration || "Standard duration"}
                                                </p>
                                            </div>
                                            <span className="font-bold text-slate-900">{formatCurrency(svc.price || 0)}</span>
                                        </div>
                                    ))
                                ) : (
                                    <div className="py-2.5 flex items-center justify-between text-xs">
                                        <div>
                                            <p className="font-bold text-slate-900">{order.service?.serviceName || "Service Package"}</p>
                                            <p className="text-[11px] text-slate-400">{order.service?.duration || ""}</p>
                                        </div>
                                        <span className="font-bold text-slate-900">{formatCurrency(order.totalAmount)}</span>
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* In-App Slide-over Chat Drawer with Quick Reply Chips */}
            {console.log('🔒 OrderChatDrawer locked state:', {
                isOrderLocked,
                isServiceResolved: isServiceResolved(order.orderStatus),
                hasResolvedAt: !!order.resolvedAt,
                finalLocked: isOrderLocked || isServiceResolved(order.orderStatus) || !!order.resolvedAt,
            }) ?? null}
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

            {/* Doorstep Start-OTP Verification Dialog */}
            <Dialog open={otpModalOpen} onOpenChange={setOtpModalOpen}>
                <DialogContent className="sm:max-w-md rounded-3xl p-6">
                    <DialogHeader>
                        <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 flex items-center justify-center text-amber-800 text-2xl mb-2 shadow-xs">
                            🔐
                        </div>
                        <DialogTitle className="text-center text-lg font-black text-slate-900">
                            Enter Doorstep Verification Code
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-slate-500">
                            Ask <strong className="text-slate-800">{order.userName}</strong> for the 6-digit code displayed on their app screen upon arrival at their door.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleVerifyOtpAndStart} className="space-y-4 py-3">
                        <div className="flex flex-col items-center gap-2">
                            <Input
                                autoFocus
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                maxLength={6}
                                placeholder="000000"
                                value={otpInput}
                                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                className="text-center font-mono text-3xl font-black tracking-[0.5em] w-52 h-14 border-2 border-amber-300 focus-visible:ring-amber-500 rounded-2xl bg-amber-50/50"
                            />
                            <p className="text-[11px] text-slate-400">
                                This ensures proof of arrival before starting the job.
                            </p>
                        </div>

                        <DialogFooter className="flex-col sm:flex-row gap-2 mt-4">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setOtpModalOpen(false)}
                                disabled={verifyingOtp}
                                className="w-full sm:w-auto rounded-xl"
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={verifyingOtp || otpInput.trim().length !== 6}
                                className="w-full sm:w-auto rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs"
                            >
                                {verifyingOtp ? "Verifying..." : "Verify & Start Service"}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Service Completion Photo Capture Modal */}
            <PhotoCaptureModal
                isOpen={isPhotoModalOpen}
                isProvider={true}
                onPhotosCapture={handlePhotosCapture}
                onClose={() => setIsPhotoModalOpen(false)}
            />
        </div>
    );
}

export default OrderDetailsPage;