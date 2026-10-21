import React, { useMemo } from "react";
import { useDashboardData } from "../../components/dashboard/useDashboardData";
import AdminMetricsRibbon from "../../components/dashboard/AdminMetricsRibbon";
import AdminAreaChart from "../../components/dashboard/AdminAreaChart";
import AdminDonutChart from "../../components/dashboard/AdminDonutChart";
import OperationsAttentionTray from "../../components/dashboard/OperationsAttentionTray";
import DashboardActivityFeed from "../../components/dashboard/DashboardActivityFeed";
import QuickActionsBar from "../../components/dashboard/QuickActionsBar";
import { RefreshCw, Sparkles, Shield, Landmark } from "lucide-react";
import { Link } from "react-router-dom";

const HomePage = () => {
    const {
        loading,
        refreshing,
        refresh,
        metrics,
        timeSeriesData,
        statusDistribution,
        recentOrders,
        recentUsers,
        pendingVerificationsCount,
        openDisputesCount,
        pendingCoursesCount,
        pendingWithdrawalsCount,
    } = useDashboardData();

    // Time-based dynamic greeting
    const greeting = useMemo(() => {
        const hour = new Date().getHours();
        if (hour < 12) return "Good morning";
        if (hour < 18) return "Good afternoon";
        return "Good evening";
    }, []);

    return (
        <div className="pb-16 space-y-7">
            {/* Top Bar: Executive Greeting & Control Center */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2 mb-1">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                            <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
                            Command Center Active
                        </span>
                        <span className="text-[10px] text-gray-400 font-medium">Paystack & Firestore Synced</span>
                    </div>
                    <h1 className="text-2xl font-black text-gray-900 tracking-tight">
                        {greeting}, Administrator!
                    </h1>
                    <p className="text-xs text-gray-500 mt-1">
                        Platform metrics, revenue streams, and real-time operations health across EasyBuka.
                    </p>
                </div>

                {/* Control Action Buttons */}
                <div className="flex items-center gap-2.5 self-start sm:self-auto">
                    {/* Manual Refresh Trigger */}
                    <button
                        onClick={refresh}
                        disabled={refreshing}
                        title="Refresh live data"
                        className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 hover:border-gray-300 rounded-xl transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 text-gray-600 ${refreshing ? "animate-spin" : ""}`} />
                        <span className="hidden sm:inline">{refreshing ? "Refreshing..." : "Refresh Live"}</span>
                    </button>

                    {/* Direct link to Treasury */}
                    <Link
                        to="/treasury"
                        className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-white bg-primary_b hover:bg-primary_b_dark rounded-xl transition-all shadow-xs"
                    >
                        <Landmark className="w-3.5 h-3.5 text-amber-400" />
                        <span>Platform Treasury</span>
                    </Link>
                </div>
            </div>

            {/* High-Impact Executive KPI Ribbon */}
            <AdminMetricsRibbon
                metrics={metrics}
                loading={loading}
                pendingVerifications={pendingVerificationsCount}
            />

            {/* Operations Attention Tray (Surfaces bottlenecks like pending verifications, disputes) */}
            <OperationsAttentionTray
                pendingVerifications={pendingVerificationsCount}
                openDisputes={openDisputesCount}
                pendingCourses={pendingCoursesCount}
                pendingWithdrawals={pendingWithdrawalsCount}
            />

            {/* Interactive Visualizations Row: Area Trajectory & Donut Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2">
                    <AdminAreaChart
                        data={timeSeriesData}
                        loading={loading}
                    />
                </div>
                <div className="lg:col-span-1">
                    <AdminDonutChart
                        data={statusDistribution}
                        totalOrders={metrics.totalOrders}
                        loading={loading}
                    />
                </div>
            </div>

            {/* Operational Shortcuts Bar */}
            <QuickActionsBar />

            {/* Live Dual-Tab Activity Feed (Recent Orders & Registrations) */}
            <DashboardActivityFeed
                recentOrders={recentOrders}
                recentUsers={recentUsers}
                loading={loading}
            />
        </div>
    );
};

export default HomePage;
