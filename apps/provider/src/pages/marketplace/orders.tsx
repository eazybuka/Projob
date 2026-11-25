import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { db, functions } from "@/config/firebase";
import { httpsCallable } from "@/lib/callable";
import { useAuth } from "@/context/auth-context";
import {
    type ProductOrder,
    ORDER_STATUS_LABEL,
    RUNNING_DEADLINE,
    cancelSummary,
    formatDeadline,
    toMillis,
} from "@easybuka/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Truck,
    Package,
    ShieldCheck,
    Clock,
    CheckCircle2,
    MapPin,
    Phone,
    MessageSquare,
    KeyRound,
    AlertCircle,
    Search,
    RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { DispatchOrderModal } from "@/components/modals/DispatchOrderModal";
import { VerifyDeliveryPinModal } from "@/components/modals/VerifyDeliveryPinModal";
import { DeadlineChip, DeclineOrderModal, type NoteStep, OrderNoteModal } from "@/components/modals/OrderStepModals";

/** What the running deadline means, per state, for the seller. */
const DEADLINE_LABEL: Record<string, string> = {
    order_placed: "Accept by",
    confirmed: "Ship by",
    processing: "Ship by",
    dispatched: "Arrives by",
    delivery_claimed: "Completes",
    ready_for_pickup: "Collect by",
    // Returns window (spec 0009 Phase 3)
    delivered: "Paid",
    return_requested: "Answer by",
    return_accepted: "Buyer sends by",
    return_shipped: "Confirm by",
};

const RETURN_TAB = ["return_requested", "return_accepted", "return_shipped", "returned"];

/** The seller has something to do: accept, ship, mark ready, mark delivered, or answer a return. */
const needsAction = (o: ProductOrder) =>
    ["order_placed", "confirmed", "processing", "dispatched", "return_requested", "return_shipped"].includes(o.deliveryStatus);

/** The order's running deadline in ms (or Infinity, so it sorts last). */
const deadlineOf = (o: ProductOrder) => {
    const field = RUNNING_DEADLINE[o.deliveryStatus];
    const at = field ? toMillis((o as unknown as Record<string, unknown>)[field]) : null;
    // A buyer's cancellation request is more urgent than the order's own deadline.
    const request = o.cancellationRequest?.status === "pending" ? toMillis(o.cancelRespondBy) : null;
    return Math.min(at ?? Infinity, request ?? Infinity);
};

