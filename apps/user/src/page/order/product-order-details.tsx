import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
    doc,
    onSnapshot,
    updateDoc,
    serverTimestamp,
    runTransaction,
    increment,
    collection,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { type ProductOrder } from "@easybuka/shared";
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
    ShieldCheck,
    Truck,
    Package,
    CheckCircle2,
    Clock,
    MapPin,
    MessageSquare,
    AlertTriangle,
    KeyRound,
    ArrowLeft,
    PhoneCall,
    Share2,
    Printer,
    Star,
    ExternalLink,
    Copy,
} from "lucide-react";
import { toast } from "sonner";
import { ProductReviewModal } from "./components/ProductReviewModal";
import { ReportDisputeModal } from "./components/ReportDisputeModal";

export default function ProductOrderDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();

    const [order, setOrder] = useState<ProductOrder | null>(null);
    const [loading, setLoading] = useState(true);
    const [confirming, setConfirming] = useState(false);
    const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
    const [isDisputeModalOpen, setIsDisputeModalOpen] = useState(false);
    const [reviewProductId, setReviewProductId] = useState<string | undefined>(undefined);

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

    const handleConfirmReceipt = async () => {
        if (!order || !id) return;
        if (!window.confirm("Confirm that you have received and inspected all items in good condition? This will release payment from escrow to the seller.")) {
            return;
        }

        setConfirming(true);
        try {
            // Run transaction to release escrow funds to provider wallet and mark order completed
            await runTransaction(db, async (txn) => {
                const orderRef = doc(db, "product_orders", id);
                const orderSnap = await txn.get(orderRef);
                if (!orderSnap.exists()) throw new Error("Order not found");

                const oData = orderSnap.data() as ProductOrder;
                if (oData.deliveryStatus === "completed") {
                    throw new Error("Order is already completed");
                }

                // Credit provider wallet (subtotal minus any platform fee)
                const providerWalletRef = doc(db, "wallets", oData.providerId);
                const payoutAmount = oData.subtotal + (oData.shippingFee || 0);

                txn.set(
                    providerWalletRef,
                    {
                        balance: increment(payoutAmount),
                        updatedAt: serverTimestamp(),
                    },
                    { merge: true }
                );

                // Add provider transaction record
                const providerTxnRef = doc(collection(db, "walletTransactions"));
                txn.set(providerTxnRef, {
                    userId: oData.providerId,
                    amount: payoutAmount,
                    type: "credit",
                    category: "marketplace_payout",
                    description: `Escrow release for Order #${oData.orderNumber}`,
                    orderId: id,
                    status: "completed",
                    createdAt: serverTimestamp(),
                });

                // Update order status
                txn.update(orderRef, {
                    deliveryStatus: "completed",
                    paymentStatus: "escrow_released",
                    completedAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                });
            });

            toast.success("Delivery confirmed! Payment has been safely released to the seller.");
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

    const handleReportDispute = () => {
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

    // Milestones progression
    const steps = [
        { id: "order_placed", label: "Order Placed", desc: "Payment secured in Escrow" },
        { id: "confirmed", label: "Confirmed", desc: "Seller preparing items" },
        { id: "dispatched", label: "Dispatched", desc: "In transit / Courier assigned" },
        { id: "delivered", label: "Delivered", desc: "Arrived at destination" },
        { id: "completed", label: "Completed", desc: "Receipt confirmed & settled" },
    ];

    const getStepIndex = (status: string) => {
        switch (status) {
            case "order_placed":
                return 0;
            case "confirmed":
            case "processing":
                return 1;
            case "dispatched":
                return 2;
            case "delivered":
                return 3;
            case "completed":
                return 4;
            default:
                return 0;
        }
    };

    const currentStepIndex = getStepIndex(order.deliveryStatus);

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
                                order.deliveryStatus === "completed"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : order.deliveryStatus === "disputed"
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-amber-100 text-amber-900"
                            }`}
                        >
                            {order.deliveryStatus.replace("_", " ").toUpperCase()}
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
            {order.deliveryStatus !== "completed" && (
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
                            {order.deliveryPin || "4821"}
                        </div>
                    </div>
                </div>
            )}

            {/* ANIMATED LIFELIKE TRACKING LIFELINE */}
            <div className="p-5 sm:p-7 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-6 overflow-hidden relative">
                {/* Live Tracking Header Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                        <div className="relative flex items-center justify-center">
                            <span className="absolute w-10 h-10 rounded-2xl bg-amber-400/30 animate-ping" />
                            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-400 to-[#FFDB58] text-gray-950 flex items-center justify-center font-bold shadow-xs relative z-10">
                                <Truck className="w-5 h-5 animate-pulse" />
                            </div>
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <h3 className="font-black text-base text-gray-950 tracking-tight">
                                    Live Package Tracking
                                </h3>
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-ping" />
                                    {order.deliveryStatus === "dispatched"
                                        ? "Live in Transit"
                                        : order.deliveryStatus === "delivered"
                                        ? "Delivered & Awaiting Approval"
                                        : order.deliveryStatus === "completed"
                                        ? "Delivered & Completed"
                                        : order.deliveryStatus === "disputed"
                                        ? "Dispute Under Investigation"
                                        : "Packaging in Progress"}
                                </span>
                            </div>
                            <p className="text-xs text-gray-500 mt-0.5">
                                {order.deliveryStatus === "dispatched"
                                    ? `Estimated Arrival: ${order.trackingInfo?.estimatedDeliveryDate || "In progress today"} • Handled by ${order.trackingInfo?.courierName || "Courier"}`
                                    : order.deliveryStatus === "delivered"
                                    ? "Driver delivered item to your address. Please verify goods."
                                    : order.deliveryStatus === "completed"
                                    ? "Order completed and escrow released to seller."
                                    : order.deliveryStatus === "disputed"
                                    ? "Escrow payment is frozen while our mediation team reviews the dispute."
                                    : "Seller has confirmed your order and is packaging the items."}
                            </p>
                        </div>
                    </div>

                    {order.trackingInfo?.trackingNumber && (
                        <div className="flex items-center gap-2 bg-slate-50 p-1.5 pl-3 rounded-2xl border border-slate-200">
                            <span className="text-[11px] font-mono font-bold text-gray-700">
                                {order.trackingInfo.trackingNumber}
                            </span>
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

                {/* Animated Horizontal Lifeline (Desktop & Tablet) */}
                <div className="hidden sm:block pt-3 pb-2 relative">
                    {/* Background Track Line */}
                    <div className="absolute top-[28px] left-[5%] right-[5%] h-2 bg-slate-100 rounded-full -translate-y-1/2 z-0" />

                    {/* Animated Filled Progress Beam */}
                    <div
                        className="absolute top-[28px] left-[5%] h-2 rounded-full -translate-y-1/2 z-0 bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 shadow-xs transition-all duration-1000 ease-out overflow-hidden"
                        style={{ width: `${Math.min(90, Math.max(0, (currentStepIndex / 4) * 90))}%` }}
                    >
                        {/* Flowing Shimmer Animation */}
                        <div className="w-full h-full bg-gradient-to-r from-transparent via-white/60 to-transparent animate-pulse" />
                    </div>

                    {/* Milestone Nodes */}
                    <div className="grid grid-cols-5 relative z-10">
                        {steps.map((st, idx) => {
                            const isDone = idx <= currentStepIndex;
                            const isCurrent = idx === currentStepIndex;

                            return (
                                <div key={st.id} className="flex flex-col items-center text-center group">
                                    {/* Icon / Node */}
                                    <div className="relative mb-3 flex items-center justify-center">
                                        {isCurrent && (
                                            <span className="absolute -inset-1.5 rounded-full bg-amber-400/40 animate-ping" />
                                        )}
                                        <div
                                            className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-xs transition-all duration-300 ${
                                                isCurrent
                                                    ? "bg-[#FFDB58] border-2 border-amber-500 text-gray-950 shadow-md ring-4 ring-amber-300/40 scale-110"
                                                    : isDone
                                                    ? "bg-amber-400 border border-amber-400 text-gray-950 shadow-xs"
                                                    : "bg-white border-2 border-slate-200 text-gray-400"
                                            }`}
                                        >
                                            {isDone && !isCurrent ? (
                                                <CheckCircle2 className="w-5 h-5 text-gray-950" />
                                            ) : idx === 0 ? (
                                                <Package className="w-5 h-5" />
                                            ) : idx === 1 ? (
                                                <CheckCircle2 className="w-5 h-5" />
                                            ) : idx === 2 ? (
                                                <Truck className={`w-5 h-5 ${isCurrent ? "animate-bounce" : ""}`} />
                                            ) : idx === 3 ? (
                                                <MapPin className="w-5 h-5" />
                                            ) : (
                                                <ShieldCheck className="w-5 h-5" />
                                            )}
                                        </div>
                                    </div>

                                    {/* Text Info */}
                                    <span
                                        className={`text-xs font-black transition-colors ${
                                            isCurrent
                                                ? "text-amber-950"
                                                : isDone
                                                ? "text-gray-900"
                                                : "text-gray-400"
                                        }`}
                                    >
                                        {st.label}
                                    </span>
                                    <span className="text-[10px] text-gray-500 leading-tight max-w-[110px] mt-0.5">
                                        {st.desc}
                                    </span>

                                    {isCurrent && (
                                        <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full mt-1.5 shadow-2xs">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-ping" />
                                            Active
                                        </span>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Mobile Animated Vertical Lifeline */}
                <div className="sm:hidden space-y-4 relative pl-8">
                    {/* Vertical Beam */}
                    <div className="absolute top-4 bottom-4 left-3.5 w-1 bg-slate-100 rounded-full" />
                    <div
                        className="absolute top-4 left-3.5 w-1 rounded-full bg-gradient-to-b from-amber-400 to-yellow-400 transition-all duration-700 overflow-hidden"
                        style={{ height: `${Math.min(100, Math.max(15, (currentStepIndex / 4) * 100))}%` }}
                    />

                    {steps.map((st, idx) => {
                        const isDone = idx <= currentStepIndex;
                        const isCurrent = idx === currentStepIndex;

                        return (
                            <div key={st.id} className="relative flex items-start gap-3.5 pb-2 last:pb-0">
                                <div
                                    className={`absolute -left-8 w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs transition-all ${
                                        isCurrent
                                            ? "bg-[#FFDB58] border border-amber-500 text-gray-950 shadow-xs ring-4 ring-amber-300/40"
                                            : isDone
                                            ? "bg-amber-400 text-gray-950"
                                            : "bg-white border border-slate-200 text-gray-400"
                                    }`}
                                >
                                    {isDone && !isCurrent ? (
                                        <CheckCircle2 className="w-4 h-4" />
                                    ) : idx === 2 ? (
                                        <Truck className="w-4 h-4" />
                                    ) : (
                                        <span>{idx + 1}</span>
                                    )}
                                </div>

                                <div>
                                    <div className="flex items-center gap-2">
                                        <h4 className={`text-xs font-black ${isCurrent ? "text-amber-950" : isDone ? "text-gray-900" : "text-gray-400"}`}>
                                            {st.label}
                                        </h4>
                                        {isCurrent && (
                                            <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                                                Current
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-gray-500 mt-0.5">{st.desc}</p>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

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

            {/* AUTO-RELEASE GRACE PERIOD BANNER */}
            {order.deliveryStatus === "delivered" && (
                <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 flex items-start gap-3">
                    <Clock className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                    <div className="text-xs text-blue-900 space-y-0.5">
                        <p className="font-bold">48-Hour Inspection & Auto-Release Window Active</p>
                        <p className="text-blue-800/80">
                            Please inspect your package. Payment held in escrow will be automatically credited to {order.providerName} in 48 hours unless you report an issue.
                        </p>
                    </div>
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

                    {/* CONFIRMATION OR DISPUTE CTA */}
                    {order.deliveryStatus !== "completed" ? (
                        <div className="p-5 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-3">
                            <Button
                                onClick={handleConfirmReceipt}
                                disabled={confirming}
                                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm h-12 rounded-2xl shadow-md cursor-pointer"
                            >
                                <CheckCircle2 className="w-4 h-4 mr-2" />
                                {confirming ? "Releasing Escrow..." : "Confirm Delivery & Release Payment"}
                            </Button>

                            <button
                                onClick={handleReportDispute}
                                className="w-full text-center text-xs text-rose-600 hover:text-rose-700 font-bold hover:underline cursor-pointer"
                            >
                                Report an Issue / Open Dispute
                            </button>
                        </div>
                    ) : (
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
                    )}
                </div>
            </div>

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
            />
        </div>
    );
}
