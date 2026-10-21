import React, { useMemo } from "react";
import { Users, Briefcase, UserCheck, ShieldCheck, TrendingUp, Sparkles } from "lucide-react";

export const UserMetricsRibbon = ({ users = [], loading = false }) => {
    const stats = useMemo(() => {
        if (!users || users.length === 0) {
            return {
                total: 0,
                providers: 0,
                experts: 0,
                clients: 0,
                certified: 0,
                phoneVerified: 0,
                certifiedRate: 0,
            };
        }

        const total = users.length;
        let providers = 0;
        let experts = 0;
        let clients = 0;
        let certified = 0;
        let phoneVerified = 0;

        users.forEach((u) => {
            const type = (u?.userType || "").toLowerCase();
            const role = (u?.role || "").toLowerCase();

            if (type === "expert" || role.includes("expert")) {
                experts++;
                providers++;
            } else if (type === "provider") {
                providers++;
            } else {
                clients++;
            }

            if (u?.isCertified || u?.verified) {
                certified++;
            }

            if (u?.isPhoneVerified) {
                phoneVerified++;
            }
        });

        const certifiedRate = providers > 0 ? Math.round((certified / providers) * 100) : 0;

        return {
            total,
            providers,
            experts,
            clients,
            certified,
            phoneVerified,
            certifiedRate,
        };
    }, [users]);

    const cards = [
        {
            title: "Total Registered Users",
            value: stats.total,
            subtitle: `${stats.clients} clients • ${stats.providers} providers`,
            icon: Users,
            bgLight: "bg-blue-50/70",
            borderCol: "border-blue-100",
            iconBg: "bg-blue-600 text-white",
            badgeText: "Platform Total",
            badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
        },
        {
            title: "Service Providers & Experts",
            value: stats.providers,
            subtitle: `${stats.experts} field experts • ${stats.providers - stats.experts} service pros`,
            icon: Briefcase,
            bgLight: "bg-indigo-50/70",
            borderCol: "border-indigo-100",
            iconBg: "bg-indigo-600 text-white",
            badgeText: "Supply Side",
            badgeColor: "bg-indigo-50 text-indigo-700 border-indigo-200",
        },
        {
            title: "Clients & Consumers",
            value: stats.clients,
            subtitle: "Booking marketplace consumers",
            icon: UserCheck,
            bgLight: "bg-emerald-50/70",
            borderCol: "border-emerald-100",
            iconBg: "bg-emerald-600 text-white",
            badgeText: "Demand Side",
            badgeColor: "bg-emerald-50 text-emerald-700 border-emerald-200",
        },
        {
            title: "Certified Provider Rate",
            value: `${stats.certifiedRate}%`,
            subtitle: `${stats.certified} certified of ${stats.providers} total`,
            icon: ShieldCheck,
            bgLight: "bg-amber-50/70",
            borderCol: "border-amber-100",
            iconBg: "bg-amber-600 text-white",
            badgeText: `${stats.certified} Verified`,
            badgeColor: "bg-amber-50 text-amber-700 border-amber-200",
        },
    ];

    if (loading) {
        return (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                    <div
                        key={i}
                        className="bg-white rounded-2xl p-5 border border-gray-100 shadow-xs animate-pulse"
                    >
                        <div className="flex items-center justify-between mb-3">
                            <div className="w-9 h-9 rounded-xl bg-gray-200" />
                            <div className="w-16 h-5 rounded-full bg-gray-100" />
                        </div>
                        <div className="w-20 h-7 bg-gray-200 rounded-md mb-2" />
                        <div className="w-32 h-3 bg-gray-100 rounded-md" />
                    </div>
                ))}
            </div>
        );
    }

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {cards.map((card, idx) => {
                const Icon = card.icon;
                return (
                    <div
                        key={idx}
                        className={`relative overflow-hidden bg-white rounded-2xl p-5 border ${card.borderCol} shadow-xs hover:shadow-md transition-all duration-200 group`}
                    >
                        <div className="flex items-center justify-between mb-3">
                            <div
                                className={`w-10 h-10 rounded-xl ${card.iconBg} flex items-center justify-center shadow-xs transition-transform group-hover:scale-105`}
                            >
                                <Icon className="w-5 h-5" />
                            </div>
                            <span
                                className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${card.badgeColor}`}
                            >
                                {card.badgeText}
                            </span>
                        </div>

                        <div className="space-y-1">
                            <div className="text-2xl font-black text-gray-900 tracking-tight">
                                {card.value}
                            </div>
                            <div className="text-xs font-semibold text-gray-700">
                                {card.title}
                            </div>
                            <div className="text-[11px] text-gray-500 font-medium truncate">
                                {card.subtitle}
                            </div>
                        </div>

                        {/* Subtle background decoration */}
                        <div
                            className={`absolute -right-4 -bottom-4 w-20 h-20 rounded-full ${card.bgLight} -z-0 opacity-40 pointer-events-none`}
                        />
                    </div>
                );
            })}
        </div>
    );
};

export default UserMetricsRibbon;
