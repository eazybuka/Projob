import React, { useState } from "react";
import {
    X,
    CheckCircle2,
    XCircle,
    ZoomIn,
    ZoomOut,
    RotateCw,
    Maximize2,
    ExternalLink,
    FileText,
    Calendar,
    AlertTriangle,
    Shield,
} from "lucide-react";
import { useGlobalContext } from "../../context/ContextExport";

/**
 * World-Class Document Inspection Suite
 */
const PreviewTab = ({ doc, previewType, verificationDocId, onClose }) => {
    const [actionType, setActionType] = useState(""); // "approve" or "reject"
    const [showRejectModal, setShowRejectModal] = useState(false);
    const [reasonForReject, setReasonForReject] = useState("");
    const [zoomLevel, setZoomLevel] = useState(1);
    const [rotation, setRotation] = useState(0);

    const { handleUpdateSingleDocument, updatingState } = useGlobalContext();

    const docId = verificationDocId || doc?.id;
    const userId = doc?.userId;

    const docTypeLabels = {
        governmentId: "Government-Issued Identification",
        passport: "Passport Photograph",
        utilityBill: "Proof of Address / Utility Bill",
    };

    const docTypeLabel = docTypeLabels[previewType] || "Identity Document";

    // Extract correct URL
    const getDocumentUrl = () => {
        if (!doc) return "/file.png";
        if (previewType === "governmentId") {
            return doc?.documents?.governmentId?.url || doc?.governmentId?.url;
        } else if (previewType === "passport") {
            return doc?.documents?.passport?.url || doc?.passport?.url;
        } else if (previewType === "utilityBill") {
            return doc?.documents?.utilityBill?.url || doc?.utilityBill?.url;
        }
        return doc?.url || "/file.png";
    };

    const documentUrl = getDocumentUrl();

    // Extract specific document object
    const getDocumentObject = () => {
        if (!doc) return null;
        if (previewType === "governmentId") {
            return doc?.documents?.governmentId || doc?.governmentId;
        } else if (previewType === "passport") {
            return doc?.documents?.passport || doc?.passport;
        } else if (previewType === "utilityBill") {
            return doc?.documents?.utilityBill || doc?.utilityBill;
        }
        return doc;
    };

    const docDetails = getDocumentObject();
    const docStatus = docDetails?.status || "pending";
    const isApproved = docStatus === "approved";
    const isRejected = docStatus === "rejected" || docStatus === "declined";

    // Image manipulation handlers
    const handleZoomIn = () => setZoomLevel((prev) => Math.min(prev + 0.25, 3));
    const handleZoomOut = () => setZoomLevel((prev) => Math.max(prev - 0.25, 0.5));
    const handleResetZoom = () => {
        setZoomLevel(1);
        setRotation(0);
    };
    const handleRotate = () => setRotation((prev) => (prev + 90) % 360);

    // Common rejection templates
    const quickReasons = [
        "Image is blurry, glare-heavy, or unreadable.",
        "Document is expired. Please submit a valid document.",
        "Name on document does not match profile.",
        "Incomplete document. Edges or key details are cropped out.",
        "Document type not accepted. Please provide government-issued ID.",
    ];

    const handleAccept = async () => {
        setActionType("approve");
        try {
            await handleUpdateSingleDocument(docId, previewType, "approved", "", userId);
        } catch (error) {
            console.error("Failed to approve document:", error);
        }
    };

    const handleRejectSubmit = async (e) => {
        e.preventDefault();
        if (!reasonForReject.trim()) return;

        setActionType("reject");
        try {
            await handleUpdateSingleDocument(docId, previewType, "rejected", reasonForReject, userId);
            setShowRejectModal(false);
            setReasonForReject("");
        } catch (error) {
            console.error("Failed to reject document:", error);
        }
    };

    return (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-lg overflow-hidden animate-in fade-in duration-200">
            {/* Inspector Top Bar */}
            <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
                <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-primary_b/10 text-primary_b flex items-center justify-center">
                        <FileText className="w-4 h-4" />
                    </div>
                    <div>
                        <h3 className="font-bold text-sm text-gray-900 leading-tight">
                            {docTypeLabel}
                        </h3>
                        <p className="text-[11px] text-gray-400">
                            Dossier Reference ID: {docId?.slice(0, 10)}...
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {/* Status Badge */}
                    {isApproved ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Approved
                        </span>
                    ) : isRejected ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            <XCircle className="w-3.5 h-3.5 text-rose-600" />
                            Declined
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                            Pending Audit
                        </span>
                    )}

                    {onClose && (
                        <button
                            onClick={onClose}
                            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-all"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    )}
                </div>
            </div>

            {/* Main Inspection Area: Split Preview & Details */}
            <div className="grid grid-cols-1 lg:grid-cols-3 min-h-[460px]">
                {/* Left 2 Cols: High-Resolution Viewport with Zoom Tools */}
                <div className="lg:col-span-2 bg-gray-950/90 relative flex flex-col items-center justify-center p-4 overflow-hidden select-none min-h-[380px]">
                    {/* Toolbar controls */}
                    <div className="absolute top-4 left-4 z-20 flex items-center gap-1.5 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 text-white text-xs">
                        <button
                            onClick={handleZoomIn}
                            title="Zoom In"
                            className="p-1 hover:text-amber-400 transition-colors"
                        >
                            <ZoomIn className="w-4 h-4" />
                        </button>
                        <span className="text-[11px] text-gray-300 font-mono w-12 text-center">
                            {Math.round(zoomLevel * 100)}%
                        </span>
                        <button
                            onClick={handleZoomOut}
                            title="Zoom Out"
                            className="p-1 hover:text-amber-400 transition-colors"
                        >
                            <ZoomOut className="w-4 h-4" />
                        </button>
                        <div className="h-3.5 w-px bg-white/20 mx-1" />
                        <button
                            onClick={handleRotate}
                            title="Rotate 90°"
                            className="p-1 hover:text-amber-400 transition-colors"
                        >
                            <RotateCw className="w-4 h-4" />
                        </button>
                        <button
                            onClick={handleResetZoom}
                            title="Reset View"
                            className="px-1.5 py-0.5 text-[10px] font-medium text-gray-300 hover:text-white"
                        >
                            Reset
                        </button>
                    </div>

                    <div className="absolute top-4 right-4 z-20">
                        {documentUrl && (
                            <a
                                href={documentUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center gap-1.5 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 text-white text-xs font-medium hover:bg-black/80 transition-colors"
                            >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Open Full</span>
                            </a>
                        )}
                    </div>

                    {/* Image Viewer */}
                    <div className="w-full h-full flex items-center justify-center overflow-auto p-2">
                        {documentUrl && documentUrl !== "/file.png" ? (
                            <img
                                src={documentUrl}
                                alt="Document under inspection"
                                style={{
                                    transform: `scale(${zoomLevel}) rotate(${rotation}deg)`,
                                    transition: "transform 0.15s ease-out",
                                }}
                                className="max-h-[400px] max-w-full object-contain rounded-md shadow-2xl"
                            />
                        ) : (
                            <div className="text-center text-gray-400 p-8">
                                <FileText className="w-12 h-12 mx-auto mb-2 opacity-50" />
                                <p className="text-sm font-semibold">No Preview Image Available</p>
                                <p className="text-xs text-gray-500 mt-1">
                                    The document file URL could not be resolved.
                                </p>
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Col: Metadata, History & Decision Actions */}
                <div className="p-5 flex flex-col justify-between border-t lg:border-t-0 lg:border-l border-gray-100 bg-white">
                    <div className="space-y-4">
                        <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                            Document Metadata
                        </h4>

                        <div className="space-y-2.5 text-xs">
                            <div className="flex items-center justify-between py-1 border-b border-gray-100">
                                <span className="text-gray-500">Document Type</span>
                                <span className="font-bold text-gray-900">{docTypeLabel}</span>
                            </div>

                            <div className="flex items-center justify-between py-1 border-b border-gray-100">
                                <span className="text-gray-500">Document Status</span>
                                <span className="font-bold capitalize text-gray-900">{docStatus}</span>
                            </div>

                            {(docDetails?.expiryDate || docDetails?.issueDate) && (
                                <div className="flex items-center justify-between py-1 border-b border-gray-100">
                                    <span className="text-gray-500">
                                        {docDetails?.expiryDate ? "Expiry Date" : "Issue Date"}
                                    </span>
                                    <span className="font-bold text-gray-900">
                                        {docDetails?.expiryDate || docDetails?.issueDate}
                                    </span>
                                </div>
                            )}

                            {docDetails?.idNumber && (
                                <div className="flex items-center justify-between py-1 border-b border-gray-100">
                                    <span className="text-gray-500">Document ID #</span>
                                    <span className="font-bold font-mono text-gray-900">
                                        {docDetails.idNumber}
                                    </span>
                                </div>
                            )}

                            <div className="flex items-center justify-between py-1 border-b border-gray-100">
                                <span className="text-gray-500">Applicant ID</span>
                                <span className="font-mono text-gray-600 truncate max-w-[130px]">
                                    {userId || "N/A"}
                                </span>
                            </div>
                        </div>

                        {/* Audit Note / Previous Rejection */}
                        {docDetails?.rejectionNotes && (
                            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
                                <div className="flex items-center gap-1.5 font-bold">
                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                                    <span>Decline Notice:</span>
                                </div>
                                <p className="text-[11px] leading-relaxed">
                                    {docDetails.rejectionNotes}
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Decision Actions */}
                    <div className="pt-6 border-t border-gray-100 space-y-2">
                        {isApproved ? (
                            <div className="space-y-2">
                                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
                                    <div className="flex items-center gap-2 font-bold">
                                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                        <span>Document Verified & Active</span>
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
                                        Revoke approval / Request re-submission
                                    </button>
                                </div>
                            </div>
                        ) : isRejected ? (
                            <div className="space-y-2">
                                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between">
                                    <div className="flex items-center gap-2 font-bold">
                                        <XCircle className="w-4 h-4 text-rose-600" />
                                        <span>Document Declined</span>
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
                                            : "Re-approve Document"}
                                    </span>
                                </button>
                            </div>
                        ) : (
                            <>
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
                                                : "Approve Document"}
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
                                <p className="text-[10px] text-gray-400 text-center">
                                    Approval will update the provider's overall dossier score.
                                </p>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* Structured Decline Modal */}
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
                                        Decline Document
                                    </h3>
                                    <p className="text-xs text-gray-500">
                                        Specify the exact compliance reason for rejection.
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

                        {/* Quick Presets */}
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-2">
                                Standard Rejection Templates (Click to apply)
                            </label>
                            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                {quickReasons.map((reason, idx) => (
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

                        {/* Custom Feedback Form */}
                        <form onSubmit={handleRejectSubmit} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                                    Rejection Note sent to applicant:
                                </label>
                                <textarea
                                    value={reasonForReject}
                                    onChange={(e) => setReasonForReject(e.target.value)}
                                    rows={3}
                                    placeholder="Write a clear explanation of what is required to re-verify..."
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
                                    {updatingState ? "Submitting..." : "Confirm Rejection"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PreviewTab;