import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Trash2, ArrowUpRight, Eye } from "lucide-react";
import { useGlobalContext } from "../../context/ContextExport";
import CustomButton from "../common/CustomButton";

const UserAction = ({ row, path, detailsUrl, showDelete = true }) => {
    const { deleteItem, deleteItemId, getAlluser } = useGlobalContext();

    const handleDelete = () => {
        if (window.confirm("Are you sure you want to deactivate this User?")) {
            deleteItem(path || "users", row?.original?.userId || row?.original?.id, getAlluser);
        }
    };

    const targetId = row?.original?.userId || row?.original?.id;

    return (
        <div className="flex gap-2 items-center">
            {showDelete && (
                <CustomButton
                    showAnimation={targetId === deleteItemId}
                    loaderSize={"14px"}
                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    onClick={handleDelete}
                    disabled={!targetId}
                    title="Deactivate / Delete"
                >
                    <Trash2 className="w-3.5 h-3.5" />
                </CustomButton>
            )}

            <Link
                to={detailsUrl || `/users/${targetId}`}
                title="View Details"
            >
                <button
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-primary_b bg-light_b/40 hover:bg-light_b rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                    disabled={!targetId}
                >
                    <span>View</span>
                    <ArrowUpRight className="w-3 h-3" />
                </button>
            </Link>
        </div>
    );
};

export default UserAction;
