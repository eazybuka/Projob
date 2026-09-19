
import { CgMoreO } from "react-icons/cg";
import { LuUserRoundX } from "react-icons/lu";
import { Link } from "react-router-dom";
import { useGlobalContext } from "../../context/ContextExport";
// import { useState } from "react";
import CustomButton from "../common/CustomButton";

const UserAction = ({ row, path, detailsUrl, showDelete = true }) => {
    const { deleteItem, deleteItemId, getAlluser } = useGlobalContext()


    const handleDelete = () => {
        if (confirm(
            "Are you sure you want to deactivate this User",

        )) {
            deleteItem(path || "users", row.original.userId, getAlluser)
        }
    }
    return (
        <div className="flex gap-3 items-center">
            {showDelete && <CustomButton
                showAnimation={row.original.userId === deleteItemId}
                loaderSize={"15px"}
                className="text-sm text-red-500 rounded-md btn"
                onClick={handleDelete}
                disabled={!row.original.userId}
            >
                <LuUserRoundX />
            </CustomButton>
            }
            <Link to={detailsUrl || `/users/${row.original.userId}`} >
                <button className="text-sm text-primary_b_dark rounded-md btn"
                    disabled={!row.original.userId}
                >
                    <CgMoreO />
                </button>
            </Link>
        </div>
    )
};

export default UserAction;
