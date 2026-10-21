import React, { useState } from "react";
import { 
    Building2, 
    ArrowUpRight, 
    ArrowDownLeft, 
    Download, 
    Search, 
    Filter, 
    Landmark, 
    CheckCircle2, 
    Clock, 
    ShieldCheck, 
    X,
    Info
} from "lucide-react";
import { formatNaira, StatusBadge, MOCK_COMMISSION_TXN } from "./treasuryUtils";

const CommissionWallet = () => {
    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [isSweepModalOpen, setIsSweepModalOpen] = useState(false);
    const [sweepAmount, setSweepAmount] = useState("");
    const [sweepSuccess, setSweepSuccess] = useState(false);

    const filteredTransactions = MOCK_COMMISSION_TXN.filter((txn) => {
        const matchesSearch = 
            txn.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
            txn.ref.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesStatus = statusFilter === "all" || txn.status === statusFilter;
        return matchesSearch && matchesStatus;
    });

    const handleSweepSubmit = (e) => {
        e.preventDefault();
        setSweepSuccess(true);
        setTimeout(() => {
            setSweepSuccess(false);
            setIsSweepModalOpen(false);
            setSweepAmount("");
        }, 1500);
    };

    return (
        <div className="space-y-6">
            {/* Header / Summary row */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Available Revenue</p>
                    <h3 className="text-2xl font-bold text-text_1 mt-1 tracking-tight">{formatNaira(8425000)}</h3>
                    <p className="text-[11px] text-emerald-600 font-semibold mt-1">Cleared & ready for corporate sweep</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Pending Settlements (T+1)</p>
                    <h3 className="text-2xl font-bold text-amber-600 mt-1 tracking-tight">{formatNaira(420000)}</h3>
                    <p className="text-[11px] text-text_3 mt-1">Clearing in next banking cycle</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Gross Platform Fees YTD</p>
                    <h3 className="text-2xl font-bold text-text_1 mt-1 tracking-tight">{formatNaira(54890000)}</h3>
                    <p className="text-[11px] text-emerald-600 font-semibold mt-1">+24.8% growth year-over-year</p>
                </div>
                <div className="bg-gradient-to-br from-primary_b to-slate-900 text-white p-5 rounded-2xl shadow-sm flex flex-col justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <Landmark className="w-4 h-4 text-amber-400" />
                            <span className="text-xs font-bold text-amber-300">Corporate Sweep</span>
                        </div>
                        <p className="text-[11px] text-slate-300 mt-1">Transfer revenue to corporate bank</p>
                    </div>
                    <button 
                        onClick={() => setIsSweepModalOpen(true)}
                        className="mt-3 w-full py-2 px-3 bg-amber-400 hover:bg-amber-300 text-gray-950 font-bold text-xs rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                        Sweep to Bank <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            {/* Commission Stream Breakdown */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
                <h3 className="text-sm font-bold text-text_1 mb-3">Revenue Channels (This Month)</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-100">
                        <span className="text-[11px] font-semibold text-text_3">Service Commissions (10%)</span>
                        <p className="text-lg font-bold text-text_1 mt-1">{formatNaira(4350000)}</p>
                        <span className="text-[10px] text-text_3">516 completed bookings</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-100">
                        <span className="text-[11px] font-semibold text-text_3">Courses Cut (15%)</span>
                        <p className="text-lg font-bold text-text_1 mt-1">{formatNaira(2180000)}</p>
                        <span className="text-[10px] text-text_3">142 student enrollments</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-100">
                        <span className="text-[11px] font-semibold text-text_3">Event Ticket Fees (5%)</span>
                        <p className="text-lg font-bold text-text_1 mt-1">{formatNaira(1240000)}</p>
                        <span className="text-[10px] text-text_3">88 event tickets sold</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-100">
                        <span className="text-[11px] font-semibold text-text_3">Marketplace Margin (7.5%)</span>
                        <p className="text-lg font-bold text-text_1 mt-1">{formatNaira(655000)}</p>
                        <span className="text-[10px] text-text_3">64 material orders</span>
                    </div>
                </div>
            </div>

            {/* Ledger Transactions Table */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h3 className="text-sm font-bold text-text_1">Commission Ledger & Inflows</h3>
                        <p className="text-xs text-text_3">Automated platform deductions via Paystack split payments</p>
                    </div>

                    <div className="flex items-center gap-3">
                        {/* Search Input */}
                        <div className="relative">
                            <input
                                type="text"
                                placeholder="Search by ref or description..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="pl-8 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:border-primary_b w-60"
                            />
                            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        </div>

                        {/* Status Filter */}
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="text-xs bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-primary_b text-text_2"
                        >
                            <option value="all">All Statuses</option>
                            <option value="settled">Settled</option>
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
                                <th className="py-3 px-5">Transaction Ref</th>
                                <th className="py-3 px-5">Description</th>
                                <th className="py-3 px-5">Type</th>
                                <th className="py-3 px-5">Date</th>
                                <th className="py-3 px-5">Status</th>
                                <th className="py-3 px-5 text-right">Amount (NGN)</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-xs">
                            {filteredTransactions.map((txn) => (
                                <tr key={txn.id} className="hover:bg-slate-50/70 transition-colors">
                                    <td className="py-3.5 px-5 font-mono text-[11px] text-primary_b_dark font-semibold">
                                        {txn.ref}
                                    </td>
                                    <td className="py-3.5 px-5 text-text_1 font-medium">
                                        {txn.description}
                                    </td>
                                    <td className="py-3.5 px-5">
                                        <span className={`inline-flex items-center gap-1 font-semibold ${
                                            txn.type === "credit" ? "text-emerald-600" : "text-rose-600"
                                        }`}>
                                            {txn.type === "credit" ? <ArrowDownLeft className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                                            {txn.type.toUpperCase()}
                                        </span>
                                    </td>
                                    <td className="py-3.5 px-5 text-text_3">
                                        {txn.date}
                                    </td>
                                    <td className="py-3.5 px-5">
                                        <StatusBadge status={txn.status} />
                                    </td>
                                    <td className={`py-3.5 px-5 text-right font-bold ${
                                        txn.type === "credit" ? "text-emerald-600" : "text-rose-600"
                                    }`}>
                                        {txn.type === "credit" ? "+" : "-"}{formatNaira(txn.amount)}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Sweep Modal */}
            {isSweepModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 relative">
                        <button 
                            onClick={() => setIsSweepModalOpen(false)}
                            className="absolute top-4 right-4 p-1 text-gray-400 hover:text-gray-600 rounded-lg"
                        >
                            <X className="w-5 h-5" />
                        </button>

                        <div className="flex items-center gap-2 mb-2">
                            <span className="p-2 bg-primary_b/10 text-primary_b rounded-xl">
                                <Landmark className="w-5 h-5" />
                            </span>
                            <div>
                                <h3 className="text-base font-bold text-text_1">Initiate Corporate Sweep</h3>
                                <p className="text-xs text-text_3">Transfer platform commissions to corporate account</p>
                            </div>
                        </div>

                        {sweepSuccess ? (
                            <div className="py-8 text-center space-y-3">
                                <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                                    <CheckCircle2 className="w-6 h-6" />
                                </div>
                                <h4 className="text-sm font-bold text-text_1">Sweep Transfer Queued!</h4>
                                <p className="text-xs text-text_3">
                                    ₦{Number(sweepAmount).toLocaleString()} scheduled for dispatch to designated corporate bank.
                                </p>
                            </div>
                        ) : (
                            <form onSubmit={handleSweepSubmit} className="mt-4 space-y-4">
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 text-xs space-y-1.5">
                                    <div className="flex justify-between text-text_3">
                                        <span>Destination Bank:</span>
                                        <span className="font-bold text-text_1">Access Bank PLC</span>
                                    </div>
                                    <div className="flex justify-between text-text_3">
                                        <span>Account Number:</span>
                                        <span className="font-mono font-bold text-text_1">0123984711</span>
                                    </div>
                                    <div className="flex justify-between text-text_3">
                                        <span>Account Name:</span>
                                        <span className="font-bold text-text_1">EAZYBUKA COMMERCE LTD</span>
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-text_2 mb-1.5">
                                        Sweep Amount (NGN)
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="number"
                                            required
                                            max={8425000}
                                            value={sweepAmount}
                                            onChange={(e) => setSweepAmount(e.target.value)}
                                            placeholder="Enter amount (e.g. 5000000)"
                                            className="w-full px-3 py-2 text-sm bg-white border border-gray-200 rounded-xl focus:outline-none focus:border-primary_b font-mono"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setSweepAmount(8425000)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-primary_b bg-gray-100 hover:bg-gray-200 px-2 py-1 rounded"
                                        >
                                            MAX
                                        </button>
                                    </div>
                                    <p className="text-[11px] text-text_3 mt-1 flex items-center gap-1">
                                        <Info className="w-3 h-3" /> Max available: {formatNaira(8425000)}
                                    </p>
                                </div>

                                <div className="pt-2 flex items-center justify-end gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setIsSweepModalOpen(false)}
                                        className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-5 py-2 text-xs font-bold text-white bg-primary_b hover:bg-primary_b_dark rounded-xl transition-all shadow-sm"
                                    >
                                        Confirm & Authorize
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default CommissionWallet;
