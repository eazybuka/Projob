import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { doc, onSnapshot, Timestamp } from "firebase/firestore";
import { db, functions } from "@/config/firebase";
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
                    <p className="text-sm text-emerald-800 font-semibold mb-2.5 flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping inline-block" />
                        Your provider is on the way — live location
                    </p>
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

            {/* Doorstep Start-OTP verification card */}
            {(order.orderStatus === "confirmed" || order.orderStatus === "provider_en_route") && order.startOtp && (
                <div className="mb-6 lg:w-[65%] rounded-xl border-2 border-amber-300 bg-gradient-to-r from-amber-50 to-yellow-50 p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-4">
                        <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-full bg-amber-200 text-amber-900 flex items-center justify-center font-bold text-lg shrink-0">
                                🔐
                            </div>
                            <div>
                                <h4 className="text-sm font-bold text-gray-900">Doorstep Verification Code</h4>
                                <p className="text-xs text-gray-600 mt-0.5">
                                    Share this 4-digit code with <span className="font-semibold text-gray-800">{order.providerName || "your provider"}</span> when they arrive at your door to verify their presence and start the job.
                                </p>
                            </div>
                        </div>
                        <div className="bg-white border-2 border-amber-400 rounded-xl px-4 py-2 shadow-sm text-center shrink-0">
                            <span className="font-mono text-2xl font-black tracking-widest text-amber-900">{order.startOtp}</span>
                            <p className="text-[10px] text-amber-700 font-medium uppercase tracking-wider mt-0.5">Start Code</p>
                        </div>
                    </div>
                </div>
            )}

            {order.startOtpVerified && (
                <div className="mb-6 lg:w-[65%] rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 flex items-center gap-2 text-xs font-medium text-emerald-800">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Doorstep verification confirmed: service started securely with verified code.</span>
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

                {/* Row 3 — Service details & Itemized Breakdown */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Service Category</p>
                        <p>{order.service?.serviceName || "—"}</p>
                    </div>
                    {order.services && order.services.length > 0 ? (
                        <div className="py-3 px-3 bg-[#FFFEF9] shadow-sm rounded-md">
                            <p className="font-medium text-xs uppercase tracking-wider text-gray-500 mb-2">Booked Items ({order.services.length})</p>
                            <div className="space-y-2 divide-y divide-gray-100">
                                {order.services.map((item, idx) => (
                                    <div key={idx} className="flex justify-between items-center pt-1.5 text-xs">
                                        <div>
                                            <p className="font-semibold text-gray-800">{item.subServiceName || item.serviceName || "Service Item"}</p>
                                            <p className="text-gray-500 text-[11px]">{[item.subcategoryName || item.serviceName, item.duration].filter(Boolean).join(" • ")}</p>
                                        </div>
                                        <span className="font-medium text-gray-900">{formatCurrency(item.price)}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                            <p>Sub Category</p>
                            <p>{order.service?.subServiceName || order.service?.subcategoryName || "—"}</p>
                        </div>
                    )}

                    {/* Financial Summary breakdown */}
                    {order.pricing && (
                        <div className="p-3 bg-[#FFFDF5] border border-amber-100 rounded-md text-xs space-y-1.5">
                            <div className="flex justify-between text-gray-600">
                                <span>Services Subtotal:</span>
                                <span>{formatCurrency(order.pricing.servicesSubtotal)}</span>
                            </div>
                            <div className="flex justify-between text-gray-600">
                                <span>Transport Allowance:</span>
                                <span>{formatCurrency(order.pricing.transportFee)}</span>
                            </div>
                            <div className="flex justify-between text-gray-600">
                                <span>VAT (7.5%):</span>
                                <span>{formatCurrency(order.pricing.vatAmount)}</span>
                            </div>
                            <div className="border-t border-amber-200 pt-1.5 flex justify-between font-bold text-sm text-gray-900">
                                <span>Total Paid:</span>
                                <span>{formatCurrency(order.pricing.grossTotal || order.totalAmount)}</span>
                            </div>
                        </div>
                    )}

                    {!order.pricing && (
                        <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                            <p>Total Price</p>
                            <p className="font-semibold">{formatCurrency(order.totalAmount)}</p>
                        </div>
                    )}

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
