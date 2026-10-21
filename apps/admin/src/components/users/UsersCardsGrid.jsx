import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
    ShieldCheck,
    Mail,
    Phone,
    MapPin,
    Calendar,
    Wallet,
    FileCheck2,
    ArrowUpRight,
    Copy,
    Check,
    Trash2,
    User,
    CheckCircle2,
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

export const UsersCardsGrid = ({
    users = [],
    onDeleteRequest = () => {},
}) => {
    const [copiedId, setCopiedId] = useState(null);

    const handleCopy = (text, id) => {
        if (!text) return;
        navigator.clipboard.writeText(text);
        setCopiedId(id);
        toast.success("Copied to clipboard!");
        setTimeout(() => setCopiedId(null), 2000);
    };

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {users.map((user) => {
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
                    : "Unknown";

                return (
                    <div
                        key={uid}
                        className="bg-white rounded-2xl border border-gray-200/80 shadow-xs hover:shadow-md transition-all duration-200 flex flex-col justify-between overflow-hidden group hover:border-gray-300"
                    >
                        {/* Top Banner Accent */}
                        <div
                            className={`h-2 w-full ${
                                isExpert
                                    ? "bg-gradient-to-r from-amber-500 to-orange-500"
                                    : isProvider
                                    ? "bg-gradient-to-r from-indigo-500 to-primary_b"
                                    : "bg-gradient-to-r from-blue-500 to-sky-500"
                            }`}
                        />

                        <div className="p-5 flex-1">
                            {/* Profile & Avatar Row */}
                            <div className="flex items-start justify-between gap-3 mb-4">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="relative shrink-0">
                                        {user.profilePhoto ? (
                                            <img
                                                src={user.profilePhoto}
                                                alt={displayName}
                                                className="w-12 h-12 rounded-full object-cover border-2 border-white shadow-xs"
                                            />
                                        ) : (
                                            <div
                                                className={`w-12 h-12 rounded-full flex items-center justify-center text-white font-bold text-base shadow-xs ${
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
                                        {isCertified && (
                                            <div
                                                className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center border-2 border-white shadow-xs"
                                                title="Certified Provider"
                                            >
                                                <ShieldCheck className="w-3 h-3" />
                                            </div>
                                        )}
                                    </div>

                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <h4 className="font-bold text-sm text-gray-900 truncate group-hover:text-primary_b transition-colors">
                                                {displayName}
                                            </h4>
                                        </div>
                                        <p className="text-xs text-gray-500 truncate">
                                            {user.role || (isProvider ? "Service Provider" : "Consumer")}
                                        </p>
                                    </div>
                                </div>

                                {/* User Type Pill */}
                                <span
                                    className={`shrink-0 inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                        isExpert
                                            ? "bg-amber-50 text-amber-700 border-amber-200"
                                            : isProvider
                                            ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                            : "bg-blue-50 text-blue-700 border-blue-200"
                                    }`}
                                >
                                    {isExpert ? "Field Expert" : isProvider ? "Provider" : "Client"}
                                </span>
                            </div>

                            {/* Contact & Location Details */}
                            <div className="space-y-2 py-2 border-t border-b border-gray-100 text-xs">
                                {/* Email */}
                                <div className="flex items-center justify-between text-gray-600">
                                    <div className="flex items-center gap-2 truncate">
                                        <Mail className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                        <span className="truncate">{user.email || "No email"}</span>
                                    </div>
                                    {user.email && (
                                        <button
                                            onClick={() => handleCopy(user.email, `email-${uid}`)}
                                            className="text-gray-400 hover:text-gray-700 p-1 rounded hover:bg-gray-100 transition-colors"
                                            title="Copy email"
                                        >
                                            {copiedId === `email-${uid}` ? (
                                                <Check className="w-3 h-3 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3 h-3" />
                                            )}
                                        </button>
                                    )}
                                </div>

                                {/* Phone */}
                                <div className="flex items-center justify-between text-gray-600">
                                    <div className="flex items-center gap-2 truncate">
                                        <Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                        <span className="truncate">{user.phoneNumber || "No phone"}</span>
                                        {isPhoneVerified && (
                                            <span
                                                className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                title="Phone Verified"
                                            >
                                                Verified
                                            </span>
                                        )}
                                    </div>
                                    {user.phoneNumber && (
                                        <button
                                            onClick={() => handleCopy(user.phoneNumber, `phone-${uid}`)}
                                            className="text-gray-400 hover:text-gray-700 p-1 rounded hover:bg-gray-100 transition-colors"
                                            title="Copy phone"
                                        >
                                            {copiedId === `phone-${uid}` ? (
                                                <Check className="w-3 h-3 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3 h-3" />
                                            )}
                                        </button>
                                    )}
                                </div>

                                {/* Address / Location */}
                                {user.currentAddress && (
                                    <div className="flex items-center gap-2 text-gray-500">
                                        <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                        <span className="truncate">{user.currentAddress}</span>
                                    </div>
                                )}

                                {/* Date Joined */}
                                <div className="flex items-center gap-2 text-gray-500">
                                    <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                    <span>Joined: {formattedDate}</span>
                                </div>
                            </div>
                        </div>

                        {/* Card Actions Footer */}
                        <div className="p-3.5 bg-gray-50/70 border-t border-gray-100 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                                {/* Wallet Link */}
                                <Link
                                    to={`/wallets/${uid}`}
                                    className="p-1.5 text-gray-500 hover:text-primary_b hover:bg-white rounded-lg border border-transparent hover:border-gray-200 transition-all"
                                    title="View Wallet & Transactions"
                                >
                                    <Wallet className="w-3.5 h-3.5" />
                                </Link>

                                {/* Verification Link if Provider */}
                                {isProvider && (
                                    <Link
                                        to={`/verify/${uid}`}
                                        className="p-1.5 text-gray-500 hover:text-primary_b hover:bg-white rounded-lg border border-transparent hover:border-gray-200 transition-all"
                                        title="View Verification Dossier"
                                    >
                                        <FileCheck2 className="w-3.5 h-3.5" />
                                    </Link>
                                )}

                                {/* Delete / Deactivate */}
                                <button
                                    onClick={() => onDeleteRequest(user)}
                                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                    title="Deactivate / Delete user"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            {/* View Profile Button */}
                            <Link
                                to={`/users/${uid}`}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-primary_b bg-white hover:bg-light_b/60 border border-gray-200 hover:border-light_b rounded-xl transition-all shadow-2xs"
                            >
                                <span>Profile Details</span>
                                <ArrowUpRight className="w-3 h-3" />
                            </Link>
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

export default UsersCardsGrid;
