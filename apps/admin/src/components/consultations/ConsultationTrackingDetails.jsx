import { useState, useEffect } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { doc, onSnapshot, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../../config/firebase";
import {
    ArrowLeft,
    Video,
    MapPin,
    Clock,
    CheckCircle2,
    ShieldAlert,
    ShieldCheck,
    AlertTriangle,
    KeyRound,
    User,
    Calendar,
    Phone,
    Mail,
    Wallet,
    DollarSign,
    Check,
    Copy,
    Hourglass,
    Activity,
    Layers,
    FileText,
    Award,
} from "lucide-react";
import toast from "react-hot-toast";

const STATUS_CONFIG = {
    upcoming: { label: "Confirmed", bg: "bg-amber-100 text-amber-800 border-amber-300" },
    confirmed: { label: "Confirmed", bg: "bg-amber-100 text-amber-800 border-amber-300" },
    provider_en_route: { label: "En Route to Client", bg: "bg-blue-100 text-blue-800 border-blue-300" },
    service_started: { label: "Session In Progress", bg: "bg-purple-100 text-purple-800 border-purple-300" },
    completed: { label: "Session Completed", bg: "bg-emerald-100 text-emerald-800 border-emerald-300" },
    approved: { label: "Approved & Settled", bg: "bg-emerald-100 text-emerald-800 border-emerald-300" },
    disputed: { label: "Disputed", bg: "bg-rose-100 text-rose-800 border-rose-300" },
    refunded: { label: "Refunded", bg: "bg-slate-100 text-slate-800 border-slate-300" },
};

const formatTimestamp = (ts) => {
    if (!ts) return "—";
    if (ts.toDate && typeof ts.toDate === "function") {
        return ts.toDate().toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            day: "numeric",
            month: "short",
        });
    }
    if (ts.seconds) {
        return new Date(ts.seconds * 1000).toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            day: "numeric",
            month: "short",
        });
    }
    return "—";
};

