import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { formatNaira } from "./useDashboardData";
import { 
    ShoppingBag, 
    Users, 
    ArrowUpRight, 
    Search, 
    ShieldCheck, 
    Clock, 
    AlertCircle,
    CheckCircle2
} from "lucide-react";

export default function DashboardActivityFeed({
    recentOrders = [],
    recentUsers = [],
    loading = false,
}) {
    const [activeTab, setActiveTab] = useState("orders"); // "orders" | "users"
    const [searchTerm, setSearchTerm] = useState("");

    // Filtered orders
    const filteredOrders = useMemo(() => {
        if (!searchTerm.trim()) return recentOrders;
        const term = searchTerm.toLowerCase();
        return recentOrders.filter((o) =>
            o.serviceName?.toLowerCase().includes(term) ||
            o.customerName?.toLowerCase().includes(term) ||
            o.providerName?.toLowerCase().includes(term) ||
            o.trackOrderId?.toLowerCase().includes(term)
        );
    }, [recentOrders, searchTerm]);

    // Filtered users
    const filteredUsers = useMemo(() => {
        if (!searchTerm.trim()) return recentUsers;
        const term = searchTerm.toLowerCase();
        return recentUsers.filter((u) =>
            u.fullName?.toLowerCase().includes(term) ||
            u.email?.toLowerCase().includes(term) ||
            u.role?.toLowerCase().includes(term)
        );
    }, [recentUsers, searchTerm]);

    // Order status styling badge
    const getStatusBadge = (status = "") => {
        const s = status.toLowerCase();
        if (["completed", "delivered", "fulfilled", "approved"].includes(s)) {
            return (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    Completed
                </span>
            );
        }
        if (["in_progress", "in-progress", "confirmed", "provider_en_route", "service_started", "ongoing"].includes(s)) {
            return (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                    <Clock className="w-3 h-3 text-blue-500" />
                    In Progress
                </span>
            );
        }
        if (["disputed", "in_dispute"].includes(s)) {
            return (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                    <AlertCircle className="w-3 h-3 text-rose-500" />
                    Disputed
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                <Clock className="w-3 h-3 text-amber-500" />
                Pending
            </span>
        );
    };

    return (
        <div className="bg-white rounded-2xl border border-gray-200/90 shadow-sm overflow-hidden">
            {/* Table Header with Tabs, Search, and View All link */}
            <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div className="flex items-center gap-2">
                    <div className="flex bg-gray-100 p-1 rounded-xl">
                        <button
                            onClick={() => { setActiveTab("orders"); setSearchTerm(""); }}
                            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                activeTab === "orders"
                                    ? "bg-white text-gray-900 shadow-xs"
                                    : "text-gray-500 hover:text-gray-900"
                            }`}
                        >
                            <ShoppingBag className="w-3.5 h-3.5 text-primary_b" />
                            <span>Recent Orders ({recentOrders.length})</span>
                        </button>
                        <button
                            onClick={() => { setActiveTab("users"); setSearchTerm(""); }}
                            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                activeTab === "users"
                                    ? "bg-white text-gray-900 shadow-xs"
                                    : "text-gray-500 hover:text-gray-900"
                            }`}
                        >
                            <Users className="w-3.5 h-3.5 text-blue-600" />
                            <span>New Registrations ({recentUsers.length})</span>
                        </button>
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    {/* Live Filter Search */}
                    <div className="relative flex-1 sm:w-64">
                        <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            placeholder={activeTab === "orders" ? "Search orders or customer..." : "Search users by name/email..."}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-50 hover:bg-gray-100/80 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary_b/20 transition-all"
                        />
                    </div>

                    <Link
                        to={activeTab === "orders" ? "/orders" : "/users"}
                        className="inline-flex items-center gap-1 text-xs font-bold text-primary_b hover:text-primary_b_dark shrink-0 px-2 py-1"
                    >
                        <span>View All</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                </div>
            </div>

            {/* Table Content */}
            <div className="overflow-x-auto">
                {activeTab === "orders" ? (
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="border-b border-gray-100 bg-gray-50/60 text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                                <th className="py-3 px-5">Order ID</th>
                                <th className="py-3 px-5">Service</th>
                                <th className="py-3 px-5">Customer</th>
                                <th className="py-3 px-5">Provider</th>
                                <th className="py-3 px-5">Amount</th>
                                <th className="py-3 px-5">Status</th>
                                <th className="py-3 px-5">Date</th>
                                <th className="py-3 px-5 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-xs">
                            {filteredOrders.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="py-12 text-center text-gray-400 font-medium">
                                        No matching orders found.
                                    </td>
                                </tr>
                            ) : (
                                filteredOrders.map((order) => (
                                    <tr key={order.id} className="hover:bg-gray-50/60 transition-colors">
                                        <td className="py-3.5 px-5 font-mono font-bold text-gray-800">
                                            #{order.trackOrderId}
                                        </td>
                                        <td className="py-3.5 px-5 font-semibold text-gray-900 max-w-[180px] truncate">
                                            {order.serviceName}
                                        </td>
                                        <td className="py-3.5 px-5 text-gray-700 font-medium max-w-[140px] truncate">
                                            {order.customerName}
                                        </td>
                                        <td className="py-3.5 px-5 text-gray-500 font-medium max-w-[140px] truncate">
                                            {order.providerName}
                                        </td>
                                        <td className="py-3.5 px-5 font-bold text-gray-900">
                                            {formatNaira(order.amount)}
                                        </td>
                                        <td className="py-3.5 px-5">
                                            {getStatusBadge(order.status)}
                                        </td>
                                        <td className="py-3.5 px-5 text-gray-400 font-medium whitespace-nowrap">
                                            {order.formattedDate}
                                        </td>
                                        <td className="py-3.5 px-5 text-right">
                                            <Link
                                                to={`/orders/${order.id}`}
                                                className="text-xs font-bold text-primary_b hover:underline inline-flex items-center gap-1"
                                            >
                                                Details
                                            </Link>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                ) : (
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="border-b border-gray-100 bg-gray-50/60 text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                                <th className="py-3 px-5">User</th>
                                <th className="py-3 px-5">Email</th>
                                <th className="py-3 px-5">Role</th>
                                <th className="py-3 px-5">Verification</th>
                                <th className="py-3 px-5">Registered</th>
                                <th className="py-3 px-5 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-xs">
                            {filteredUsers.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="py-12 text-center text-gray-400 font-medium">
                                        No matching users found.
                                    </td>
                                </tr>
                            ) : (
                                filteredUsers.map((user) => (
                                    <tr key={user.id} className="hover:bg-gray-50/60 transition-colors">
                                        <td className="py-3.5 px-5">
                                            <div className="flex items-center gap-2.5">
                                                <div className="w-7 h-7 rounded-full bg-light_b text-primary_b font-bold flex items-center justify-center text-xs shrink-0">
                                                    {(user.fullName || "U").charAt(0).toUpperCase()}
                                                </div>
                                                <span className="font-semibold text-gray-900">
                                                    {user.fullName}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="py-3.5 px-5 text-gray-500 font-medium">
                                            {user.email}
                                        </td>
                                        <td className="py-3.5 px-5">
                                            <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                                                user.role === "provider"
                                                    ? "bg-purple-50 text-purple-700 border border-purple-200"
                                                    : "bg-gray-100 text-gray-700"
                                            }`}>
                                                {user.role}
                                            </span>
                                        </td>
                                        <td className="py-3.5 px-5">
                                            {user.verified ? (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                                                    <ShieldCheck className="w-3 h-3 text-emerald-500" />
                                                    Verified
                                                </span>
                                            ) : (
                                                <span className="text-[11px] font-medium text-gray-400">
                                                    Unverified
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3.5 px-5 text-gray-400 font-medium whitespace-nowrap">
                                            {user.formattedDate}
                                        </td>
                                        <td className="py-3.5 px-5 text-right">
                                            <Link
                                                to={`/users/${user.id}`}
                                                className="text-xs font-bold text-primary_b hover:underline inline-flex items-center gap-1"
                                            >
                                                Manage
                                            </Link>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}
