import React, { useState } from "react";
import { useGlobalContext } from "../../context/ContextExport";
import {
    Award,
    CheckCircle2,
    XCircle,
    Clock,
    ExternalLink,
    Calendar,
    GraduationCap,
    BookOpen,
    Eye,
    X,
    AlertTriangle,
    FileText,
} from "lucide-react";

const Professions = ({ dossier = null }) => {
    const {
        currentProviderWorkProof: data,
        handleUpdateCertificate,
        updatingState,
    } = useGlobalContext();

    const [selectedCert, setSelectedCert] = useState(null);
    const [selectedExpertDocId, setSelectedExpertDocId] = useState(null);
    const [showRejectModal, setShowRejectModal] = useState(false);
    const [reasonForReject, setReasonForReject] = useState("");
    const [actionCertId, setActionCertId] = useState(null);

    // Filter data to get submissions with certifications or field expert credentials
    const expertSubmissions = (dossier ? [dossier] : data || []).filter(
        (item) => item?.type === "expert" || (item?.certifications && item.certifications.length > 0)
    );

    const handleApprove = async (certId, expertVerificationId) => {
        try {
            await handleUpdateCertificate(expertVerificationId, certId, "approved");
            if (selectedCert?.id === certId) {
                setSelectedCert((prev) => ({ ...prev, status: "approved" }));
            }
        } catch (error) {
            console.error("Failed to approve certificate:", error);
        }
    };

    const handleOpenRejectModal = (cert, expertDocId) => {
        setSelectedCert(cert);
        setSelectedExpertDocId(expertDocId);
        setActionCertId(cert.id);
        setShowRejectModal(true);
    };

    const handleRejectSubmit = async (e) => {
        e.preventDefault();
        if (!reasonForReject.trim()) return;

        try {
            await handleUpdateCertificate(
                selectedExpertDocId,
                actionCertId,
                "rejected",
                reasonForReject
            );
            if (selectedCert?.id === actionCertId) {
                setSelectedCert((prev) => ({
                    ...prev,
                    status: "rejected",
                    rejectionNotes: reasonForReject,
                }));
            }
            setShowRejectModal(false);
            setReasonForReject("");
        } catch (error) {
            console.error("Failed to reject certificate:", error);
        }
    };

    const formatDate = (dateValue) => {
        if (!dateValue) return "N/A";
        try {
            if (dateValue.seconds) {
                return new Date(dateValue.seconds * 1000).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                });
            }
            return new Date(dateValue).toLocaleDateString("en-US", {
                year: "numeric",
                month: "short",
                day: "numeric",
            });
        } catch {
            return "N/A";
        }
    };

    if (expertSubmissions.length === 0) {
        return (
            <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center shadow-xs">
                <div className="w-14 h-14 rounded-2xl bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-3">
                    <Award className="w-7 h-7" />
                </div>
                <h4 className="text-base font-bold text-gray-900">
                    No Field Expert Certifications
                </h4>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                    This provider has not submitted field expert credentials or professional licenses for review.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {expertSubmissions.map((expert, expertIdx) => {
                const certifications = expert.certifications || [];
                const isApproved = expert.status === "approved" || expert.verified;
                const isRejected = expert.status === "rejected" || expert.status === "declined";

                return (
                    <div
                        key={expert.id || expertIdx}
                        className="bg-white rounded-2xl border border-gray-200/80 shadow-xs overflow-hidden"
                    >
                        {/* Expertise Header Banner */}
                        <div className="bg-gradient-to-r from-blue-50/70 via-indigo-50/50 to-purple-50/40 p-5 sm:p-6 border-b border-gray-100">
                            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                                <div>
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-100 text-purple-800 border border-purple-200">
                                            Field Expert Accreditation
                                        </span>
                                        <span className="text-xs text-gray-400">
                                            Submitted {formatDate(expert.submittedAt)}
                                        </span>
                                    </div>
                                    <h3 className="text-lg font-bold text-gray-900">
                                        {expert.expertise?.name || "Professional Specialist"}
                                    </h3>
                                    {expert.bio && (
                                        <p className="text-xs text-gray-600 mt-1 max-w-2xl leading-relaxed italic">
                                            "{expert.bio}"
                                        </p>
                                    )}

                                    {expert.education && (
                                        <div className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                                            <GraduationCap className="w-4 h-4 text-purple-600" />
                                            <span>Academic Background: {expert.education}</span>
                                        </div>
                                    )}
                                </div>

                                <div>
                                    {isApproved ? (
                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                            Expert Approved
                                        </span>
                                    ) : isRejected ? (
                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                            <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                            Accreditation Declined
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                                            Audit Pending
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Specializations & Skill hierarchy */}
                        {expert.subcategories && expert.subcategories.length > 0 && (
                            <div className="p-5 sm:p-6 border-b border-gray-100">
                                <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">
                                    Accredited Practice Categories & Services
                                </h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    {expert.subcategories.map((sub, sIdx) => (
                                        <div
                                            key={sub.id || sIdx}
                                            className="p-3.5 rounded-xl bg-gray-50 border border-gray-100 space-y-1.5"
                                        >
                                            <div className="font-bold text-xs text-gray-900">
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
                            </div>
                        )}

                        {/* Certificate Documents Grid */}
                        <div className="p-5 sm:p-6 space-y-4">
                            <div className="flex items-center justify-between">
                                <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                                    <Award className="w-3.5 h-3.5 text-purple-600" />
                                    <span>Verified Credentials & Licenses ({certifications.length})</span>
                                </h4>
                            </div>

                            {certifications.length === 0 ? (
                                <p className="text-xs text-gray-400 italic">
                                    No individual certificate files uploaded for this expertise.
                                </p>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {certifications.map((cert, certIdx) => {
                                        const certApproved = cert.status === "approved";
                                        const certRejected =
                                            cert.status === "rejected" || cert.status === "declined";

                                        return (
                                            <div
                                                key={cert.id || certIdx}
                                                className="bg-white rounded-2xl border border-gray-200 p-4 shadow-xs flex flex-col justify-between hover:border-purple-300 hover:shadow-md transition-all group"
                                            >
                                                <div>
                                                    <div className="flex items-start justify-between gap-2 mb-2">
                                                        <h5 className="font-bold text-xs text-gray-900 truncate">
                                                            {cert.name || `Certificate #${certIdx + 1}`}
                                                        </h5>
                                                        <div>
                                                            {certApproved ? (
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                                                    Approved
                                                                </span>
                                                            ) : certRejected ? (
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                                                    <XCircle className="w-2.5 h-2.5" />
                                                                    Declined
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                                                    <Clock className="w-2.5 h-2.5" />
                                                                    Pending
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Certificate Thumbnail */}
                                                    <div
                                                        onClick={() => {
                                                            setSelectedCert(cert);
                                                            setSelectedExpertDocId(expert.id);
                                                        }}
                                                        className="aspect-video rounded-xl bg-gray-100 overflow-hidden cursor-pointer border border-gray-200/60 mb-3 relative group/img flex items-center justify-center"
                                                    >
                                                        {cert.documentUrl &&
                                                        (cert.documentType?.startsWith("image/") ||
                                                            !cert.documentType) ? (
                                                            <img
                                                                src={cert.documentUrl}
                                                                alt={cert.name}
                                                                className="w-full h-full object-cover group-hover/img:scale-105 transition-transform duration-200"
                                                            />
                                                        ) : (
                                                            <div className="text-center text-gray-400 p-4">
                                                                <FileText className="w-8 h-8 mx-auto mb-1 text-gray-300" />
                                                                <span className="text-[10px] font-medium">
                                                                    PDF / Document File
                                                                </span>
                                                            </div>
                                                        )}
                                                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center text-white gap-1.5 font-bold text-xs">
                                                            <Eye className="w-4 h-4" />
                                                            <span>Inspect Certificate</span>
                                                        </div>
                                                    </div>

                                                    {cert.rejectionNotes && (
                                                        <div className="p-2 mb-2 rounded-lg bg-rose-50 border border-rose-100 text-[10px] text-rose-700">
                                                            <span className="font-bold">Declined: </span>
                                                            <span>{cert.rejectionNotes}</span>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Action Buttons */}
                                                <div className="pt-2 border-t border-gray-100 flex items-center gap-1.5">
                                                    <button
                                                        onClick={() => {
                                                            setSelectedCert(cert);
                                                            setSelectedExpertDocId(expert.id);
                                                        }}
                                                        className="flex-1 py-1.5 px-2 text-xs font-bold text-gray-700 bg-gray-50 hover:bg-gray-100 rounded-xl transition-all"
                                                    >
                                                        Inspect
                                                    </button>
                                                    {certApproved ? (
                                                        <button
                                                            onClick={() => handleOpenRejectModal(cert, expert.id)}
                                                            disabled={updatingState}
                                                            className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl border border-gray-200 hover:border-rose-200 transition-all"
                                                            title="Revoke Certificate Approval"
                                                        >
                                                            <XCircle className="w-4 h-4" />
                                                        </button>
                                                    ) : certRejected ? (
                                                        <button
                                                            onClick={() => handleApprove(cert.id, expert.id)}
                                                            disabled={updatingState}
                                                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-xl border border-emerald-200 transition-all"
                                                            title="Re-approve Certificate"
                                                        >
                                                            <CheckCircle2 className="w-4 h-4" />
                                                        </button>
                                                    ) : (
                                                        <>
                                                            <button
                                                                onClick={() => handleApprove(cert.id, expert.id)}
                                                                disabled={updatingState}
                                                                className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-xl border border-emerald-200 transition-all"
                                                                title="Approve Certificate"
                                                            >
                                                                <CheckCircle2 className="w-4 h-4" />
                                                            </button>
                                                            <button
                                                                onClick={() => handleOpenRejectModal(cert, expert.id)}
                                                                disabled={updatingState}
                                                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-xl border border-rose-200 transition-all"
                                                                title="Decline Certificate"
                                                            >
                                                                <XCircle className="w-4 h-4" />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                );
            })}

            {/* Certificate Inspection Modal */}
            {selectedCert && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs animate-in fade-in"
                    onClick={() => setSelectedCert(null)}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-white rounded-2xl max-w-4xl w-full p-5 shadow-2xl border border-gray-100 max-h-[90vh] flex flex-col overflow-hidden"
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                            <div className="flex items-center gap-2">
                                <Award className="w-5 h-5 text-purple-600" />
                                <h3 className="font-bold text-base text-gray-900">
                                    {selectedCert.name || "Professional Certificate Inspection"}
                                </h3>
                            </div>
                            <button
                                onClick={() => setSelectedCert(null)}
                                className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Preview Viewer */}
                        <div className="flex-1 overflow-auto p-4 bg-gray-900/90 rounded-xl my-4 flex items-center justify-center min-h-[300px]">
                            {selectedCert.documentUrl ? (
                                <img
                                    src={selectedCert.documentUrl}
                                    alt={selectedCert.name}
                                    className="max-h-[60vh] max-w-full object-contain rounded-lg shadow-2xl"
                                />
                            ) : (
                                <p className="text-gray-400 text-xs">No file preview available.</p>
                            )}
                        </div>

                        {/* Modal Footer Controls */}
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
                            {selectedCert.documentUrl && (
                                <a
                                    href={selectedCert.documentUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 text-xs font-bold text-primary_b hover:underline"
                                >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Open Original High-Res File</span>
                                </a>
                            )}

                            <div className="flex items-center gap-2 self-end">
                                {selectedCert.status === "approved" ? (
                                    <div className="flex items-center gap-2">
                                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                            <span>Accredited</span>
                                        </span>
                                        <button
                                            onClick={() => handleOpenRejectModal(selectedCert, selectedExpertDocId)}
                                            disabled={updatingState}
                                            className="px-3 py-1.5 text-xs font-semibold text-gray-500 hover:text-rose-600 hover:bg-rose-50 border border-gray-200 rounded-xl transition-all"
                                        >
                                            Revoke Accreditation
                                        </button>
                                    </div>
                                ) : selectedCert.status === "rejected" || selectedCert.status === "declined" ? (
                                    <button
                                        onClick={() => handleApprove(selectedCert.id, selectedExpertDocId)}
                                        disabled={updatingState}
                                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all disabled:opacity-50"
                                    >
                                        <CheckCircle2 className="w-4 h-4" />
                                        <span>Re-approve Certificate</span>
                                    </button>
                                ) : (
                                    <>
                                        <button
                                            onClick={() => handleApprove(selectedCert.id, selectedExpertDocId)}
                                            disabled={updatingState}
                                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all disabled:opacity-50"
                                        >
                                            <CheckCircle2 className="w-4 h-4" />
                                            <span>Approve Certificate</span>
                                        </button>
                                        <button
                                            onClick={() => handleOpenRejectModal(selectedCert, selectedExpertDocId)}
                                            disabled={updatingState}
                                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs rounded-xl transition-all disabled:opacity-50"
                                        >
                                            <XCircle className="w-4 h-4" />
                                            <span>Decline Certificate</span>
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Rejection Feedback Modal */}
            {showRejectModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
                    onClick={() => setShowRejectModal(false)}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 space-y-4"
                    >
                        <div className="flex items-start justify-between">
                            <div className="flex items-center gap-2">
                                <AlertTriangle className="w-5 h-5 text-rose-600" />
                                <h3 className="font-bold text-base text-gray-900">
                                    Decline Certificate
                                </h3>
                            </div>
                            <button
                                onClick={() => setShowRejectModal(false)}
                                className="p-1 text-gray-400 hover:text-gray-600"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleRejectSubmit} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                                    Reason for rejection:
                                </label>
                                <textarea
                                    value={reasonForReject}
                                    onChange={(e) => setReasonForReject(e.target.value)}
                                    rows={3}
                                    placeholder="Explain why this credential cannot be accredited..."
                                    className="w-full p-3 text-xs bg-gray-50 border border-gray-200 rounded-xl text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                                    required
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                                <button
                                    type="button"
                                    onClick={() => setShowRejectModal(false)}
                                    className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={updatingState || !reasonForReject.trim()}
                                    className="px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs disabled:opacity-50"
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

export default Professions;