export default function ProviderOrdersPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const [orders, setOrders] = useState<ProductOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<string>("action");
    const [searchQuery, setSearchQuery] = useState("");
    const [processingId, setProcessingId] = useState<string | null>(null);
    const [dispatchOrder, setDispatchOrder] = useState<ProductOrder | null>(null);
    const [verifyPinOrder, setVerifyPinOrder] = useState<ProductOrder | null>(null);
    const [declineOrder, setDeclineOrder] = useState<ProductOrder | null>(null);
    const [noteStep, setNoteStep] = useState<{ order: ProductOrder; step: NoteStep } | null>(null);

    useEffect(() => {
        if (!user?.uid) {
            setOrders([]);
            setLoading(false);
            return;
        }

        const ordersRef = collection(db, "product_orders");
        const q = query(ordersRef, where("providerId", "==", user.uid));

        const unsub = onSnapshot(
            q,
            (snap) => {
                const list: ProductOrder[] = snap.docs
                    .map((d) => ({
                        id: d.id,
                        ...(d.data() as Omit<ProductOrder, "id">),
                    }))
                    // Card checkouts still waiting on (or abandoned at) Paystack aren't real orders yet.
                    .filter((o) => o.paymentStatus !== "awaiting_payment" && o.paymentStatus !== "payment_failed");
                // Sort newest first
                list.sort((a, b) => {
                    const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
                    const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
                    return timeB - timeA;
                });
                setOrders(list);
                setLoading(false);
            },
            (error) => {
                console.error("ProviderOrders: error fetching orders:", error);
                setLoading(false);
            }
        );

        return () => unsub();
    }, [user?.uid]);

    // Accept: the server sets the ship-by date from your handling days and tells the buyer.
    const handleAcceptOrder = async (orderId: string) => {
        setProcessingId(orderId);
        try {
            const result = await httpsCallable<{ orderId: string }, { shipBy: number }>(functions, "acceptProductOrder")({ orderId });
            toast.success(`Order accepted. Ship it by ${formatDeadline(result.data.shipBy)}.`);
        } catch (error) {
            console.error("Error accepting order:", error);
            toast.error((error as Error)?.message || "Failed to accept order");
        } finally {
            setProcessingId(null);
        }
    };

    const handleChatBuyer = (order: ProductOrder) => {
        navigate(`/messages?recipientId=${order.buyerId}&orderId=${order.id}`);
    };

    // Filter orders
    const filteredOrders = orders.filter((o) => {
        const matchesQuery =
            o.orderNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
            o.buyerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
            o.items.some((it) => it.title.toLowerCase().includes(searchQuery.toLowerCase()));

        if (activeTab === "all") return matchesQuery;
        if (activeTab === "action") return matchesQuery && needsAction(o);
        if (activeTab === "new") return matchesQuery && o.deliveryStatus === "order_placed";
        if (activeTab === "processing") return matchesQuery && (o.deliveryStatus === "confirmed" || o.deliveryStatus === "processing");
        if (activeTab === "dispatched") return matchesQuery && ["dispatched", "delivery_claimed", "ready_for_pickup"].includes(o.deliveryStatus);
        if (activeTab === "completed") return matchesQuery && (o.deliveryStatus === "completed" || o.deliveryStatus === "delivered");
        if (activeTab === "returns") return matchesQuery && RETURN_TAB.includes(o.deliveryStatus);
        if (activeTab === "cancelled") return matchesQuery && o.deliveryStatus === "cancelled";
        if (activeTab === "disputed") return matchesQuery && o.deliveryStatus === "disputed";
        // Team orders (spec 0009): paid, but not to ship until the team fills.
        if (activeTab === "team") return matchesQuery && o.deliveryStatus === "awaiting_team";
        return matchesQuery;
    });
    // The action queue is sorted by deadline, soonest first (spec 0009).
    if (activeTab === "action") filteredOrders.sort((a, b) => deadlineOf(a) - deadlineOf(b));

    return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-black text-gray-950 tracking-tight flex items-center gap-2.5">
                        <Truck className="w-7 h-7 text-amber-600" />
                        <span>Marketplace Order Fulfillment</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                        Track customer orders, dispatch items, and verify delivery PINs to unlock escrow payouts.
                    </p>
                </div>

                <Button
                    onClick={() => navigate("/marketplace/products")}
                    variant="outline"
                    className="font-bold text-xs h-10 rounded-xl border-slate-200"
                >
                    <Package className="w-4 h-4 mr-1.5 text-amber-600" />
                    Manage Inventory
                </Button>
            </div>

            {/* STATUS FILTER TABS */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none border-b border-slate-200">
                {[
                    { id: "action", label: "Action needed", count: orders.filter(needsAction).length },
                    { id: "all", label: "All Orders", count: orders.length },
                    { id: "new", label: "New (Unprocessed)", count: orders.filter((o) => o.deliveryStatus === "order_placed").length },
                    { id: "processing", label: "Preparing", count: orders.filter((o) => o.deliveryStatus === "confirmed" || o.deliveryStatus === "processing").length },
                    { id: "dispatched", label: "Shipped / Ready", count: orders.filter((o) => ["dispatched", "delivery_claimed", "ready_for_pickup"].includes(o.deliveryStatus)).length },
                    { id: "completed", label: "Delivered", count: orders.filter((o) => o.deliveryStatus === "completed" || o.deliveryStatus === "delivered").length },
                    { id: "returns", label: "Returns", count: orders.filter((o) => RETURN_TAB.includes(o.deliveryStatus) && o.deliveryStatus !== "returned").length },
                    { id: "cancelled", label: "Cancelled", count: orders.filter((o) => o.deliveryStatus === "cancelled").length },
                    { id: "disputed", label: "Disputed", count: orders.filter((o) => o.deliveryStatus === "disputed").length },
                    { id: "team", label: "Waiting for team", count: orders.filter((o) => o.deliveryStatus === "awaiting_team").length },
                ].map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`py-3 px-4 text-xs font-bold whitespace-nowrap border-b-2 transition-all cursor-pointer flex items-center gap-1.5 ${
                            activeTab === tab.id
                                ? "border-amber-500 text-amber-900 font-black"
                                : "border-transparent text-gray-500 hover:text-gray-900"
                        }`}
                    >
                        <span>{tab.label}</span>
                        {tab.count > 0 && (
                            <span
                                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                                    activeTab === tab.id
                                        ? "bg-amber-400 text-gray-950 font-black"
                                        : "bg-slate-100 text-gray-600 font-semibold"
                                }`}
                            >
                                {tab.count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* SEARCH BAR */}
            <div className="relative max-w-md">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by order #, buyer name, or item..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl bg-white border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 shadow-2xs"
                />
            </div>

            {/* ORDERS LIST */}
            {loading ? (
                <div className="p-8 text-center text-xs text-gray-500">Loading your store orders...</div>
            ) : filteredOrders.length === 0 ? (
                <div className="p-12 text-center bg-white rounded-3xl border border-slate-200 shadow-xs space-y-3">
                    <Truck className="w-12 h-12 text-gray-300 mx-auto" />
                    <h3 className="font-extrabold text-base text-gray-900">No orders in this view</h3>
                    <p className="text-xs text-gray-500 max-w-sm mx-auto">
                        When buyers purchase products from your store, their orders will appear here for packaging and dispatch.
                    </p>
                </div>
            ) : (
                <div className="space-y-4">
                    {filteredOrders.map((ord) => (
                        <div
                            key={ord.id}
                            className="p-5 sm:p-6 rounded-3xl bg-white border border-slate-200/90 shadow-xs hover:border-amber-300 transition-all space-y-4"
                        >
                            {/* Card Top: Order Number & Status */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-base font-black text-gray-950">
                                            Order #{ord.orderNumber}
                                        </h3>
                                        <Badge
                                            className={`text-[10px] font-bold ${
                                                ord.deliveryStatus === "completed" || ord.deliveryStatus === "delivered"
                                                    ? "bg-emerald-100 text-emerald-800"
                                                    : ord.deliveryStatus === "disputed"
                                                    ? "bg-rose-100 text-rose-800"
                                                    : "bg-amber-100 text-amber-900"
                                            }`}
                                        >
                                            {(ORDER_STATUS_LABEL[ord.deliveryStatus] || ord.deliveryStatus.replace(/_/g, " ")).toUpperCase()}
                                        </Badge>
                                        {DEADLINE_LABEL[ord.deliveryStatus] && (() => {
                                            const at = toMillis((ord as unknown as Record<string, unknown>)[RUNNING_DEADLINE[ord.deliveryStatus]]);
                                            return at ? <DeadlineChip label={DEADLINE_LABEL[ord.deliveryStatus]} at={at} /> : null;
                                        })()}
                                    </div>
                                    <span className="text-[11px] text-gray-400">
                                        Buyer: <strong className="text-gray-700 font-bold">{ord.buyerName}</strong> • {ord.buyerPhone}
                                    </span>
                                </div>

                                <div className="flex items-center gap-2">
                                    <div className="text-right">
                                        <div className="text-base font-black text-gray-950">
                                            ₦{ord.totalAmount.toLocaleString("en-NG")}
                                        </div>
                                        <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold">
                                            <ShieldCheck className="w-3 h-3 mr-1 inline" />
                                            {ord.paymentStatus === "escrow_held" ? "Funds Secured in Escrow" : ord.paymentStatus.replace("_", " ")}
                                        </Badge>
                                    </div>
                                </div>
                            </div>

                            {/* Card Body: Items & Delivery Info */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                {/* Items */}
                                <div className="space-y-2">
                                    <h4 className="font-bold text-gray-500 uppercase tracking-wider text-[10px]">
                                        Items Ordered ({ord.items.length})
                                    </h4>
                                    <div className="space-y-2">
                                        {ord.items.map((it, idx) => (
                                            <div key={idx} className="flex items-center gap-2.5">
                                                <img
                                                    src={it.thumbnailUrl || "/placeholder-product.png"}
                                                    alt={it.title}
                                                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                                                />
                                                <div className="min-w-0 flex-1">
                                                    <p className="font-bold text-gray-900 truncate">{it.title}</p>
                                                    <p className="text-[11px] text-gray-500">
                                                        Qty: {it.quantity} • ₦{Number(it.unitPrice).toLocaleString("en-NG")} each
                                                    </p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Destination */}
                                <div className="space-y-2">
                                    <h4 className="font-bold text-gray-500 uppercase tracking-wider text-[10px]">
                                        Fulfillment & Delivery
                                    </h4>
                                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1 text-gray-700">
                                        <div className="flex items-center gap-1.5 font-bold text-gray-900">
                                            <MapPin className="w-3.5 h-3.5 text-amber-600" />
                                            <span>
                                                {ord.deliveryOption === "pickup" ? "Local Store Pickup" : "Courier Delivery"}
                                            </span>
                                        </div>
                                        {ord.deliveryOption === "standard_delivery" ? (
                                            <p className="text-[11px] text-gray-600">
                                                {ord.shippingAddress.street}, {ord.shippingAddress.city}, {ord.shippingAddress.state}
                                            </p>
                                        ) : (
                                            <p className="text-[11px] text-gray-600">
                                                Buyer will collect at your verified store address.
                                            </p>
                                        )}
                                        {ord.trackingInfo?.courierName && (
                                            <div className="pt-2 border-t border-slate-200/80 text-[11px] space-y-0.5">
                                                <p className="text-blue-700 font-bold flex items-center gap-1">
                                                    <Truck className="w-3 h-3" />
                                                    <span>{ord.trackingInfo.courierName}</span>
                                                    {ord.trackingInfo.trackingNumber && (
                                                        <span className="font-mono text-slate-600">({ord.trackingInfo.trackingNumber})</span>
                                                    )}
                                                </p>
                                                {(ord.trackingInfo.riderName || ord.trackingInfo.riderPhone) && (
                                                    <p className="text-gray-700 font-medium flex items-center gap-1.5">
                                                        <Phone className="w-3 h-3 text-gray-400" />
                                                        <span>
                                                            Rider: {ord.trackingInfo.riderName || "Courier"} {ord.trackingInfo.riderPhone ? `• ${ord.trackingInfo.riderPhone}` : ""}
                                                        </span>
                                                    </p>
                                                )}
                                                {ord.trackingInfo.pickupAddress && (
                                                    <p className="text-gray-500 text-[10px]">
                                                        Pickup: {ord.trackingInfo.pickupAddress}
                                                    </p>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* A buyer's cancellation request waits on you (spec 0009). */}
                            {ord.cancellationRequest?.status === "pending" && ["confirmed", "processing"].includes(ord.deliveryStatus) && (
                                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                                    <div className="text-rose-900">
                                        <p className="font-black flex items-center gap-1.5">
                                            <AlertCircle className="w-4 h-4 text-rose-600" /> The buyer wants to cancel
                                        </p>
                                        <p className="text-rose-800/90 mt-0.5">
                                            {ord.cancellationRequest.reason}
                                            {ord.cancellationRequest.note ? `: "${ord.cancellationRequest.note}"` : ""}. Approve it, or ship the order to keep it.
                                            {toMillis(ord.cancelRespondBy) ? ` No answer by ${formatDeadline(toMillis(ord.cancelRespondBy)!)} approves it.` : ""}
                                        </p>
                                    </div>
                                    <Button
                                        size="sm"
                                        onClick={() => setNoteStep({ order: ord, step: "approve_cancel" })}
                                        className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shrink-0 cursor-pointer"
                                    >
                                        Approve cancellation
                                    </Button>
                                </div>
                            )}

                            {/* A return (spec 0009 returns window): the buyer's reason, photos and where it is. */}
                            {ord.returnRequest && RETURN_TAB.includes(ord.deliveryStatus) && (
                                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2">
                                    <p className="font-black flex items-center gap-1.5">
                                        <RotateCcw className="w-4 h-4 text-amber-700" /> Return: {ord.returnRequest.label}
                                        {ord.returnRequest.fault ? "" : " (buyer's change of mind)"}
                                    </p>
                                    {ord.returnRequest.details && <p className="text-amber-900/90">"{ord.returnRequest.details}"</p>}
                                    {(ord.returnRequest.images || []).length > 0 && (
                                        <div className="flex gap-2">
                                            {(ord.returnRequest.images || []).map((url) => (
                                                <a key={url} href={url} target="_blank" rel="noreferrer">
                                                    <img src={url} alt="Buyer's photo" className="w-16 h-16 rounded-xl object-cover border border-amber-200" />
                                                </a>
                                            ))}
                                        </div>
                                    )}
                                    <p className="text-amber-900/80">
                                        {ord.deliveryStatus === "return_requested" &&
                                            `Postage back: ${ord.returnRequest.shippedBy === "seller" ? "you arrange and pay" : "the buyer pays"}. If you don't answer in time, it's accepted.`}
                                        {ord.deliveryStatus === "return_accepted" && "Waiting for the buyer to send it back. If they don't in time, you're paid."}
                                        {ord.deliveryStatus === "return_shipped" &&
                                            `Sent back with ${ord.returnShipment?.courierName || "a courier"}${ord.returnShipment?.trackingNumber ? ` (${ord.returnShipment.trackingNumber})` : ""}${ord.returnShipment?.note ? `: "${ord.returnShipment.note}"` : ""}. If you don't confirm in time, the buyer is refunded.`}
                                        {ord.deliveryStatus === "returned" &&
                                            `Returned. The buyer was refunded${ord.sellerKeptFee ? `; you kept the ₦${ord.sellerKeptFee.toLocaleString("en-NG")} delivery fee` : ""}.`}
                                    </p>
                                </div>
                            )}

                            {ord.deliveryStatus === "cancelled" && (
                                <p className="text-xs text-gray-600 bg-slate-50 border border-slate-200 rounded-2xl p-3">
                                    <strong className="text-gray-900">Cancelled.</strong> {cancelSummary(ord)}
                                    {ord.sellerKeptFee ? ` You kept the ₦${ord.sellerKeptFee.toLocaleString("en-NG")} delivery fee.` : ""}
                                </p>
                            )}

                            {/* Card Footer: Action Buttons */}
                            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleChatBuyer(ord)}
                                    className="text-xs font-bold border-slate-200 hover:bg-slate-50 rounded-xl cursor-pointer"
                                >
                                    <MessageSquare className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
                                    Message Buyer
                                </Button>

                                <div className="flex items-center gap-2">
                                    {ord.deliveryStatus === "order_placed" && (
                                        <>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => setDeclineOrder(ord)}
                                                disabled={processingId === ord.id}
                                                className="text-xs font-bold border-rose-200 text-rose-700 hover:bg-rose-50 rounded-xl cursor-pointer"
                                            >
                                                Decline
                                            </Button>
                                            <Button
                                                size="sm"
                                                onClick={() => handleAcceptOrder(ord.id)}
                                                disabled={processingId === ord.id}
                                                className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs rounded-xl shadow-xs cursor-pointer"
                                            >
                                                {processingId === ord.id ? "Accepting..." : "Accept & Prepare Items"}
                                            </Button>
                                        </>
                                    )}

                                    {(ord.deliveryStatus === "confirmed" || ord.deliveryStatus === "processing") && ord.deliveryOption === "pickup" && (
                                        <Button
                                            size="sm"
                                            onClick={() => setNoteStep({ order: ord, step: "ready" })}
                                            className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5"
                                        >
                                            <Package className="w-3.5 h-3.5" />
                                            <span>Ready for Pickup</span>
                                        </Button>
                                    )}

                                    {(ord.deliveryStatus === "confirmed" || ord.deliveryStatus === "processing") && ord.deliveryOption !== "pickup" && (
                                        <Button
                                            size="sm"
                                            onClick={() => setDispatchOrder(ord)}
                                            className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5"
                                        >
                                            <Truck className="w-3.5 h-3.5" />
                                            <span>Dispatch Order</span>
                                        </Button>
                                    )}

                                    {ord.deliveryStatus === "dispatched" && (
                                        <div className="flex flex-wrap items-center justify-end gap-2">
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => setDispatchOrder(ord)}
                                                className="text-xs font-bold border-blue-200 text-blue-700 hover:bg-blue-50 rounded-xl cursor-pointer flex items-center gap-1.5"
                                            >
                                                <Truck className="w-3.5 h-3.5" />
                                                <span>Edit Dispatch Info</span>
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => setNoteStep({ order: ord, step: "failed" })}
                                                className="text-xs font-bold border-slate-200 text-gray-700 hover:bg-slate-50 rounded-xl cursor-pointer"
                                            >
                                                Delivery Failed{ord.failedAttempts ? ` (${ord.failedAttempts})` : ""}
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => setNoteStep({ order: ord, step: "delivered" })}
                                                className="text-xs font-bold border-emerald-200 text-emerald-700 hover:bg-emerald-50 rounded-xl cursor-pointer flex items-center gap-1.5"
                                            >
                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                <span>Mark Delivered</span>
                                            </Button>
                                            <Button
                                                size="sm"
                                                onClick={() => setVerifyPinOrder(ord)}
                                                disabled={processingId === ord.id}
                                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5"
                                            >
                                                <KeyRound className="w-3.5 h-3.5" />
                                                <span>Enter Buyer PIN</span>
                                            </Button>
                                        </div>
                                    )}

                                    {(ord.deliveryStatus === "delivery_claimed" || ord.deliveryStatus === "ready_for_pickup") && (
                                        <div className="flex items-center gap-2">
                                            {ord.deliveryStatus === "delivery_claimed" && (
                                                <span className="text-[11px] text-gray-500 flex items-center gap-1">
                                                    <Clock className="w-3.5 h-3.5" /> Waiting for the buyer to confirm
                                                </span>
                                            )}
                                            <Button
                                                size="sm"
                                                onClick={() => setVerifyPinOrder(ord)}
                                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5"
                                            >
                                                <KeyRound className="w-3.5 h-3.5" />
                                                <span>Enter Buyer PIN</span>
                                            </Button>
                                        </div>
                                    )}

                                    {ord.deliveryStatus === "delivered" && (
                                        <span className="text-xs font-bold text-emerald-700 flex items-center gap-1">
                                            <Clock className="w-4 h-4 text-emerald-600" />
                                            {toMillis(ord.returnWindowEndsAt)
                                                ? `Delivered. Paid ${formatDeadline(toMillis(ord.returnWindowEndsAt)!)}, when returns close`
                                                : "Delivered. Paid when the return window closes"}
                                        </span>
                                    )}

                                    {ord.deliveryStatus === "return_requested" && (
                                        <>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => setNoteStep({ order: ord, step: "refuse_return" })}
                                                className="text-xs font-bold border-rose-200 text-rose-700 hover:bg-rose-50 rounded-xl cursor-pointer"
                                            >
                                                Refuse
                                            </Button>
                                            <Button
                                                size="sm"
                                                onClick={() => setNoteStep({ order: ord, step: "accept_return" })}
                                                className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs rounded-xl shadow-xs cursor-pointer"
                                            >
                                                Accept return
                                            </Button>
                                        </>
                                    )}

                                    {ord.deliveryStatus === "return_shipped" && (
                                        <>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => setNoteStep({ order: ord, step: "return_problem" })}
                                                className="text-xs font-bold border-rose-200 text-rose-700 hover:bg-rose-50 rounded-xl cursor-pointer"
                                            >
                                                Report a problem
                                            </Button>
                                            <Button
                                                size="sm"
                                                onClick={() => setNoteStep({ order: ord, step: "return_received" })}
                                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-xs cursor-pointer"
                                            >
                                                It's back: refund buyer
                                            </Button>
                                        </>
                                    )}

                                    {ord.deliveryStatus === "completed" && (
                                        <span className="text-xs font-bold text-emerald-700 flex items-center gap-1">
                                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                            Payout Credited to Wallet
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Aesthetic Dispatch Order Modal */}
            <DispatchOrderModal
                isOpen={!!dispatchOrder}
                onClose={() => setDispatchOrder(null)}
                order={dispatchOrder}
            />

            <DeclineOrderModal order={declineOrder} onClose={() => setDeclineOrder(null)} />
            <OrderNoteModal order={noteStep?.order || null} step={noteStep?.step || null} onClose={() => setNoteStep(null)} />

            {/* Aesthetic Verify Delivery PIN Modal */}
            <VerifyDeliveryPinModal
                isOpen={!!verifyPinOrder}
                onClose={() => setVerifyPinOrder(null)}
                order={verifyPinOrder}
            />
        </div>
    );
}
