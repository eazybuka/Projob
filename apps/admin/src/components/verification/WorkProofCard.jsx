import { Link } from "react-router-dom";
import CustomButton from "../common/CustomButton";
import { useGlobalContext } from "../../context/ContextExport";
import { useState } from "react";
import CustomModal from "../common/CustomModal";
import { TbDotsCircleHorizontal } from "react-icons/tb";
import { IoIosCheckmarkCircleOutline } from "react-icons/io";
import { FaXmark } from "react-icons/fa6";

/**
 * WorkProofCard Component
 *
 * Usage:
 * <WorkProofCard
 *   doc={verificationDocument}
 *   verificationDocId={verificationDocument.id}
 * />
 *
 * The 'doc' should be the entire verification document from Firestore
 * This component handles ONLY the video/work proof approval/rejection
 */
const WorkProofCard = ({ doc, verificationDocId }) => {
    const [actionType, setActionType] = useState(""); // "approve" or "reject"

    const { handleUpdateSingleDocument, updatingState } = useGlobalContext();
    const [showModal, setShowModal] = useState(false);
    const [reasonForReject, setReasonForReject] = useState('');

    const docId = verificationDocId || doc?.id;
    const userId = doc?.userId;

    const handleReasonChange = (event) => {
        setReasonForReject(event.target.value);
    };

    const handleAccept = async () => {
        setActionType("approve");

        if (!docId) {
            console.error("No verification document ID provided!");
            return;
        }

        // Approve only the video/work proof
        await handleUpdateSingleDocument(docId, "video", "approved", "", userId);
    };

    const handleShowModal = () => {
        setShowModal(true);
    };

    const close = () => {
        setShowModal(false);
        setReasonForReject("");
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setActionType("reject");

        if (!docId) {
            console.error("No verification document ID provided!");
            return;
        }

        // Reject only the video/work proof
        await handleUpdateSingleDocument(docId, "video", "rejected", reasonForReject, userId);

        close();
    };

    const formatTimestamp = (timestamp) => {
        if (!timestamp) return "";

        if (timestamp.seconds !== undefined) {
            const date = new Date(timestamp.seconds * 1000);
            return date.toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric'
            });
        }

        try {
            const date = new Date(timestamp);
            return date.toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric'
            });
        } catch {
            return "";
        }
    };

    // Check if video is already processed
    const isProcessed = doc?.videoStatus === "approved" || doc?.videoStatus === "rejected";

    return (
        <>

            <h1 className={'font-bold mb-4'}>{
                doc.type ==="expert" ? "Field expert" : "Service"
            }</h1>

                <h3 className="text-sm font-bold mb-3 text-primary_b_dark">
                    Submission: {doc?.status}
                    <span className="text-xs text-gray-500 ml-2">
                                    (ID: {doc?.id})
                                </span>
                </h3>

            <button className="grid grid-cols-3 w-full items-center">


                <div className="flex items-center gap-2 py-3 sm:px-3">
                    <img
                        src={"/file.png"}
                        alt="user"
                        className="w-2 h-2 sm:w-9 sm:h-9 rounded-lg object-cover shadow"
                    />
                    <div className="text-left">
                        <p className="text-xs">{doc?.service?.name || "Work Proof Video"}</p>
                        <p className="text-text_3 text-[10px]">
                            {formatTimestamp(doc?.submittedAt)}
                        </p>
                    </div>
                </div>

                <div className="text-xs text-center">
                    {doc?.videoStatus === "approved" && (
                        <span className="text-green_1">Approved</span>
                    )}
                    {doc?.videoStatus === "pending" && (
                        <span className="text-yellow_1">Pending</span>
                    )}
                    {(doc?.videoStatus === "rejected" || doc?.videoStatus === "declined") && (
                        <span className="text-red_1">Rejected</span>
                    )}
                </div>

                <div className="flex items-center justify-center gap-2 sm:gap-4">
                    <Link to={doc?.videoUrl} target="_blank">
                        <button className="text-xs sm:text-xs border px-2 text-primary_b_dark py-2 rounded-lg border-primary_b_dark">
                            <span className="hidden sm:inline">Preview</span>
                            <TbDotsCircleHorizontal className="sm:hidden" />
                        </button>
                    </Link>

                    {!isProcessed && (
                        <>
                            <CustomButton
                                showAnimation={updatingState && actionType === "approve"}
                                disabled={updatingState}
                                className="text-xs sm:text-xs border px-2 text-green_1 py-2 rounded-lg border-green_1 disabled:cursor-not-allowed md:min-w-[60px]"
                                onClick={handleAccept}
                                animationColor={"text-green_1"}
                            >
                                <span className="hidden sm:inline">Accept</span>
                                <IoIosCheckmarkCircleOutline className="sm:hidden" />
                            </CustomButton>

                            <CustomButton
                                className="text-xs sm:text-xs border px-2 text-red_1 py-2 rounded-lg border-red_1"
                                onClick={handleShowModal}
                                disabled={updatingState}
                            >
                                <span className="hidden sm:inline">Reject</span>
                                <FaXmark className="sm:hidden" />
                            </CustomButton>
                        </>
                    )}
                </div>
            </button>

            <CustomModal
                isOpen={showModal}
                setIsOpen={setShowModal}
                title={'Reason for Rejection'}
            >
                <form onSubmit={handleSubmit}>
                    <label className="block mb-2 text-sm text-text_3">
                        Please provide a reason for rejecting the work proof video:
                    </label>
                    <textarea
                        value={reasonForReject}
                        onChange={handleReasonChange}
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
                            Reject Video
                        </CustomButton>

                        <CustomButton
                            type="button"
                            className="border px-3 py-1.5 rounded-md text-sm"
                            onClick={close}
                            disabled={updatingState}
                        >
                            Cancel
                        </CustomButton>
                    </div>
                </form>
            </CustomModal>
        </>
    );
};

export default WorkProofCard;