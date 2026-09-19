import CustomButton from "../common/CustomButton";
import { useGlobalContext } from "../../context/ContextExport";
import { useParams } from "react-router-dom"
import { useState } from "react";

const WithdrawalAction = ({ row }) => {
    const { userId } = useParams()
    const [actionStatus, setActionStatus] = useState("");
    // console.log('====================================');
    // console.log(userId);
    // console.log('====================================');
    // console.log(row.original)
    const { isUpdatingWithdrawal, updateWithdrawal } = useGlobalContext()

    // const { id, } = row.original

    const handleComplete = (status) => {

        updateWithdrawal(userId, row.original.id, status)
    }
    return (
        <div className="flex gap-3 items-center">
            <CustomButton showAnimation={isUpdatingWithdrawal && actionStatus === "completed"}
                animationColor={"text-green_1"}
                className="text-sm text-green_1 border border-green_1 py-2 px-3 rounded-md"
                onClick={() => {
                    handleComplete("completed")
                    setActionStatus("completed")
                }}
            >
                Approve
            </CustomButton>
            <CustomButton showAnimation={isUpdatingWithdrawal && actionStatus === "cancelled"}
                animationColor={"text_red_1"}
                className="text-sm text-red_1 border border-red_1 py-2 px-3 rounded-md"
                onClick={() => {
                    handleComplete("cancelled")
                    setActionStatus("cancelled")
                }}
            >
                Cancel
            </CustomButton>
        </div>
    );
};

export default WithdrawalAction;
