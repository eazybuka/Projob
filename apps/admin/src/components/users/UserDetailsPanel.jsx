import React, { useEffect, useState, useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
    ArrowLeft,
    ShieldCheck,
    CheckCircle2,
    XCircle,
    Mail,
    Phone,
    MapPin,
    Calendar,
    Wallet,
    FileCheck2,
    Copy,
    Check,
    Trash2,
    ExternalLink,
    User,
    Sparkles,
    Shield,
    AlertCircle,
    Award,
    Clock,
    Compass,
    Smartphone,
    Share2,
    Navigation,
} from "lucide-react";
import { format, isValid } from "date-fns";
import { useGlobalContext } from "../../context/ContextExport";
import DeleteUserModal from "./DeleteUserModal";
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

export const UserDetailsPanel = () => {
    const { userId } = useParams();
    const navigate = useNavigate();

    const {
        currentUser: data,
        getSingleUser,
        isGettingCurrentUser,
        deleteItem,
        updateItem,
    } = useGlobalContext();

    const [activeTab, setActiveTab] = useState("overview"); // 'overview' | 'security' | 'operations'
    const [copiedKey, setCopiedKey] = useState(null);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isUpdatingCert, setIsUpdatingCert] = useState(false);

    useEffect(() => {
        if (userId) {
            getSingleUser(userId);
        }
    }, [userId]);

    const handleCopy = (text, key) => {
        if (!text) return;
        navigator.clipboard.writeText(text);
        setCopiedKey(key);
        toast.success("Copied to clipboard!");
        setTimeout(() => setCopiedKey(null), 2000);
    };

    // Toggle Certified status directly with feedback
    const handleToggleCertified = async () => {
        if (!data || !userId) return;
        setIsUpdatingCert(true);
        const currentCertified = Boolean(data.isCertified || data.verified);
        const newStatus = !currentCertified;

        try {
            await updateItem("users", userId, {
                isCertified: newStatus,
                verified: newStatus,
            });
            toast.success(
                newStatus ? "User certified successfully" : "User certification revoked"
            );
            // Refresh local state
            await getSingleUser(userId);
        } catch (error) {
            toast.error("Failed to update certification status");
        } finally {
            setIsUpdatingCert(false);
        }
    };

    // Safe delete flow
    const handleConfirmDelete = (id) => {
        setIsDeleting(true);
        deleteItem(
            "users",
            id || userId,
            () => {
                toast.success("User deleted successfully");
                setShowDeleteModal(false);
                navigate("/users");
            },
            () => {
                setIsDeleting(false);
            }
        );
    };

    if (isGettingCurrentUser) {
        return (
            <div className="bg-white rounded-2xl border border-gray-200/80 p-16 text-center shadow-xs">
                <div className="w-10 h-10 border-3 border-primary_b border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                <p className="text-sm font-semibold text-gray-700">Loading user profile dossier...</p>
                <p className="text-xs text-gray-400 mt-1">Fetching live document from Firestore</p>
            </div>
        );
    }

    if (!data || Object.keys(data).length === 0) {
        return (
            <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center shadow-xs">
                <div className="w-14 h-14 rounded-2xl bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-3">
                    <User className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-gray-900">User record not found</h3>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                    The requested user account does not exist or has been removed from the platform.
                </p>
                <Link
                    to="/users"
                    className="inline-flex items-center gap-2 mt-4 px-4 py-2 text-xs font-bold text-white bg-primary_b hover:bg-primary_b_dark rounded-xl transition-all shadow-xs"
                >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Return to Users Directory</span>
                </Link>
            </div>
        );
    }

    const displayName = data.fullName || data.displayName || "Unnamed User";
    const userType = (data.userType || "client").toLowerCase();
    const isProvider = userType === "provider" || userType === "expert";
    const isExpert = userType === "expert" || (data.role || "").toLowerCase().includes("expert");
    const isCertified = Boolean(data.isCertified || data.verified);
    const isPhoneVerified = Boolean(data.isPhoneVerified);

    const parsedDate = parseUserDate(data.dateCreated);
    const formattedDate = parsedDate && isValid(parsedDate)
        ? format(parsedDate, "MMMM do, yyyy 'at' h:mm a")
        : "Not recorded";

    // Format coordinates for Google Maps link if present
    const mapUrl = Array.isArray(data.currentLoc) && data.currentLoc.length === 2
        ? `https://www.google.com/maps/search/?api=1&query=${data.currentLoc[0]},${data.currentLoc[1]}`
        : null;

    return (
        <div className="space-y-6">
            {/* Top Navigation & Breadcrumbs */}
            <div className="flex items-center justify-between">
                <button
                    onClick={() => navigate("/users")}
                    className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-xl transition-all shadow-2xs cursor-pointer"
                >
                    <ArrowLeft className="w-3.5 h-3.5 text-gray-500" />
                    <span>Back to Users</span>
                </button>

                <div className="flex items-center gap-2">
                    <span className="text-[11px] text-gray-400 font-medium">User ID:</span>
                    <button
                        onClick={() => handleCopy(userId, "header-uid")}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors cursor-pointer"
                        title="Click to copy ID"
                    >
                        <span>{userId?.slice(0, 10)}...</span>
                        {copiedKey === "header-uid" ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                            <Copy className="w-3 h-3 text-gray-400" />
                        )}
                    </button>
                </div>
            </div>

            {/* Hero Profile Dossier Banner */}
            <div className="bg-white rounded-3xl border border-gray-200/80 shadow-xs overflow-hidden">
                {/* Gradient Cover Background */}
                <div
                    className={`h-32 sm:h-40 w-full relative ${
                        isExpert
                            ? "bg-gradient-to-r from-amber-600 via-orange-600 to-amber-700"
                            : isProvider
                            ? "bg-gradient-to-r from-indigo-900 via-primary_b to-blue-900"
                            : "bg-gradient-to-r from-blue-700 via-sky-700 to-indigo-800"
                    }`}
                >
                    <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:16px_16px]" />
                </div>

                {/* Profile Header Details Bar */}
                <div className="px-6 pb-6 pt-0 relative">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-14 sm:-mt-16 mb-4">
                        {/* Avatar & Title */}
                        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
                            <div className="relative">
                                {data.profilePhoto ? (
                                    <img
                                        src={data.profilePhoto}
                                        alt={displayName}
                                        className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-cover border-4 border-white shadow-md bg-white"
                                    />
                                ) : (
                                    <div
                                        className={`w-24 h-24 sm:w-28 sm:h-28 rounded-2xl flex items-center justify-center text-white font-black text-3xl border-4 border-white shadow-md ${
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
                                        className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center border-2 border-white shadow-sm"
                                        title="Certified Verified Account"
                                    >
                                        <ShieldCheck className="w-4 h-4" />
                                    </div>
                                )}
                            </div>

                            <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                                        {displayName}
                                    </h2>
                                    {/* Account Type Badge */}
                                    <span
                                        className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                                            isExpert
                                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                                : isProvider
                                                ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                : "bg-blue-50 text-blue-700 border-blue-200"
                                        }`}
                                    >
                                        {isExpert ? "Field Expert" : isProvider ? "Service Provider" : "Client"}
                                    </span>
                                </div>

                                <p className="text-xs font-semibold text-gray-500">
                                    {data.role || (isProvider ? "Service Provider" : "Platform Consumer")}
                                    {data.gender && ` • ${data.gender}`}
                                </p>
                            </div>
                        </div>

                        {/* Top Action Buttons */}
                        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                            {/* Toggle Certification */}
                            <button
                                onClick={handleToggleCertified}
                                disabled={isUpdatingCert}
                                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer ${
                                    isCertified
                                        ? "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200"
                                        : "bg-emerald-600 hover:bg-emerald-700 text-white"
                                }`}
                            >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>{isCertified ? "Revoke Certification" : "Grant Certification"}</span>
                            </button>

                            {/* Wallet Link */}
                            <Link
                                to={`/wallets/${userId}`}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-xl transition-all shadow-xs"
                            >
                                <Wallet className="w-3.5 h-3.5 text-primary_b" />
                                <span>Wallet & Escrow</span>
                            </Link>

                            {/* Verification Link if Provider */}
                            {isProvider && (
                                <Link
                                    to={`/verify/${userId}`}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-primary_b bg-light_b hover:bg-light_b/80 rounded-xl transition-all shadow-xs"
                                >
                                    <FileCheck2 className="w-3.5 h-3.5" />
                                    <span>Audit Dossier</span>
                                </Link>
                            )}

                            {/* Delete User */}
                            <button
                                onClick={() => setShowDeleteModal(true)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl transition-all shadow-xs cursor-pointer"
                                title="Delete account"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Delete User</span>
                            </button>
                        </div>
                    </div>

                    {/* Quick Contacts Bar */}
                    <div className="pt-4 border-t border-gray-100 flex flex-wrap items-center gap-4 text-xs text-gray-600">
                        {data.email && (
                            <a
                                href={`mailto:${data.email}`}
                                className="flex items-center gap-1.5 hover:text-primary_b transition-colors"
                            >
                                <Mail className="w-3.5 h-3.5 text-gray-400" />
                                <span>{data.email}</span>
                            </a>
                        )}

                        {data.phoneNumber && (
                            <a
                                href={`tel:${data.phoneNumber}`}
                                className="flex items-center gap-1.5 hover:text-primary_b transition-colors"
                            >
                                <Phone className="w-3.5 h-3.5 text-gray-400" />
                                <span>{data.phoneNumber}</span>
                            </a>
                        )}

                        {data.currentAddress && (
                            <div className="flex items-center gap-1.5 text-gray-500">
                                <MapPin className="w-3.5 h-3.5 text-gray-400" />
                                <span className="truncate max-w-xs">{data.currentAddress}</span>
                            </div>
                        )}

                        <div className="flex items-center gap-1.5 text-gray-500 ml-auto">
                            <Calendar className="w-3.5 h-3.5 text-gray-400" />
                            <span>Joined: {formattedDate}</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Quick KPI Metric Cards Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Account Type Card */}
                <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                        Account Role
                    </div>
                    <div className="text-base font-black text-gray-900 capitalize">
                        {data.role || (isProvider ? "Provider" : "Client")}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                        Tier: {isExpert ? "Field Expert" : isProvider ? "Service Provider" : "Consumer"}
                    </div>
                </div>

                {/* Certification Status Card */}
                <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                        Platform Trust Status
                    </div>
                    <div className="flex items-center gap-2">
                        {isCertified ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                Certified & Verified
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 bg-gray-100 border border-gray-200 px-2.5 py-1 rounded-full">
                                Standard Account
                            </span>
                        )}
                    </div>
                    <div className="text-xs text-gray-500 mt-1">
                        {isCertified ? "Full badge privileges enabled" : "Awaiting verification / standard"}
                    </div>
                </div>

                {/* Onboarding Stage Card */}
                <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                        Onboarding Stage
                    </div>
                    <div className="text-base font-black text-gray-900 capitalize">
                        {data.onboardingLevel || "Completed"}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                        Registration flow milestone
                    </div>
                </div>

                {/* Phone Verification Card */}
                <div className="bg-white rounded-2xl p-4 border border-gray-200/80 shadow-xs">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                        Phone Verification
                    </div>
                    <div className="flex items-center gap-2">
                        {isPhoneVerified ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Phone Confirmed
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
                                <Clock className="w-3.5 h-3.5 text-amber-600" />
                                Pending SMS Verification
                            </span>
                        )}
                    </div>
                    <div className="text-xs text-gray-500 mt-1">
                        SMS 2FA security badge
                    </div>
                </div>
            </div>

            {/* Tabbed Dossier Sections */}
            <div className="bg-white rounded-3xl border border-gray-200/80 shadow-xs overflow-hidden">
                {/* Tabs Navigation */}
                <div className="flex border-b border-gray-100 px-6 pt-2 bg-gray-50/50">
                    {[
                        { id: "overview", label: "Profile & Identity", icon: User },
                        { id: "security", label: "Platform & Security", icon: Shield },
                        { id: "operations", label: "Connected Modules", icon: Compass },
                    ].map((tab) => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={`flex items-center gap-2 py-3.5 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer ${
                                    active
                                        ? "border-primary_b text-primary_b"
                                        : "border-transparent text-gray-500 hover:text-gray-900"
                                }`}
                            >
                                <Icon className="w-4 h-4" />
                                <span>{tab.label}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="p-6">
                    {/* TAB 1: Profile & Identity */}
                    {activeTab === "overview" && (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {/* Full Name */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    Full Name
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-bold text-gray-900">
                                        {displayName}
                                    </span>
                                    <button
                                        onClick={() => handleCopy(displayName, "name")}
                                        className="text-gray-400 hover:text-gray-700 p-1 rounded"
                                    >
                                        {copiedKey === "name" ? (
                                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        ) : (
                                            <Copy className="w-3.5 h-3.5" />
                                        )}
                                    </button>
                                </div>
                            </div>

                            {/* Email */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    Email Address
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-semibold text-gray-900 truncate mr-2">
                                        {data.email || "Not provided"}
                                    </span>
                                    {data.email && (
                                        <button
                                            onClick={() => handleCopy(data.email, "email")}
                                            className="text-gray-400 hover:text-gray-700 p-1 rounded shrink-0"
                                        >
                                            {copiedKey === "email" ? (
                                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3.5 h-3.5" />
                                            )}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Phone */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    Phone Number
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-semibold text-gray-900 font-mono">
                                        {data.phoneNumber || "Not provided"}
                                    </span>
                                    {data.phoneNumber && (
                                        <button
                                            onClick={() => handleCopy(data.phoneNumber, "phone")}
                                            className="text-gray-400 hover:text-gray-700 p-1 rounded"
                                        >
                                            {copiedKey === "phone" ? (
                                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3.5 h-3.5" />
                                            )}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Gender */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    Gender
                                </div>
                                <span className="text-sm font-semibold text-gray-900 capitalize">
                                    {data.gender || "Unspecified"}
                                </span>
                            </div>

                            {/* Physical Address */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70 md:col-span-2">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    Current Physical Address
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-semibold text-gray-900">
                                        {data.currentAddress || "No physical address provided"}
                                    </span>
                                    {data.currentAddress && (
                                        <button
                                            onClick={() => handleCopy(data.currentAddress, "address")}
                                            className="text-gray-400 hover:text-gray-700 p-1 rounded"
                                        >
                                            {copiedKey === "address" ? (
                                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3.5 h-3.5" />
                                            )}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Geo Location Coordinates */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70 md:col-span-2">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    GPS Coordinates & Map
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-mono text-gray-700">
                                        {Array.isArray(data.currentLoc) && data.currentLoc.length === 2
                                            ? `Lat: ${data.currentLoc[0]}, Lng: ${data.currentLoc[1]}`
                                            : "No coordinate telemetry recorded"}
                                    </span>
                                    {mapUrl && (
                                        <a
                                            href={mapUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors border border-blue-200"
                                        >
                                            <Navigation className="w-3 h-3" />
                                            <span>Open in Google Maps</span>
                                        </a>
                                    )}
                                </div>
                            </div>

                            {/* Referral Code */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    Referral Code
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-mono font-bold text-gray-900">
                                        {data.referralCode || "None"}
                                    </span>
                                    {data.referralCode && (
                                        <button
                                            onClick={() => handleCopy(data.referralCode, "referral")}
                                            className="text-gray-400 hover:text-gray-700 p-1 rounded"
                                        >
                                            {copiedKey === "referral" ? (
                                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3.5 h-3.5" />
                                            )}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 2: Platform & Security */}
                    {activeTab === "security" && (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {/* Firestore User ID */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70 md:col-span-2">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    Firestore User UID
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-mono font-bold text-gray-900 break-all">
                                        {userId}
                                    </span>
                                    <button
                                        onClick={() => handleCopy(userId, "tab-uid")}
                                        className="text-gray-400 hover:text-gray-700 p-1 rounded shrink-0 ml-2"
                                    >
                                        {copiedKey === "tab-uid" ? (
                                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        ) : (
                                            <Copy className="w-3.5 h-3.5" />
                                        )}
                                    </button>
                                </div>
                            </div>

                            {/* Account Created Date */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    Created Timestamp
                                </div>
                                <span className="text-xs font-semibold text-gray-900">
                                    {formattedDate}
                                </span>
                            </div>

                            {/* Onboarding Stage */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    Onboarding Level
                                </div>
                                <span className="text-sm font-bold text-gray-900 capitalize">
                                    {data.onboardingLevel || "profile"}
                                </span>
                            </div>

                            {/* FCM Push Notification Token Status */}
                            <div className="p-4 bg-gray-50/70 rounded-2xl border border-gray-200/70 md:col-span-2">
                                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                                    FCM Device Push Token
                                </div>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span
                                            className={`w-2 h-2 rounded-full ${
                                                data.fcmToken ? "bg-emerald-500 animate-pulse" : "bg-gray-300"
                                            }`}
                                        />
                                        <span className="text-xs font-mono text-gray-600 truncate max-w-sm">
                                            {data.fcmToken ? `${data.fcmToken.slice(0, 30)}...` : "No FCM token registered"}
                                        </span>
                                    </div>
                                    {data.fcmToken && (
                                        <button
                                            onClick={() => handleCopy(data.fcmToken, "fcm")}
                                            className="text-gray-400 hover:text-gray-700 p-1 rounded shrink-0"
                                        >
                                            {copiedKey === "fcm" ? (
                                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3.5 h-3.5" />
                                            )}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 3: Connected Operations */}
                    {activeTab === "operations" && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {/* Wallet Quick Card */}
                            <div className="p-5 bg-gradient-to-br from-blue-50/60 to-indigo-50/40 rounded-2xl border border-blue-100 flex flex-col justify-between">
                                <div>
                                    <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center mb-3 shadow-xs">
                                        <Wallet className="w-5 h-5" />
                                    </div>
                                    <h4 className="font-bold text-sm text-gray-900">User Wallet & Payouts</h4>
                                    <p className="text-xs text-gray-500 mt-1">
                                        Inspect current escrow balances, withdrawals, and ledger transactions.
                                    </p>
                                </div>
                                <Link
                                    to={`/wallets/${userId}`}
                                    className="inline-flex items-center justify-center gap-1.5 mt-4 px-3 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-xs"
                                >
                                    <span>Open Wallet Console</span>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                </Link>
                            </div>

                            {/* Verification Dossier Card */}
                            <div className="p-5 bg-gradient-to-br from-emerald-50/60 to-teal-50/40 rounded-2xl border border-emerald-100 flex flex-col justify-between">
                                <div>
                                    <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center mb-3 shadow-xs">
                                        <FileCheck2 className="w-5 h-5" />
                                    </div>
                                    <h4 className="font-bold text-sm text-gray-900">Verification & ID Dossier</h4>
                                    <p className="text-xs text-gray-500 mt-1">
                                        Audit government IDs, passport photos, utility bills, and certificates.
                                    </p>
                                </div>
                                <Link
                                    to={`/verify/${userId}`}
                                    className="inline-flex items-center justify-center gap-1.5 mt-4 px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-all shadow-xs"
                                >
                                    <span>Inspect ID Documents</span>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                </Link>
                            </div>

                            {/* Direct Orders / Services */}
                            <div className="p-5 bg-gradient-to-br from-purple-50/60 to-pink-50/40 rounded-2xl border border-purple-100 flex flex-col justify-between">
                                <div>
                                    <div className="w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center mb-3 shadow-xs">
                                        <Compass className="w-5 h-5" />
                                    </div>
                                    <h4 className="font-bold text-sm text-gray-900">Orders & Platform History</h4>
                                    <p className="text-xs text-gray-500 mt-1">
                                        Review customer bookings, service requests, and transactions history.
                                    </p>
                                </div>
                                <Link
                                    to={`/orders`}
                                    className="inline-flex items-center justify-center gap-1.5 mt-4 px-3 py-2 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-xl transition-all shadow-xs"
                                >
                                    <span>Browse Platform Orders</span>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                </Link>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Safe Delete Confirmation Modal */}
            <DeleteUserModal
                isOpen={showDeleteModal}
                onClose={() => setShowDeleteModal(false)}
                onConfirm={handleConfirmDelete}
                isDeleting={isDeleting}
                user={{ ...data, userId }}
            />
        </div>
    );
};

export default UserDetailsPanel;
