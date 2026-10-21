import React, { useState } from "react";
import {
    Video,
    CheckCircle2,
    XCircle,
    Clock,
    AlertTriangle,
    ExternalLink,
    Play,
    Tag,
    Briefcase,
    Calendar,
    Layers,
    X,
} from "lucide-react";
import { useGlobalContext } from "../../context/ContextExport";

/**
 * World-Class Work Proof Inspection Card
 */
const WorkProofCard = ({ doc, verificationDocId }) => {
    const [actionType, setActionType] = useState(""); // "approve" or "reject"
    const [showRejectModal, setShowRejectModal] = useState(false);
    const [reasonForReject, setReasonForReject] = useState("");
    const [videoError, setVideoError] = useState(false);

    const { handleUpdateSingleDocument, updatingState } = useGlobalContext();

    const docId = verificationDocId || doc?.id;
    const userId = doc?.userId;

    const isFieldExpert = doc?.type === "expert";
    const serviceTitle =
        doc?.service?.name ||
        doc?.expertise?.name ||
        (isFieldExpert ? "Field Expert Practice" : "Service Provider Operations");

    const formatTimestamp = (timestamp) => {
        if (!timestamp) return "Recent";
        try {
            const date = timestamp.seconds
                ? new Date(timestamp.seconds * 1000)
                : new Date(timestamp);
            return date.toLocaleDateString("en-US", {
                year: "numeric",
                month: "short",
                day: "numeric",
            });
        } catch {
            return "Recent";
        }
    };

    const isVideoApproved = doc?.videoStatus === "approved";
    const isVideoRejected = doc?.videoStatus === "rejected" || doc?.videoStatus === "declined";
    const isVideoPending = !isVideoApproved && !isVideoRejected;

    const handleAccept = async () => {
        setActionType("approve");
        if (!docId) return;
        try {
            await handleUpdateSingleDocument(docId, "video", "approved", "", userId);
        } catch (error) {
            console.error("Failed to approve video:", error);
        }
    };

    const handleRejectSubmit = async (e) => {
        e.preventDefault();
        if (!reasonForReject.trim()) return;

        setActionType("reject");
        if (!docId) return;

        try {
            await handleUpdateSingleDocument(docId, "video", "rejected", reasonForReject, userId);
            setShowRejectModal(false);
            setReasonForReject("");
        } catch (error) {
            console.error("Failed to reject video:", error);
        }
    };

    // Standard video rejection suggestions
    const quickVideoReasons = [
        "Video does not demonstrate actual work or practical skill.",
        "Video quality / resolution is too low to verify techniques.",
        "Audio is inaudible or commentary is missing.",
        "Work shown does not match the registered service category.",
        "Video appears to be third-party / copied from the web.",
    ];

    return (
        <div className="bg-white rounded-2xl border border-gray-200/80 p-5 sm:p-6 shadow-xs space-y-5">
            {/* Header info */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-gray-100">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                        <Video className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-200">
                                {isFieldExpert ? "Expert Work Proof" : "Service Demonstration"}
                            </span>
                            <span className="text-xs text-gray-400">
                                Submitted {formatTimestamp(doc?.submittedAt)}
                            </span>
                        </div>
                        <h3 className="text-base font-bold text-gray-900 mt-0.5">
                            {serviceTitle}
                        </h3>
                    </div>
                </div>

                <div>
                    {isVideoApproved ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Work Proof Approved
                        </span>
                    ) : isVideoRejected ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            <XCircle className="w-3.5 h-3.5 text-rose-600" />
                            Work Proof Declined
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            Pending Audit
                        </span>
                    )}
                </div>
            </div>

            {/* Video Player Station & Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left 7 Cols: Video Player */}
                <div className="lg:col-span-7 bg-black rounded-xl overflow-hidden aspect-video relative flex items-center justify-center shadow-md">
                    {doc?.videoUrl && !videoError ? (
                        <video
                            src={doc.videoUrl}
                            controls
                            playsInline
                            onError={() => setVideoError(true)}
                            className="w-full h-full object-contain"
                        />
                    ) : (
                        <div className="p-6 text-center text-gray-400 space-y-2">
                            <Video className="w-10 h-10 mx-auto text-gray-600" />
                            <p className="text-xs font-semibold text-gray-300">
                                {videoError ? "Inline Video Streaming Unavailable" : "No Video URL Provided"}
                            </p>
                            {doc?.videoUrl && (
                                <a
                                    href={doc.videoUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400 hover:text-amber-300 underline"
                                >
                                    <span>Open video in external tab</span>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                            )}
                        </div>
                    )}
                </div>

                {/* Right 5 Cols: Service Categories & Audit Details */}
                <div className="lg:col-span-5 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                        <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5" />
                            <span>Service Hierarchy & Skills</span>
                        </h4>

                        {/* Subcategories list */}
                        {doc?.subcategories && doc.subcategories.length > 0 ? (
                            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                                {doc.subcategories.map((sub, sIdx) => (
                                    <div
                                        key={sub.id || sIdx}
                                        className="p-3 rounded-xl bg-gray-50 border border-gray-100 space-y-1.5"
                                    >
                                        <div className="font-bold text-xs text-gray-800">
                                            {sub.name}
                                        </div>
                                        {sub.subServices && sub.subServices.length > 0 && (
                                            <div className="flex flex-wrap gap-1">
                                                {sub.subServices.map((srv, srvIdx) => (
                                                    <span
                                                        key={srv.id || srvIdx}
                                                        className="px-2 py-0.5 rounded-md bg-white border border-gray-200 text-[10px] font-medium text-gray-600"
                                                    >
                                                        {srv.name}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-xs text-gray-500 italic">
                                General service demonstration provided.
                            </p>
                        )}

                        {/* Rejection notice if previously rejected */}
                        {doc?.videoRejectionNotes && (
                            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
                                <div className="flex items-center gap-1.5 font-bold">
                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                                    <span>Decline Feedback:</span>
                                </div>
                                <p className="text-[11px] leading-relaxed">
                                    {doc.videoRejectionNotes}
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Decision Buttons */}
                    <div className="pt-4 border-t border-gray-100">
                        {isVideoApproved ? (
                            <div className="space-y-2">
                                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
                                    <div className="flex items-center gap-2 font-bold">
                                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                        <span>Work Proof Verified & Approved</span>
                                    </div>
                                    <span className="text-[10px] text-emerald-600 uppercase tracking-wider font-extrabold bg-white px-2 py-0.5 rounded-full border border-emerald-200">
                                        Verified
                                    </span>
                                </div>
                                <div className="flex items-center justify-end">
                                    <button
                                        type="button"
                                        disabled={updatingState}
                                        onClick={() => setShowRejectModal(true)}
                                        className="text-[11px] font-semibold text-gray-400 hover:text-rose-600 underline transition-colors"
                                    >
                                        Revoke or request updated work proof video
                                    </button>
                                </div>
                            </div>
                        ) : isVideoRejected ? (
                            <div className="space-y-2">
                                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between">
                                    <div className="flex items-center gap-2 font-bold">
                                        <XCircle className="w-4 h-4 text-rose-600" />
                                        <span>Work Proof Video Declined</span>
                                    </div>
                                    <span className="text-[10px] text-rose-600 uppercase tracking-wider font-extrabold bg-white px-2 py-0.5 rounded-full border border-rose-200">
                                        Declined
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    disabled={updatingState}
                                    onClick={handleAccept}
                                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all disabled:opacity-50"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    <span>
                                        {updatingState && actionType === "approve"
                                            ? "Re-approving..."
                                            : "Re-approve Work Proof"}
                                    </span>
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2">
                                <button
                                    disabled={updatingState}
                                    onClick={handleAccept}
                                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all disabled:opacity-50"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    <span>
                                        {updatingState && actionType === "approve"
                                            ? "Approving..."
                                            : "Approve Work Proof"}
                                    </span>
                                </button>

                                <button
                                    disabled={updatingState}
                                    onClick={() => setShowRejectModal(true)}
                                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs rounded-xl transition-all disabled:opacity-50"
                                >
                                    <XCircle className="w-4 h-4" />
                                    <span>Decline</span>
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Rejection Feedback Modal */}
            {showRejectModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
                    onClick={() => setShowRejectModal(false)}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 space-y-4"
                    >
                        <div className="flex items-start justify-between">
                            <div className="flex items-center gap-2.5">
                                <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                                    <AlertTriangle className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-base text-gray-900">
                                        Decline Work Proof Video
                                    </h3>
                                    <p className="text-xs text-gray-500">
                                        Explain why this demonstration video did not pass audit.
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowRejectModal(false)}
                                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Presets */}
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-2">
                                Standard Video Decline Templates (Click to apply)
                            </label>
                            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                                {quickVideoReasons.map((reason, idx) => (
                                    <button
                                        key={idx}
                                        type="button"
                                        onClick={() => setReasonForReject(reason)}
                                        className="w-full text-left p-2 rounded-lg bg-gray-50 hover:bg-gray-100 border border-gray-200/70 text-xs text-gray-700 transition-colors"
                                    >
                                        {reason}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <form onSubmit={handleRejectSubmit} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                                    Rejection Feedback sent to applicant:
                                </label>
                                <textarea
                                    value={reasonForReject}
                                    onChange={(e) => setReasonForReject(e.target.value)}
                                    rows={3}
                                    placeholder="Provide detailed instruction for what the re-uploaded video should display..."
                                    className="w-full p-3 text-xs bg-gray-50 border border-gray-200 rounded-xl text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                                    required
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100">
                                <button
                                    type="button"
                                    onClick={() => setShowRejectModal(false)}
                                    className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl transition-all"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={updatingState || !reasonForReject.trim()}
                                    className="px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition-all disabled:opacity-50"
                                >
                                    {updatingState ? "Submitting..." : "Confirm Decline"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default WorkProofCard;