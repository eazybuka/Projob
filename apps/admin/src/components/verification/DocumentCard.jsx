import React from "react";
import { format, isValid } from "date-fns";
import { convertTimestamp } from "../../lib/func";
import {
    FileText,
    CheckCircle2,
    Clock,
    XCircle,
    Eye,
    Calendar,
    ExternalLink,
    AlertCircle,
} from "lucide-react";

const DocumentCard = ({
    doc,
    userData,
    setPreviewData,
    setPreviewType,
    type,
    setPreviewIndex,
    index,
    setSelectedSubmissionId,
    submissionId,
    onQuickApprove,
    onQuickReject,
    isUpdating,
}) => {
    const formattedSubmittedDate = () => {
        if (!doc?.dateSubmitted) return "Recent";
        try {
            const date = convertTimestamp(doc.dateSubmitted);
            if (isValid(date)) {
                return format(date, "MMM d, yyyy");
            }
        } catch {
            return "Recent";
        }
        return "Recent";
    };

    const isApproved = doc?.status === "approved";
    const isRejected = doc?.status === "rejected" || doc?.status === "declined";
    const isPending = !isApproved && !isRejected;

    const docTypeLabels = {
        governmentId: "Government-Issued ID",
        passport: "Passport Photograph",
        utilityBill: "Proof of Address / Utility Bill",
        proofOfAddress: "Proof of Address",
    };

    const label = docTypeLabels[type] || doc?.type || "Identity Document";

    const handleOpenPreview = () => {
        if (setPreviewData) setPreviewData(userData);
        if (setPreviewType) setPreviewType(type);
        if (setPreviewIndex) setPreviewIndex(index);
        if (setSelectedSubmissionId) setSelectedSubmissionId(submissionId);
    };

    return (
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-xs hover:border-primary_b/30 hover:shadow-md transition-all flex flex-col justify-between group">
            {/* Top Bar: Title & Status */}
            <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4" />
                        </div>
                        <div>
                            <h4 className="font-bold text-xs sm:text-sm text-gray-900 leading-tight">
                                {label}
                            </h4>
                            <p className="text-[10px] text-gray-400 mt-0.5 flex items-center gap-1">
                                <Calendar className="w-3 h-3" /> Submitted {formattedSubmittedDate()}
                            </p>
                        </div>
                    </div>

                    {/* Status Badge */}
                    <div>
                        {isApproved ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                Approved
                            </span>
                        ) : isRejected ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                <XCircle className="w-3 h-3 text-rose-600" />
                                Declined
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                Pending
                            </span>
                        )}
                    </div>
                </div>

                {/* Document Thumbnail Preview */}
                <div
                    onClick={handleOpenPreview}
                    className="relative aspect-video rounded-xl bg-gray-100 overflow-hidden cursor-pointer border border-gray-200/60 mb-3 group/img"
                >
                    {doc?.url ? (
                        <img
                            src={doc.url}
                            alt={label}
                            className="w-full h-full object-cover group-hover/img:scale-105 transition-transform duration-300"
                        />
                    ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 gap-1.5 p-4 text-center">
                            <AlertCircle className="w-6 h-6 text-gray-300" />
                            <span className="text-xs font-medium">No document file preview</span>
                        </div>
                    )}
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center text-white gap-1.5 font-bold text-xs backdrop-blur-xs">
                        <Eye className="w-4 h-4" />
                        <span>Inspect Document</span>
                    </div>
                </div>

                {/* Expiry / Metadata Note */}
                {(doc?.expiryDate || doc?.issueDate) && (
                    <div className="mb-3 px-2.5 py-1.5 rounded-lg bg-gray-50 border border-gray-100 text-[11px] text-gray-600 flex items-center justify-between">
                        <span className="text-gray-400 font-medium">Validity:</span>
                        <span className="font-semibold text-gray-800">
                            {doc?.expiryDate ? `Expires: ${doc.expiryDate}` : `Issued: ${doc.issueDate}`}
                        </span>
                    </div>
                )}

                {/* Rejection Note Alert if present */}
                {doc?.rejectionNotes && (
                    <div className="mb-3 p-2.5 rounded-xl bg-rose-50 border border-rose-100 text-[11px] text-rose-700">
                        <span className="font-bold">Declined Reason: </span>
                        <span>{doc.rejectionNotes}</span>
                    </div>
                )}
            </div>

            {/* Bottom Actions */}
            <div className="pt-2 border-t border-gray-100 flex items-center gap-2">
                <button
                    onClick={handleOpenPreview}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-bold text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl transition-all"
                >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Inspect</span>
                </button>

                {doc?.url && (
                    <a
                        href={doc.url}
                        target="_blank"
                        rel="noreferrer"
                        title="Open in new window"
                        className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-xl border border-gray-200 transition-all shrink-0"
                    >
                        <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                )}
            </div>
        </div>
    );
};

export default DocumentCard;