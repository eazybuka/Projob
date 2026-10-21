import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import {
    ShieldCheck,
    Mail,
    Phone,
    Calendar,
    Wallet,
    FileCheck2,
    ArrowUpRight,
    Copy,
    Check,
    Trash2,
    ChevronLeft,
    ChevronRight,
    ExternalLink,
} from "lucide-react";
import { format, isValid } from "date-fns";
import toast from "react-hot-toast";

const parseUserDate = (dateVal) => {
    if (!dateVal) return null;
    if (dateVal?.seconds) {
        return new Date(dateVal.seconds * 1000 + (dateVal.nanoseconds || 0) / 1e6);
    }
    if (typeof dateVal === "string") {
        const clean = dateVal.split("at")[0].trim();
        const d = new Date(clean);
        if (isValid(d)) return d;
    }
    const d = new Date(dateVal);
    return isValid(d) ? d : null;
};

export const UsersTable = ({
    users = [],
    onDeleteRequest = () => {},
}) => {
    const [pageIndex, setPageIndex] = useState(0);
    const [pageSize, setPageSize] = useState(10);
    const [copiedId, setCopiedId] = useState(null);

    const handleCopy = (text, id) => {
        if (!text) return;
        navigator.clipboard.writeText(text);
        setCopiedId(id);
        toast.success("Copied to clipboard!");
        setTimeout(() => setCopiedId(null), 2000);
    };

    const totalPages = Math.ceil(users.length / pageSize) || 1;
    const paginatedUsers = useMemo(() => {
        const start = pageIndex * pageSize;
        return users.slice(start, start + pageSize);
    }, [users, pageIndex, pageSize]);

    // Handle out of bound pageIndex
    if (pageIndex >= totalPages && totalPages > 0) {
        setPageIndex(totalPages - 1);
    }

    return (
        <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                    <thead>
                        <tr className="border-b border-gray-200/80 bg-gray-50/70 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                            <th className="py-3.5 px-4 sm:px-6">User Profile</th>
                            <th className="py-3.5 px-4">Account Type</th>
                            <th className="py-3.5 px-4">Specialization</th>
                            <th className="py-3.5 px-4">Phone Contact</th>
                            <th className="py-3.5 px-4">Status</th>
                            <th className="py-3.5 px-4">Date Joined</th>
                            <th className="py-3.5 px-4 sm:px-6 text-right">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-xs">
                        {paginatedUsers.map((user) => {
                            const uid = user.userId || user.id;
                            const displayName = user.fullName || user.displayName || "Unnamed User";
                            const userType = (user.userType || "client").toLowerCase();
                            const isProvider = userType === "provider" || userType === "expert";
                            const isExpert = userType === "expert" || (user.role || "").toLowerCase().includes("expert");
                            const isCertified = Boolean(user.isCertified || user.verified);
                            const isPhoneVerified = Boolean(user.isPhoneVerified);

                            const parsedDate = parseUserDate(user.dateCreated);
                            const formattedDate = parsedDate && isValid(parsedDate)
                                ? format(parsedDate, "MMM d, yyyy")
                                : "—";

                            return (
                                <tr
                                    key={uid}
                                    className="hover:bg-blue-50/30 transition-colors group"
                                >
                                    {/* User Profile */}
                                    <td className="py-3.5 px-4 sm:px-6">
                                        <div className="flex items-center gap-3">
                                            {user.profilePhoto ? (
                                                <img
                                                    src={user.profilePhoto}
                                                    alt={displayName}
                                                    className="w-10 h-10 rounded-full object-cover border border-gray-200 shadow-xs shrink-0"
                                                />
                                            ) : (
                                                <div
                                                    className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-xs shrink-0 ${
                                                        isExpert
                                                            ? "bg-gradient-to-br from-amber-600 to-orange-600"
                                                            : isProvider
                                                            ? "bg-gradient-to-br from-indigo-600 to-primary_b"
                                                            : "bg-gradient-to-br from-blue-600 to-sky-600"
                                                    }`}
                                                >
                                                    {displayName.charAt(0).toUpperCase()}
                                                </div>
                                            )}

                                            <div className="min-w-0 max-w-[200px]">
                                                <Link
                                                    to={`/users/${uid}`}
                                                    className="font-bold text-gray-900 group-hover:text-primary_b transition-colors truncate block"
                                                >
                                                    {displayName}
                                                </Link>
                                                <div className="text-[11px] text-gray-500 truncate flex items-center gap-1 mt-0.5">
                                                    <span>{user.email || "No email"}</span>
                                                    {user.email && (
                                                        <button
                                                            onClick={() => handleCopy(user.email, `tbl-email-${uid}`)}
                                                            className="text-gray-400 hover:text-gray-600 p-0.5"
                                                            title="Copy email"
                                                        >
                                                            {copiedId === `tbl-email-${uid}` ? (
                                                                <Check className="w-2.5 h-2.5 text-emerald-600" />
                                                            ) : (
                                                                <Copy className="w-2.5 h-2.5" />
                                                            )}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </td>

                                    {/* Account Type */}
                                    <td className="py-3.5 px-4">
                                        <span
                                            className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                                isExpert
                                                    ? "bg-amber-50 text-amber-700 border-amber-200"
                                                    : isProvider
                                                    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                    : "bg-blue-50 text-blue-700 border-blue-200"
                                            }`}
                                        >
                                            {isExpert ? "Field Expert" : isProvider ? "Provider" : "Client"}
                                        </span>
                                    </td>

                                    {/* Role / Specialization */}
                                    <td className="py-3.5 px-4">
                                        <div className="text-gray-700 font-medium truncate max-w-[150px]">
                                            {user.role || (isProvider ? "Service Provider" : "Consumer")}
                                        </div>
                                    </td>

                                    {/* Phone Contact */}
                                    <td className="py-3.5 px-4">
                                        <div className="flex items-center gap-1.5 text-gray-600">
                                            <span className="font-mono text-xs">{user.phoneNumber || "—"}</span>
                                            {user.phoneNumber && (
                                                <button
                                                    onClick={() => handleCopy(user.phoneNumber, `tbl-phone-${uid}`)}
                                                    className="text-gray-400 hover:text-gray-600 p-0.5"
                                                    title="Copy phone"
                                                >
                                                    {copiedId === `tbl-phone-${uid}` ? (
                                                        <Check className="w-2.5 h-2.5 text-emerald-600" />
                                                    ) : (
                                                        <Copy className="w-2.5 h-2.5" />
                                                    )}
                                                </button>
                                            )}
                                            {isPhoneVerified && (
                                                <span
                                                    className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                    title="Phone Verified"
                                                >
                                                    Verified
                                                </span>
                                            )}
                                        </div>
                                    </td>

                                    {/* Status / Certification */}
                                    <td className="py-3.5 px-4">
                                        {isCertified ? (
                                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                                Certified
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-600 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded-full">
                                                Standard
                                            </span>
                                        )}
                                    </td>

                                    {/* Date Joined */}
                                    <td className="py-3.5 px-4 text-gray-600">
                                        <div className="flex items-center gap-1.5">
                                            <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                            <span>{formattedDate}</span>
                                        </div>
                                    </td>

                                    {/* Action Buttons */}
                                    <td className="py-3.5 px-4 sm:px-6 text-right">
                                        <div className="flex items-center justify-end gap-1.5">
                                            {/* Wallet */}
                                            <Link
                                                to={`/wallets/${uid}`}
                                                className="p-1.5 text-gray-400 hover:text-primary_b hover:bg-gray-100 rounded-lg transition-colors"
                                                title="View User Wallet"
                                            >
                                                <Wallet className="w-3.5 h-3.5" />
                                            </Link>

                                            {/* Verification if provider */}
                                            {isProvider && (
                                                <Link
                                                    to={`/verify/${uid}`}
                                                    className="p-1.5 text-gray-400 hover:text-primary_b hover:bg-gray-100 rounded-lg transition-colors"
                                                    title="View Verification Dossier"
                                                >
                                                    <FileCheck2 className="w-3.5 h-3.5" />
                                                </Link>
                                            )}

                                            {/* Delete */}
                                            <button
                                                onClick={() => onDeleteRequest(user)}
                                                className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                                title="Delete User"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>

                                            {/* View Profile */}
                                            <Link
                                                to={`/users/${uid}`}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-primary_b bg-light_b/40 hover:bg-light_b rounded-lg transition-colors border border-transparent hover:border-light_b"
                                            >
                                                <span>View</span>
                                                <ArrowUpRight className="w-3 h-3" />
                                            </Link>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Pagination Bar */}
            <div className="py-3.5 px-4 sm:px-6 bg-gray-50/60 border-t border-gray-200/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-gray-500">
                    <span>
                        Showing{" "}
                        <strong className="text-gray-900 font-semibold">
                            {users.length === 0 ? 0 : pageIndex * pageSize + 1}
                        </strong>{" "}
                        to{" "}
                        <strong className="text-gray-900 font-semibold">
                            {Math.min((pageIndex + 1) * pageSize, users.length)}
                        </strong>{" "}
                        of <strong className="text-gray-900 font-semibold">{users.length}</strong> users
                    </span>

                    <span className="text-gray-300">|</span>

                    <div className="flex items-center gap-1.5">
                        <span className="text-gray-500">Per page:</span>
                        <select
                            value={pageSize}
                            onChange={(e) => {
                                setPageSize(Number(e.target.value));
                                setPageIndex(0);
                            }}
                            className="bg-white border border-gray-200 rounded-lg px-2 py-0.5 text-xs text-gray-700 font-medium focus:outline-none focus:border-primary_b"
                        >
                            <option value={10}>10</option>
                            <option value={25}>25</option>
                            <option value={50}>50</option>
                            <option value={100}>100</option>
                        </select>
                    </div>
                </div>

                <div className="flex items-center gap-1.5">
                    <button
                        onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                        disabled={pageIndex === 0}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
                    >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Previous</span>
                    </button>

                    <div className="px-2 font-bold text-gray-700">
                        {pageIndex + 1} / {totalPages}
                    </div>

                    <button
                        onClick={() => setPageIndex((p) => Math.min(totalPages - 1, p + 1))}
                        disabled={pageIndex >= totalPages - 1}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
                    >
                        <span>Next</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default UsersTable;