export default function ConsultationTrackingDetails() {
    const { orderId } = useParams();
    const navigate = useNavigate();

    const [order, setOrder] = useState(null);
    const [sessionData, setSessionData] = useState(null);
    const [startOtp, setStartOtp] = useState(null);
    const [loading, setLoading] = useState(true);

    // Dispute resolution modal / action
    const [resolving, setResolving] = useState(false);
    const [resolutionType, setResolutionType] = useState(null); // "release_to_provider" | "refund_customer"
    const [adminNotes, setAdminNotes] = useState("");
    const [showModal, setShowModal] = useState(false);

    // 1. Subscribe to order
    useEffect(() => {
        if (!orderId) return;
        const unsub = onSnapshot(
            doc(db, "orders", orderId),
            (snap) => {
                if (snap.exists()) {
                    setOrder({ id: snap.id, ...snap.data() });
                } else {
                    setOrder(null);
                }
                setLoading(false);
            },
            (err) => {
                console.error("Order load error:", err);
                setLoading(false);
            }
        );
        return () => unsub();
    }, [orderId]);

    // 2. Subscribe to forensic session audit logs in consultationSessions
    useEffect(() => {
        if (!orderId) return;
        const unsub = onSnapshot(
            doc(db, "consultationSessions", orderId),
            (snap) => {
                if (snap.exists()) {
                    setSessionData(snap.data());
                } else {
                    setSessionData(null);
                }
            }
        );
        return () => unsub();
    }, [orderId]);

    // 3. Subscribe to doorstep OTP secrets in orderSecrets
    useEffect(() => {
        if (!orderId) return;
        const unsub = onSnapshot(doc(db, "orderSecrets", orderId), (snap) => {
            if (snap.exists()) {
                setStartOtp(snap.data()?.startOtp || null);
            } else {
                setStartOtp(null);
            }
        });
        return () => unsub();
    }, [orderId]);

    const handleCopy = (text) => {
        navigator.clipboard.writeText(text);
        toast.success("Copied to clipboard!");
    };

    const handleResolveDispute = async () => {
        if (!resolutionType || !orderId) return;
        try {
            setResolving(true);
            const resolveDisputeFn = httpsCallable(functions, "resolveOrderDispute");
            await resolveDisputeFn({
                orderId,
                resolution: resolutionType,
                adminNotes: adminNotes.trim(),
            });
            toast.success(
                resolutionType === "release_to_provider"
                    ? "Dispute resolved: Escrow payout released to specialist!"
                    : "Dispute resolved: Refund credited back to client!"
            );
            setShowModal(false);
        } catch (err) {
            console.error("Error resolving dispute:", err);
            toast.error(err?.message || "Failed to resolve dispute");
        } finally {
            setResolving(false);
        }
    };

    if (loading) {
        return (
            <div className="py-24 text-center text-gray-500 font-bold text-sm">
                Loading consultation tracking and forensic logs...
            </div>
        );
    }

    if (!order) {
        return (
            <div className="py-20 text-center space-y-4">
                <p className="text-gray-500">Consultation order #{orderId} not found.</p>
                <Link
                    to="/field-experts"
                    className="inline-flex items-center gap-1 text-indigo-600 font-bold text-sm"
                >
                    <ArrowLeft className="w-4 h-4" />
                    Back to Field Experts Hub
                </Link>
            </div>
        );
    }

    const isPhysical = order.sessionType === "physical" || order.mode === "physical";
    const currentStatus = order.orderStatus || order.status || "confirmed";
    const effectiveOtp = startOtp || order.startOtp;

    // Timeline steps
    const steps = isPhysical
        ? [
              { status: "confirmed", title: "Consultation Confirmed" },
              { status: "provider_en_route", title: "Specialist En Route" },
              { status: "service_started", title: "Meetup In Progress" },
              { status: "completed", title: "Session Completed" },
              { status: "approved", title: "Approved & Settled" },
          ]
        : [
              { status: "confirmed", title: "Consultation Confirmed" },
              { status: "service_started", title: "Live HD Call In Progress" },
              { status: "completed", title: "Session Completed" },
              { status: "approved", title: "Approved & Settled" },
          ];

    let currentStepIndex = 0;
    if (currentStatus === "approved") {
        currentStepIndex = steps.length - 1;
    } else if (currentStatus === "completed") {
        currentStepIndex = steps.findIndex((s) => s.status === "completed");
    } else if (currentStatus === "service_started") {
        currentStepIndex = steps.findIndex((s) => s.status === "service_started");
    } else if (currentStatus === "provider_en_route") {
        currentStepIndex = steps.findIndex((s) => s.status === "provider_en_route");
    } else {
        currentStepIndex = 0;
    }

    return (
        <div className="pb-24 pt-2 max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
            {/* Top Navigation */}
            <div className="flex items-center justify-between border-b border-gray-200 pb-4">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate("/field-experts")}
                        className="p-2 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 cursor-pointer shadow-2xs transition-colors"
                        title="Back to Field Experts"
                    >
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                                Consultation Audit & Tracking
                            </span>
                            <span className="font-mono text-xs font-black text-gray-900">
                                #{order.bookingId || order.id.slice(-6).toUpperCase()}
                            </span>
                        </div>
                        <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                            {order.consultationName || `${order.expertiseType} Session`}
                        </h1>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                            STATUS_CONFIG[currentStatus]?.bg || "bg-gray-100 text-gray-800"
                        }`}
                    >
                        {currentStatus === "service_started" && (
                            <span className="w-2 h-2 rounded-full bg-purple-600 animate-ping" />
                        )}
                        {STATUS_CONFIG[currentStatus]?.label || currentStatus}
                    </span>
                </div>
            </div>

            {/* Disputed Alert Banner */}
            {currentStatus === "disputed" && (
                <div className="rounded-3xl border-2 border-rose-300 bg-rose-50/90 p-5 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-start gap-3">
                            <ShieldAlert className="w-6 h-6 text-rose-600 mt-0.5 shrink-0" />
                            <div>
                                <h3 className="font-black text-rose-950 text-base">
                                    Dispute Open: Requires Administrator Resolution
                                </h3>
                                <p className="text-xs text-rose-800 mt-1 leading-relaxed">
                                    <strong>Client Reason:</strong> {order.disputeReason || "No statement provided."}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                onClick={() => {
                                    setResolutionType("release_to_provider");
                                    setShowModal(true);
                                }}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs cursor-pointer"
                            >
                                Release to Specialist
                            </button>
                            <button
                                onClick={() => {
                                    setResolutionType("refund_customer");
                                    setShowModal(true);
                                }}
                                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs cursor-pointer"
                            >
                                Refund Client
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Resolved Dispute Summary */}
            {order.disputeResolution && (
                <div className="rounded-2xl border border-emerald-300 bg-emerald-50/80 p-4 flex items-start gap-3 text-xs">
                    <ShieldCheck className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
                    <div>
                        <div className="font-bold text-emerald-950">
                            Dispute Resolved:{" "}
                            {order.disputeResolution.resolution === "release_to_provider"
                                ? "Payment released to specialist"
                                : "Refund approved for client"}
                        </div>
                        {order.disputeResolution.adminNotes && (
                            <div className="text-emerald-800 mt-0.5">
                                Admin Notes: {order.disputeResolution.adminNotes}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Stepper Progress Bar */}
            <div className="bg-white border border-gray-200/90 rounded-3xl p-6 shadow-xs">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-4">
                    Lifecycle Execution Status
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
                    {steps.map((st, idx) => {
                        const isDone = idx <= currentStepIndex;
                        const isCur = idx === currentStepIndex;
                        const ts =
                            st.status === "approved"
                                ? order.statusHistory?.approved
                                : st.status === "confirmed"
                                ? order.statusHistory?.confirmed || order.createdAt
                                : order.statusHistory?.[st.status];

                        return (
                            <div
                                key={st.status}
                                className={`p-3.5 rounded-2xl border transition-all ${
                                    isCur
                                        ? "border-purple-400 bg-purple-50/50 shadow-xs ring-1 ring-purple-300"
                                        : isDone
                                        ? "border-emerald-200 bg-emerald-50/30 text-gray-800"
                                        : "border-gray-200/80 bg-gray-50/50 text-gray-400"
                                }`}
                            >
                                <div className="flex items-center gap-2 mb-1">
                                    <div
                                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                                            isDone ? "bg-emerald-600 text-white" : "bg-gray-200 text-gray-600"
                                        }`}
                                    >
                                        {isDone ? <Check className="w-3 h-3" /> : idx + 1}
                                    </div>
                                    <span
                                        className={`text-xs font-extrabold truncate ${
                                            isDone ? "text-gray-900" : "text-gray-400"
                                        }`}
                                    >
                                        {st.title}
                                    </span>
                                </div>
                                <div className="text-[10px] text-gray-500 font-mono">
                                    {ts ? formatTimestamp(ts) : isDone ? "Completed" : "Pending"}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Forensic Session Audit Box */}
            <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-md space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/40 text-indigo-400 flex items-center justify-center">
                            <Activity className="w-5 h-5" />
                        </div>
                        <div>
                            <h2 className="text-base sm:text-lg font-black">
                                Forensic Session Audit Logs
                            </h2>
                            <p className="text-xs text-slate-300">
                                Synchronized attendance facts recorded server-side during the live consultation.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-indigo-300 font-mono">
                            Session State: {sessionData?.sessionState || (order.orderStatus === "service_started" ? "in_progress" : "waiting")}
                        </span>
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                    {/* Client Entry */}
                    <div className="bg-white/5 rounded-2xl p-4 border border-white/10">
                        <div className="text-slate-400 font-bold mb-1 uppercase tracking-wider text-[10px]">
                            Client Joined Room
                        </div>
                        <div className="font-mono font-bold text-sm text-white">
                            {formatTimestamp(sessionData?.clientJoinedAt)}
                        </div>
                        <div className="text-[11px] text-slate-300 mt-1">
                            {sessionData?.clientMinutesFromStart !== undefined
                                ? `${sessionData.clientMinutesFromStart} min from scheduled start`
                                : "Timestamp recorded upon token issuance"}
                        </div>
                    </div>

                    {/* Specialist Entry */}
                    <div className="bg-white/5 rounded-2xl p-4 border border-white/10">
                        <div className="text-slate-400 font-bold mb-1 uppercase tracking-wider text-[10px]">
                            Specialist Joined Room
                        </div>
                        <div className="font-mono font-bold text-sm text-white">
                            {formatTimestamp(sessionData?.providerJoinedAt)}
                        </div>
                        <div className="text-[11px] text-slate-300 mt-1">
                            {sessionData?.providerJoinedLate ? (
                                <span className="text-amber-400 font-bold">
                                    ⚠️ {sessionData.providerLateMinutes || 15}m Late Join Recorded
                                </span>
                            ) : (
                                "Attended within scheduled window"
                            )}
                        </div>
                    </div>

                    {/* Mutual Overlap */}
                    <div className="bg-white/5 rounded-2xl p-4 border border-white/10">
                        <div className="text-slate-400 font-bold mb-1 uppercase tracking-wider text-[10px]">
                            Mutual Overlap & Heartbeats
                        </div>
                        <div className="font-mono font-bold text-sm text-white">
                            {sessionData?.totalOverlapSeconds
                                ? `${Math.floor(sessionData.totalOverlapSeconds / 60)}m ${sessionData.totalOverlapSeconds % 60}s`
                                : sessionData?.bothConnectedAt
                                ? "Session Active"
                                : "No Overlap Recorded"}
                        </div>
                        <div className="text-[11px] text-slate-300 mt-1">
                            {sessionData?.bothConnectedAt
                                ? `Both connected: ${formatTimestamp(sessionData.bothConnectedAt)}`
                                : "Awaiting both participants"}
                        </div>
                    </div>

                    {/* Doorstep OTP or Online Call Mode */}
                    <div className="bg-white/5 rounded-2xl p-4 border border-white/10">
                        <div className="text-slate-400 font-bold mb-1 uppercase tracking-wider text-[10px]">
                            {isPhysical ? "Doorstep Code (OTP)" : "Connection Type"}
                        </div>
                        <div className="font-mono font-bold text-sm text-white flex items-center gap-2">
                            {isPhysical ? (
                                <>
                                    <KeyRound className="w-4 h-4 text-amber-400" />
                                    <span>{effectiveOtp || "—"}</span>
                                </>
                            ) : (
                                <>
                                    <Video className="w-4 h-4 text-purple-400" />
                                    <span>Encrypted 1-on-1 Stream</span>
                                </>
                            )}
                        </div>
                        <div className="text-[11px] text-slate-300 mt-1">
                            {isPhysical ? (
                                order.startOtpVerified ? (
                                    <span className="text-emerald-400 font-bold">
                                        ✓ Verified at meetup
                                    </span>
                                ) : (
                                    "Pending on-site verification"
                                )
                            ) : (
                                "WebRTC SFU Video & Voice"
                            )}
                        </div>
                    </div>
                </div>

                {/* Late Arrival Penalty Audit */}
                {sessionData?.providerJoinedLate && (
                    <div className="bg-amber-500/10 border border-amber-400/30 rounded-2xl p-4 text-xs text-amber-200 flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                        <div>
                            <span className="font-bold text-amber-300">
                                15-Minute Late Arrival Policy Triggered:
                            </span>{" "}
                            Specialist entered the session {sessionData.providerLateMinutes || 15} minutes after the scheduled start time.{" "}
                            {sessionData.extensionAccepted === true
                                ? "Client accepted session extension (+time delivered)."
                                : sessionData.extensionAccepted === false
                                ? "Client elected to end on schedule; a 25% refund was applied to client wallet."
                                : "Extension decision pending with client."}
                        </div>
                    </div>
                )}
            </div>

            {/* 2-Column Responsive Layout: Parties & Financial Escrow */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Column 1: Client & Specialist Information */}
                <div className="lg:col-span-2 space-y-6">
                    <div className="bg-white border border-gray-200/90 rounded-3xl p-6 shadow-xs space-y-5">
                        <h3 className="font-black text-gray-900 text-base">
                            Participants Dossier
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {/* Client Box */}
                            <div className="p-4 rounded-2xl border border-gray-200 bg-gray-50/50 space-y-2 text-xs">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                                    Client (Customer)
                                </div>
                                <div className="font-black text-sm text-gray-900">
                                    {order.userName || "Client"}
                                </div>
                                <div className="text-gray-600 flex items-center gap-1.5">
                                    <Phone className="w-3.5 h-3.5 text-gray-400" />
                                    <span>{order.userPhone || order.contactNumber || "—"}</span>
                                </div>
                                <div className="text-gray-600 flex items-center gap-1.5 truncate">
                                    <Mail className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                    <span className="truncate">{order.userEmail || "—"}</span>
                                </div>
                                {order.address && (
                                    <div className="text-gray-600 flex items-center gap-1.5 pt-1 border-t border-gray-200/60">
                                        <MapPin className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                        <span className="truncate">{order.address}</span>
                                    </div>
                                )}
                            </div>

                            {/* Specialist Box */}
                            <div className="p-4 rounded-2xl border border-gray-200 bg-gray-50/50 space-y-2 text-xs">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                                    Field Expert (Specialist)
                                </div>
                                <div className="font-black text-sm text-gray-900">
                                    {order.expertName || order.providerName || "Assigned Expert"}
                                </div>
                                <div className="text-gray-600 flex items-center gap-1.5">
                                    <Phone className="w-3.5 h-3.5 text-gray-400" />
                                    <span>{order.expertPhone || order.providerPhone || "—"}</span>
                                </div>
                                <div className="text-indigo-700 font-semibold flex items-center gap-1.5">
                                    <Award className="w-3.5 h-3.5" />
                                    <span>{order.expertiseType || "Specialist Advisory"}</span>
                                </div>
                                <div className="text-gray-500 font-mono text-[11px] pt-1 border-t border-gray-200/60">
                                    UID: {(order.expertId || order.providerId || "").slice(0, 10)}…
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Column 2: Escrow & Financial Settlement */}
                <div className="space-y-6">
                    <div className="bg-white border border-gray-200/90 rounded-3xl p-6 shadow-xs space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="font-black text-gray-900 text-base">
                                Financial Settlement
                            </h3>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Escrow Protected
                            </span>
                        </div>

                        <div className="space-y-2.5 text-xs text-gray-600">
                            <div className="flex justify-between">
                                <span>Gross Total Paid</span>
                                <span className="font-bold text-gray-900">
                                    ₦{Number(order.totalAmount || order.amount || 0).toLocaleString("en-NG")}
                                </span>
                            </div>
                            <div className="flex justify-between text-gray-500 text-[11px]">
                                <span>Duration</span>
                                <span>{order.hours ? `${order.hours} hr(s)` : order.duration || "1 hr"}</span>
                            </div>
                            <div className="flex justify-between text-gray-500 text-[11px]">
                                <span>Rate / Hour</span>
                                <span>₦{Number(order.ratePerHour || 5000).toLocaleString("en-NG")}</span>
                            </div>
                            <div className="flex justify-between text-gray-500 text-[11px]">
                                <span>VAT (7.5%)</span>
                                <span>₦{Number(order.vat || 0).toLocaleString("en-NG")}</span>
                            </div>

                            <hr className="border-gray-200 my-2" />

                            <div className="flex justify-between text-emerald-800 font-bold">
                                <span>Specialist Net Payout</span>
                                <span>
                                    ₦{Number(order.payoutAmount || order.pricing?.providerTotalPayout || Math.round((order.totalAmount || 0) * 0.9)).toLocaleString("en-NG")}
                                </span>
                            </div>

                            {order.clientRefund && (
                                <div className="flex justify-between text-amber-800 font-bold bg-amber-50 p-2 rounded-xl">
                                    <span>Client Refund Applied</span>
                                    <span>₦{Number(order.clientRefund).toLocaleString("en-NG")}</span>
                                </div>
                            )}

                            <div className="flex justify-between text-gray-500 text-[11px] pt-1">
                                <span>Platform Fee</span>
                                <span>
                                    ₦{Number(order.platformFee || Math.round((order.totalAmount || 0) * 0.1)).toLocaleString("en-NG")}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Dispute Resolution Modal */}
            {showModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
                    <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
                        <div className="flex items-center gap-3">
                            <div
                                className={`w-10 h-10 rounded-2xl flex items-center justify-center text-white ${
                                    resolutionType === "release_to_provider" ? "bg-emerald-600" : "bg-rose-600"
                                }`}
                            >
                                <ShieldAlert className="w-5 h-5" />
                            </div>
                            <div>
                                <h3 className="font-extrabold text-gray-900 text-base">
                                    {resolutionType === "release_to_provider"
                                        ? "Release Escrow to Specialist"
                                        : "Approve Refund to Client"}
                                </h3>
                                <p className="text-xs text-gray-500">
                                    Order #{orderId.slice(-6).toUpperCase()}
                                </p>
                            </div>
                        </div>

                        <p className="text-xs text-gray-600 leading-relaxed">
                            {resolutionType === "release_to_provider"
                                ? "This will overrule the client's dispute, mark the consultation as Approved, and credit the specialist's wallet."
                                : "This will uphold the dispute, mark the consultation as Refunded, and credit the total booking amount back to the client's wallet."}
                        </p>

                        <div className="space-y-1.5">
                            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-700">
                                Administrator Resolution Notes (Optional)
                            </label>
                            <textarea
                                value={adminNotes}
                                onChange={(e) => setAdminNotes(e.target.value)}
                                placeholder="State findings based on session heartbeats and attendance facts..."
                                rows={3}
                                className="w-full p-2.5 rounded-xl border border-gray-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2">
                            <button
                                onClick={() => setShowModal(false)}
                                className="px-4 py-2 rounded-xl border border-gray-200 text-gray-700 text-xs font-bold hover:bg-gray-50 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleResolveDispute}
                                disabled={resolving}
                                className={`px-5 py-2 rounded-xl text-white text-xs font-bold cursor-pointer shadow-md ${
                                    resolutionType === "release_to_provider"
                                        ? "bg-emerald-600 hover:bg-emerald-700"
                                        : "bg-rose-600 hover:bg-rose-700"
                                }`}
                            >
                                {resolving ? "Executing..." : "Confirm & Resolve"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
