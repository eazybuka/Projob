import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
    ShieldCheck,
    Search,
    Filter,
    Clock,
    CheckCircle2,
    XCircle,
    AlertTriangle,
    FileCheck2,
    RefreshCw,
    ChevronRight,
    Video,
    Award,
    FileText,
    Sparkles,
    User,
    ArrowUpDown,
    ExternalLink,
} from "lucide-react";
import { format, isValid } from "date-fns";
import { useGlobalContext } from "../../context/ContextExport";

export const VerificationPanel = () => {
    const {
        providers,
        getAllProviders,
        isGettingProviders,
        allVerifications,
        isGettingAllVerifications,
        subscribeToAllVerificationsListener,
    } = useGlobalContext();

    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState("all"); // 'all' | 'pending' | 'approved' | 'rejected'
    const [roleFilter, setRoleFilter] = useState("all"); // 'all' | 'expert' | 'service'
    const [sortBy, setSortBy] = useState("newest"); // 'newest' | 'oldest' | 'name'
    const [isRefreshing, setIsRefreshing] = useState(false);

    // Initial load & real-time subscriptions
    useEffect(() => {
        getAllProviders();
        if (subscribeToAllVerificationsListener) {
            subscribeToAllVerificationsListener();
        }
    }, []);

    // Manual refresh
    const handleRefresh = async () => {
        setIsRefreshing(true);
        try {
            await getAllProviders();
            if (subscribeToAllVerificationsListener) {
                subscribeToAllVerificationsListener();
            }
        } finally {
            setTimeout(() => setIsRefreshing(false), 500);
        }
    };

    // Combine providers and verification applications seamlessly
    const combinedApplications = useMemo(() => {
        const verificationsMap = new Map();
        (allVerifications || []).forEach((v) => {
            if (v?.userId) {
                verificationsMap.set(v.userId, v);
            }
        });

        const list = [];
        const seenUserIds = new Set();

        // Map providers with their verification records
        (providers || []).forEach((p) => {
            const uid = p.userId || p.id;
            seenUserIds.add(uid);
            const vDoc = verificationsMap.get(uid);

            let status = "pending";
            if (vDoc?.status) {
                status = vDoc.status.toLowerCase();
            } else if (p.verified || p.isCertified) {
                status = "approved";
            }

            list.push({
                id: vDoc?.id || uid,
                userId: uid,
                fullName: p.fullName || p.displayName || vDoc?.userName || "Unnamed Provider",
                email: p.email || vDoc?.email || "No email",
                phoneNumber: p.phoneNumber || vDoc?.phoneNumber || "No phone",
                profilePhoto: p.profilePhoto || vDoc?.profilePhoto || null,
                userType: vDoc?.type || p.userType || p.role || "service",
                status: status,
                verified: p.verified || vDoc?.verified || status === "approved",
                documents: vDoc?.documents || null,
                videoUrl: vDoc?.videoUrl || null,
                videoStatus: vDoc?.videoStatus || "missing",
                certifications: vDoc?.certifications || [],
                submittedAt: vDoc?.submittedAt || p.dateCreated || null,
                serviceName: vDoc?.service?.name || vDoc?.expertise?.name || p.service || null,
                rawDoc: vDoc,
                rawUser: p,
            });
        });

        // Add any verification application whose user isn't in providers list yet
        (allVerifications || []).forEach((v) => {
            if (v?.userId && !seenUserIds.has(v.userId)) {
                seenUserIds.add(v.userId);
                const status = (v.status || (v.verified ? "approved" : "pending")).toLowerCase();
                list.push({
                    id: v.id,
                    userId: v.userId,
                    fullName: v.userName || v.fullName || "Applicant " + v.userId.slice(0, 6),
                    email: v.email || "No email provided",
                    phoneNumber: v.phoneNumber || "No phone provided",
                    profilePhoto: v.profilePhoto || null,
                    userType: v.type || "service",
                    status: status,
                    verified: Boolean(v.verified),
                    documents: v.documents || null,
                    videoUrl: v.videoUrl || null,
                    videoStatus: v.videoStatus || "missing",
                    certifications: v.certifications || [],
                    submittedAt: v.submittedAt || null,
                    serviceName: v.service?.name || v.expertise?.name || null,
                    rawDoc: v,
                    rawUser: null,
                });
            }
        });

        return list;
    }, [providers, allVerifications]);

    // Live Metrics Calculation
    const metrics = useMemo(() => {
        const total = combinedApplications.length;
        const pending = combinedApplications.filter((item) => item.status === "pending").length;
        const approved = combinedApplications.filter((item) => item.status === "approved").length;
        const rejected = combinedApplications.filter(
            (item) => item.status === "rejected" || item.status === "declined"
        ).length;
        const experts = combinedApplications.filter((item) => item.userType === "expert").length;
        const services = total - experts;

        return { total, pending, approved, rejected, experts, services };
    }, [combinedApplications]);

    // Filter and Sort Data
    const filteredApplications = useMemo(() => {
        return combinedApplications
            .filter((item) => {
                // Search filter
                const term = searchTerm.toLowerCase().trim();
                const matchesSearch =
                    !term ||
                    item.fullName?.toLowerCase().includes(term) ||
                    item.email?.toLowerCase().includes(term) ||
                    item.phoneNumber?.toLowerCase().includes(term) ||
                    item.serviceName?.toLowerCase().includes(term) ||
                    item.userId?.toLowerCase().includes(term);

                // Status filter
                const matchesStatus =
                    statusFilter === "all"
                        ? true
                        : statusFilter === "rejected"
                        ? item.status === "rejected" || item.status === "declined"
                        : item.status === statusFilter;

                // Role filter
                const matchesRole =
                    roleFilter === "all"
                        ? true
                        : roleFilter === "expert"
                        ? item.userType === "expert"
                        : item.userType !== "expert";

                return matchesSearch && matchesStatus && matchesRole;
            })
            .sort((a, b) => {
                if (sortBy === "name") {
                    return a.fullName.localeCompare(b.fullName);
                }
                const dateA = a.submittedAt?.seconds
                    ? a.submittedAt.seconds * 1000
                    : new Date(a.submittedAt || 0).getTime();
                const dateB = b.submittedAt?.seconds
                    ? b.submittedAt.seconds * 1000
                    : new Date(b.submittedAt || 0).getTime();

                if (sortBy === "oldest") {
                    return dateA - dateB;
                }
                return dateB - dateA;
            });
    }, [combinedApplications, searchTerm, statusFilter, roleFilter, sortBy]);

    // Helper to format timestamps safely
    const formatSubmissionDate = (timestamp) => {
        if (!timestamp) return "Recent";
        try {
            const date = timestamp.seconds
                ? new Date(timestamp.seconds * 1000)
                : new Date(timestamp);
            if (isValid(date)) {
                return format(date, "MMM d, yyyy");
            }
        } catch {
            return "Recent";
        }
        return "Recent";
    };

    // Helper to calculate document readiness count
    const getDocReadiness = (item) => {
        const docs = item.documents || {};
        let total = 0;
        let approved = 0;
        let pending = 0;

        if (docs.governmentId) {
            total++;
            if (docs.governmentId.status === "approved") approved++;
            else pending++;
        }
        if (docs.passport) {
            total++;
            if (docs.passport.status === "approved") approved++;
            else pending++;
        }
        if (docs.utilityBill) {
            total++;
            if (docs.utilityBill.status === "approved") approved++;
            else pending++;
        }
        if (item.videoUrl) {
            total++;
            if (item.videoStatus === "approved") approved++;
            else pending++;
        }
        if (item.certifications && item.certifications.length > 0) {
            total += item.certifications.length;
            item.certifications.forEach((c) => {
                if (c.status === "approved") approved++;
                else pending++;
            });
        }

        return { total, approved, pending };
    };

    const isLoading = isGettingProviders && combinedApplications.length === 0;

    return (
        <div className="space-y-6 pb-20">
            {/* Header Section */}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2 mb-1.5">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                            Live Verification Queue
                        </span>
                        <span className="text-xs text-gray-400">
                            • {combinedApplications.length} total applicant records
                        </span>
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight">
                        Provider Verifications
                    </h1>
                    <p className="text-sm text-gray-500 max-w-2xl mt-0.5">
                        Audit official identities, business work proofs, and professional certifications to onboard verified providers to the platform.
                    </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                    <button
                        onClick={handleRefresh}
                        disabled={isRefreshing}
                        className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 hover:border-gray-300 shadow-xs transition-all active:scale-95"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-primary_b" : ""}`} />
                        <span>Refresh Queue</span>
                    </button>
                </div>
            </div>

            {/* KPI Metrics Ribbon */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
                {/* Metric 1: Total Applicants */}
                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-200/80 shadow-xs relative overflow-hidden group hover:border-primary_b/30 transition-all">
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                            Total Applicants
                        </span>
                        <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                            <FileCheck2 className="w-5 h-5" />
                        </div>
                    </div>
                    <div className="flex items-baseline gap-2">
                        <span className="text-2xl sm:text-3xl font-black text-gray-900">
                            {metrics.total}
                        </span>
                        <span className="text-[11px] font-medium text-gray-500">
                            ({metrics.experts} Experts • {metrics.services} Services)
                        </span>
                    </div>
                    <div className="mt-2 text-xs text-gray-400 font-medium">
                        Platform-wide submissions
                    </div>
                </div>

                {/* Metric 2: Pending Audit */}
                <div
                    onClick={() => setStatusFilter("pending")}
                    className={`bg-white p-4 sm:p-5 rounded-2xl border shadow-xs relative overflow-hidden cursor-pointer transition-all ${
                        statusFilter === "pending"
                            ? "border-amber-400 ring-2 ring-amber-400/20 bg-amber-50/20"
                            : "border-gray-200/80 hover:border-amber-300"
                    }`}
                >
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">
                            Pending Review
                        </span>
                        <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center relative">
                            <Clock className="w-5 h-5" />
                            {metrics.pending > 0 && (
                                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-amber-500 rounded-full animate-ping" />
                            )}
                        </div>
                    </div>
                    <div className="flex items-baseline gap-2">
                        <span className="text-2xl sm:text-3xl font-black text-amber-600">
                            {metrics.pending}
                        </span>
                        <span className="text-[11px] font-semibold text-amber-700 bg-amber-100/60 px-2 py-0.5 rounded-full">
                            Requires Action
                        </span>
                    </div>
                    <div className="mt-2 text-xs text-gray-400 font-medium">
                        Awaiting compliance audit
                    </div>
                </div>

                {/* Metric 3: Approved */}
                <div
                    onClick={() => setStatusFilter("approved")}
                    className={`bg-white p-4 sm:p-5 rounded-2xl border shadow-xs relative overflow-hidden cursor-pointer transition-all ${
                        statusFilter === "approved"
                            ? "border-emerald-400 ring-2 ring-emerald-400/20 bg-emerald-50/20"
                            : "border-gray-200/80 hover:border-emerald-300"
                    }`}
                >
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
                            Verified & Active
                        </span>
                        <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                            <CheckCircle2 className="w-5 h-5" />
                        </div>
                    </div>
                    <div className="flex items-baseline gap-2">
                        <span className="text-2xl sm:text-3xl font-black text-emerald-600">
                            {metrics.approved}
                        </span>
                        <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-100/60 px-2 py-0.5 rounded-full">
                            Certified
                        </span>
                    </div>
                    <div className="mt-2 text-xs text-gray-400 font-medium">
                        Live service authority
                    </div>
                </div>

                {/* Metric 4: Rejected / Action Needed */}
                <div
                    onClick={() => setStatusFilter("rejected")}
                    className={`bg-white p-4 sm:p-5 rounded-2xl border shadow-xs relative overflow-hidden cursor-pointer transition-all ${
                        statusFilter === "rejected"
                            ? "border-rose-400 ring-2 ring-rose-400/20 bg-rose-50/20"
                            : "border-gray-200/80 hover:border-rose-300"
                    }`}
                >
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-bold text-rose-700 uppercase tracking-wider">
                            Declined / Rejected
                        </span>
                        <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                            <XCircle className="w-5 h-5" />
                        </div>
                    </div>
                    <div className="flex items-baseline gap-2">
                        <span className="text-2xl sm:text-3xl font-black text-rose-600">
                            {metrics.rejected}
                        </span>
                        <span className="text-[11px] font-semibold text-rose-700 bg-rose-100/60 px-2 py-0.5 rounded-full">
                            Issues Found
                        </span>
                    </div>
                    <div className="mt-2 text-xs text-gray-400 font-medium">
                        Re-submission requested
                    </div>
                </div>
            </div>

            {/* Filter, Search & Tabs Bar */}
            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-200/80 shadow-xs space-y-3.5">
                {/* Search & Selectors Row */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                    {/* Search Field */}
                    <div className="relative flex-1 max-w-md">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search by provider name, email, phone, service..."
                            className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary_b/20 focus:border-primary_b transition-all placeholder:text-gray-400"
                        />
                        {searchTerm && (
                            <button
                                onClick={() => setSearchTerm("")}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600"
                            >
                                Clear
                            </button>
                        )}
                    </div>

                    {/* Filter controls */}
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
                        {/* Role filter */}
                        <div className="flex items-center gap-1.5 shrink-0">
                            <Filter className="w-3.5 h-3.5 text-gray-400" />
                            <select
                                value={roleFilter}
                                onChange={(e) => setRoleFilter(e.target.value)}
                                className="text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary_b/20"
                            >
                                <option value="all">All Provider Roles</option>
                                <option value="expert">Field Experts</option>
                                <option value="service">Service Providers</option>
                            </select>
                        </div>

                        {/* Sort selector */}
                        <div className="flex items-center gap-1.5 shrink-0">
                            <ArrowUpDown className="w-3.5 h-3.5 text-gray-400" />
                            <select
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value)}
                                className="text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary_b/20"
                            >
                                <option value="newest">Newest Submissions</option>
                                <option value="oldest">Oldest First</option>
                                <option value="name">Name (A-Z)</option>
                            </select>
                        </div>
                    </div>
                </div>

                {/* Status Segmented Tabs */}
                <div className="flex items-center gap-1.5 border-t border-gray-100 pt-3 overflow-x-auto scrollbar-none">
                    {[
                        { id: "all", label: "All Applicants", count: metrics.total },
                        { id: "pending", label: "Pending Audit", count: metrics.pending, alert: metrics.pending > 0 },
                        { id: "approved", label: "Approved & Live", count: metrics.approved },
                        { id: "rejected", label: "Declined / Issues", count: metrics.rejected },
                    ].map((tab) => {
                        const active = statusFilter === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setStatusFilter(tab.id)}
                                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-all ${
                                    active
                                        ? "bg-primary_b text-white shadow-xs"
                                        : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                                }`}
                            >
                                <span>{tab.label}</span>
                                <span
                                    className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                                        active
                                            ? "bg-white/20 text-white"
                                            : tab.alert
                                            ? "bg-amber-100 text-amber-800"
                                            : "bg-gray-200/70 text-gray-700"
                                    }`}
                                >
                                    {tab.count}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Main Application Table / Card Deck */}
            {isLoading ? (
                <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center shadow-xs">
                    <div className="w-10 h-10 border-3 border-primary_b border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                    <p className="text-sm font-semibold text-gray-700">Loading verification records...</p>
                    <p className="text-xs text-gray-400 mt-1">Connecting to live compliance registry</p>
                </div>
            ) : filteredApplications.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center shadow-xs">
                    <div className="w-14 h-14 rounded-2xl bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-3">
                        <ShieldCheck className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-bold text-gray-900">No verification applications found</h3>
                    <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                        {searchTerm || statusFilter !== "all" || roleFilter !== "all"
                            ? "No applications matched your current filters. Try resetting search or filter criteria."
                            : "There are currently no provider applications submitted in the platform."}
                    </p>
                    {(searchTerm || statusFilter !== "all" || roleFilter !== "all") && (
                        <button
                            onClick={() => {
                                setSearchTerm("");
                                setStatusFilter("all");
                                setRoleFilter("all");
                            }}
                            className="mt-4 px-4 py-2 text-xs font-bold text-primary_b bg-light_b hover:bg-light_b/80 rounded-xl transition-all"
                        >
                            Reset All Filters
                        </button>
                    )}
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xs overflow-hidden">
                    {/* Desktop View Table */}
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-gray-200/70 bg-gray-50/70 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                                    <th className="py-3.5 px-4 sm:px-6">Provider Applicant</th>
                                    <th className="py-3.5 px-4">Role & Expertise</th>
                                    <th className="py-3.5 px-4">Dossier Checklist</th>
                                    <th className="py-3.5 px-4">Submitted Date</th>
                                    <th className="py-3.5 px-4">Status</th>
                                    <th className="py-3.5 px-4 sm:px-6 text-right">Audit Dossier</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 text-xs">
                                {filteredApplications.map((app) => {
                                    const readiness = getDocReadiness(app);
                                    const isExpert = app.userType === "expert";
                                    const isApproved = app.status === "approved";
                                    const isRejected = app.status === "rejected" || app.status === "declined";
                                    const isPending = !isApproved && !isRejected;

                                    return (
                                        <tr
                                            key={app.id || app.userId}
                                            className="hover:bg-blue-50/30 transition-colors group"
                                        >
                                            {/* Provider Applicant */}
                                            <td className="py-4 px-4 sm:px-6">
                                                <div className="flex items-center gap-3">
                                                    {app.profilePhoto ? (
                                                        <img
                                                            src={app.profilePhoto}
                                                            alt={app.fullName}
                                                            className="w-10 h-10 rounded-full object-cover border border-gray-200 shadow-xs shrink-0"
                                                        />
                                                    ) : (
                                                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary_b to-blue-700 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs">
                                                            {app.fullName.charAt(0).toUpperCase()}
                                                        </div>
                                                    )}
                                                    <div className="min-w-0">
                                                        <div className="font-bold text-gray-900 group-hover:text-primary_b transition-colors truncate">
                                                            {app.fullName}
                                                        </div>
                                                        <div className="text-[11px] text-gray-400 truncate max-w-[180px]">
                                                            {app.email}
                                                        </div>
                                                        {app.phoneNumber && (
                                                            <div className="text-[10px] text-gray-400">
                                                                {app.phoneNumber}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </td>

                                            {/* Role & Expertise */}
                                            <td className="py-4 px-4">
                                                <div className="space-y-1">
                                                    <span
                                                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                                            isExpert
                                                                ? "bg-purple-50 text-purple-700 border border-purple-200"
                                                                : "bg-blue-50 text-blue-700 border border-blue-200"
                                                        }`}
                                                    >
                                                        {isExpert ? "Field Expert" : "Service Provider"}
                                                    </span>
                                                    {app.serviceName && (
                                                        <p className="text-[11px] font-medium text-gray-600 truncate max-w-[160px]">
                                                            {app.serviceName}
                                                        </p>
                                                    )}
                                                </div>
                                            </td>

                                            {/* Dossier Checklist */}
                                            <td className="py-4 px-4">
                                                <div className="flex items-center gap-1.5 flex-wrap max-w-[200px]">
                                                    {/* Gov ID */}
                                                    <span
                                                        title={`Government ID: ${app.documents?.governmentId?.status || "Not uploaded"}`}
                                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                                                            app.documents?.governmentId?.status === "approved"
                                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                : app.documents?.governmentId
                                                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                                                : "bg-gray-100 text-gray-400 border-gray-200"
                                                        }`}
                                                    >
                                                        <FileText className="w-2.5 h-2.5" /> ID
                                                    </span>

                                                    {/* Passport */}
                                                    <span
                                                        title={`Passport Photo: ${app.documents?.passport?.status || "Not uploaded"}`}
                                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                                                            app.documents?.passport?.status === "approved"
                                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                : app.documents?.passport
                                                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                                                : "bg-gray-100 text-gray-400 border-gray-200"
                                                        }`}
                                                    >
                                                        <User className="w-2.5 h-2.5" /> Photo
                                                    </span>

                                                    {/* Video */}
                                                    <span
                                                        title={`Work Proof Video: ${app.videoStatus || "Not uploaded"}`}
                                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                                                            app.videoStatus === "approved"
                                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                : app.videoUrl
                                                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                                                : "bg-gray-100 text-gray-400 border-gray-200"
                                                        }`}
                                                    >
                                                        <Video className="w-2.5 h-2.5" /> Video
                                                    </span>

                                                    {/* Certs if expert */}
                                                    {isExpert && (
                                                        <span
                                                            title={`${app.certifications.length} Certificates uploaded`}
                                                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                                                                app.certifications.length > 0
                                                                    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                                    : "bg-gray-100 text-gray-400 border-gray-200"
                                                            }`}
                                                        >
                                                            <Award className="w-2.5 h-2.5" /> {app.certifications.length} Certs
                                                        </span>
                                                    )}
                                                </div>
                                            </td>

                                            {/* Submitted Date */}
                                            <td className="py-4 px-4 text-gray-500 font-medium">
                                                {formatSubmissionDate(app.submittedAt)}
                                            </td>

                                            {/* Status Badge */}
                                            <td className="py-4 px-4">
                                                {isApproved ? (
                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                                        Approved
                                                    </span>
                                                ) : isRejected ? (
                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                                        <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                                        Declined
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                                                        Pending Review
                                                    </span>
                                                )}
                                            </td>

                                            {/* Action Button */}
                                            <td className="py-4 px-4 sm:px-6 text-right">
                                                <Link
                                                    to={`/verify/${app.userId}`}
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-primary_b bg-light_b/70 hover:bg-primary_b hover:text-white rounded-xl transition-all shadow-xs group-hover:scale-102"
                                                >
                                                    <span>Review Dossier</span>
                                                    <ChevronRight className="w-3.5 h-3.5" />
                                                </Link>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile View Card Deck (< 768px) */}
                    <div className="md:hidden divide-y divide-gray-100">
                        {filteredApplications.map((app) => {
                            const isExpert = app.userType === "expert";
                            const isApproved = app.status === "approved";
                            const isRejected = app.status === "rejected" || app.status === "declined";

                            return (
                                <div key={app.id || app.userId} className="p-4 space-y-3">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-3">
                                            {app.profilePhoto ? (
                                                <img
                                                    src={app.profilePhoto}
                                                    alt={app.fullName}
                                                    className="w-11 h-11 rounded-full object-cover border border-gray-200 shadow-xs shrink-0"
                                                />
                                            ) : (
                                                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-primary_b to-blue-700 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs">
                                                    {app.fullName.charAt(0).toUpperCase()}
                                                </div>
                                            )}
                                            <div>
                                                <h4 className="font-bold text-sm text-gray-900 leading-tight">
                                                    {app.fullName}
                                                </h4>
                                                <p className="text-xs text-gray-500 mt-0.5">{app.email}</p>
                                                <span
                                                    className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                                                        isExpert
                                                            ? "bg-purple-50 text-purple-700 border border-purple-200"
                                                            : "bg-blue-50 text-blue-700 border border-blue-200"
                                                    }`}
                                                >
                                                    {isExpert ? "Field Expert" : "Service Provider"}
                                                </span>
                                            </div>
                                        </div>

                                        <div>
                                            {isApproved ? (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                                    Approved
                                                </span>
                                            ) : isRejected ? (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                                    <XCircle className="w-3 h-3 text-rose-600" />
                                                    Declined
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                                    Pending
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Checklist summary */}
                                    <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                        <span className="text-[10px] text-gray-400 font-semibold mr-1">Docs:</span>
                                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-gray-50 border border-gray-200 text-gray-600">
                                            ID: {app.documents?.governmentId?.status || "None"}
                                        </span>
                                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-gray-50 border border-gray-200 text-gray-600">
                                            Video: {app.videoStatus || "None"}
                                        </span>
                                        {isExpert && (
                                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700">
                                                {app.certifications.length} Certs
                                            </span>
                                        )}
                                    </div>

                                    <div className="pt-2 flex items-center justify-between border-t border-gray-100">
                                        <span className="text-[11px] text-gray-400 font-medium">
                                            Submitted {formatSubmissionDate(app.submittedAt)}
                                        </span>
                                        <Link
                                            to={`/verify/${app.userId}`}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-primary_b rounded-xl shadow-xs"
                                        >
                                            <span>Review Dossier</span>
                                            <ChevronRight className="w-3.5 h-3.5" />
                                        </Link>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};
