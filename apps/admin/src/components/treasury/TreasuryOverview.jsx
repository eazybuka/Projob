import React from "react";
import { 
    Building2, 
    ShieldAlert, 
    Send, 
    ArrowUpRight, 
    ArrowDownLeft, 
    TrendingUp, 
    Layers, 
    AlertCircle, 
    CreditCard, 
    Clock, 
    CheckCircle2, 
    RefreshCcw 
} from "lucide-react";
import { formatNaira, StatusBadge } from "./treasuryUtils";

const TreasuryOverview = ({ setActiveTab }) => {
    return (
        <div className="space-y-6">
            {/* Top Stat Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {/* Commission Wallet Card */}
                <div className="bg-gradient-to-br from-slate-900 to-primary_b text-white p-5 rounded-2xl shadow-sm border border-slate-800 relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                        <Building2 className="w-24 h-24 text-white" />
                    </div>
                    <div className="flex items-center justify-between relative z-10">
                        <div className="flex items-center gap-2">
                            <span className="p-2 bg-emerald-500/20 text-emerald-400 rounded-lg">
                                <Building2 className="w-4 h-4" />
                            </span>
                            <span className="text-xs font-semibold text-slate-300">Commission Wallet</span>
                        </div>
                        <span className="text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full font-medium">
                            +18.4% vs last mo
                        </span>
                    </div>

                    <div className="mt-4 relative z-10">
                        <p className="text-xs text-slate-400 font-medium">Company Retained Revenue</p>
                        <h2 className="text-2xl font-bold mt-1 tracking-tight text-white">
                            {formatNaira(8425000)}
                        </h2>
                    </div>

                    <div className="mt-5 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs relative z-10">
                        <div>
                            <span className="text-slate-400 block text-[10px]">Unsettled (T+1)</span>
                            <span className="font-semibold text-amber-300">{formatNaira(420000)}</span>
                        </div>
                        <button 
                            onClick={() => setActiveTab("commission")}
                            className="text-amber-400 hover:text-amber-300 font-semibold flex items-center gap-1 group-hover:translate-x-0.5 transition-transform"
                        >
                            Manage <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                {/* Dispute / Escrow Reserve Card */}
                <div className="bg-gradient-to-br from-slate-900 to-slate-950 text-white p-5 rounded-2xl shadow-sm border border-slate-800 relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                        <ShieldAlert className="w-24 h-24 text-amber-400" />
                    </div>
                    <div className="flex items-center justify-between relative z-10">
                        <div className="flex items-center gap-2">
                            <span className="p-2 bg-amber-500/20 text-amber-400 rounded-lg">
                                <ShieldAlert className="w-4 h-4" />
                            </span>
                            <span className="text-xs font-semibold text-slate-300">Dispute & Escrow Reserve</span>
                        </div>
                        <span className="text-[10px] bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded-full font-medium">
                            4 Active Claims
                        </span>
                    </div>

                    <div className="mt-4 relative z-10">
                        <p className="text-xs text-slate-400 font-medium">Held Quarantine Capital</p>
                        <h2 className="text-2xl font-bold mt-1 tracking-tight text-amber-400">
                            {formatNaira(1240000)}
                        </h2>
                    </div>

                    <div className="mt-5 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs relative z-10">
                        <div>
                            <span className="text-slate-400 block text-[10px]">Escrowed Orders</span>
                            <span className="font-semibold text-slate-200">12 Pending Confirmation</span>
                        </div>
                        <button 
                            onClick={() => setActiveTab("dispute")}
                            className="text-amber-400 hover:text-amber-300 font-semibold flex items-center gap-1 group-hover:translate-x-0.5 transition-transform"
                        >
                            Inspect Claims <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                {/* Provider Payout Wallet Card */}
                <div className="bg-gradient-to-br from-slate-900 to-slate-950 text-white p-5 rounded-2xl shadow-sm border border-slate-800 relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                        <Send className="w-24 h-24 text-blue-400" />
                    </div>
                    <div className="flex items-center justify-between relative z-10">
                        <div className="flex items-center gap-2">
                            <span className="p-2 bg-blue-500/20 text-blue-400 rounded-lg">
                                <Send className="w-4 h-4" />
                            </span>
                            <span className="text-xs font-semibold text-slate-300">Provider Settlement Pool</span>
                        </div>
                        <span className="text-[10px] bg-blue-500/10 text-blue-400 border border-blue-500/20 px-2 py-0.5 rounded-full font-medium">
                            Auto-Routing Active
                        </span>
                    </div>

                    <div className="mt-4 relative z-10">
                        <p className="text-xs text-slate-400 font-medium">Pending Provider Clearance</p>
                        <h2 className="text-2xl font-bold mt-1 tracking-tight text-blue-400">
                            {formatNaira(15890000)}
                        </h2>
                    </div>

                    <div className="mt-5 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs relative z-10">
                        <div>
                            <span className="text-slate-400 block text-[10px]">Settled This Month</span>
                            <span className="font-semibold text-slate-200">{formatNaira(43120000)}</span>
                        </div>
                        <button 
                            onClick={() => setActiveTab("payout")}
                            className="text-blue-400 hover:text-blue-300 font-semibold flex items-center gap-1 group-hover:translate-x-0.5 transition-transform"
                        >
                            Payout Queue <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Architecture Flow & Paystack Split Breakdown Banner */}
            <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-gray-100">
                    <div>
                        <h3 className="text-base font-bold text-text_1">Paystack Split & Wallet Architecture</h3>
                        <p className="text-xs text-text_3 mt-0.5">
                            How customer payments are atomically partitioned and protected in real time
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Webhook Listener: Healthy
                        </span>
                        <span className="flex items-center gap-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg">
                            <RefreshCcw className="w-3.5 h-3.5 text-blue-500" /> T+1 Settlement Cycle
                        </span>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-6">
                    <div className="p-4 rounded-xl bg-gray-50 border border-gray-100 relative">
                        <div className="w-7 h-7 rounded-lg bg-gray-900 text-white flex items-center justify-center text-xs font-bold mb-3">1</div>
                        <h4 className="text-xs font-bold text-text_1">Customer Checkout</h4>
                        <p className="text-[11px] text-text_3 mt-1 leading-relaxed">
                            Order is created. Charge initialized via Paystack Split Payment API with subaccount routing instructions.
                        </p>
                    </div>

                    <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-100 relative">
                        <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-xs font-bold mb-3">2</div>
                        <h4 className="text-xs font-bold text-emerald-950">Commission Partition</h4>
                        <p className="text-[11px] text-emerald-800/80 mt-1 leading-relaxed">
                            Company percentage / flat fee (e.g. 10%) automatically settles into the primary Commission Wallet balance.
                        </p>
                    </div>

                    <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-100 relative">
                        <div className="w-7 h-7 rounded-lg bg-amber-600 text-white flex items-center justify-center text-xs font-bold mb-3">3</div>
                        <h4 className="text-xs font-bold text-amber-950">Escrow / Dispute Hold</h4>
                        <p className="text-[11px] text-amber-800/80 mt-1 leading-relaxed">
                            Remaining funds stay in escrow until fulfillment milestone is confirmed or dispute resolution closes.
                        </p>
                    </div>

                    <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-100 relative">
                        <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center text-xs font-bold mb-3">4</div>
                        <h4 className="text-xs font-bold text-blue-950">Provider Payout</h4>
                        <p className="text-[11px] text-blue-800/80 mt-1 leading-relaxed">
                            Once approved, payout triggers via Paystack Transfers API directly to verified NUBAN bank accounts.
                        </p>
                    </div>
                </div>
            </div>

            {/* Recent Cross-Wallet Activity & Quick Actions */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Recent Cross-Wallet Feed */}
                <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
                    <div className="flex items-center justify-between pb-4 border-b border-gray-100">
                        <div>
                            <h3 className="text-sm font-bold text-text_1">Unified Treasury Audit Trail</h3>
                            <p className="text-xs text-text_3">Live ledger activities across all 3 platform balances</p>
                        </div>
                        <button className="text-xs text-primary_b_dark font-semibold hover:underline">
                            View All Logs
                        </button>
                    </div>

                    <div className="divide-y divide-gray-100 mt-2">
                        {[
                            {
                                wallet: "Commission",
                                action: "Service Fee Collection (Order #ORD-9912)",
                                amount: 8500,
                                type: "credit",
                                time: "12 mins ago",
                                ref: "PS_TRX_928120",
                                status: "settled"
                            },
                            {
                                wallet: "Dispute Reserve",
                                action: "Dispute Lock Initiated (Order #ORD-9884)",
                                amount: 45000,
                                type: "held",
                                time: "48 mins ago",
                                ref: "DSP_HOLD_48102",
                                status: "held"
                            },
                            {
                                wallet: "Provider Payout",
                                action: "Settlement to Horizon Catering (NUBAN GTB)",
                                amount: 165000,
                                type: "debit",
                                time: "2 hours ago",
                                ref: "TRF_DISB_39102",
                                status: "success"
                            },
                            {
                                wallet: "Commission",
                                action: "Course Enrollment Commission #CRS-331",
                                amount: 12000,
                                type: "credit",
                                time: "4 hours ago",
                                ref: "PS_TRX_118920",
                                status: "settled"
                            },
                            {
                                wallet: "Dispute Reserve",
                                action: "Dispute Refund Cleared to Buyer (Order #ORD-9701)",
                                amount: 28000,
                                type: "refund",
                                time: "1 day ago",
                                ref: "DSP_REF_291039",
                                status: "refunded"
                            }
                        ].map((item, idx) => (
                            <div key={idx} className="py-3 flex items-center justify-between gap-4">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                        item.type === "credit" ? "bg-emerald-50 text-emerald-600" :
                                        item.type === "held" ? "bg-amber-50 text-amber-600" :
                                        item.type === "debit" ? "bg-blue-50 text-blue-600" : "bg-purple-50 text-purple-600"
                                    }`}>
                                        {item.type === "credit" ? <ArrowDownLeft className="w-4 h-4" /> :
                                         item.type === "debit" ? <ArrowUpRight className="w-4 h-4" /> :
                                         <AlertCircle className="w-4 h-4" />}
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-text_1 truncate">{item.action}</p>
                                        <div className="flex items-center gap-2 mt-0.5">
                                            <span className="text-[10px] text-text_3">{item.wallet}</span>
                                            <span className="text-[10px] text-gray-300">•</span>
                                            <span className="text-[10px] font-mono text-gray-400">{item.ref}</span>
                                            <span className="text-[10px] text-gray-300">•</span>
                                            <span className="text-[10px] text-text_3">{item.time}</span>
                                        </div>
                                    </div>
                                </div>
                                <div className="text-right shrink-0">
                                    <p className={`text-xs font-bold ${
                                        item.type === "credit" ? "text-emerald-600" :
                                        item.type === "held" ? "text-amber-600" : "text-text_1"
                                    }`}>
                                        {item.type === "credit" ? "+" : item.type === "debit" ? "-" : ""}{formatNaira(item.amount)}
                                    </p>
                                    <div className="mt-1">
                                        <StatusBadge status={item.status} />
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Treasury Controls & Configuration */}
                <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm space-y-5">
                    <div>
                        <h3 className="text-sm font-bold text-text_1">Treasury Health & Paystack Status</h3>
                        <p className="text-xs text-text_3">Integration configurations & liquidity balances</p>
                    </div>

                    <div className="space-y-3">
                        <div className="p-3 rounded-xl border border-gray-100 bg-gray-50 flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <CreditCard className="w-4 h-4 text-gray-600" />
                                <div>
                                    <p className="text-xs font-bold text-text_1">Paystack Main Balance</p>
                                    <p className="text-[10px] text-text_3">Live from Paystack /balance API</p>
                                </div>
                            </div>
                            <span className="text-xs font-bold text-emerald-600">{formatNaira(25555000)}</span>
                        </div>

                        <div className="p-3 rounded-xl border border-gray-100 bg-gray-50 flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <Clock className="w-4 h-4 text-amber-600" />
                                <div>
                                    <p className="text-xs font-bold text-text_1">Next Settlement Batch</p>
                                    <p className="text-[10px] text-text_3">Automated T+1 window</p>
                                </div>
                            </div>
                            <span className="text-xs font-bold text-text_1">Tomorrow, 04:00 AM</span>
                        </div>

                        <div className="p-3 rounded-xl border border-gray-100 bg-gray-50 flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <Layers className="w-4 h-4 text-purple-600" />
                                <div>
                                    <p className="text-xs font-bold text-text_1">Active Subaccounts</p>
                                    <p className="text-[10px] text-text_3">Registered Provider NUBANs</p>
                                </div>
                            </div>
                            <span className="text-xs font-bold text-text_1">148 Verified</span>
                        </div>
                    </div>

                    <div className="pt-2 border-t border-gray-100">
                        <h4 className="text-xs font-bold text-text_1 mb-2">Split Rules Summary</h4>
                        <div className="space-y-2 text-xs">
                            <div className="flex items-center justify-between text-text_3">
                                <span>Default Service Fee:</span>
                                <span className="font-semibold text-text_1">10% Platform Cut</span>
                            </div>
                            <div className="flex items-center justify-between text-text_3">
                                <span>Course Sales Commission:</span>
                                <span className="font-semibold text-text_1">15% Platform Cut</span>
                            </div>
                            <div className="flex items-center justify-between text-text_3">
                                <span>Marketplace Orders:</span>
                                <span className="font-semibold text-text_1">7.5% Platform Cut</span>
                            </div>
                            <div className="flex items-center justify-between text-text_3">
                                <span>Paystack Processing Fee:</span>
                                <span className="font-semibold text-text_1">1.5% + ₦100 (Capped)</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default TreasuryOverview;
