import CustomButton from "../common/CustomButton";
import CustomModal from "../common/CustomModal";
import { useGlobalContext } from "../../context/ContextExport";
import { useParams } from "react-router-dom";
import { useState } from "react";

const WithdrawalAction = ({ row }) => {
    const { userId } = useParams();
    const [actionStatus, setActionStatus] = useState("");
    const [showRejectModal, setShowRejectModal] = useState(false);
    const [rejectReason, setRejectReason] = useState("");
    const { isUpdatingWithdrawal, updateWithdrawal } = useGlobalContext();

    const status = row.original.status || "pending";

    const handleApprove = async () => {
        setActionStatus("completed");
        await updateWithdrawal(userId, row.original.id, "completed");
    };

    const handleRejectSubmit = async (e) => {
        e.preventDefault();
        setActionStatus("cancelled");
        await updateWithdrawal(userId, row.original.id, "cancelled", rejectReason || "Declined by administrator");
        setShowRejectModal(false);
        setRejectReason("");
    };

    if (status === "completed" || status === "approved") {
        return (
            <span className="inline-flex items-center text-xs font-semibold text-green_1 bg-green_1/10 px-2.5 py-1 rounded">
                Approved
            </span>
        );
    }

    if (status === "cancelled" || status === "rejected") {
        return (
            <div className="flex flex-col">
                <span className="inline-flex items-center text-xs font-semibold text-red_1 bg-red_1/10 px-2.5 py-1 rounded">
                    Declined
                </span>
                {row.original.rejectionReason && (
                    <span className="text-[11px] text-text_3 mt-0.5 truncate max-w-[120px]" title={row.original.rejectionReason}>
                        {row.original.rejectionReason}
                    </span>
                )}
            </div>
        );
    }

    return (
        <>
            <div className="flex gap-2 items-center">
                <CustomButton
                    showAnimation={isUpdatingWithdrawal && actionStatus === "completed"}
                    animationColor={"text-green_1"}
                    className="text-xs text-green_1 border border-green_1 hover:bg-green_1/10 py-1.5 px-2.5 rounded-md transition font-medium"
                    onClick={handleApprove}
                    disabled={isUpdatingWithdrawal}
                >
                    Approve
                </CustomButton>
                <CustomButton
                    showAnimation={isUpdatingWithdrawal && actionStatus === "cancelled"}
                    animationColor={"text_red_1"}
                    className="text-xs text-red_1 border border-red_1 hover:bg-red_1/10 py-1.5 px-2.5 rounded-md transition font-medium"
                    onClick={() => setShowRejectModal(true)}
                    disabled={isUpdatingWithdrawal}
                >
                    Decline
                </CustomButton>
            </div>

            <CustomModal
                isOpen={showRejectModal}
                setIsOpen={setShowRejectModal}
                title="Decline Withdrawal Request"
            >
                <form onSubmit={handleRejectSubmit} className="space-y-4">
                    <div>
                        <p className="text-sm text-white/70 mb-2">
                            Declining this request will automatically refund ₦{Number(row.original.amount || 0).toLocaleString()} back to the provider's liquid wallet balance.
                        </p>
                        <label className="block text-xs font-medium text-white/80 mb-1">
                            Reason for rejection (shared with provider):
                        </label>
                        <textarea
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            rows={3}
                            className="w-full bg-white/10 border border-white/20 rounded-lg p-2.5 text-sm text-white placeholder-white/40 focus:outline-none focus:ring-1 focus:ring-white/40"
                            placeholder="e.g., Bank details mismatch or invalid account number..."
                            required
                        />
                    </div>

                    <div className="flex gap-3 justify-end pt-2">
                        <CustomButton
                            type="button"
                            className="border border-white/20 text-white/80 hover:bg-white/10 px-3 py-1.5 rounded-md text-sm"
                            onClick={() => setShowRejectModal(false)}
                            disabled={isUpdatingWithdrawal}
                        >
                            Cancel
                        </CustomButton>
                        <CustomButton
                            type="submit"
                            className="bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-md text-sm font-semibold"
                            showAnimation={isUpdatingWithdrawal && actionStatus === "cancelled"}
                            disabled={isUpdatingWithdrawal}
                        >
                            Confirm Refund & Decline
                        </CustomButton>
                    </div>
                </form>
            </CustomModal>
        </>
    );
};

export default WithdrawalAction;
