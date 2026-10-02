import { useState, useEffect } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { GoCopy } from "react-icons/go";
import { handleCopy } from "../../lib/func";
import { useGlobalContext } from "../../context/ContextExport";
import Loader from "../common/Loader";
import { httpsCallable } from "firebase/functions";
import { doc, onSnapshot, getDoc } from "firebase/firestore";
import { functions, db } from "../../config/firebase";
import toast from "react-hot-toast";
import { format, isValid } from "date-fns";
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Truck,
    Hammer,
    ShieldAlert,
    User,
    Briefcase,
    CreditCard,
    ArrowLeft,
    Check,
    RotateCcw,
    DollarSign,
    ExternalLink,
    KeyRound,
    ShieldCheck
} from "lucide-react";

const formatOrderDate = (ts) => {
    if (!ts) return "—";
    if (ts.toDate && typeof ts.toDate === "function") {
        return format(ts.toDate(), "MMM d, yyyy 'at' h:mm a");
    }
    if (ts.seconds) {
        return format(new Date(ts.seconds * 1000), "MMM d, yyyy 'at' h:mm a");
    }
    const d = new Date(ts);
    if (isValid(d)) {
        return format(d, "MMM d, yyyy 'at' h:mm a");
    }
    return "—";
};

const formatSimpleTime = (ts) => {
    if (!ts) return "";
    if (ts.toDate && typeof ts.toDate === "function") {
        return format(ts.toDate(), "h:mm a, MMM d");
    }
    if (ts.seconds) {
        return format(new Date(ts.seconds * 1000), "h:mm a, MMM d");
    }
    return "";
};

const STATUS_CONFIG = {
    confirmed: { label: "Confirmed", bg: "bg-amber-100 text-amber-800 border-amber-300" },
    provider_en_route: { label: "En Route", bg: "bg-blue-100 text-blue-800 border-blue-300" },
    service_started: { label: "In Progress", bg: "bg-indigo-100 text-indigo-800 border-indigo-300" },
    completed: { label: "Completed", bg: "bg-purple-100 text-purple-800 border-purple-300" },
    approved: { label: "Approved", bg: "bg-emerald-100 text-emerald-800 border-emerald-300" },
    disputed: { label: "Disputed", bg: "bg-red-100 text-red-800 border-red-300 font-semibold" },
    refunded: { label: "Refunded", bg: "bg-gray-100 text-gray-800 border-gray-300" },
};

