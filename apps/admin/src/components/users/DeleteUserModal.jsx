import React from "react";
import { AlertTriangle, Trash2, X, ShieldAlert } from "lucide-react";

export const DeleteUserModal = ({
    isOpen,
    onClose,
    onConfirm,
    isDeleting = false,
    user = null,
}) => {
    if (!isOpen || !user) return null;

    const displayName = user.fullName || user.displayName || "User";
    const userRole = user.role || user.userType || "account";

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
            <div
                className="bg-white w-full max-w-md rounded-2xl border border-gray-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="p-6 pb-4 flex items-start gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                        <AlertTriangle className="w-6 h-6" />
                    </div>
                    <div className="flex-1">
                        <div className="flex items-center justify-between">
                            <h3 className="text-lg font-bold text-gray-900">
                                Deactivate & Delete User?
                            </h3>
                            <button
                                onClick={onClose}
                                disabled={isDeleting}
                                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                        <p className="text-xs text-gray-500 mt-1">
                            This action will permanently delete this account record from Firestore.
                        </p>
                    </div>
                </div>

                {/* Target User Card */}
                <div className="mx-6 p-3.5 bg-gray-50 rounded-xl border border-gray-200/80 flex items-center gap-3">
                    {user.profilePhoto ? (
                        <img
                            src={user.profilePhoto}
                            alt={displayName}
                            className="w-10 h-10 rounded-full object-cover border border-gray-200 shadow-xs"
                        />
                    ) : (
                        <div className="w-10 h-10 rounded-full bg-primary_b text-white font-bold text-sm flex items-center justify-center shadow-xs">
                            {displayName.charAt(0).toUpperCase()}
                        </div>
                    )}
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-gray-900 truncate">
                            {displayName}
                        </p>
                        <p className="text-[11px] text-gray-500 truncate">
                            {user.email || "No email on record"}
                        </p>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-gray-200 text-gray-700">
                        {userRole}
                    </span>
                </div>

                {/* Warning box */}
                <div className="mx-6 mt-4 p-3 bg-red-50/70 border border-red-200/80 rounded-xl flex items-center gap-2.5 text-xs text-red-800">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                    <span>
                        Associated profile, documents, and records will be unlinked.
                    </span>
                </div>

                {/* Actions Footer */}
                <div className="p-6 pt-5 bg-gray-50/50 border-t border-gray-100 mt-6 flex items-center justify-end gap-3">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isDeleting}
                        className="px-4 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-xl transition-all shadow-xs cursor-pointer disabled:opacity-50"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={() => onConfirm(user.userId || user.id)}
                        disabled={isDeleting}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                    >
                        {isDeleting ? (
                            <>
                                <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                <span>Deleting User...</span>
                            </>
                        ) : (
                            <>
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Yes, Delete User</span>
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default DeleteUserModal;
