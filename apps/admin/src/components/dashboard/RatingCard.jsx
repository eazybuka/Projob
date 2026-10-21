import Loader from "../common/Loader";

export default function RatingCard({
    title,
    value,
    totalUsers,
    totalOrders,
    totalProviders,
    isGettingCounts,
    subtitle = "Current period",
    icon: Icon,
    trend,
    trendLabel = "vs last period",
    color = "emerald",
}) {
    // Resolve value cleanly with fallback to individual props without falsy bug
    const resolvedValue =
        value !== undefined
            ? value
            : totalUsers !== undefined
            ? totalUsers
            : totalOrders !== undefined
            ? totalOrders
            : totalProviders !== undefined
            ? totalProviders
            : 0;

    return (
        <div className="bg-gradient-to-br from-slate-900 to-primary_b text-white p-5 rounded-2xl shadow-sm border border-slate-800/80 relative overflow-hidden group hover:border-slate-700 transition-all">
            <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">{title}</span>
                {Icon && (
                    <span className="p-2 bg-white/10 rounded-xl text-amber-400 group-hover:scale-105 transition-transform">
                        <Icon className="w-4 h-4" />
                    </span>
                )}
            </div>

            <div className="text-[11px] text-slate-400 mt-1">{subtitle}</div>

            <div className="text-3xl text-emerald-400 font-bold mt-3 tracking-tight flex items-baseline gap-2">
                {isGettingCounts ? (
                    <div className="py-1">
                        <Loader animationColor="text-emerald-400" />
                    </div>
                ) : (
                    <span>{Number(resolvedValue).toLocaleString()}</span>
                )}
            </div>

            {trend && (
                <div className="mt-3 pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                        {trend}
                    </span>
                    <span className="text-slate-400">{trendLabel}</span>
                </div>
            )}
        </div>
    );
}

