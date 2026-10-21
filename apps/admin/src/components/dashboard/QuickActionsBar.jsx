import React from "react";
import { Link } from "react-router-dom";
import { 
    ShieldCheck, 
    Landmark, 
    Package, 
    Briefcase, 
    GraduationCap, 
    Users,
    Store
} from "lucide-react";

export default function QuickActionsBar() {
    const actions = [
        {
            label: "Verify Providers",
            description: "Review pending documents",
            url: "/verify",
            icon: ShieldCheck,
            iconBg: "bg-blue-50 text-blue-600",
            hoverBorder: "hover:border-blue-300",
        },
        {
            label: "Platform Treasury",
            description: "Manage wallets & payouts",
            url: "/treasury",
            icon: Landmark,
            iconBg: "bg-emerald-50 text-emerald-600",
            hoverBorder: "hover:border-emerald-300",
        },
        {
            label: "Dispatch Orders",
            description: "Track live client bookings",
            url: "/orders",
            icon: Package,
            iconBg: "bg-amber-50 text-amber-600",
            hoverBorder: "hover:border-amber-300",
        },
        {
            label: "Course Moderation",
            description: "Curriculum & exam disputes",
            url: "/courses",
            icon: GraduationCap,
            iconBg: "bg-purple-50 text-purple-600",
            hoverBorder: "hover:border-purple-300",
        },
        {
            label: "Service Catalog",
            description: "Configure categories & rates",
            url: "/services",
            icon: Briefcase,
            iconBg: "bg-slate-100 text-slate-700",
            hoverBorder: "hover:border-slate-300",
        },
    ];

    return (
        <div className="space-y-2">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                Operational Shortcuts
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {actions.map((act) => {
                    const Icon = act.icon;
                    return (
                        <Link
                            key={act.label}
                            to={act.url}
                            className={`p-3.5 bg-white border border-gray-200/90 rounded-2xl shadow-2xs hover:shadow-sm transition-all group ${act.hoverBorder} flex flex-col justify-between`}
                        >
                            <div className="flex items-center justify-between">
                                <span className={`p-2 rounded-xl ${act.iconBg} group-hover:scale-105 transition-transform`}>
                                    <Icon className="w-4 h-4" />
                                </span>
                            </div>
                            <div className="mt-3">
                                <div className="text-xs font-bold text-gray-900 group-hover:text-primary_b transition-colors">
                                    {act.label}
                                </div>
                                <div className="text-[11px] text-gray-400 font-medium mt-0.5 line-clamp-1">
                                    {act.description}
                                </div>
                            </div>
                        </Link>
                    );
                })}
            </div>
        </div>
    );
}
