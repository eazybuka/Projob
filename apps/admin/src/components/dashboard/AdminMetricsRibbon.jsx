import React from "react";
import { formatNaira } from "./useDashboardData";
import { 
    TrendingUp, 
    Users, 
    ShieldCheck, 
    ShoppingBag, 
    ArrowUpRight, 
    ArrowDownRight,
    Sparkles,
    CheckCircle2
} from "lucide-react";
import Loader from "../common/Loader";

// Mini Sparkline SVG generator
function Sparkline({ points = [20, 35, 30, 45, 40, 60, 55], color = "#10B981" }) {
    const max = Math.max(...points, 1);
    const min = Math.min(...points, 0);
    const range = max - min || 1;
    const w = 70;
    const h = 24;
    const step = w / (points.length - 1);

    const path = points.map((p, i) => {
        const x = i * step;
        const y = h - ((p - min) / range) * (h - 6) - 3;
        return `${i === 0 ? "M" : "L"} ${x} ${y}`;
    }).join(" ");

    return (
        <svg width={w} height={h} className="overflow-visible">
            <path
                d={path}
                fill="none"
                stroke={color}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}

export default function AdminMetricsRibbon({ metrics, loading = false, pendingVerifications = 0 }) {
    const cards = [
        {
            id: "gmv",
            title: "Gross Platform Volume",
            value: formatNaira(metrics?.totalRevenue || 0),
            subtitle: "Total transaction gross merchandise value",
            icon: TrendingUp,
            badge: metrics?.revenueGrowthRate >= 0 ? `+${metrics.revenueGrowthRate}%` : `${metrics.revenueGrowthRate}%`,
            badgePositive: metrics?.revenueGrowthRate >= 0,
            sparklinePoints: [30, 42, 38, 55, 62, 70, 85],
            sparklineColor: "#10B981",
            bgGradient: "from-slate-900 via-primary_b to-slate-900",
            accentColor: "text-amber-400",
            iconBg: "bg-amber-500/20 text-amber-400",
        },
        {
            id: "users",
            title: "Platform User Base",
            value: Number(metrics?.totalUsers || 0).toLocaleString(),
            subtitle: `${metrics?.verifiedUsers || 0} verified accounts (${Math.round(((metrics?.verifiedUsers || 0) / (metrics?.totalUsers || 1)) * 100)}% verified)`,
            icon: Users,
            badge: `${metrics?.totalUsers || 0} Registered`,
            badgePositive: true,
            sparklinePoints: [20, 25, 32, 45, 52, 60, 68],
            sparklineColor: "#3B82F6",
            bgGradient: "from-slate-900 to-slate-950",
            accentColor: "text-blue-400",
            iconBg: "bg-blue-500/20 text-blue-400",
        },
        {
            id: "providers",
            title: "Service Providers",
            value: Number(metrics?.totalProviders || 0).toLocaleString(),
            subtitle: pendingVerifications > 0
                ? `${pendingVerifications} awaiting verification`
                : "All provider applications cleared",
            icon: ShieldCheck,
            badge: pendingVerifications > 0 ? `${pendingVerifications} Pending` : "100% Active",
            badgePositive: pendingVerifications === 0,
            badgeWarning: pendingVerifications > 0,
            sparklinePoints: [10, 15, 18, 22, 28, 30, 36],
            sparklineColor: "#10B981",
            bgGradient: "from-slate-900 via-slate-900 to-slate-950",
            accentColor: "text-emerald-400",
            iconBg: "bg-emerald-500/20 text-emerald-400",
        },
        {
            id: "orders",
            title: "Orders & Fulfillment",
            value: Number(metrics?.totalOrders || 0).toLocaleString(),
            subtitle: `${metrics?.completedOrders || 0} completed • ${metrics?.inProgressOrders || 0} in progress`,
            icon: ShoppingBag,
            badge: `${metrics?.completionRate || 0}% Success`,
            badgePositive: metrics?.completionRate >= 70,
            sparklinePoints: [15, 28, 22, 35, 48, 52, 65],
            sparklineColor: "#F59E0B",
            bgGradient: "from-slate-900 to-primary_b",
            accentColor: "text-amber-400",
            iconBg: "bg-amber-500/20 text-amber-400",
        },
    ];

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {cards.map((card) => {
                const Icon = card.icon;
                return (
                    <div
                        key={card.id}
                        className={`bg-gradient-to-br ${card.bgGradient} text-white p-5 rounded-2xl shadow-sm border border-slate-800/80 relative overflow-hidden group hover:border-slate-700 transition-all flex flex-col justify-between`}
                    >
                        {/* Top row */}
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <span className={`p-2 rounded-xl ${card.iconBg} shadow-xs`}>
                                    <Icon className="w-4 h-4" />
                                </span>
                                <span className="text-xs font-semibold text-slate-300">
                                    {card.title}
                                </span>
                            </div>

                            <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                    card.badgeWarning
                                        ? "bg-amber-500/10 text-amber-400 border-amber-500/30 animate-pulse"
                                        : card.badgePositive
                                        ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                                        : "bg-slate-800 text-slate-300 border-slate-700"
                                }`}
                            >
                                {card.badge}
                            </span>
                        </div>

                        {/* Metric Value */}
                        <div className="mt-4">
                            <div className="text-2xl lg:text-3xl font-black text-white tracking-tight flex items-baseline gap-2">
                                {loading ? (
                                    <div className="py-1">
                                        <Loader animationColor="text-white" />
                                    </div>
                                ) : (
                                    <span>{card.value}</span>
                                )}
                            </div>
                            <p className="text-[11px] text-slate-400 mt-1 line-clamp-1">
                                {card.subtitle}
                            </p>
                        </div>

                        {/* Bottom Sparkline & Sub-stat */}
                        <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                            <span className="text-slate-400 flex items-center gap-1">
                                <Sparkles className="w-3 h-3 text-amber-400" />
                                Real-time dynamic
                            </span>
                            <Sparkline points={card.sparklinePoints} color={card.sparklineColor} />
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
