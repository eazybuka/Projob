import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { doc, onSnapshot, Timestamp } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import { getFunctions, httpsCallable } from "firebase/functions";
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
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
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
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/components/ui/tooltip.tsx";
import { CheckCircle, Lock, AlertTriangle, KeyRound, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type {Order} from "@/pages/bookings/bookings.tsx";
import {useProviderLocationTracker} from "@/hooks/useProviderLocationTracker.ts";



// Each step maps to a Firestore orderStatus value.
const ORDER_STEPS: { status: Order["orderStatus"]; title: string }[] = [
    { status: "confirmed", title: "Order Confirmed" },
    { status: "provider_en_route", title: "Provider En Route" },
    { status: "service_started", title: "Service Started" },
    { status: "completed", title: "Service Completed" },
    { status: "approved", title: "Order Approved" },
];

// What status comes next for the provider to advance to
const NEXT_STATUS: Partial<Record<Order["orderStatus"], Order["orderStatus"]>> = {
    confirmed: "provider_en_route",
    provider_en_route: "service_started",
    service_started: "completed",
};

const NEXT_STATUS_LABEL: Partial<Record<Order["orderStatus"], string>> = {
    confirmed: "I'm On My Way",
    provider_en_route: "Start Service",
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

// Resolve the order's due day: prefer the dueDate timestamp, fall back to the
// preferred-date string the client chose at booking time.
const resolveDueDate = (order: Order): Date | null => {
    if (order.dueDate?.toDate) return order.dueDate.toDate();
    if (order.preferredDate) {
        const d = new Date(order.preferredDate);
        if (!isNaN(d.getTime())) return d;
    }
    return null;
};

// Mirrors SERVICE_START_GRACE_MS in the backend's updateOrderStatus (user repo,
// functions/src/index.ts): a provider may start a job at most this long before
// its scheduled dueDate. Keep these two in sync.
const SERVICE_START_GRACE_MS = 60 * 60 * 1000;

// The earliest instant "Start Service" is allowed: dueDate − grace. Null when the
// order has no resolvable due date (the backend fails open in that case too).
const earliestServiceStart = (order: Order): Date | null => {
    const due = resolveDueDate(order);
    if (!due) return null;
    return new Date(due.getTime() - SERVICE_START_GRACE_MS);
};

// Whether the backend would accept a service_started transition right now. Fails
// open (returns true) when there is no due date, exactly like the server gate, so
// a missing timestamp never blocks a real job.
const canStartServiceNow = (order: Order): boolean => {
    const earliest = earliestServiceStart(order);
    if (!earliest) return true;
    return Date.now() >= earliest.getTime();
};

// Tracking is only meaningful from the service's due day onward. Jobs already in
// motion stay trackable, and orders without a resolvable date aren't blocked.
const isTrackingUnlocked = (order: Order): boolean => {
    if (order.orderStatus === "provider_en_route" || order.orderStatus === "service_started") {
        return true;
    }
    const due = resolveDueDate(order);
    if (!due) return true;
    const startOfDueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate());
    return Date.now() >= startOfDueDay.getTime();
};

const STATUS_COLOR: Record<Order["orderStatus"], string> = {
    upcoming: "bg-yellow-100 text-yellow-800",
    confirmed: "bg-yellow-100 text-yellow-800",
    provider_en_route: "bg-blue-100 text-blue-800",
    service_started: "bg-purple-100 text-purple-800",
    completed: "bg-green-100 text-green-800",
    approved: "bg-emerald-100 text-emerald-800",
    disputed: "bg-red-100 text-red-800",
};

const STATUS_LABEL: Record<Order["orderStatus"], string> = {
    upcoming: "Upcoming",
    confirmed: "Confirmed",
    provider_en_route: "En Route",
    service_started: "In Progress",
    completed: "Completed",
    approved: "Approved",
    disputed: "Disputed",
};

// Human-readable toast for a successful advance, matching what the client is told.
const ADVANCE_TOAST: Partial<Record<Order["orderStatus"], string>> = {
    provider_en_route: "Client notified you're on your way.",
    service_started: "Service marked as started — client notified.",
    completed: "Marked complete. Waiting for the client to approve.",
};




function OrderDetailsPage() {
    // trackOrderId is the Firestore document ID of the order
    const { id } = useParams<{ id: string }>();
    const [order, setOrder] = useState<(Order & { statusHistory?: Record<string, Timestamp> }) | null>(null);
    const [loading, setLoading] = useState(true);
    const [updating, setUpdating] = useState(false);
    const [otpModalOpen, setOtpModalOpen] = useState(false);
    const [otpInput, setOtpInput] = useState("");
    const [verifyingOtp, setVerifyingOtp] = useState(false);

    useProviderLocationTracker(
        order,
        order?.orderStatus === "provider_en_route"
    );

    // ── Realtime listener ────────────────────────────────────────────────────
    // onSnapshot fires immediately with the current data, then again
    // every time orderStatus (or any field) changes in Firestore.
    // This is how the provider sees live status changes from the client side too.
    useEffect(() => {
        if (!id) return;

        const unsub = onSnapshot(doc(db, "orders", id), (snap) => {
            if (snap.exists()) {
                setOrder({ id: snap.id, ...snap.data() } as Order & { statusHistory?: Record<string, Timestamp> });
            }
            setLoading(false);
        });

        return () => unsub();
    }, [id]);

    // ── Advance status ───────────────────────────────────────────────────────
    const handleAdvanceStatus = async () => {
        if (!order || !id) return;

        const nextStatus = NEXT_STATUS[order.orderStatus];
        if (!nextStatus) return; // no more steps for provider

        // Intercept service_started to verify customer's 4-digit Doorstep Code
        if (nextStatus === "service_started") {
            setOtpInput("");
            setOtpModalOpen(true);
            return;
        }

        try {
            setUpdating(true);
            const functions = getFunctions();
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({ orderId: id, newStatus: nextStatus });
            // No need to update local state — the onSnapshot listener above
            // will fire automatically when Firestore updates. Confirm to the
            // provider; the client is notified server-side by updateOrderStatus.
            toast.success(ADVANCE_TOAST[nextStatus] ?? "Order updated.");
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : "";
            console.error("Failed to update order status:", message);
            toast.error(message || "Couldn't update the order. Please try again.");
        } finally {
            setUpdating(false);
        }
    };

    const handleVerifyOtpAndStart = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!order || !id) return;

        const cleanOtp = otpInput.trim();
        if (!cleanOtp) {
            toast.error("Please enter the 4-digit code provided by the customer.");
            return;
        }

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



    // ── Tracker component ────────────────────────────────────────────────────
    const OrderTracker = () => {
        const isDisputed = order?.orderStatus === "disputed";

        // A disputed order branches off `completed`: show the first four steps as
        // reached, then a red "Problem Reported" node in place of "Order Approved".
        const steps: { status: string; title: string }[] = isDisputed
            ? [...ORDER_STEPS.slice(0, 4), { status: "disputed", title: "Problem Reported" }]
            : ORDER_STEPS;
        const currentStepIndex = isDisputed
            ? steps.length - 1
            : ORDER_STEPS.findIndex((s) => s.status === order?.orderStatus);

        return (
            <div className="flex flex-col space-y-4 px-4">
                {steps.map((step, index) => {
                    const isReached = index <= currentStepIndex;
                    const isDisputeNode = step.status === "disputed";
                    const timestampForStep = order?.statusHistory?.[step.status];

                    return (
                        <div key={step.status} className="flex items-start space-x-4">
                            {/* Circle indicator */}
                            <div className="flex flex-col items-center">
                                <div
                                    className={`w-8 h-8 rounded-full flex items-center justify-center border-2 ${
                                        isDisputeNode
                                            ? "bg-red-500 border-red-500"
                                            : isReached
                                                ? "bg-green-500 border-green-500"
                                                : "bg-gray-200 border-gray-300"
                                    }`}
                                >
                                    {isDisputeNode
                                        ? <AlertTriangle className="w-5 h-5 text-white" />
                                        : isReached && <CheckCircle className="w-5 h-5 text-white" />}
                                </div>
                                {/* Connecting line */}
                                {index < steps.length - 1 && (
                                    <div
                                        className={`w-px h-12 mt-2 ${
                                            isReached ? "bg-green-500" : "bg-gray-300"
                                        }`}
                                    />
                                )}
                            </div>

                            {/* Step content */}
                            <div className="flex-1 pb-8">
                                <div className="flex flex-col space-y-1">
                                    <h4 className={`font-medium ${
                                        isDisputeNode ? "text-red-700" : isReached ? "text-gray-900" : "text-gray-500"
                                    }`}>
                                        {step.title}
                                    </h4>
                                    <p className="text-sm text-gray-500">
                                        {timestampForStep
                                            ? formatTimestamp(timestampForStep)
                                            : isReached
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

    // ── Loading state ────────────────────────────────────────────────────────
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

    const nextStatusLabel = NEXT_STATUS_LABEL[order.orderStatus];
    const nextStatus = NEXT_STATUS[order.orderStatus];
    const trackingUnlocked = isTrackingUnlocked(order);
    const dueDate = resolveDueDate(order);

    // Match the backend gate exactly: "Start Service" (service_started) is blocked
    // until dueDate − grace. Disabling the button here turns the previously silent
    // server rejection into a clear, up-front reason instead of a failed click.
    const startTooEarly = nextStatus === "service_started" && !canStartServiceNow(order);
    const earliestStart = earliestServiceStart(order);

    return (
        <div className="w-full pb-16 px-2.5 sm:px-4 md:px-6">
            <div className="py-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/bookings">My Orders</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Order Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header
                Title="Order Details"
                Buttons={
                    !trackingUnlocked ? (
                        // Before the due day, tracking is locked to avoid confusion.
                        <Tooltip>
                            <TooltipTrigger asChild>
                                {/* span wrapper so the tooltip still fires on a disabled button */}
                                <span className="inline-block">
                                    <Button
                                        variant="outline"
                                        disabled
                                        className="border-[#FFDB58] border-2 text-[#FFDB58] opacity-60"
                                    >
                                        <Lock className="mr-2 h-4 w-4" />
                                        Track Order
                                    </Button>
                                </span>
                            </TooltipTrigger>
                            <TooltipContent side="bottom">
                                Tracking opens on the service due date
                                {dueDate
                                    ? ` (${dueDate.toLocaleDateString("en-GB", { day: "numeric", month: "long" })})`
                                    : ""}
                            </TooltipContent>
                        </Tooltip>
                    ) : (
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
                                {/*
                                    CTA button to advance status.
                                    Only shown while there's a next step the provider can trigger.
                                    "approved" is triggered by the client — provider can't press it.
                                */}
                                {nextStatusLabel && (
                                    <Button
                                        className="w-full bg-blue-600 hover:bg-blue-700"
                                        onClick={handleAdvanceStatus}
                                        disabled={updating || startTooEarly}
                                    >
                                        {updating ? "Updating..." : nextStatusLabel}
                                    </Button>
                                )}
                                {/* Explain the disabled Start button so the provider isn't
                                    left guessing why it won't press — the backend would
                                    reject a start before dueDate − 15 min. */}
                                {startTooEarly && (
                                    <p className="text-center text-sm text-gray-500">
                                        You can start this service from{" "}
                                        {earliestStart
                                            ? earliestStart.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
                                            : "its scheduled time"}
                                        {earliestStart && dueDate && earliestStart.toDateString() !== new Date().toDateString()
                                            ? ` on ${earliestStart.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`
                                            : ""}
                                        .
                                    </p>
                                )}
                                {/* Once marked complete the provider can't advance further —
                                    approval is the client's to give. Say so instead of showing
                                    a dead footer with no button. */}
                                {order.orderStatus === "completed" && (
                                    <p className="text-center text-sm text-gray-500">
                                        Waiting for the client to approve. They have a short review
                                        window, after which the order auto-approves.
                                    </p>
                                )}
                                {order.orderStatus === "disputed" && (
                                    <p className="text-center text-sm text-red-600">
                                        The client reported a problem. Our team has been notified.
                                    </p>
                                )}
                                <SheetClose asChild>
                                    <Button variant="outline" className="w-full">
                                        Close
                                    </Button>
                                </SheetClose>
                            </SheetFooter>
                        </SheetContent>
                    </Sheet>
                    )
                }
            />

            {/* Dispute banner — shows the client's reason so the provider has context
                the moment they open a reported order (they also get a push). */}
            {order.orderStatus === "disputed" && (
                <div className="mb-6 flex items-start gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 lg:w-[65%]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                        The client reported a problem with this order
                        {order.disputeReason ? `: “${order.disputeReason}”` : ""}. Our team has been
                        notified and will be in touch.
                    </span>
                </div>
            )}

            {/* Escrow Settlement banner */}
            {order.orderStatus === "approved" && (
                <div className="mb-6 flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 lg:w-[65%]">
                    <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <div>
                        <p className="font-semibold">Payment Settled to Your Wallet</p>
                        <p className="text-xs text-emerald-700 mt-0.5">
                            ₦{(order.payoutAmount || Math.round(order.totalAmount * 0.95)).toLocaleString("en-NG")} has been credited to your Main Wallet. You can withdraw these funds anytime.
                        </p>
                    </div>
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
                        <p>Order Status</p>
                        <Badge className={STATUS_COLOR[order.orderStatus]}>
                            {STATUS_LABEL[order.orderStatus]}
                            {order.autoApproved && order.orderStatus === "approved" ? " (auto)" : ""}
                        </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Payment Status</p>
                        <Badge className={order.paymentStatus === "paid" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}>
                            {order.paymentStatus === "paid" ? "Paid" : "Unpaid"}
                        </Badge>
                    </div>
                    {order.startOtpVerified && (
                        <div className="flex items-center justify-between gap-2 py-4 px-2 bg-emerald-50 border border-emerald-200 shadow-sm rounded-md">
                            <p className="text-emerald-800 font-medium">Doorstep Arrival Verification</p>
                            <Badge className="bg-emerald-600 text-white flex items-center gap-1">
                                <ShieldCheck className="w-3.5 h-3.5" /> Verified
                            </Badge>
                        </div>
                    )}
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Track Order ID</p>
                        <p className="font-mono text-xs">{order.trackOrderId}</p>
                    </div>
                </div>

                {/* Row 3 — Service details */}
                <div className="flex flex-col gap-2">
                    {order.services && order.services.length > 0 ? (
                        <div className="py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md flex flex-col gap-3">
                            <div className="flex items-center justify-between border-b pb-2">
                                <p className="font-semibold text-gray-800">Booked Services ({order.services.length})</p>
                                <span className="text-xs text-muted-foreground">Itemized Order</span>
                            </div>
                            <div className="space-y-2">
                                {order.services.map((svc, idx) => (
                                    <div key={idx} className="flex items-center justify-between text-xs py-1 border-b last:border-0">
                                        <div>
                                            <p className="font-medium text-gray-900">{svc.name || svc.serviceName || svc.subServiceName || "Service Item"}</p>
                                            <p className="text-gray-500">{svc.categoryName || svc.duration || ""}</p>
                                        </div>
                                        <p className="font-semibold text-gray-800">{formatCurrency(svc.price || 0)}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                                <p>Service</p>
                                <p>{order.service?.serviceName || "—"}</p>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                                <p>Sub Category</p>
                                <p>{order.service?.subcategoryName || "—"}</p>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                                <p>Sub Service</p>
                                <p>{order.service?.subServiceName || "—"}</p>
                            </div>
                        </>
                    )}

                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Duration</p>
                        <p>{order.service?.duration || order.duration || "—"}</p>
                    </div>

                    {order.pricing ? (
                        <>
                            <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                                <p>Services Subtotal</p>
                                <p className="font-medium">{formatCurrency(order.pricing.servicesSubtotal)}</p>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                                <div>
                                    <p>Transport Allowance</p>
                                    <p className="text-[11px] text-emerald-600 font-medium">100% paid directly to you</p>
                                </div>
                                <p className="font-semibold text-emerald-700">{formatCurrency(order.pricing.transportFee)}</p>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                                <p>Total Client Paid</p>
                                <p className="font-semibold">{formatCurrency(order.totalAmount || order.pricing.grossTotal)}</p>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-4 px-2 bg-emerald-50/70 border border-emerald-200 shadow-sm rounded-md">
                                <div>
                                    <p className="font-bold text-emerald-950">Your Net Escrow Payout</p>
                                    <p className="text-[11px] text-emerald-700">85% of services + 100% transport allowance</p>
                                </div>
                                <p className="font-bold text-base text-emerald-700">
                                    {formatCurrency(order.payoutAmount || order.pricing.providerTotalPayout)}
                                </p>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                                <p>Total Client Paid</p>
                                <p className="font-semibold">{formatCurrency(order.totalAmount)}</p>
                            </div>
                            <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                                <p>Your Net Payout</p>
                                <p className="font-semibold text-emerald-700">
                                    {formatCurrency(order.payoutAmount || Math.round(order.totalAmount * 0.95))}
                                </p>
                            </div>
                        </>
                    )}

                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Due Date</p>
                        <p>
                            {formatDate(order.dueDate, order.preferredDate)}{" "}
                            {order.preferredTime ? `at ${order.preferredTime}` : ""}
                        </p>
                    </div>
                </div>

                {/* Row 4 — Client details */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Client Name</p>
                        <p>{order.userName}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Client Phone</p>
                        <p>{order.userPhone || "—"}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Service Location</p>
                        <p>{order.location || "—"}</p>
                    </div>
                </div>

                {/* Row 5 — Rating (shown once order is approved) */}
                {order.orderStatus === "approved" && (
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                            <p>Rating</p>
                            <p>{order.rating != null ? `${order.rating} / 5` : "Not yet rated"}</p>
                        </div>
                    </div>
                )}
            </div>

            {/* Doorstep Start-OTP Verification Dialog */}
            <Dialog open={otpModalOpen} onOpenChange={setOtpModalOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <div className="mx-auto w-12 h-12 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 mb-2">
                            <KeyRound className="w-6 h-6" />
                        </div>
                        <DialogTitle className="text-center text-lg font-bold">
                            Enter Doorstep Verification Code
                        </DialogTitle>
                        <DialogDescription className="text-center text-xs text-muted-foreground">
                            Ask the customer for the 4-digit security code displayed on their EasyBuka app tracking screen. This verifies your arrival before starting the service.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleVerifyOtpAndStart} className="space-y-4 py-3">
                        <div className="flex flex-col items-center gap-2">
                            <Input
                                autoFocus
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                maxLength={4}
                                placeholder="4-digit code"
                                value={otpInput}
                                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
                                className="text-center font-mono text-2xl tracking-[0.5em] w-48 h-12 border-2 border-blue-300 focus:border-blue-600"
                            />
                            <p className="text-[11px] text-muted-foreground">
                                Only the customer can see this code on their device.
                            </p>
                        </div>

                        <DialogFooter className="flex-col sm:flex-row gap-2 mt-4">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setOtpModalOpen(false)}
                                disabled={verifyingOtp}
                                className="w-full sm:w-auto"
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={verifyingOtp || otpInput.trim().length !== 4}
                                className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700"
                            >
                                {verifyingOtp ? "Verifying..." : "Verify & Start Service"}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
}

export default OrderDetailsPage;