import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    collection,
    query,
    where,
    onSnapshot,
    doc,
    updateDoc,
    serverTimestamp,
    runTransaction,
    increment,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { type ProductOrder, type ProductDeliveryStatus } from "@easybuka/shared";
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
    ArrowRight,
    Search,
    Filter,
} from "lucide-react";
import { toast } from "sonner";
import { DispatchOrderModal } from "@/components/modals/DispatchOrderModal";
import { VerifyDeliveryPinModal } from "@/components/modals/VerifyDeliveryPinModal";

export default function ProviderOrdersPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const [orders, setOrders] = useState<ProductOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<string>("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [processingId, setProcessingId] = useState<string | null>(null);
    const [dispatchOrder, setDispatchOrder] = useState<ProductOrder | null>(null);
    const [verifyPinOrder, setVerifyPinOrder] = useState<ProductOrder | null>(null);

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

    // Accept Order
    const handleAcceptOrder = async (orderId: string) => {
        try {
            await updateDoc(doc(db, "product_orders", orderId), {
                deliveryStatus: "confirmed",
                updatedAt: serverTimestamp(),
            });
            toast.success("Order accepted. You can now prepare items for dispatch.");
        } catch (error) {
            console.error("Error accepting order:", error);
            toast.error("Failed to accept order");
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
        if (activeTab === "new") return matchesQuery && o.deliveryStatus === "order_placed";
        if (activeTab === "processing") return matchesQuery && (o.deliveryStatus === "confirmed" || o.deliveryStatus === "processing");
        if (activeTab === "dispatched") return matchesQuery && o.deliveryStatus === "dispatched";
        if (activeTab === "completed") return matchesQuery && o.deliveryStatus === "completed";
        if (activeTab === "disputed") return matchesQuery && o.deliveryStatus === "disputed";
        // Team orders (spec 0009): paid, but not to ship until the team fills.
        if (activeTab === "team") return matchesQuery && o.deliveryStatus === "awaiting_team";
        return matchesQuery;
    });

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
                    { id: "all", label: "All Orders", count: orders.length },
                    { id: "new", label: "New (Unprocessed)", count: orders.filter((o) => o.deliveryStatus === "order_placed").length },
                    { id: "processing", label: "Preparing", count: orders.filter((o) => o.deliveryStatus === "confirmed" || o.deliveryStatus === "processing").length },
                    { id: "dispatched", label: "Dispatched", count: orders.filter((o) => o.deliveryStatus === "dispatched").length },
                    { id: "completed", label: "Completed", count: orders.filter((o) => o.deliveryStatus === "completed").length },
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
                                                ord.deliveryStatus === "completed"
                                                    ? "bg-emerald-100 text-emerald-800"
                                                    : ord.deliveryStatus === "disputed"
                                                    ? "bg-rose-100 text-rose-800"
                                                    : "bg-amber-100 text-amber-900"
                                            }`}
                                        >
                                            {ord.deliveryStatus.replace("_", " ").toUpperCase()}
                                        </Badge>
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
                                        <Button
                                            size="sm"
                                            onClick={() => handleAcceptOrder(ord.id)}
                                            className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs rounded-xl shadow-xs cursor-pointer"
                                        >
                                            Accept & Prepare Items
                                        </Button>
                                    )}

                                    {(ord.deliveryStatus === "confirmed" || ord.deliveryStatus === "processing") && (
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
                                        <div className="flex items-center gap-2">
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
                                                onClick={() => setVerifyPinOrder(ord)}
                                                disabled={processingId === ord.id}
                                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5"
                                            >
                                                <KeyRound className="w-3.5 h-3.5" />
                                                <span>Enter Buyer PIN</span>
                                            </Button>
                                        </div>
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

            {/* Aesthetic Verify Delivery PIN Modal */}
            <VerifyDeliveryPinModal
                isOpen={!!verifyPinOrder}
                onClose={() => setVerifyPinOrder(null)}
                order={verifyPinOrder}
            />
        </div>
    );
}
