import { useState } from "react";
import DocumentCard from "./DocumentCard";
import PreviewTab from "./PreviewTab";
import { useGlobalContext } from "../../context/ContextExport";

const Document = () => {
    const { currentProviderWorkProof } = useGlobalContext();


    const [previewData, setPreviewData] = useState(null);
    const [previewType, setPreviewType] = useState(null);
    const [previewIndex, setPreviewIndex] = useState(null);
    const [selectedSubmissionId, setSelectedSubmissionId] = useState(null);

    // If no data, show loading or empty state
    if (!currentProviderWorkProof || currentProviderWorkProof.length === 0) {
        return (
            <div className="flex mt-8 items-center justify-center p-8">
                <p className="text-gray-500">No verification documents found.</p>
            </div>
        );
    }

    return (
        <div className="flex mt-8 items-start flex-col md:flex-row gap-6 pb-20">
            <div className="w-full border rounded-l-xl overflow-hidden">
                <div className="grid grid-cols-4 rounded-sm text-center w-full bg-[#F5F8FC] p-3 text-xs text-text_4">
                    <div className="text-left">Document Type</div>
                    <div>Exp Date</div>
                    <div>Status</div>
                    <div>Action</div>
                </div>
                <div className="p-2">
                    {/* Loop through all submissions */}
                    {currentProviderWorkProof.map((submission, submissionIndex) => (
                        <div key={submission.id} className="mb-6">
                            <h1 className={'font-bold mb-4'}>{
                                submission.type ==="expert" ? "Field expert" : "Service"
                            }</h1>
                            <h3 className="text-sm font-bold mb-3 text-primary_b_dark">
                                Submission {submissionIndex + 1} - {submission.status}
                                <span className="text-xs text-gray-500 ml-2">
                                    (ID: {submission.id})
                                </span>
                            </h3>

                            {/* Government ID */}
                            {submission?.documents?.governmentId && (
                                <div className="w-full mb-4">
                                    <h2 className="mt-2 uppercase text-xs font-semibold">
                                        Government ID
                                    </h2>
                                    <DocumentCard
                                        index={submissionIndex}
                                        userData={submission}
                                        doc={submission.documents.governmentId}
                                        setPreviewData={setPreviewData}
                                        setPreviewType={setPreviewType}
                                        setPreviewIndex={setPreviewIndex}
                                        setSelectedSubmissionId={setSelectedSubmissionId}
                                        submissionId={submission.id}
                                        type={"governmentId"}
                                    />
                                </div>
                            )}

                            {/* Passport Photograph */}
                            {submission?.documents?.passport && (
                                <div className="w-full mb-4">
                                    <h2 className="mt-2 uppercase text-xs font-semibold">
                                        Passport Photograph
                                    </h2>
                                    <DocumentCard
                                        index={submissionIndex}
                                        userData={submission} // Pass full submission
                                        doc={submission.documents.passport} // Pass specific document
                                        type={"passport"}
                                        setPreviewData={setPreviewData}
                                        setPreviewType={setPreviewType}
                                        setPreviewIndex={setPreviewIndex}
                                        setSelectedSubmissionId={setSelectedSubmissionId}
                                        submissionId={submission.id}
                                    />
                                </div>
                            )}

                            {/* Utility Bill */}
                            {submission?.documents?.utilityBill && (
                                <div className="w-full mb-4">
                                    <h2 className="mt-2 uppercase text-xs font-semibold">
                                        Utility Bill
                                    </h2>
                                    <DocumentCard
                                        index={submissionIndex}
                                        userData={submission} // Pass full submission
                                        doc={submission.documents.utilityBill} // Pass specific document
                                        type={"utilityBill"}
                                        setPreviewData={setPreviewData}
                                        setPreviewType={setPreviewType}
                                        setPreviewIndex={setPreviewIndex}
                                        setSelectedSubmissionId={setSelectedSubmissionId}
                                        submissionId={submission.id}
                                    />
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            </div>

            <div className="w-full">
                <div className="grid grid-cols-3 rounded-sm w-full bg-[#F5F8FC] p-3 text-xs text-text_4">
                    <div>Preview</div>
                </div>
                {previewData && previewType && (
                    <PreviewTab
                        doc={previewData} // This is now the full submission object
                        previewType={previewType} // e.g., "governmentId", "passport", "utilityBill"
                        previewIndex={previewIndex}
                        verificationDocId={selectedSubmissionId}
                    />
                )}
            </div>
        </div>
    );
};

export default Document;