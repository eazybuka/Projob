import React, { useEffect, useState, useMemo } from "react";
import {
    Search,
    RefreshCw,
    Download,
    LayoutGrid,
    Table as TableIcon,
    Users as UsersIcon,
    Filter,
    ShieldCheck,
    CheckCircle2,
    X,
    Sparkles,
    AlertCircle,
} from "lucide-react";
import { useGlobalContext } from "../../context/ContextExport";
import UserMetricsRibbon from "../../components/users/UserMetricsRibbon";
import UsersTable from "../../components/users/UsersTable";
import UsersCardsGrid from "../../components/users/UsersCardsGrid";
import DeleteUserModal from "../../components/users/DeleteUserModal";
import toast from "react-hot-toast";
import { isValid } from "date-fns";

const parseUserDate = (dateVal) => {
    if (!dateVal) return 0;
    if (dateVal?.seconds) {
        return dateVal.seconds * 1000 + (dateVal.nanoseconds || 0) / 1e6;
    }
    if (typeof dateVal === "string") {
        const clean = dateVal.split("at")[0].trim();
        const d = new Date(clean);
        if (isValid(d)) return d.getTime();
    }
    const d = new Date(dateVal);
    return isValid(d) ? d.getTime() : 0;
};

export const Users = () => {
    const { getAlluser, users, isGettingUsers, deleteItem } = useGlobalContext();

    const [searchTerm, setSearchTerm] = useState("");
    const [roleFilter, setRoleFilter] = useState("all"); // 'all' | 'client' | 'provider' | 'expert'
    const [statusFilter, setStatusFilter] = useState("all"); // 'all' | 'certified' | 'uncertified' | 'phone_verified'
    const [sortBy, setSortBy] = useState("newest"); // 'newest' | 'oldest' | 'name'
    const [viewMode, setViewMode] = useState("table"); // 'table' | 'grid'
    const [isRefreshing, setIsRefreshing] = useState(false);

    // Modal state for deletion
    const [targetUserToDelete, setTargetUserToDelete] = useState(null);
    const [isDeletingUser, setIsDeletingUser] = useState(false);

    useEffect(() => {
        getAlluser();
    }, []);

    // Manual refresh
    const handleRefresh = async () => {
        setIsRefreshing(true);
        try {
            await getAlluser();
            toast.success("Users directory refreshed");
        } catch (err) {
            toast.error("Failed to refresh users");
        } finally {
            setTimeout(() => setIsRefreshing(false), 500);
        }
    };

    // Filter and sort users
    const filteredUsers = useMemo(() => {
        if (!users || !Array.isArray(users)) return [];

        return users
            .filter((item) => {
                // Search query matching
                const query = searchTerm.toLowerCase().trim();
                const fullName = (item?.fullName || item?.displayName || "").toLowerCase();
                const email = (item?.email || "").toLowerCase();
                const phone = (item?.phoneNumber || "").toLowerCase();
                const role = (item?.role || "").toLowerCase();
                const userId = (item?.userId || item?.id || "").toLowerCase();

                const matchesSearch =
                    !query ||
                    fullName.includes(query) ||
                    email.includes(query) ||
                    phone.includes(query) ||
                    role.includes(query) ||
                    userId.includes(query);

                if (!matchesSearch) return false;

                // Role / Type filtering
                const userType = (item?.userType || "client").toLowerCase();
                const isItemExpert = userType === "expert" || role.includes("expert");

                if (roleFilter === "client") {
                    if (userType !== "client") return false;
                } else if (roleFilter === "provider") {
                    if (userType !== "provider" && !isItemExpert) return false;
                } else if (roleFilter === "expert") {
                    if (!isItemExpert) return false;
                }

                // Status filtering
                const isCertified = Boolean(item?.isCertified || item?.verified);
                const isPhoneVerified = Boolean(item?.isPhoneVerified);

                if (statusFilter === "certified") {
                    if (!isCertified) return false;
                } else if (statusFilter === "uncertified") {
                    if (isCertified) return false;
                } else if (statusFilter === "phone_verified") {
                    if (!isPhoneVerified) return false;
                }

                return true;
            })
            .sort((a, b) => {
                if (sortBy === "name") {
                    const nameA = (a?.fullName || a?.displayName || "").toLowerCase();
                    const nameB = (b?.fullName || b?.displayName || "").toLowerCase();
                    return nameA.localeCompare(nameB);
                }

                const timeA = parseUserDate(a?.dateCreated);
                const timeB = parseUserDate(b?.dateCreated);

                if (sortBy === "oldest") {
                    return timeA - timeB;
                }
                // default: newest
                return timeB - timeA;
            });
    }, [users, searchTerm, roleFilter, statusFilter, sortBy]);

    // CSV Export functionality
    const handleExportCSV = () => {
        if (!filteredUsers || filteredUsers.length === 0) {
            toast.error("No users to export");
            return;
        }

        const headers = [
            "User ID",
            "Full Name",
            "Email",
            "Phone Number",
            "User Type",
            "Role",
            "Certified",
            "Phone Verified",
            "Onboarding Level",
            "Address",
        ];

        const rows = filteredUsers.map((u) => [
            `"${(u.userId || u.id || "").replace(/"/g, '""')}"`,
            `"${(u.fullName || u.displayName || "").replace(/"/g, '""')}"`,
            `"${(u.email || "").replace(/"/g, '""')}"`,
            `"${(u.phoneNumber || "").replace(/"/g, '""')}"`,
            `"${(u.userType || "client").replace(/"/g, '""')}"`,
            `"${(u.role || "").replace(/"/g, '""')}"`,
            u.isCertified || u.verified ? "Yes" : "No",
            u.isPhoneVerified ? "Yes" : "No",
            `"${(u.onboardingLevel || "").replace(/"/g, '""')}"`,
            `"${(u.currentAddress || "").replace(/"/g, '""')}"`,
        ]);

        const csvContent =
            "data:text/csv;charset=utf-8," +
            [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `easybuka_users_${new Date().toISOString().slice(0, 10)}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast.success("Users exported to CSV");
    };

    // Execute deletion through GlobalContext
    const handleConfirmDelete = (userId) => {
        setIsDeletingUser(true);
        deleteItem(
            "users",
            userId,
            () => {
                toast.success("User deleted successfully");
                setTargetUserToDelete(null);
                setIsDeletingUser(false);
                getAlluser();
            },
            () => {
                setIsDeletingUser(false);
            }
        );
    };

    return (
        <div className="pb-16 space-y-6">
            {/* Top Bar: Executive Greeting & Control Center */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2 mb-1">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-full">
                            <span className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse" />
                            Live Directory Active
                        </span>
                        <span className="text-[10px] text-gray-400 font-medium">
                            Firestore Synced
                        </span>
                    </div>
                    <h1 className="text-2xl font-black text-gray-900 tracking-tight">
                        User Management Directory
                    </h1>
                    <p className="text-xs text-gray-500 mt-1">
                        Browse, search, inspect, and manage clients, service providers, and field experts across the platform.
                    </p>
                </div>

                {/* Toolbar Buttons */}
                <div className="flex items-center gap-2.5 self-start sm:self-auto">
                    {/* Refresh Live Button */}
                    <button
                        onClick={handleRefresh}
                        disabled={isRefreshing || isGettingUsers}
                        title="Refresh live user data"
                        className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 hover:border-gray-300 rounded-xl transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                    >
                        <RefreshCw
                            className={`w-3.5 h-3.5 text-gray-600 ${
                                isRefreshing || isGettingUsers ? "animate-spin" : ""
                            }`}
                        />
                        <span className="hidden sm:inline">
                            {isRefreshing ? "Refreshing..." : "Refresh Live"}
                        </span>
                    </button>

                    {/* Export CSV Button */}
                    <button
                        onClick={handleExportCSV}
                        disabled={filteredUsers.length === 0}
                        title="Export users to CSV spreadsheet"
                        className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-white bg-primary_b hover:bg-primary_b_dark rounded-xl transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export CSV</span>
                    </button>
                </div>
            </div>

            {/* High-Impact Executive KPI Ribbon */}
            <UserMetricsRibbon users={users} loading={isGettingUsers} />

            {/* Filter & Search Toolbar */}
            <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-xs space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    {/* Search Bar */}
                    <div className="relative flex-1 max-w-lg">
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search by name, email, phone, role, or ID..."
                            className="w-full pl-9 pr-8 py-2 text-xs bg-gray-50 hover:bg-gray-50/80 focus:bg-white border border-gray-200 focus:border-primary_b rounded-xl outline-none transition-all placeholder:text-gray-400"
                        />
                        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        {searchTerm && (
                            <button
                                onClick={() => setSearchTerm("")}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 rounded"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    {/* Controls: Status, Sort, and View Mode Switcher */}
                    <div className="flex flex-wrap items-center gap-2.5">
                        {/* Status Filter */}
                        <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1 text-xs">
                            <span className="text-[11px] text-gray-400 font-medium">Status:</span>
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="bg-transparent font-semibold text-gray-700 outline-none cursor-pointer"
                            >
                                <option value="all">All Users</option>
                                <option value="certified">Certified Only</option>
                                <option value="uncertified">Standard Only</option>
                                <option value="phone_verified">Phone Verified</option>
                            </select>
                        </div>

                        {/* Sort Dropdown */}
                        <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1 text-xs">
                            <span className="text-[11px] text-gray-400 font-medium">Sort:</span>
                            <select
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value)}
                                className="bg-transparent font-semibold text-gray-700 outline-none cursor-pointer"
                            >
                                <option value="newest">Newest First</option>
                                <option value="oldest">Oldest First</option>
                                <option value="name">Name (A-Z)</option>
                            </select>
                        </div>

                        {/* View Mode Toggle */}
                        <div className="flex items-center bg-gray-100 p-0.5 rounded-xl border border-gray-200">
                            <button
                                onClick={() => setViewMode("table")}
                                className={`p-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                                    viewMode === "table"
                                        ? "bg-white text-gray-900 shadow-xs"
                                        : "text-gray-500 hover:text-gray-900"
                                }`}
                                title="Table View"
                            >
                                <TableIcon className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Table</span>
                            </button>
                            <button
                                onClick={() => setViewMode("grid")}
                                className={`p-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                                    viewMode === "grid"
                                        ? "bg-white text-gray-900 shadow-xs"
                                        : "text-gray-500 hover:text-gray-900"
                                }`}
                                title="Grid View"
                            >
                                <LayoutGrid className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Cards</span>
                            </button>
                        </div>
                    </div>
                </div>

                {/* Role / Account Type Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-gray-100">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mr-1">
                        Filter Type:
                    </span>
                    {[
                        { id: "all", label: "All Accounts" },
                        { id: "client", label: "Clients" },
                        { id: "provider", label: "Service Providers" },
                        { id: "expert", label: "Field Experts" },
                    ].map((pill) => {
                        const active = roleFilter === pill.id;
                        return (
                            <button
                                key={pill.id}
                                onClick={() => setRoleFilter(pill.id)}
                                className={`px-3 py-1 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                                    active
                                        ? "bg-primary_b text-white shadow-xs"
                                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                                }`}
                            >
                                {pill.label}
                            </button>
                        );
                    })}

                    {/* Active Filters Clear Button */}
                    {(searchTerm || roleFilter !== "all" || statusFilter !== "all") && (
                        <button
                            onClick={() => {
                                setSearchTerm("");
                                setRoleFilter("all");
                                setStatusFilter("all");
                            }}
                            className="ml-auto text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors cursor-pointer"
                        >
                            Reset Filters
                        </button>
                    )}
                </div>
            </div>

            {/* Main Content Area */}
            {isGettingUsers ? (
                <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center shadow-xs">
                    <div className="w-10 h-10 border-3 border-primary_b border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                    <p className="text-sm font-semibold text-gray-700">Loading user registry...</p>
                    <p className="text-xs text-gray-400 mt-1">Fetching live customer and provider profiles</p>
                </div>
            ) : filteredUsers.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center shadow-xs">
                    <div className="w-14 h-14 rounded-2xl bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-3">
                        <UsersIcon className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-bold text-gray-900">No users match your criteria</h3>
                    <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                        {searchTerm || roleFilter !== "all" || statusFilter !== "all"
                            ? "Try adjusting your search terms or resetting the filters to view all user accounts."
                            : "There are currently no registered users in the database."}
                    </p>
                    {(searchTerm || roleFilter !== "all" || statusFilter !== "all") && (
                        <button
                            onClick={() => {
                                setSearchTerm("");
                                setRoleFilter("all");
                                setStatusFilter("all");
                            }}
                            className="mt-4 px-4 py-2 text-xs font-bold text-primary_b bg-light_b hover:bg-light_b/80 rounded-xl transition-all cursor-pointer"
                        >
                            Clear All Filters
                        </button>
                    )}
                </div>
            ) : viewMode === "table" ? (
                <UsersTable
                    users={filteredUsers}
                    onDeleteRequest={(u) => setTargetUserToDelete(u)}
                />
            ) : (
                <UsersCardsGrid
                    users={filteredUsers}
                    onDeleteRequest={(u) => setTargetUserToDelete(u)}
                />
            )}

            {/* Safe Delete Confirmation Modal */}
            <DeleteUserModal
                isOpen={Boolean(targetUserToDelete)}
                onClose={() => setTargetUserToDelete(null)}
                onConfirm={handleConfirmDelete}
                isDeleting={isDeletingUser}
                user={targetUserToDelete}
            />
        </div>
    );
};

export default Users;
