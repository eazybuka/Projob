import React from "react";
import { Link } from "react-router-dom";
import { 
    AlertTriangle, 
    ShieldCheck, 
    CreditCard, 
    GraduationCap, 
    CheckCircle2, 
    ArrowRight 
} from "lucide-react";

export default function OperationsAttentionTray({
    pendingVerifications = 0,
    openDisputes = 0,
    pendingCourses = 0,
    pendingWithdrawals = 0,
}) {
    const alerts = [
        {
            id: "verifications",
            title: "Pending Provider Applications",
            count: pendingVerifications,
            label: "Needs Review",
            icon: ShieldCheck,
            link: "/verify",
            color: "text-amber-600 bg-amber-50 border-amber-200",
            badgeBg: "bg-amber-100 text-amber-800",
            btnLabel: "Review Documents",
        },
        {
            id: "disputes",
            title: "Open Order Disputes",
            count: openDisputes,
            label: "Action Required",
            icon: AlertTriangle,
            link: "/orders",
            color: "text-rose-600 bg-rose-50 border-rose-200",
            badgeBg: "bg-rose-100 text-rose-800",
            btnLabel: "Resolve Disputes",
        },
        {
            id: "courses",
            title: "Course Submissions",
            count: pendingCourses,
            label: "Curriculum Approval",
            icon: GraduationCap,
            link: "/courses",
            color: "text-indigo-600 bg-indigo-50 border-indigo-200",
            badgeBg: "bg-indigo-100 text-indigo-800",
            btnLabel: "Review Syllabus",
        },
        {
            id: "withdrawals",
            title: "Provider Payout Requests",
            count: pendingWithdrawals,
            label: "Treasury Settlement",
            icon: CreditCard,
            link: "/treasury",
            color: "text-emerald-600 bg-emerald-50 border-emerald-200",
            badgeBg: "bg-emerald-100 text-emerald-800",
            btnLabel: "Treasury Approval",
        },
    ];

    const activeAlerts = alerts.filter((a) => a.count > 0);

    if (activeAlerts.length === 0) {
        return (
            <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50/40 border border-emerald-200/80 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-3">
                    <span className="p-2 rounded-xl bg-emerald-500 text-white shadow-xs">
                        <CheckCircle2 className="w-5 h-5" />
                    </span>
                    <div>
                        <h4 className="text-xs font-bold text-emerald-950 uppercase tracking-wide">
                            Operations In Optimum Health
                        </h4>
                        <p className="text-xs text-emerald-800 font-medium mt-0.5">
                            All provider verifications, disputes, and curriculum queues are clear.
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <Link
                        to="/treasury"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-emerald-200 text-emerald-800 hover:text-emerald-950 text-xs font-semibold shadow-xs hover:shadow transition-all"
                    >
                        <span>Open Treasury</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                    <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                        Immediate Operations Attention Required ({activeAlerts.length})
                    </h3>
                </div>
                <span className="text-[11px] text-gray-400 font-medium">Real-time queue monitors</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {activeAlerts.map((alert) => {
                    const Icon = alert.icon;
                    return (
                        <div
                            key={alert.id}
                            className={`p-4 rounded-2xl border transition-all hover:shadow-md flex flex-col justify-between ${alert.color}`}
                        >
                            <div className="flex items-start justify-between">
                                <span className="p-2 rounded-xl bg-white/80 shadow-xs">
                                    <Icon className="w-4 h-4" />
                                </span>
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${alert.badgeBg}`}>
                                    {alert.label}
                                </span>
                            </div>

                            <div className="mt-3">
                                <div className="text-2xl font-black tracking-tight">
                                    {alert.count}
                                </div>
                                <div className="text-xs font-semibold mt-0.5 text-gray-900">
                                    {alert.title}
                                </div>
                            </div>

                            <Link
                                to={alert.link}
                                className="mt-3 pt-2.5 border-t border-black/5 flex items-center justify-between text-xs font-bold group cursor-pointer"
                            >
                                <span>{alert.btnLabel}</span>
                                <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                            </Link>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
