import { GoCopy } from "react-icons/go";
import { IoClose } from "react-icons/io5";
import { handleCopy } from "../../lib/func";
import { useGlobalContext } from "../../context/ContextExport";
import CustomButton from "../common/CustomButton";
import { useState } from "react";
import CustomModal from "../common/CustomModal";

/**
 * PreviewTab Component
 *
 * Usage:
 * <PreviewTab
 *   doc={verificationDocument}
 *   previewType="governmentIds" // or "passportPhotographs" or "utilityBils"
 *   previewIndex={0}
 *   verificationDocId={verificationDocument.id}
 * />
 */
const PreviewTab = ({ doc, previewType,  verificationDocId }) => {
    const [actionType, setActionType] = useState(""); // "approve" or "reject"
    const [showImageModal, setShowImageModal] = useState(false);
    const [showRejectModal, setShowRejectModal] = useState(false);
    const [reasonForReject, setReasonForReject] = useState('');

    const { handleUpdateSingleDocument, updatingState } = useGlobalContext();

    const docId = verificationDocId || doc?.id;
    const userId = doc?.userId;

    // Map previewType to document type - FIXED to match your actual previewType values
    const getDocumentType = () => {
        switch (previewType) {
            case "governmentId":
                return "governmentId";
            case "passport":
                return "passport";
            case "utilityBill":
                return "utilityBill";
            default:
                console.error("Unknown previewType:", previewType);
                return null;
        }
    };

    const documentType = getDocumentType();

    console.log('document id:', docId);
    console.log('previewType:', previewType);
    console.log('documentType:', documentType);

    // Get the current document's image URL based on previewType
    const getDocumentUrl = () => {

        // Based on previewType, get the correct nested URL
        if (previewType === "governmentId") {
            return doc?.documents?.governmentId?.url;
        } else if (previewType === "passport") {
            return doc?.documents?.passport?.url ;
        } else if (previewType === "utilityBill") {
            return doc?.documents?.utilityBill?.url;
        }

        return "/file.png";
    };

    const documentUrl = getDocumentUrl();

    const handleAccept = async () => {
        setActionType("approve");
        await handleUpdateSingleDocument(docId, documentType, "approved", "", userId);
    };

    const handleShowRejectModal = () => {
        setShowRejectModal(true);
    };

    const closeRejectModal = () => {
        setShowRejectModal(false);
        setReasonForReject("");
    };

    const handleReject = async (event) => {
        event.preventDefault();
        setActionType("reject");

        if (!docId || !documentType) {
            console.error("Missing document ID or type");
            return;
        }

        await handleUpdateSingleDocument(docId, documentType, "rejected", reasonForReject, userId);
        closeRejectModal();
    };

    // Get the specific document status based on type
    const getDocumentStatus = () => {
        if (previewType === "governmentId") {
            return doc?.governmentId?.status || doc?.documents?.governmentId?.status;
        } else if (previewType === "passport") {
            return doc?.passport?.status || doc?.documents?.passport?.status;
        } else if (previewType === "utilityBill") {
            return doc?.utilityBill?.status || doc?.documents?.utilityBill?.status;
        }
        return "pending";
    };

    const documentStatus = getDocumentStatus();
    const isProcessed = documentStatus === "approved" || documentStatus === "rejected";

    return (
        <div>
            <div className="flex justify-between w-full gap-4">
                <button
                    onClick={() => setShowImageModal(true)}
                    className="w-[200px] h-[200px] block mt-4 cursor-pointer hover:opacity-90 transition-opacity"
                >
                    <img
                        src={documentUrl}
                        alt="document preview"
                        className="w-full h-full max-w-full rounded object-cover"
                    />
                </button>

                {!isProcessed && (
                    <div className="flex flex-col gap-5 pt-5">
                        <CustomButton
                            disabled={updatingState}
                            showAnimation={updatingState && actionType === "reject"}
                            className="py-2 w-full max-w-[106px] px-6 rounded border-red_1 text-red_1 border"
                            onClick={handleShowRejectModal}
                        >
                            Reject
                        </CustomButton>
                        <CustomButton
                            disabled={updatingState}
                            showAnimation={updatingState && actionType === "approve"}
                            animationColor={"text-white"}
                            className="py-2 w-full max-w-[106px] px-6 rounded bg-primary_b_dark text-white text-center"
                            onClick={handleAccept}
                        >
                            Approve
                        </CustomButton>
                    </div>
                )}
            </div>

            {/* Image Modal - FIXED to show correct document */}
            {showImageModal && (
                <div
                    className="fixed inset-0 bg-black bg-opacity-75 z-50 flex items-center justify-center p-4 overflow-scroll"
                    onClick={() => setShowImageModal(false)}
                >
                    <div className="relative max-w-5xl max-h-[90vh] w-full">
                        <button
                            onClick={() => setShowImageModal(false)}
                            className="absolute -top-12 right-0 text-white hover:text-gray-300 transition-colors"
                        >
                            <IoClose className="w-8 h-8" />
                        </button>
                        <img
                            src={documentUrl}
                            alt="Full preview"
                            className="w-full h-full object-contain rounded-lg"
                            onClick={(e) => e.stopPropagation()}
                        />
                    </div>
                </div>
            )}

            {/* Rejection Modal */}
            <CustomModal
                isOpen={showRejectModal}
                setIsOpen={setShowRejectModal}
                title={'Reason for Rejection'}
            >
                <form onSubmit={handleReject}>
                    <label className="block mb-2 text-sm text-text_3">
                        Please provide a reason for rejecting this document:
                    </label>
                    <textarea
                        value={reasonForReject}
                        onChange={(e) => setReasonForReject(e.target.value)}
                        rows={4}
                        className="input bg-transparent text-white w-full"
                        placeholder="Enter reason for rejection..."
                        required
                    />

                    <div className="mt-4 flex gap-3">
                        <CustomButton
                            type="submit"
                            className="inline-flex items-center gap-2 rounded-md bg-red-700 py-1.5 px-3 text-sm/6 font-semibold text-white shadow-inner shadow-white/10 focus:outline-none data-[hover]:bg-red-600 data-[focus]:outline-1 data-[focus]:outline-white data-[open]:bg-red-700"
                            showAnimation={updatingState && actionType === "reject"}
                            disabled={updatingState}
                        >
                            Reject Document
                        </CustomButton>

                        <CustomButton
                            type="button"
                            className="border px-3 py-1.5 rounded-md text-sm"
                            onClick={closeRejectModal}
                            disabled={updatingState}
                        >
                            Cancel
                        </CustomButton>
                    </div>
                </form>
            </CustomModal>

            {previewType === "governmentIds" && (
                <div>
                    <div className="text-sm font-semibold mt-5 text-center">
                        {documentStatus === "approved" && (
                            <span className="text-green_1">Approved</span>
                        )}
                        {documentStatus === "pending" && (
                            <span className="text-yellow_1">Pending</span>
                        )}
                        {(documentStatus === "rejected" || documentStatus === "declined") && (
                            <span className="text-red_1">Rejected</span>
                        )}
                    </div>

                    <div className="mt-2 grid sm:grid-cols-2 gap-4">
                        <DetailsShow title={"Level"} value={doc?.level} />
                        <DetailsShow title={"Address"} value={doc?.address} />
                        <DetailsShow title={"LGA"} value={doc?.lga} />
                        <DetailsShow title={"State"} value={doc?.state} />
                    </div>
                </div>
            )}
            {previewType === "passports" && (
                <div>
                    <div className="text-sm font-semibold mt-5 text-center">
                        {documentStatus === "approved" && (
                            <span className="text-green_1">Approved</span>
                        )}
                        {documentStatus === "pending" && (
                            <span className="text-yellow_1">Pending</span>
                        )}
                        {(documentStatus === "rejected" || documentStatus === "declined") && (
                            <span className="text-red_1">Rejected</span>
                        )}
                    </div>

                    <div className="mt-2 gap-4">
                        <DetailsShow title={"Level"} value={doc?.level} />
                    </div>
                </div>
            )}
            {previewType === "utilityBills" && (
                <div>
                    <div className="text-sm font-semibold mt-5 text-center">
                        {documentStatus === "approved" && (
                            <span className="text-green_1">Approved</span>
                        )}
                        {documentStatus === "pending" && (
                            <span className="text-yellow_1">Pending</span>
                        )}
                        {(documentStatus === "rejected" || documentStatus === "declined") && (
                            <span className="text-red_1">Rejected</span>
                        )}
                    </div>

                    <div className="mt-2 grid sm:grid-cols-2 gap-4">
                        <DetailsShow title={"Level"} value={doc?.level} />
                        <DetailsShow title={"ID Type"} value={doc?.type} />
                        <DetailsShow title={"Name On ID"} value={doc?.nameOnID} />
                        <DetailsShow title={"Number On ID"} value={doc?.numberOnID} />
                    </div>
                </div>
            )}
        </div>
    );
};

export default PreviewTab;

const DetailsShow = ({ title, value }) => {
    return (
        <div className="">
            <label htmlFor="" className="text-sm text-text_3">
                {title}
            </label>
            <span className="block relative">
                <input
                    type="text"
                    className="input py-[10px] mt-1"
                    disabled
                    value={value || ""}
                />
                <button
                    className="absolute right-4 top-1/2 -translate-y-1/2"
                    onClick={() => handleCopy(value)}
                >
                    <GoCopy className="" />
                </button>
            </span>
        </div>
    );
};