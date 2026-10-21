import React, { useEffect, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import {
    ArrowLeft,
    ShieldCheck,
    CheckCircle2,
    XCircle,
    Clock,
    Mail,
    Phone,
    Calendar,
    User,
    Check,
    X,
    AlertTriangle,
    FileCheck2,
    Award,
    ExternalLink,
} from "lucide-react";
import { format, isValid } from "date-fns";
import VerificationDetailsPanel from "../../components/verification/VerificationDetailsPanel";
import { useGlobalContext } from "../../context/ContextExport";
import { getProviderUserProfile } from "../../lib/services";

const VerificationDetails = () => {
    const { userId } = useParams();
    const navigate = useNavigate();

    const {
        currentProviderWorkProof,
        subscribeToWorkProof,
        unsubscribeFromWorkProof,
        handleBatchUpdateVerification,
        updatingState,
    } = useGlobalContext();

    const [providerProfile, setProviderProfile] = useState(null);
    const [isLoadingProfile, setIsLoadingProfile] = useState(true);
    const [showBatchRejectModal, setShowBatchRejectModal] = useState(false);
    const [batchRejectReason, setBatchRejectReason] = useState("");
    const [showApproveConfirmModal, setShowApproveConfirmModal] = useState(false);

    // Subscribe to live verification submissions and load user profile
    useEffect(() => {
        if (userId) {
            subscribeToWorkProof(userId);
            setIsLoadingProfile(true);
            getProviderUserProfile(userId)
                .then((profile) => {
                    setProviderProfile(profile);
                })
                .finally(() => {
                    setIsLoadingProfile(false);
                });
        }

        return () => {
            if (unsubscribeFromWorkProof) {
                unsubscribeFromWorkProof();
            }
        };
    }, [userId]);

    const activeDossier = (currentProviderWorkProof && currentProviderWorkProof[0]) || null;
    const isExpert = activeDossier?.type === "expert" || providerProfile?.userType === "expert";

    // Dynamic readiness score calculation
    const calculateReadiness = () => {
        if (!activeDossier) {
            return {
                total: 3,
                approved: providerProfile?.verified ? 3 : 0,
                percentage: providerProfile?.verified ? 100 : 0,
            };
        }

        let total = 0;
        let approved = 0;
        const docs = activeDossier.documents || {};

        if (docs.governmentId) {
            total++;
            if (docs.governmentId.status === "approved") approved++;
        }
        if (docs.passport) {
            total++;
            if (docs.passport.status === "approved") approved++;
        }
        if (docs.utilityBill) {
            total++;
            if (docs.utilityBill.status === "approved") approved++;
        }
        if (activeDossier.videoUrl) {
            total++;
            if (activeDossier.videoStatus === "approved") approved++;
        }
        if (activeDossier.certifications && activeDossier.certifications.length > 0) {
            total += activeDossier.certifications.length;
            activeDossier.certifications.forEach((c) => {
                if (c.status === "approved") approved++;
            });
        }

        const percentage = total > 0 ? Math.round((approved / total) * 100) : 0;
        return { total, approved, percentage };
    };

    const readiness = calculateReadiness();

    const isDossierApproved =
        activeDossier?.status === "approved" ||
        activeDossier?.verified ||
        providerProfile?.verified;

    const isDossierRejected =
        activeDossier?.status === "rejected" || activeDossier?.status === "declined";

    // Batch approve entire dossier
    const handleConfirmBatchApprove = async () => {
        if (!activeDossier?.id && !userId) return;
        const docId = activeDossier?.id || userId;
        try {
            await handleBatchUpdateVerification(docId, "approved", "", userId);
            setShowApproveConfirmModal(false);
            // Refresh user profile
            const updated = await getProviderUserProfile(userId);
            if (updated) setProviderProfile(updated);
        } catch (error) {
            console.error("Batch approve failed:", error);
        }
    };

    // Batch decline entire dossier
    const handleConfirmBatchDecline = async (e) => {
        e.preventDefault();
        if (!batchRejectReason.trim()) return;
        const docId = activeDossier?.id || userId;
        try {
            await handleBatchUpdateVerification(docId, "rejected", batchRejectReason, userId);
            setShowBatchRejectModal(false);
            setBatchRejectReason("");
            // Refresh user profile
            const updated = await getProviderUserProfile(userId);
            if (updated) setProviderProfile(updated);
        } catch (error) {
            console.error("Batch decline failed:", error);
        }
    };

    const formatJoinedDate = (dateVal) => {
        if (!dateVal) return "N/A";
        try {
            const date = dateVal.seconds ? new Date(dateVal.seconds * 1000) : new Date(dateVal);
            if (isValid(date)) return format(date, "MMM d, yyyy");
        } catch {
            return "N/A";
        }
        return "N/A";
    };

    const providerName =
        providerProfile?.fullName ||
        providerProfile?.displayName ||
        activeDossier?.userName ||
        "Provider Dossier";

    return (
        <div className="space-y-6 pb-24 max-w-7xl mx-auto">
            {/* Top Navigation & Breadcrumb */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate("/verify")}
                        className="p-2 text-gray-600 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 hover:border-gray-300 shadow-xs transition-all active:scale-95"
                        title="Back to Verification Queue"
                    >
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div>
                        <div className="flex items-center gap-2 text-xs text-gray-400 font-medium">
                            <Link to="/verify" className="hover:text-primary_b">
                                Verifications
                            </Link>
                            <span>/</span>
                            <span className="text-gray-600 font-semibold truncate max-w-[200px]">
                                {providerName}
                            </span>
                        </div>
                        <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                            Provider Compliance Dossier
                        </h1>
                    </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                    {/* Status Pill */}
                    {isDossierApproved ? (
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-xs">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            Fully Verified & Authorized
                        </span>
                    ) : isDossierRejected ? (
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 shadow-xs">
                            <XCircle className="w-4 h-4 text-rose-600" />
                            Dossier Declined
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 shadow-xs">
                            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                            Awaiting Compliance Decision
                        </span>
                    )}
                </div>
            </div>

            {/* Executive Provider Dossier Card */}
            <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xs p-5 sm:p-6 space-y-6">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                    {/* Left: Provider Identity & Badges */}
                    <div className="flex items-start sm:items-center gap-4">
                        {providerProfile?.profilePhoto ? (
                            <img
                                src={providerProfile.profilePhoto}
                                alt={providerName}
                                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-white shadow-md ring-2 ring-primary_b/10 shrink-0"
                            />
                        ) : (
                            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-primary_b via-blue-600 to-indigo-700 text-white font-black text-2xl flex items-center justify-center shrink-0 shadow-md">
                                {providerName.charAt(0).toUpperCase()}
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h2 className="text-xl sm:text-2xl font-black text-gray-900 leading-tight">
                                    {providerName}
                                </h2>
                                <span
                                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                        isExpert
                                            ? "bg-purple-100 text-purple-800 border border-purple-200"
                                            : "bg-blue-100 text-blue-800 border border-blue-200"
                                    }`}
                                >
                                    {isExpert ? "Field Expert" : "Service Provider"}
                                </span>
                            </div>

                            {/* Contact items */}
                            <div className="flex items-center gap-3 sm:gap-4 flex-wrap text-xs text-gray-500">
                                {providerProfile?.email && (
                                    <span className="flex items-center gap-1.5">
                                        <Mail className="w-3.5 h-3.5 text-gray-400" />
                                        <span>{providerProfile.email}</span>
                                    </span>
                                )}
                                {providerProfile?.phoneNumber && (
                                    <span className="flex items-center gap-1.5">
                                        <Phone className="w-3.5 h-3.5 text-gray-400" />
                                        <span>{providerProfile.phoneNumber}</span>
                                    </span>
                                )}
                                <span className="flex items-center gap-1.5">
                                    <Calendar className="w-3.5 h-3.5 text-gray-400" />
                                    <span>Joined {formatJoinedDate(providerProfile?.dateCreated)}</span>
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Right: Readiness Score & Quick Decision Toolbar */}
                    <div className="flex flex-col sm:flex-row lg:flex-col items-stretch lg:items-end justify-between gap-4 border-t lg:border-t-0 pt-4 lg:pt-0 border-gray-100">
                        {/* Dossier Completeness Bar */}
                        <div className="w-full sm:w-64 space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-gray-600">Verification Progress</span>
                                <span className="font-black text-primary_b">{readiness.percentage}%</span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-gray-100 overflow-hidden">
                                <div
                                    style={{ width: `${readiness.percentage}%` }}
                                    className={`h-full transition-all duration-500 rounded-full ${
                                        readiness.percentage === 100
                                            ? "bg-emerald-500"
                                            : readiness.percentage > 50
                                            ? "bg-blue-500"
                                            : "bg-amber-500"
                                    }`}
                                />
                            </div>
                            <p className="text-[10px] text-gray-400">
                                {readiness.approved} of {readiness.total} requirements verified
                            </p>
                        </div>

                        {/* Fast Decision Buttons */}
                        <div className="flex items-center gap-2">
                            {isDossierApproved ? (
                                <div className="flex items-center gap-2">
                                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                        <span>Authorized & Live</span>
                                    </div>
                                    <button
                                        disabled={updatingState}
                                        onClick={() => setShowBatchRejectModal(true)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-500 hover:text-rose-600 hover:bg-rose-50 border border-gray-200 hover:border-rose-200 rounded-xl transition-all"
                                        title="Revoke platform approval if compliance violations occur"
                                    >
                                        <XCircle className="w-3.5 h-3.5" />
                                        <span>Revoke Authorization</span>
                                    </button>
                                </div>
                            ) : isDossierRejected ? (
                                <div className="flex items-center gap-2">
                                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                        <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                        <span>Declined</span>
                                    </div>
                                    <button
                                        disabled={updatingState}
                                        onClick={() => setShowApproveConfirmModal(true)}
                                        className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition-all"
                                    >
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Re-approve Dossier</span>
                                    </button>
                                </div>
                            ) : (
                                <>
                                    <button
                                        disabled={updatingState}
                                        onClick={() => setShowApproveConfirmModal(true)}
                                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all disabled:opacity-50"
                                    >
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Approve Entire Dossier</span>
                                    </button>

                                    <button
                                        disabled={updatingState}
                                        onClick={() => setShowBatchRejectModal(true)}
                                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs rounded-xl transition-all disabled:opacity-50"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                        <span>Decline Dossier</span>
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Inspection Tabs & Panels */}
            <VerificationDetailsPanel
                userId={userId}
                providerProfile={providerProfile}
                activeDossier={activeDossier}
            />

            {/* Modal: Confirm Batch Approval */}
            {showApproveConfirmModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
                    onClick={() => setShowApproveConfirmModal(false)}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 space-y-4"
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                                <CheckCircle2 className="w-6 h-6" />
                            </div>
                            <div>
                                <h3 className="font-bold text-base text-gray-900">
                                    Approve Entire Dossier?
                                </h3>
                                <p className="text-xs text-gray-500 mt-0.5">
                                    This will grant full platform certification to {providerName}.
                                </p>
                            </div>
                        </div>

                        <p className="text-xs text-gray-600 leading-relaxed bg-gray-50 p-3 rounded-xl border border-gray-100">
                            All pending identity documents, work proof videos, and professional certificates will be marked as approved. The provider's verified status will immediately become active on the public app.
                        </p>

                        <div className="flex items-center justify-end gap-2.5 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowApproveConfirmModal(false)}
                                className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={updatingState}
                                onClick={handleConfirmBatchApprove}
                                className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs disabled:opacity-50"
                            >
                                {updatingState ? "Authorizing..." : "Yes, Authorize Provider"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Structured Batch Rejection */}
            {showBatchRejectModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
                    onClick={() => setShowBatchRejectModal(false)}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 space-y-4"
                    >
                        <div className="flex items-start justify-between">
                            <div className="flex items-center gap-3">
                                <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                                    <AlertTriangle className="w-6 h-6" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-base text-gray-900">
                                        Decline Entire Dossier
                                    </h3>
                                    <p className="text-xs text-gray-500 mt-0.5">
                                        Please provide the overall compliance reason for declining.
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowBatchRejectModal(false)}
                                className="p-1 text-gray-400 hover:text-gray-600"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleConfirmBatchDecline} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                                    Compliance Feedback:
                                </label>
                                <textarea
                                    value={batchRejectReason}
                                    onChange={(e) => setBatchRejectReason(e.target.value)}
                                    rows={4}
                                    placeholder="Outline the reasons this application cannot be accepted at this time and what the applicant should fix..."
                                    className="w-full p-3 text-xs bg-gray-50 border border-gray-200 rounded-xl text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                                    required
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100">
                                <button
                                    type="button"
                                    onClick={() => setShowBatchRejectModal(false)}
                                    className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={updatingState || !batchRejectReason.trim()}
                                    className="px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs disabled:opacity-50"
                                >
                                    {updatingState ? "Submitting..." : "Confirm Dossier Decline"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default VerificationDetails;
