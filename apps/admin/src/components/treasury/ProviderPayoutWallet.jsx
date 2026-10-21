import React, { useState } from "react";
import { 
    Send, 
    ArrowUpRight, 
    CheckCircle2, 
    Clock, 
    AlertCircle, 
    Download, 
    Search, 
    Building, 
    RefreshCcw, 
    Layers, 
    Check, 
    X,
    Filter
} from "lucide-react";
import { formatNaira, StatusBadge, MOCK_PROVIDER_PAYOUTS } from "./treasuryUtils";

const ProviderPayoutWallet = () => {
    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [isDisbursing, setIsDisbursing] = useState(false);
    const [disburseSuccess, setDisburseSuccess] = useState(false);

    const filteredPayouts = MOCK_PROVIDER_PAYOUTS.filter((pay) => {
        const matchesSearch = 
            pay.provider.toLowerCase().includes(searchTerm.toLowerCase()) ||
            pay.ref.toLowerCase().includes(searchTerm.toLowerCase()) ||
            pay.bank.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesStatus = statusFilter === "all" || pay.status === statusFilter;
        return matchesSearch && matchesStatus;
    });

    const handleBatchDisburse = () => {
        setIsDisbursing(true);
        setTimeout(() => {
            setIsDisbursing(false);
            setDisburseSuccess(true);
            setTimeout(() => setDisburseSuccess(false), 3000);
        }, 1500);
    };

    return (
        <div className="space-y-6">
            {/* Top Stat Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Pending Provider Clearance</p>
                    <h3 className="text-2xl font-bold text-blue-600 mt-1 tracking-tight">{formatNaira(15890000)}</h3>
                    <p className="text-[11px] text-text_3 mt-1">Ready for scheduled bank dispatch</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Settled This Month</p>
                    <h3 className="text-2xl font-bold text-emerald-600 mt-1 tracking-tight">{formatNaira(43120000)}</h3>
                    <p className="text-[11px] text-emerald-700 font-semibold mt-1">294 successful provider transfers</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Paystack Transfer Fees (₦53/ea)</p>
                    <h3 className="text-2xl font-bold text-text_1 mt-1 tracking-tight">{formatNaira(15582)}</h3>
                    <p className="text-[11px] text-text_3 mt-1">Direct NIP switch fees incurred</p>
                </div>
                <div className="bg-gradient-to-br from-blue-900 to-slate-900 text-white p-5 rounded-2xl shadow-sm flex flex-col justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <Send className="w-4 h-4 text-blue-300" />
                            <span className="text-xs font-bold text-blue-200">Disbursement Engine</span>
                        </div>
                        <p className="text-[11px] text-slate-300 mt-1">Dispatch verified settlement batches</p>
                    </div>
                    <button 
                        onClick={handleBatchDisburse}
                        disabled={isDisbursing}
                        className="mt-3 w-full py-2 px-3 bg-blue-500 hover:bg-blue-400 text-white font-bold text-xs rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                        {isDisbursing ? (
                            <>
                                <RefreshCcw className="w-3.5 h-3.5 animate-spin" /> Processing via Paystack...
                            </>
                        ) : (
                            <>
                                Disburse Queued (₦1.2M) <ArrowUpRight className="w-3.5 h-3.5" />
                            </>
                        )}
                    </button>
                </div>
            </div>

            {disburseSuccess && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 font-semibold flex items-center gap-2 animate-fadeIn">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    Batch payout initiated successfully! Paystack webhook will confirm completion within 60 seconds.
                </div>
            )}

            {/* Paystack Transfer Recipient Directory & Schedule Info */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h3 className="text-sm font-bold text-text_1">Paystack Recipient Validation & Security</h3>
                        <p className="text-xs text-text_3">All recipient bank accounts are NUBAN verified via Paystack Account Resolution API</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold px-2.5 py-1 bg-gray-100 rounded-lg text-text_2">
                            Payout Schedule: <strong className="text-text_1">Daily at 16:00 WAT</strong>
                        </span>
                    </div>
                </div>
            </div>

            {/* Payout Queue Table */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h3 className="text-sm font-bold text-text_1">Provider Settlement Queue</h3>
                        <p className="text-xs text-text_3">Outgoing transfers dispatched via Paystack Transfer API</p>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="relative">
                            <input
                                type="text"
                                placeholder="Search provider or ref..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="pl-8 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:border-primary_b w-60"
                            />
                            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        </div>

                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="text-xs bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-primary_b text-text_2"
                        >
                            <option value="all">All Statuses</option>
                            <option value="success">Success</option>
                            <option value="pending">Pending</option>
                            <option value="failed">Failed</option>
                        </select>

                        <button className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-lg text-xs font-semibold text-gray-700 transition-colors">
                            <Download className="w-3.5 h-3.5" /> Export
                        </button>
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-gray-50/80 text-[11px] font-bold uppercase tracking-wider text-text_3 border-b border-gray-100">
                                <th className="py-3 px-5">Transfer Ref</th>
                                <th className="py-3 px-5">Provider Name</th>
                                <th className="py-3 px-5">Bank Details</th>
                                <th className="py-3 px-5">Date</th>
                                <th className="py-3 px-5">Status</th>
                                <th className="py-3 px-5">Transfer Fee</th>
                                <th className="py-3 px-5 text-right">Net Payout</th>
                                <th className="py-3 px-5 text-center">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-xs">
                            {filteredPayouts.map((pay) => (
                                <tr key={pay.id} className="hover:bg-slate-50/70 transition-colors">
                                    <td className="py-3.5 px-5 font-mono text-[11px] text-blue-600 font-semibold">
                                        {pay.ref}
                                    </td>
                                    <td className="py-3.5 px-5 text-text_1 font-semibold">
                                        {pay.provider}
                                    </td>
                                    <td className="py-3.5 px-5 text-text_3 font-medium">
                                        {pay.bank}
                                    </td>
                                    <td className="py-3.5 px-5 text-text_3">
                                        {pay.date}
                                    </td>
                                    <td className="py-3.5 px-5">
                                        <StatusBadge status={pay.status} />
                                    </td>
                                    <td className="py-3.5 px-5 text-text_3 font-mono">
                                        {formatNaira(pay.fee)}
                                    </td>
                                    <td className="py-3.5 px-5 text-right font-bold text-text_1">
                                        {formatNaira(pay.net)}
                                    </td>
                                    <td className="py-3.5 px-5 text-center">
                                        {pay.status === "failed" ? (
                                            <button className="text-[11px] font-bold text-rose-600 hover:text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-md">
                                                Retry Transfer
                                            </button>
                                        ) : (
                                            <button className="text-[11px] font-semibold text-primary_b hover:underline">
                                                Receipt
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default ProviderPayoutWallet;
