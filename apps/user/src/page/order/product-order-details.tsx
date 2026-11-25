import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "@/lib/callable";
import { db, functions } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import {
    type ProductOrder,
    ORDER_STATUS_LABEL,
    buyerCancelMode,
    cancelSummary,
    formatDeadline,
    toMillis,
} from "@easybuka/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
    Truck,
    Package,
    CheckCircle2,
    Clock,
    MapPin,
    MessageSquare,
    AlertTriangle,
    KeyRound,
    PhoneCall,
    Printer,
    Star,
    Copy,
} from "lucide-react";
import { toast } from "sonner";
import { ProductReviewModal } from "./components/ProductReviewModal";
import { ReportDisputeModal } from "./components/ReportDisputeModal";
import { TeamStatusCard } from "./components/team-status-card";
import { OrderTimeline } from "./components/order-timeline";
import { CancelOrderModal } from "./components/cancel-order-modal";
import { ReturnCard } from "./components/return-card";

export default function ProductOrderDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();

    const [order, setOrder] = useState<ProductOrder | null>(null);
    // Delivery PIN lives in a buyer-only doc so the seller can never read it.
    const [deliveryPin, setDeliveryPin] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [confirming, setConfirming] = useState(false);
    const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
    const [isDisputeModalOpen, setIsDisputeModalOpen] = useState(false);
    const [reviewProductId, setReviewProductId] = useState<string | undefined>(undefined);
    const [cancelDialog, setCancelDialog] = useState<"instant" | "request" | null>(null);
    const [disputeCategory, setDisputeCategory] = useState<string | undefined>(undefined);

    useEffect(() => {
        if (!id) return;

        const orderRef = doc(db, "product_orders", id);
        const unsub = onSnapshot(
            orderRef,
            (snap) => {
                if (snap.exists()) {
                    setOrder({ id: snap.id, ...(snap.data() as Omit<ProductOrder, "id">) });
                } else {
                    toast.error("Order not found");
                }
                setLoading(false);
            },
            (error) => {
                console.error("Error listening to product order:", error);
                setLoading(false);
            }
        );

        return () => unsub();
    }, [id]);

    useEffect(() => {
        if (!id) return;
        const unsub = onSnapshot(
            doc(db, "productOrderSecrets", id),
            (snap) => setDeliveryPin(snap.exists() ? (snap.data().deliveryPin as string) : null),
            (error) => console.warn("Could not load delivery PIN:", error)
        );
        return () => unsub();
    }, [id]);

    const handleConfirmReceipt = async () => {
        if (!order || !id) return;
        if (!window.confirm("Confirm that you have received and checked all the items? If something's wrong later, you can still return it within the return window.")) {
            return;
        }

        setConfirming(true);
        try {
            // The server checks the order is ours and paid, then releases escrow to the seller.
            const confirmFn = httpsCallable<{ orderId: string }, { success: boolean; payoutAmount: number; released: boolean }>(
                functions,
                "confirmProductOrderReceived"
            );
            const res = await confirmFn({ orderId: id });

            toast.success(res.data.released
                ? "Delivery confirmed! Payment has been released to the seller."
                : "Delivery confirmed! If anything's wrong, you can still return it.");
            setTimeout(() => {
                setIsReviewModalOpen(true);
            }, 600);
        } catch (error: any) {
            console.error("Error confirming delivery:", error);
            toast.error(error.message || "Failed to confirm delivery");
        } finally {
            setConfirming(false);
        }
    };

    const handleCopyTracking = (code: string) => {
        navigator.clipboard.writeText(code);
        toast.success("Tracking number copied to clipboard!");
    };

    const handleChatSeller = () => {
        if (!order) return;
        navigate(`/messages?recipientId=${order.providerId}&orderId=${order.id}`);
    };

    const handleReportDispute = (category?: string) => {
        setDisputeCategory(category);
        setIsDisputeModalOpen(true);
    };

    if (loading) {
        return (
            <div className="w-full max-w-4xl mx-auto px-4 py-8 space-y-6">
                <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
                <div className="h-64 bg-slate-100 rounded-3xl animate-pulse" />
            </div>
        );
    }

    if (!order) {
        return (
            <div className="w-full max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
                <Package className="w-16 h-16 text-gray-300 mx-auto" />
                <h2 className="text-xl font-black text-gray-900">Order Not Found</h2>
                <Button onClick={() => navigate("/marketplace")} className="bg-[#FFDB58] text-gray-950 font-bold">
                    Back to Marketplace
                </Button>
            </div>
        );
    }

    // Order lifecycle (spec 0009): what's happening now, its deadline, and what the buyer may do.
    const status = order.deliveryStatus;
    const ms = (v: unknown) => toMillis(v);
    const shipBy = ms(order.shipBy);
    const cancelMode = buyerCancelMode(status, shipBy, order.cancellationRequest?.status === "pending");
    const deliverBy = ms(order.deliverBy);
    const notReceivedOpen = status === "dispatched" && deliverBy !== null && Date.now() >= deliverBy;
    const pinUseful = ["order_placed", "confirmed", "processing", "dispatched", "delivery_claimed", "ready_for_pickup"].includes(status);
    const canConfirm = ["dispatched", "delivery_claimed", "ready_for_pickup"].includes(status);
    const canDispute = ["confirmed", "processing", "dispatched", "delivery_claimed", "ready_for_pickup"].includes(status);
    const headline: Record<string, string> = {
        awaiting_team: "The seller starts on your order once your team is full.",
        order_placed: ms(order.acceptBy)
            ? `Waiting for ${order.providerName} to confirm by ${formatDeadline(ms(order.acceptBy)!)}. If they don't, you're refunded automatically.`
            : `Waiting for ${order.providerName} to confirm your order.`,
        confirmed: shipBy
            ? Date.now() >= shipBy
                ? `${order.providerName} was due to ship by ${formatDeadline(shipBy)}. You can cancel for a full refund, or keep waiting.`
                : `${order.providerName} is preparing your order. ${order.deliveryOption === "pickup" ? "Ready to collect" : "Ships"} by ${formatDeadline(shipBy)}.`
            : "The seller is preparing your order.",
        dispatched: notReceivedOpen
            ? "It should have arrived by now. If it hasn't, tell us and EazyBuka support will step in. Your payment stays held."
            : `On its way with ${order.trackingInfo?.courierName || "the courier"}${deliverBy ? `. Should arrive by ${formatDeadline(deliverBy)}` : ""}.`,
        delivery_claimed: ms(order.autoCompleteAt)
            ? `The seller says it was delivered. Confirm it, or report a problem before ${formatDeadline(ms(order.autoCompleteAt)!)}, when it completes automatically.`
            : "The seller says it was delivered. Please confirm or report a problem.",
        ready_for_pickup: ms(order.pickupBy)
            ? `Ready to collect from ${order.providerName} by ${formatDeadline(ms(order.pickupBy)!)}. Give your delivery PIN when you collect it.`
            : `Ready to collect from ${order.providerName}.`,
        delivered: ms(order.returnWindowEndsAt)
            ? `Delivered. You can return it until ${formatDeadline(ms(order.returnWindowEndsAt)!)}; the seller is paid after that.`
            : "Delivered.",
        return_requested: `You asked to return it (${order.returnRequest?.label?.toLowerCase() || "return"}). Waiting for the seller.`,
        return_accepted: "Return accepted. Send it back and mark it as sent.",
        return_shipped: "On its way back to the seller. You're refunded once it arrives.",
        returned: "Returned and refunded.",
        completed: "Order completed and the payment released to the seller.",
        disputed: "Your payment is held while EazyBuka support reviews the problem you reported.",
        cancelled: cancelSummary(order),
    };
    headline.processing = headline.confirmed;

    return (
        <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/dashboard">Home</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/order">Orders</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage>Order #{order.orderNumber}</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            {/* HEADER */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs">
                <div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-xl sm:text-2xl font-black text-gray-950 tracking-tight">
                            Order #{order.orderNumber}
                        </h1>
                        <Badge
                            className={`font-black text-xs ${
                                order.deliveryStatus === "completed" || order.deliveryStatus === "delivered"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : order.deliveryStatus === "disputed"
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-amber-100 text-amber-900"
                            }`}
                        >
                            {(ORDER_STATUS_LABEL[order.deliveryStatus] || order.deliveryStatus.replace(/_/g, " ")).toUpperCase()}
                        </Badge>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                        Seller: <strong className="text-gray-900 font-bold">{order.providerName}</strong> • Escrow Status:{" "}
                        <strong className="text-emerald-700 capitalize font-bold">
                            {order.paymentStatus.replace("_", " ")}
                        </strong>
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => window.print()}
                        className="text-xs font-bold rounded-xl h-10 border-slate-200 hover:bg-slate-50 cursor-pointer"
                        title="Print Tax Invoice / Receipt"
                    >
                        <Printer className="w-4 h-4 mr-1.5 text-gray-600" />
                        Print Receipt
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleChatSeller}
                        className="text-xs font-bold rounded-xl h-10 border-slate-200 cursor-pointer"
                    >
                        <MessageSquare className="w-4 h-4 mr-1.5 text-amber-600" />
                        Message Seller
                    </Button>
                </div>
            </div>

            {/* DELIVERY PIN CARD (High Trust Security Feature) */}
            {pinUseful && (
                <div className="p-5 sm:p-6 rounded-3xl bg-linear-to-r from-amber-500/15 via-yellow-400/10 to-amber-500/5 border border-amber-300 shadow-sm space-y-3">
                    <div className="flex items-start justify-between">
                        <div className="space-y-1">
                            <div className="flex items-center gap-2 text-amber-950">
                                <KeyRound className="w-5 h-5 text-amber-600" />
                                <h3 className="font-black text-sm sm:text-base">
                                    Your 4-Digit Delivery Confirmation PIN
                                </h3>
                            </div>
                            <p className="text-xs text-amber-900/80 max-w-xl">
                                Provide this code to the courier or seller <strong>ONLY after</strong> you have physically received and inspected your package.
                            </p>
                        </div>

                        {/* PIN BOX */}
                        <div className="px-5 py-2.5 rounded-2xl bg-gray-950 text-[#FFDB58] font-black text-2xl tracking-widest shadow-md">
                            {deliveryPin || order.deliveryPin || "----"}
                        </div>
                    </div>
                </div>
            )}

            {/* WHERE THE ORDER IS, WITH REAL DATES (spec 0009) */}
            <div className="p-5 sm:p-7 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100">
                    <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-400 to-[#FFDB58] text-gray-950 flex items-center justify-center shrink-0">
                            <Truck className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="font-black text-base text-gray-950 tracking-tight">{ORDER_STATUS_LABEL[status] || status}</h3>
                            <p className="text-xs text-gray-600 mt-0.5 max-w-xl">{headline[status] || ""}</p>
                        </div>
                    </div>
                    {order.trackingInfo?.trackingNumber && (
                        <div className="flex items-center gap-2 bg-slate-50 p-1.5 pl-3 rounded-2xl border border-slate-200 self-start">
                            <span className="text-[11px] font-mono font-bold text-gray-700">{order.trackingInfo.trackingNumber}</span>
                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleCopyTracking(order.trackingInfo!.trackingNumber!)}
                                className="h-7 px-2 text-[10px] font-bold text-amber-800 hover:bg-amber-100/60 rounded-xl cursor-pointer"
                            >
                                <Copy className="w-3 h-3 mr-1" /> Copy
                            </Button>
                        </div>
                    )}
                </div>
                <OrderTimeline order={order} />
            </div>

            {/* A cancellation request waiting on the seller */}
            {order.cancellationRequest?.status === "pending" && (status === "confirmed" || status === "processing") && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-xs text-amber-950">
                    <Clock className="w-5 h-5 text-amber-600 shrink-0" />
                    <p>
                        <strong>You asked to cancel.</strong> The seller can approve it or ship the order.
                        {ms(order.cancelRespondBy) ? ` If they don't answer by ${formatDeadline(ms(order.cancelRespondBy)!)}, it's cancelled and refunded.` : ""}
                    </p>
                </div>
            )}
            {order.cancellationRequest?.status === "refused" && status !== "cancelled" && (
                <p className="text-xs text-gray-600 bg-slate-50 border border-slate-200 rounded-2xl p-3">
                    The seller shipped your order instead of cancelling it. If there's a problem when it arrives, you can report it here.
                </p>
            )}

            {/* Cancelled: why, and where the money went */}
            {status === "cancelled" && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-gray-700 space-y-1">
                    <p className="font-black text-gray-900">Order cancelled</p>
                    <p>{cancelSummary(order)}</p>
                    {(order.refundAmount || 0) > 0 && (
                        <p>
                            ₦{(order.refundAmount || 0).toLocaleString("en-NG")}{" "}
                            {order.refundMethod === "card"
                                ? order.refundStatus === "refunded"
                                    ? "was refunded to your card."
                                    : "is on its way back to your card (your bank may take a few days)."
                                : "was refunded to your EazyBuka wallet."}
                            {order.sellerKeptFee ? ` The ₦${order.sellerKeptFee.toLocaleString("en-NG")} delivery fee went to the seller for the delivery attempts.` : ""}
                        </p>
                    )}
                </div>
            )}

            {/* COURIER & LIVE DISPATCH DETAILS */}
            {(order.trackingInfo?.trackingNumber || order.trackingInfo?.courierName || order.trackingInfo?.riderPhone) && (
                <div className="p-5 sm:p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-amber-100 flex items-center justify-center text-amber-800 shrink-0">
                                <Truck className="w-5 h-5" />
                            </div>
                            <div>
                                <h4 className="text-xs sm:text-sm font-black text-gray-900">
                                    Courier: {order.trackingInfo?.courierName || "Designated Delivery Carrier"}
                                </h4>
                                <p className="text-[11px] text-gray-500">
                                    Dispatched {order.trackingInfo?.dispatchDate ? new Date(order.trackingInfo.dispatchDate).toLocaleDateString() : "recently"}
                                </p>
                            </div>
                        </div>

                        {order.trackingInfo?.trackingNumber && (
                            <div className="flex items-center gap-2">
                                <div className="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-mono font-bold text-gray-800">
                                    {order.trackingInfo.trackingNumber}
                                </div>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleCopyTracking(order.trackingInfo!.trackingNumber!)}
                                    className="h-8 rounded-lg text-xs cursor-pointer"
                                >
                                    <Copy className="w-3.5 h-3.5 mr-1" /> Copy
                                </Button>
                            </div>
                        )}
                    </div>

                    {/* Dispatch Rider Details if provided */}
                    {(order.trackingInfo?.riderName || order.trackingInfo?.riderPhone) && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-2xl bg-amber-50/60 border border-amber-200/80">
                            <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-xl bg-[#FFDB58] text-gray-950 flex items-center justify-center font-bold text-xs shrink-0">
                                    <PhoneCall className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="text-xs font-bold text-gray-900">
                                        Rider: {order.trackingInfo.riderName || "Assigned Courier Driver"}
                                    </p>
                                    {order.trackingInfo.riderPhone && (
                                        <p className="text-[11px] font-mono text-gray-600 font-semibold">
                                            {order.trackingInfo.riderPhone}
                                        </p>
                                    )}
                                </div>
                            </div>

                            {order.trackingInfo.riderPhone && (
                                <a
                                    href={`tel:${order.trackingInfo.riderPhone}`}
                                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-950 hover:bg-black text-white text-xs font-bold transition-colors cursor-pointer w-full sm:w-auto"
                                >
                                    <PhoneCall className="w-3.5 h-3.5" />
                                    <span>Call Rider</span>
                                </a>
                            )}
                        </div>
                    )}

                    {order.trackingInfo?.dispatchNotes && (
                        <p className="text-xs text-gray-500 italic bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <strong>Dispatch Notes:</strong> {order.trackingInfo.dispatchNotes}
                        </p>
                    )}
                </div>
            )}

            {/* DELIVERED (the seller says): confirm or report before it completes */}
            {status === "delivery_claimed" && (
                <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 flex items-start gap-3">
                    <Clock className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                    <div className="text-xs text-blue-900 space-y-1.5">
                        <p className="font-bold">Check your items</p>
                        <p className="text-blue-800/80">
                            {order.providerName} marked this order delivered
                            {order.deliveryNote ? ` ("${order.deliveryNote}")` : ""}. Your payment is released to them
                            {ms(order.autoCompleteAt) ? ` on ${formatDeadline(ms(order.autoCompleteAt)!)}` : " in 72 hours"} unless you report a problem.
                        </p>
                        {order.deliveryPhotoUrl && (
                            <a href={order.deliveryPhotoUrl} target="_blank" rel="noreferrer" className="inline-block">
                                <img src={order.deliveryPhotoUrl} alt="Delivery photo" className="w-24 h-24 rounded-xl object-cover border border-blue-200" />
                            </a>
                        )}
                    </div>
                </div>
            )}

            {(order.failedAttempts || 0) > 0 && status === "dispatched" && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-3">
                    <PhoneCall className="w-5 h-5 text-rose-600 shrink-0" />
                    <p>
                        <strong>A delivery attempt failed.</strong> Please call or message the seller to arrange delivery. After another failed
                        attempt the order is cancelled and the delivery fee isn't refunded.
                    </p>
                </div>
            )}

            {/* ITEMS & SUMMARY */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                {/* ITEMS LIST */}
                <div className="p-5 sm:p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-4">
                    <h3 className="font-extrabold text-sm text-gray-950">
                        Purchased Items ({order.items.length})
                    </h3>

                    <div className="space-y-3">
                        {order.items.map((it, idx) => (
                            <div key={idx} className="flex items-start gap-3 text-xs pb-3 border-b border-slate-100 last:border-0 last:pb-0">
                                <img
                                    src={it.thumbnailUrl || "/placeholder-product.png"}
                                    alt={it.title}
                                    className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                                />
                                <div className="flex-1 min-w-0">
                                    <h4 className="font-bold text-gray-900 truncate">{it.title}</h4>
                                    {it.variantTitle && (
                                        <span className="text-[10px] text-gray-500">
                                            Variant: {it.variantTitle}
                                        </span>
                                    )}
                                    <div className="flex justify-between items-center text-gray-500 mt-1">
                                        <span>Qty: {it.quantity}</span>
                                        <span className="font-black text-gray-900">
                                            ₦{Number(it.totalPrice).toLocaleString("en-NG")}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="space-y-1.5 pt-3 border-t border-slate-100 text-xs">
                        <div className="flex justify-between text-gray-600">
                            <span>Subtotal</span>
                            <span className="font-bold text-gray-900">₦{order.subtotal.toLocaleString("en-NG")}</span>
                        </div>
                        <div className="flex justify-between text-gray-600">
                            <span>Delivery Fee</span>
                            <span className="font-bold text-gray-900">₦{order.shippingFee.toLocaleString("en-NG")}</span>
                        </div>
                        <div className="flex justify-between text-sm font-black text-gray-950 pt-2 border-t border-slate-200">
                            <span>Total Paid (Escrow)</span>
                            <span className="text-[#c28e00]">₦{order.totalAmount.toLocaleString("en-NG")}</span>
                        </div>
                    </div>
                </div>

                {/* RECIPIENT & ACTIONS */}
                <div className="space-y-5">
                    <div className="p-5 sm:p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-3">
                        <h3 className="font-extrabold text-sm text-gray-950 flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-emerald-600" />
                            <span>Destination & Contact</span>
                        </h3>
                        <div className="text-xs text-gray-700 space-y-1">
                            <p className="font-bold text-gray-900">{order.shippingAddress.fullName}</p>
                            <p>{order.shippingAddress.phone}</p>
                            {order.deliveryOption === "standard_delivery" ? (
                                <p className="text-gray-500">
                                    {order.shippingAddress.street}, {order.shippingAddress.city}, {order.shippingAddress.state}
                                </p>
                            ) : (
                                <Badge className="bg-blue-50 text-blue-700 border-blue-200">
                                    In-Store Pickup
                                </Badge>
                            )}
                        </div>
                    </div>

                    {/* TEAM ORDER (spec 0009): progress and the invite link */}
                    {order.groupBuyId && <TeamStatusCard groupId={String(order.groupBuyId)} />}

                    {/* WHAT YOU CAN DO NOW (spec 0009 lifecycle) */}
                    {["delivered", "return_requested", "return_accepted", "return_shipped", "returned"].includes(status) ? (
                        <ReturnCard
                            order={order}
                            onReview={() => {
                                setReviewProductId(order.items[0]?.productId);
                                setIsReviewModalOpen(true);
                            }}
                        />
                    ) : status === "completed" ? (
                        <div className="p-5 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-3">
                            <div className="flex items-center gap-3 text-emerald-800 bg-emerald-50/80 p-3.5 rounded-2xl border border-emerald-200">
                                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                                <div>
                                    <p className="text-xs font-black">Order Completed</p>
                                    <p className="text-[11px] text-emerald-700">Funds safely released from escrow to {order.providerName}.</p>
                                </div>
                            </div>

                            <Button
                                onClick={() => {
                                    setReviewProductId(order.items[0]?.productId);
                                    setIsReviewModalOpen(true);
                                }}
                                className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs sm:text-sm h-12 rounded-2xl shadow-xs cursor-pointer flex items-center justify-center gap-2"
                            >
                                <Star className="w-4 h-4 fill-current text-amber-600" />
                                <span>Leave a Verified Review</span>
                            </Button>
                        </div>
                    ) : canConfirm || canDispute || cancelMode === "instant" || cancelMode === "request" ? (
                        <div className="p-5 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-3">
                            {canConfirm && (
                                <Button
                                    onClick={handleConfirmReceipt}
                                    disabled={confirming}
                                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm h-12 rounded-2xl shadow-md cursor-pointer"
                                >
                                    <CheckCircle2 className="w-4 h-4 mr-2" />
                                    {confirming ? "Confirming..." : "I've Received It"}
                                </Button>
                            )}

                            {notReceivedOpen && (
                                <Button
                                    onClick={() => handleReportDispute("not_received")}
                                    variant="outline"
                                    className="w-full border-rose-300 text-rose-700 hover:bg-rose-50 font-black text-xs sm:text-sm h-11 rounded-2xl cursor-pointer"
                                >
                                    <AlertTriangle className="w-4 h-4 mr-2" />
                                    Not Received
                                </Button>
                            )}

                            {(cancelMode === "instant" || cancelMode === "request") && (
                                <Button
                                    onClick={() => setCancelDialog(cancelMode)}
                                    variant="outline"
                                    className="w-full border-slate-300 text-gray-800 hover:bg-slate-50 font-bold text-xs sm:text-sm h-11 rounded-2xl cursor-pointer"
                                >
                                    {cancelMode === "instant" ? "Cancel Order" : "Ask to Cancel"}
                                </Button>
                            )}

                            {canDispute && (
                                <button
                                    onClick={() => handleReportDispute()}
                                    className="w-full text-center text-xs text-rose-600 hover:text-rose-700 font-bold hover:underline cursor-pointer"
                                >
                                    Report an Issue / Open Dispute
                                </button>
                            )}
                        </div>
                    ) : null}
                </div>
            </div>

            {cancelDialog && <CancelOrderModal order={order} mode={cancelDialog} onClose={() => setCancelDialog(null)} />}

            {/* Product Review Modal */}
            <ProductReviewModal
                isOpen={isReviewModalOpen}
                onClose={() => setIsReviewModalOpen(false)}
                order={order}
                initialProductId={reviewProductId}
            />

            {/* Custom Aesthetic Dispute Modal */}
            <ReportDisputeModal
                isOpen={isDisputeModalOpen}
                onClose={() => setIsDisputeModalOpen(false)}
                order={order}
                initialCategory={disputeCategory}
            />
        </div>
    );
}