const OrderDetails = () => {
    const { orderId } = useParams();
    const navigate = useNavigate();
    const { getOrderDoc, currentOrder: data, isGettingCurrentOrder } = useGlobalContext();

    const [isResolving, setIsResolving] = useState(false);
    const [resolutionType, setResolutionType] = useState(null); // "release_to_provider" | "refund_customer"
    const [adminNotes, setAdminNotes] = useState("");
    const [showModal, setShowModal] = useState(false);

    useEffect(() => {
        if (orderId) {
            getOrderDoc(orderId);
        }
    }, [orderId]);

    // The doorstep start code lives in its own collection (orderSecrets), not
    // on the order doc, so the assigned provider can't read the code meant to
    // gate their own on-site claim. Admin can still read it here (for
    // support) via the isAdmin() catch-all in firestore.rules.
    const [startOtp, setStartOtp] = useState(null);
    useEffect(() => {
        if (!orderId) return;
        const unsub = onSnapshot(doc(db, "orderSecrets", orderId), (snap) => {
            setStartOtp(snap.exists() ? snap.data().startOtp : null);
        });
        return () => unsub();
    }, [orderId]);

    // One-time read of the client's dispute-rate counters (denormalized on
    // users/{uid}.disputeStats by updateOrderStatus) so a pattern of repeat
    // disputing is visible without a collection-scan query.
    const [clientDisputeStats, setClientDisputeStats] = useState(null);
    useEffect(() => {
        if (!data?.userId) return;
        let active = true;
        getDoc(doc(db, "users", data.userId)).then((snap) => {
            if (active) setClientDisputeStats(snap.exists() ? snap.data().disputeStats || null : null);
        });
        return () => {
            active = false;
        };
    }, [data?.userId]);

    const order = data || {};
    const statusKey = (order.orderStatus || order.status || "confirmed").toLowerCase();
    const statusConfig = STATUS_CONFIG[statusKey] || {
        label: statusKey,
        bg: "bg-gray-100 text-gray-800 border-gray-300",
    };

    const statusHistory = order.statusHistory || {};

    const steps = [
        { key: "confirmed", label: "Confirmed", icon: CheckCircle2, ts: statusHistory.confirmed },
        { key: "provider_en_route", label: "En Route", icon: Truck, ts: statusHistory.provider_en_route },
        { key: "service_started", label: "Started", icon: Hammer, ts: statusHistory.service_started },
        { key: "completed", label: "Completed", icon: CheckCircle2, ts: statusHistory.completed },
        {
            key: "final",
            label: statusKey === "disputed" ? "Disputed" : statusKey === "refunded" ? "Refunded" : "Approved",
            icon: statusKey === "disputed" ? ShieldAlert : statusKey === "refunded" ? RotateCcw : Check,
            ts: statusHistory.approved || statusHistory.disputed || statusHistory.refunded || order.disputedAt,
        },
    ];

    const openResolutionModal = (type) => {
        setResolutionType(type);
        setAdminNotes("");
        setShowModal(true);
    };

    const handleConfirmResolution = async () => {
        if (!resolutionType || !orderId) return;

        setIsResolving(true);
        try {
            const resolveDisputeCallable = httpsCallable(functions, "resolveOrderDispute");
            await resolveDisputeCallable({
                orderId,
                resolution: resolutionType,
                adminNotes,
            });

            toast.success(
                resolutionType === "release_to_provider"
                    ? "Dispute resolved: Payment released to provider!"
                    : "Dispute resolved: Refund approved for customer!"
            );

            setShowModal(false);
            // Refresh order doc
            await getOrderDoc(orderId);
        } catch (error) {
            console.error("Error resolving dispute:", error);
            toast.error(error.message || "Failed to resolve dispute");
        } finally {
            setIsResolving(false);
        }
    };

    const serviceInfo = order.service || {};
    const servicesList = Array.isArray(order.services)
        ? order.services
        : typeof order.services === "object" && order.services !== null
        ? Object.values(order.services)
        : [];
    const serviceName =
        serviceInfo.subServiceName ||
        serviceInfo.serviceName ||
        (servicesList.length > 0 ? servicesList[0]?.name || servicesList[0]?.serviceName : null) ||
        order.name ||
        "Service Booking";

    const totalAmount = Number(order.totalAmount || 0);
    const payoutAmount =
        order.payoutAmount ||
        Number(order.pricing?.providerTotalPayout) ||
        Number(serviceInfo.price) ||
        Math.round(totalAmount * 0.95);
    const platformFee = order.platformFee || Math.max(0, totalAmount - payoutAmount);

    if (isGettingCurrentOrder) {
        return (
            <div className="min-h-[50vh] flex items-center justify-center">
                <Loader />
            </div>
        );
    }

    if (!order || Object.keys(order).length === 0) {
        return (
            <div className="py-12 text-center">
                <p className="text-gray-500">Order not found.</p>
                <Link to="/orders" className="text-blue-600 font-medium text-sm mt-2 inline-block">
                    ← Back to Orders
                </Link>
            </div>
        );
    }

    return (
        <div className="pb-20">
            {/* Top Navigation / Breadcrumb */}
            <div className="flex items-center gap-2 text-sm text-text_3 mb-4">
                <Link to="/orders" className="hover:text-text_1 flex items-center gap-1">
                    <ArrowLeft className="w-4 h-4" />
                    Orders
                </Link>
                <span>/</span>
                <span className="font-mono text-text_1">#{orderId?.slice(0, 10)}</span>
            </div>

            {/* Header with Title and Badges */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-5">
                <div>
                    <div className="flex items-center gap-3">
                        <h1 className="text-2xl font-bold text-text_1">
                            Order <span className="font-mono text-gray-500">#{orderId}</span>
                        </h1>
                        <button
                            onClick={() => handleCopy(orderId)}
                            className="p-1 text-gray-400 hover:text-gray-700 rounded transition"
                            title="Copy Order ID"
                        >
                            <GoCopy className="w-4 h-4" />
                        </button>
                    </div>
                    <p className="text-sm text-text_2 mt-1">
                        Created on {formatOrderDate(order.createdAt || order.dateCreated)}
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <span className="text-xs bg-gray-100 text-gray-700 border px-3 py-1 rounded-full font-medium">
                        Service Booking
                    </span>
                    <span className={`text-xs border px-3.5 py-1 rounded-full font-semibold ${statusConfig.bg}`}>
                        {statusConfig.label}
                    </span>
                </div>
            </div>

            {/* Active Dispute Banner (If Disputed) */}
            {statusKey === "disputed" && (
                <div className="mt-6 p-5 bg-red-50 border border-red-300 rounded-xl shadow-sm">
                    <div className="flex items-start gap-3">
                        <div className="p-2 bg-red-100 text-red-600 rounded-lg shrink-0 mt-0.5">
                            <AlertTriangle className="w-6 h-6" />
                        </div>
                        <div className="flex-1">
                            <h3 className="text-base font-bold text-red-900">
                                Order Disputed by Customer
                            </h3>
                            <p className="text-xs text-red-700 mt-0.5">
                                Stamped at: {formatOrderDate(order.disputedAt)}
                            </p>
                            <div className="mt-3 p-3.5 bg-white border border-red-200 rounded-lg">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                                        Customer's Reported Issue:
                                    </p>
                                    {clientDisputeStats?.disputesFiled >= 2 && (
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                                            {clientDisputeStats.disputesFiled} of {clientDisputeStats.completedOrders || 0} completed orders disputed
                                        </span>
                                    )}
                                </div>
                                <p className="text-sm text-gray-900 mt-1 font-medium italic">
                                    "{order.disputeReason || "No specific reason provided."}"
                                </p>
                            </div>

                            {/* Customer's Dispute Evidence Photos */}
                            {order.disputePhotos?.length > 0 && (
                                <div className="mt-3 p-3.5 bg-white border border-red-200 rounded-lg">
                                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
                                        📸 Customer's Evidence Photos:
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                        {order.disputePhotos.map((photo) => (
                                            <a
                                                key={photo.url}
                                                href={photo.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="group relative w-20 h-20 rounded-lg overflow-hidden border border-red-300 hover:border-red-500 transition flex-shrink-0"
                                            >
                                                <img
                                                    src={photo.url}
                                                    alt="Dispute evidence"
                                                    className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                                                />
                                                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                                                    <ExternalLink className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                                </div>
                                            </a>
                                        ))}
                                    </div>
                                    <p className="text-xs text-gray-500 mt-2">
                                        {order.disputePhotos.length} photo{order.disputePhotos.length !== 1 ? "s" : ""} submitted as evidence
                                    </p>
                                </div>
                            )}

                            <div className="mt-3 p-3.5 bg-white border border-red-200 rounded-lg">
                                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                                    Provider's Response:
                                </p>
                                {order.disputeRebuttal ? (
                                    <>
                                        <p className="text-sm text-gray-900 mt-1">{order.disputeRebuttal.text}</p>
                                        {order.disputeRebuttal.evidenceUrls?.length > 0 && (
                                            <div className="flex flex-wrap gap-2 mt-2.5">
                                                {order.disputeRebuttal.evidenceUrls.map((url) => (
                                                    <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block w-16 h-16 rounded-lg overflow-hidden border border-gray-200 shrink-0">
                                                        <img src={url} alt="Provider evidence" className="w-full h-full object-cover" />
                                                    </a>
                                                ))}
                                            </div>
                                        )}
                                    </>
                                ) : order.disputedAt && Date.now() - (order.disputedAt.toDate ? order.disputedAt.toDate().getTime() : 0) > 48 * 60 * 60 * 1000 ? (
                                    <p className="text-sm text-gray-500 mt-1 italic">No response — the 48-hour window has closed.</p>
                                ) : (
                                    <p className="text-sm text-gray-500 mt-1 italic">Awaiting provider response (48h window).</p>
                                )}
                            </div>

                            <div className="mt-4 flex flex-wrap items-center gap-3">
                                <button
                                    onClick={() => openResolutionModal("release_to_provider")}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-sm transition flex items-center gap-1.5"
                                >
                                    <Check className="w-4 h-4" />
                                    Release Escrow to Provider (₦{payoutAmount.toLocaleString("en-NG")})
                                </button>
                                <button
                                    onClick={() => openResolutionModal("refund_customer")}
                                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg shadow-sm transition flex items-center gap-1.5"
                                >
                                    <RotateCcw className="w-4 h-4" />
                                    Refund Customer (₦{totalAmount.toLocaleString("en-NG")})
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Completed Dispute Resolution Info (If already resolved) */}
            {order.disputeResolution && (
                <div className="mt-6 p-4 bg-blue-50 border border-blue-200 rounded-xl">
                    <div className="flex items-center gap-2 text-blue-900 font-semibold text-sm">
                        <CheckCircle2 className="w-4 h-4 text-blue-600" />
                        Dispute Resolved by Admin
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 text-xs">
                        <div>
                            <span className="text-gray-500">Resolution:</span>
                            <p className="font-semibold text-gray-900 mt-0.5 capitalize">
                                {order.disputeResolution.resolution === "release_to_provider"
                                    ? "Released to Provider"
                                    : "Refunded to Customer"}
                            </p>
                        </div>
                        <div>
                            <span className="text-gray-500">Resolved Date:</span>
                            <p className="font-semibold text-gray-900 mt-0.5">
                                {formatOrderDate(order.disputeResolution.resolvedAt)}
                            </p>
                        </div>
                        <div>
                            <span className="text-gray-500">Admin Notes:</span>
                            <p className="text-gray-900 mt-0.5">
                                {order.disputeResolution.adminNotes || "—"}
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {/* Lifecycle Stepper */}
            <div className="mt-8 bg-white border rounded-xl p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-text_1 mb-5">Order Progress Timeline</h3>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                    {steps.map((step, idx) => {
                        const Icon = step.icon;
                        const isReached = !!step.ts;
                        return (
                            <div
                                key={step.key}
                                className={`p-3.5 rounded-xl border transition-all ${
                                    isReached
                                        ? "bg-emerald-50/60 border-emerald-300"
                                        : "bg-gray-50 border-gray-200 opacity-60"
                                }`}
                            >
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-xs font-bold text-gray-500">Step {idx + 1}</span>
                                    <div
                                        className={`w-6 h-6 rounded-full flex items-center justify-center ${
                                            isReached ? "bg-emerald-600 text-white" : "bg-gray-300 text-gray-600"
                                        }`}
                                    >
                                        <Icon className="w-3.5 h-3.5" />
                                    </div>
                                </div>
                                <p className="font-semibold text-sm text-text_1">{step.label}</p>
                                <p className="text-[11px] text-gray-500 mt-1">
                                    {isReached ? formatSimpleTime(step.ts) : "Pending"}
                                </p>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Detail Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-8">
                {/* 1. Customer Card */}
                <div className="bg-white border rounded-xl p-5 shadow-sm">
                    <div className="flex items-center justify-between border-b pb-3 mb-4">
                        <h3 className="font-semibold text-sm text-text_1 flex items-center gap-2">
                            <User className="w-4 h-4 text-blue-600" />
                            Customer Details
                        </h3>
                    </div>

                    <div className="flex items-center gap-3 mb-4">
                        <img
                            src={
                                order.userProfileImage ||
                                "https://thumbs.dreamstime.com/b/vector-illustration-avatar-dummy-logo-collection-image-icon-stock-isolated-object-set-symbol-web-137160339.jpg"
                            }
                            alt="Customer"
                            className="w-12 h-12 rounded-full object-cover border"
                        />
                        <div>
                            <p className="font-bold text-base text-text_1">{order.userName || order.creator || "—"}</p>
                            <p className="text-xs text-text_3">{order.userEmail || "No email"}</p>
                        </div>
                    </div>

                    <div className="space-y-2.5 text-xs">
                        <div>
                            <span className="text-gray-500">Phone Number:</span>
                            <p className="font-medium text-text_1 mt-0.5">{order.userPhone || "—"}</p>
                        </div>
                        <div>
                            <span className="text-gray-500">Service Address:</span>
                            <p className="font-medium text-text_1 mt-0.5">{order.location || "—"}</p>
                        </div>
                        {order.userLocation && (
                            <div>
                                <span className="text-gray-500">GPS Coordinates:</span>
                                <p className="font-mono text-text_1 mt-0.5">
                                    {order.userLocation.latitude}, {order.userLocation.longitude}
                                </p>
                            </div>
                        )}
                        <div>
                            <span className="text-gray-500">Customer ID:</span>
                            <div className="flex items-center gap-1 mt-0.5">
                                <span className="font-mono text-gray-700">{order.userId || "—"}</span>
                                {order.userId && (
                                    <button onClick={() => handleCopy(order.userId)}>
                                        <GoCopy className="w-3 h-3 text-gray-400 hover:text-gray-600" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                {/* 2. Provider Card */}
                <div className="bg-white border rounded-xl p-5 shadow-sm">
                    <div className="flex items-center justify-between border-b pb-3 mb-4">
                        <h3 className="font-semibold text-sm text-text_1 flex items-center gap-2">
                            <Briefcase className="w-4 h-4 text-emerald-600" />
                            Assigned Provider
                        </h3>
                        {order.providerId && (
                            <Link
                                to={`/verify/${order.providerId}`}
                                className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1"
                            >
                                Profile <ExternalLink className="w-3 h-3" />
                            </Link>
                        )}
                    </div>

                    <div className="flex items-center gap-3 mb-4">
                        <img
                            src={
                                order.providerProfileImage ||
                                "https://thumbs.dreamstime.com/b/vector-illustration-avatar-dummy-logo-collection-image-icon-stock-isolated-object-set-symbol-web-137160339.jpg"
                            }
                            alt="Provider"
                            className="w-12 h-12 rounded-full object-cover border"
                        />
                        <div>
                            <p className="font-bold text-base text-text_1">{order.providerName || "Unassigned"}</p>
                            <p className="text-xs text-text_3">{order.providerEmail || "No email"}</p>
                            {order.providerRating !== undefined && (
                                <p className="text-xs text-amber-600 font-semibold mt-0.5">
                                    ⭐ {order.providerRating || 0} Rating
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="space-y-2.5 text-xs">
                        <div>
                            <span className="text-gray-500">Phone Number:</span>
                            <p className="font-medium text-text_1 mt-0.5">{order.providerPhone || "—"}</p>
                        </div>
                        <div>
                            <span className="text-gray-500">Provider ID:</span>
                            <div className="flex items-center gap-1 mt-0.5">
                                <span className="font-mono text-gray-700">{order.providerId || "—"}</span>
                                {order.providerId && (
                                    <button onClick={() => handleCopy(order.providerId)}>
                                        <GoCopy className="w-3 h-3 text-gray-400 hover:text-gray-600" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                {/* 3. Service & Payment Card */}
                <div className="bg-white border rounded-xl p-5 shadow-sm">
                    <div className="flex items-center justify-between border-b pb-3 mb-4">
                        <h3 className="font-semibold text-sm text-text_1 flex items-center gap-2">
                            <CreditCard className="w-4 h-4 text-purple-600" />
                            Service & Escrow
                        </h3>
                    </div>

                    <div className="space-y-2.5 text-xs">
                        {servicesList.length > 0 ? (
                            <div>
                                <span className="text-gray-500 font-medium">Booked Services ({servicesList.length}):</span>
                                <div className="mt-1 space-y-1.5 bg-gray-50 p-2.5 rounded-lg border">
                                    {servicesList.map((svc, idx) => (
                                        <div key={idx} className="flex justify-between items-center text-xs pb-1 border-b last:border-0 last:pb-0">
                                            <div>
                                                <p className="font-medium text-gray-900">{svc.name || svc.serviceName || svc.subServiceName || "Service Item"}</p>
                                                <p className="text-[10px] text-gray-500">{svc.categoryName || svc.duration || ""}</p>
                                            </div>
                                            <span className="font-semibold text-gray-800">₦{Number(svc.price || 0).toLocaleString("en-NG")}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div>
                                <span className="text-gray-500">Service:</span>
                                <p className="font-bold text-sm text-text_1 mt-0.5">{serviceName}</p>
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <span className="text-gray-500">Scheduled Date:</span>
                                <p className="font-medium text-text_1 mt-0.5">{order.preferredDate || "—"}</p>
                            </div>
                            <div>
                                <span className="text-gray-500">Time:</span>
                                <p className="font-medium text-text_1 mt-0.5">{order.preferredTime || "—"}</p>
                            </div>
                        </div>

                        {/* Doorstep Start-OTP Security */}
                        <div className="pt-2 border-t">
                            <span className="text-gray-500">Doorstep Verification Code:</span>
                            <div className="mt-1">
                                {order.startOtpVerified ? (
                                    <span className="inline-flex items-center gap-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[11px] font-semibold">
                                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Start-OTP Verified
                                    </span>
                                ) : startOtp ? (
                                    <div className="flex items-center gap-2">
                                        <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded text-[11px] font-semibold">
                                            <KeyRound className="w-3 h-3 text-amber-600" /> Code:
                                            <span className="font-mono text-xs font-bold text-amber-900 tracking-wider ml-1">{startOtp}</span>
                                        </span>
                                        <span className="text-[10px] text-gray-500">(Pending Provider Arrival)</span>
                                    </div>
                                ) : (
                                    <span className="text-gray-400 text-xs">—</span>
                                )}
                            </div>
                        </div>

                        <div className="pt-2 border-t mt-2">
                            {order.pricing ? (
                                <div className="space-y-1.5 text-xs">
                                    <div className="flex justify-between text-gray-600">
                                        <span>Services Subtotal:</span>
                                        <span>₦{Number(order.pricing.servicesSubtotal || 0).toLocaleString("en-NG")}</span>
                                    </div>
                                    <div className="flex justify-between text-gray-600">
                                        <span>Transport Allowance (100% to Provider):</span>
                                        <span className="text-emerald-700 font-medium">₦{Number(order.pricing.transportFee || 0).toLocaleString("en-NG")}</span>
                                    </div>
                                    <div className="flex justify-between text-gray-600">
                                        <span>VAT (7.5%):</span>
                                        <span>₦{Number(order.pricing.vatAmount || 0).toLocaleString("en-NG")}</span>
                                    </div>
                                    <div className="flex justify-between font-bold text-text_1 pt-1 border-t">
                                        <span>Total Customer Paid:</span>
                                        <span>₦{Number(order.pricing.grossTotal || totalAmount).toLocaleString("en-NG")}</span>
                                    </div>
                                    <div className="flex justify-between text-gray-500">
                                        <span>Platform Commission (15%):</span>
                                        <span>₦{Math.round(Number(order.pricing.servicesSubtotal || 0) * 0.15).toLocaleString("en-NG")}</span>
                                    </div>
                                    <div className="flex justify-between font-semibold text-emerald-700">
                                        <span>Net Provider Payout:</span>
                                        <span>₦{Number(order.payoutAmount || order.pricing.providerTotalPayout || 0).toLocaleString("en-NG")}</span>
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-1.5 text-xs">
                                    <div className="flex justify-between py-1">
                                        <span className="text-gray-500">Total Customer Paid:</span>
                                        <span className="font-bold text-text_1">₦{totalAmount.toLocaleString("en-NG")}</span>
                                    </div>
                                    <div className="flex justify-between py-1 text-gray-500">
                                        <span>Platform Commission (5%):</span>
                                        <span>₦{platformFee.toLocaleString("en-NG")}</span>
                                    </div>
                                    <div className="flex justify-between py-1 font-semibold text-emerald-700">
                                        <span>Provider Payout:</span>
                                        <span>₦{payoutAmount.toLocaleString("en-NG")}</span>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="pt-2 border-t">
                            <span className="text-gray-500">Escrow Status:</span>
                            <div className="mt-1">
                                {order.escrowSettled ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[11px] font-semibold">
                                        <CheckCircle2 className="w-3 h-3" /> Payout Settled to Provider
                                    </span>
                                ) : order.escrowRefunded ? (
                                    <span className="inline-flex items-center gap-1 text-gray-700 bg-gray-100 border border-gray-300 px-2 py-0.5 rounded text-[11px] font-semibold">
                                        <RotateCcw className="w-3 h-3" /> Refunded to Customer
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded text-[11px] font-semibold">
                                        <Clock className="w-3 h-3" /> Held in Platform Escrow
                                    </span>
                                )}
                            </div>
                        </div>

                        <div>
                            <span className="text-gray-500">Paystack Reference:</span>
                            <div className="flex items-center gap-1 mt-0.5">
                                <span className="font-mono text-gray-600 truncate">{order.paymentReference || "—"}</span>
                                {order.paymentReference && (
                                    <button onClick={() => handleCopy(order.paymentReference)}>
                                        <GoCopy className="w-3 h-3 text-gray-400 hover:text-gray-600" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Service Evidence Photos Section */}
            {(order.providerCompletionPhotos?.length > 0 || order.userApprovalPhotos?.length > 0) && (
                <div className="mt-8 bg-white border rounded-xl p-5 shadow-sm">
                    <h3 className="text-sm font-semibold text-text_1 mb-5">📸 Service Evidence Photos</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Provider Completion Photos */}
                        {order.providerCompletionPhotos?.length > 0 && (
                            <div className="p-4 border rounded-lg bg-emerald-50 border-emerald-200">
                                <h4 className="text-sm font-semibold text-emerald-900 mb-3">
                                    ✅ Provider Completion Photos
                                </h4>
                                <div className="flex flex-wrap gap-2">
                                    {order.providerCompletionPhotos.map((photo) => (
                                        <a
                                            key={photo.url}
                                            href={photo.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="group relative w-24 h-24 rounded-lg overflow-hidden border border-emerald-300 hover:border-emerald-500 transition flex-shrink-0"
                                        >
                                            <img
                                                src={photo.url}
                                                alt="Provider completion"
                                                className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                                            />
                                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                                                <ExternalLink className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                            </div>
                                        </a>
                                    ))}
                                </div>
                                <p className="text-xs text-emerald-700 mt-2">
                                    {order.providerCompletionPhotos.length} photo{order.providerCompletionPhotos.length !== 1 ? "s" : ""} submitted when marking service complete
                                </p>
                            </div>
                        )}

                        {/* User Approval Photos */}
                        {order.userApprovalPhotos?.length > 0 && (
                            <div className="p-4 border rounded-lg bg-blue-50 border-blue-200">
                                <h4 className="text-sm font-semibold text-blue-900 mb-3">
                                    👍 Customer Approval Photos
                                </h4>
                                <div className="flex flex-wrap gap-2">
                                    {order.userApprovalPhotos.map((photo) => (
                                        <a
                                            key={photo.url}
                                            href={photo.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="group relative w-24 h-24 rounded-lg overflow-hidden border border-blue-300 hover:border-blue-500 transition flex-shrink-0"
                                        >
                                            <img
                                                src={photo.url}
                                                alt="Customer approval"
                                                className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                                            />
                                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                                                <ExternalLink className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                            </div>
                                        </a>
                                    ))}
                                </div>
                                <p className="text-xs text-blue-700 mt-2">
                                    {order.userApprovalPhotos.length} photo{order.userApprovalPhotos.length !== 1 ? "s" : ""} submitted when approving service
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Dispute Resolution Confirmation Modal */}
            {showModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border">
                        <div className="flex items-center gap-3 mb-4">
                            <div
                                className={`w-10 h-10 rounded-full flex items-center justify-center ${
                                    resolutionType === "release_to_provider"
                                        ? "bg-emerald-100 text-emerald-600"
                                        : "bg-red-100 text-red-600"
                                }`}
                            >
                                {resolutionType === "release_to_provider" ? (
                                    <Check className="w-5 h-5" />
                                ) : (
                                    <RotateCcw className="w-5 h-5" />
                                )}
                            </div>
                            <div>
                                <h3 className="text-lg font-bold text-gray-900">
                                    {resolutionType === "release_to_provider"
                                        ? "Release Escrow to Provider"
                                        : "Refund Customer"}
                                </h3>
                                <p className="text-xs text-gray-500">Order #{orderId?.slice(0, 10)}</p>
                            </div>
                        </div>

                        <p className="text-sm text-gray-600 mb-4">
                            {resolutionType === "release_to_provider"
                                ? `This action will mark the order as APPROVED and instantly credit ₦${payoutAmount.toLocaleString(
                                      "en-NG"
                                  )} to the provider's wallet balance.`
                                : `This action will mark the order as REFUNDED and release ₦${totalAmount.toLocaleString(
                                      "en-NG"
                                  )} from escrow back to the customer.`}
                        </p>

                        <div className="mb-4">
                            <label className="block text-xs font-semibold text-gray-700 mb-1">
                                Admin Notes / Reason (Optional):
                            </label>
                            <textarea
                                rows={3}
                                className="w-full border rounded-lg p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                                placeholder="Explain why this dispute was resolved in this manner..."
                                value={adminNotes}
                                onChange={(e) => setAdminNotes(e.target.value)}
                            />
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-2 border-t">
                            <button
                                type="button"
                                onClick={() => setShowModal(false)}
                                disabled={isResolving}
                                className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmResolution}
                                disabled={isResolving}
                                className={`px-4 py-2 text-sm font-semibold text-white rounded-lg transition ${
                                    resolutionType === "release_to_provider"
                                        ? "bg-emerald-600 hover:bg-emerald-700"
                                        : "bg-red-600 hover:bg-red-700"
                                }`}
                            >
                                {isResolving ? "Processing..." : "Confirm & Execute"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default OrderDetails;
