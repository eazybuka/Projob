import React, { useState } from "react";
import DocumentCard from "./DocumentCard";
import PreviewTab from "./PreviewTab";
import { useGlobalContext } from "../../context/ContextExport";
import { roleMeta } from "./roles";
import {
    FileCheck,
    AlertCircle,
    CheckCircle2,
    Clock,
    XCircle,
    Shield,
} from "lucide-react";

const Document = ({ dossier = null }) => {
    const { currentProviderWorkProof: allProofs } = useGlobalContext();
    // Show the application being reviewed; fall back to all of them.
    const currentProviderWorkProof = dossier ? [dossier] : allProofs;

    const [previewData, setPreviewData] = useState(null);
    const [previewType, setPreviewType] = useState(null);
    const [previewIndex, setPreviewIndex] = useState(null);
    const [selectedSubmissionId, setSelectedSubmissionId] = useState(null);

    // If no submissions exist
    if (!currentProviderWorkProof || currentProviderWorkProof.length === 0) {
        return (
            <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center shadow-xs">
                <div className="w-14 h-14 rounded-2xl bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-3">
                    <AlertCircle className="w-7 h-7" />
                </div>
                <h4 className="text-base font-bold text-gray-900">
                    No Verification Documents Found
                </h4>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                    This applicant has not uploaded government identification, passport photographs, or utility bills yet.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Inspector Overlay / Drawer if active */}
            {previewData && previewType && (
                <div className="mb-6">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-primary_b animate-pulse" />
                            Active Document Inspector
                        </span>
                        <button
                            onClick={() => {
                                setPreviewData(null);
                                setPreviewType(null);
                            }}
                            className="text-xs font-bold text-primary_b hover:underline"
                        >
                            Close Inspector
                        </button>
                    </div>
                    <PreviewTab
                        doc={previewData}
                        previewType={previewType}
                        previewIndex={previewIndex}
                        verificationDocId={selectedSubmissionId}
                        onClose={() => {
                            setPreviewData(null);
                            setPreviewType(null);
                        }}
                    />
                </div>
            )}

            {/* Loop through all submissions */}
            {currentProviderWorkProof.map((submission, submissionIndex) => {
                const docs = submission.documents || {};
                const hasGovId = Boolean(docs.governmentId);
                const hasPassport = Boolean(docs.passport);
                // KYC stores proof of address as proofOfAddress; older applications as utilityBill.
                const addressKey = docs.proofOfAddress ? "proofOfAddress" : "utilityBill";
                const hasUtility = Boolean(docs[addressKey]);

                const totalDocs = (hasGovId ? 1 : 0) + (hasPassport ? 1 : 0) + (hasUtility ? 1 : 0);
                const approvedDocs =
                    (docs.governmentId?.status === "approved" ? 1 : 0) +
                    (docs.passport?.status === "approved" ? 1 : 0) +
                    (docs[addressKey]?.status === "approved" ? 1 : 0);

                const isSubmissionApproved = submission.status === "approved" || submission.verified;
                const isSubmissionRejected =
                    submission.status === "rejected" || submission.status === "declined";

                return (
                    <div
                        key={submission.id || submissionIndex}
                        className="bg-white rounded-2xl border border-gray-200/80 shadow-xs p-5 sm:p-6 space-y-5"
                    >
                        {/* Submission Header */}
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-gray-100">
                            <div>
                                <div className="flex items-center gap-2 mb-1">
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
                                        {roleMeta(submission.type).label}
                                    </span>
                                    <span className="text-xs text-gray-400">
                                        Dossier #{submissionIndex + 1} • ID: {submission.id}
                                    </span>
                                </div>
                                <h3 className="text-base font-bold text-gray-900">
                                    Identity & Legal Documentation
                                </h3>
                                <p className="text-xs text-gray-500 mt-0.5">
                                    {totalDocs > 0
                                        ? `${approvedDocs} of ${totalDocs} legal documents approved`
                                        : "No documents submitted in this application"}
                                </p>
                            </div>

                            <div>
                                {isSubmissionApproved ? (
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                        Dossier Verified
                                    </span>
                                ) : isSubmissionRejected ? (
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                        <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                        Dossier Declined
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                                        Pending Review
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Expert applications carry no identity documents: those are on the KYC */}
                        {submission.type === "expert" && totalDocs === 0 ? (
                            <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-xl p-4">
                                Identity documents for this person are reviewed on their Identity (KYC) application.
                                Review the certificates and video for this expert field in the other tabs.
                            </p>
                        ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {/* 1. Government ID */}
                            {hasGovId ? (
                                <DocumentCard
                                    index={submissionIndex}
                                    userData={submission}
                                    doc={docs.governmentId}
                                    setPreviewData={setPreviewData}
                                    setPreviewType={setPreviewType}
                                    setPreviewIndex={setPreviewIndex}
                                    setSelectedSubmissionId={setSelectedSubmissionId}
                                    submissionId={submission.id}
                                    type={"governmentId"}
                                />
                            ) : (
                                <div className="p-5 rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 flex flex-col items-center justify-center text-center text-gray-400 gap-1.5 min-h-[160px]">
                                    <FileCheck className="w-6 h-6 text-gray-300" />
                                    <p className="text-xs font-bold text-gray-600">Government ID</p>
                                    <span className="text-[11px] text-gray-400">Not provided</span>
                                </div>
                            )}

                            {/* 2. Passport Photograph */}
                            {hasPassport ? (
                                <DocumentCard
                                    index={submissionIndex}
                                    userData={submission}
                                    doc={docs.passport}
                                    type={"passport"}
                                    setPreviewData={setPreviewData}
                                    setPreviewType={setPreviewType}
                                    setPreviewIndex={setPreviewIndex}
                                    setSelectedSubmissionId={setSelectedSubmissionId}
                                    submissionId={submission.id}
                                />
                            ) : (
                                <div className="p-5 rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 flex flex-col items-center justify-center text-center text-gray-400 gap-1.5 min-h-[160px]">
                                    <FileCheck className="w-6 h-6 text-gray-300" />
                                    <p className="text-xs font-bold text-gray-600">Passport Photo</p>
                                    <span className="text-[11px] text-gray-400">Not provided</span>
                                </div>
                            )}

                            {/* 3. Utility Bill */}
                            {hasUtility ? (
                                <DocumentCard
                                    index={submissionIndex}
                                    userData={submission}
                                    doc={docs[addressKey]}
                                    type={addressKey}
                                    setPreviewData={setPreviewData}
                                    setPreviewType={setPreviewType}
                                    setPreviewIndex={setPreviewIndex}
                                    setSelectedSubmissionId={setSelectedSubmissionId}
                                    submissionId={submission.id}
                                />
                            ) : (
                                <div className="p-5 rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 flex flex-col items-center justify-center text-center text-gray-400 gap-1.5 min-h-[160px]">
                                    <FileCheck className="w-6 h-6 text-gray-300" />
                                    <p className="text-xs font-bold text-gray-600">Proof of Address</p>
                                    <span className="text-[11px] text-gray-400">Not provided</span>
                                </div>
                            )}
                        </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
};

export default Document;