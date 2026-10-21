import React, { useState } from "react";
import { 
    ShieldAlert, 
    AlertTriangle, 
    CheckCircle2, 
    Clock, 
    User, 
    ArrowRight, 
    Search, 
    Filter, 
    FileText, 
    RotateCcw, 
    Check, 
    X,
    Eye,
    Scale
} from "lucide-react";
import { formatNaira, StatusBadge, MOCK_DISPUTE_TXN } from "./treasuryUtils";

const DisputeWallet = () => {
    const [searchTerm, setSearchTerm] = useState("");
    const [selectedClaim, setSelectedClaim] = useState(null);
    const [actionMessage, setActionMessage] = useState("");

    const disputeList = [
        {
            id: "DSP-88210",
            orderId: "#ORD-8801",
            buyer: "John Adeyemi",
            provider: "Chef Kemi Catering",
            service: "Wedding Banquet Catering",
            amount: 25000,
            date: "2026-10-18",
            deadline: "22h remaining",
            reason: "Provider did not deliver 3 menu items listed in contract",
            status: "held",
            evidenceCount: 3,
            paystackDisputeId: "DPS_991820"
        },
        {
            id: "DSP-88194",
            orderId: "#ORD-8742",
            buyer: "Amaka Okonkwo",
            provider: "Lagos Tech & Media",
            service: "Photography & Videography",
            amount: 45000,
            date: "2026-10-16",
            deadline: "4h remaining",
            reason: "Late arrival and delayed raw video upload",
            status: "held",
            evidenceCount: 5,
            paystackDisputeId: "DPS_991754"
        },
        {
            id: "DSP-88012",
            orderId: "#ORD-8620",
            buyer: "Emeka Eze",
            provider: "Masterclass Pro Academy",
            service: "Certified Baking Masterclass",
            amount: 19500,
            date: "2026-10-10",
            deadline: "Expired - Awaiting Admin Ruling",
            reason: "Video links in module 3 were corrupted and unresponsive",
            status: "held",
            evidenceCount: 2,
            paystackDisputeId: "DPS_991410"
        }
    ];

    const handleResolve = (type) => {
        setActionMessage(`Dispute successfully resolved with action: ${type}`);
        setTimeout(() => {
            setActionMessage("");
            setSelectedClaim(null);
        }, 2000);
    };

    return (
        <div className="space-y-6">
            {/* Top Metrics Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Quarantined Dispute Funds</p>
                    <h3 className="text-2xl font-bold text-amber-600 mt-1 tracking-tight">{formatNaira(1240000)}</h3>
                    <p className="text-[11px] text-amber-700 font-semibold mt-1">Held in secure escrow vault</p>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Active Claims</p>
                    <h3 className="text-2xl font-bold text-text_1 mt-1 tracking-tight">3 Pending</h3>
                    <p className="text-[11px] text-rose-600 font-semibold mt-1">1 claim nearing 24h Paystack SLA</p>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Refunded to Buyers (Month)</p>
                    <h3 className="text-2xl font-bold text-text_1 mt-1 tracking-tight">{formatNaira(380000)}</h3>
                    <p className="text-[11px] text-text_3 mt-1">14 claims returned post-investigation</p>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                    <p className="text-xs text-text_3 font-medium">Released to Providers (Month)</p>
                    <h3 className="text-2xl font-bold text-emerald-600 mt-1 tracking-tight">{formatNaira(860000)}</h3>
                    <p className="text-[11px] text-emerald-700 font-semibold mt-1">Disputes ruled in favor of provider</p>
                </div>
            </div>

            {/* Main Dispute Queue & Inspector */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Active Dispute List */}
                <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="p-5 border-b border-gray-100 flex items-center justify-between">
                        <div>
                            <h3 className="text-sm font-bold text-text_1">Disputed Funds Ledger</h3>
                            <p className="text-xs text-text_3">Transactions frozen pending evidence arbitration</p>
                        </div>
                        <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-200 font-bold px-2 py-1 rounded-full">
                            Paystack SLA Active
                        </span>
                    </div>

                    <div className="divide-y divide-gray-100">
                        {disputeList.map((dsp) => (
                            <div 
                                key={dsp.id} 
                                onClick={() => setSelectedClaim(dsp)}
                                className={`p-4 hover:bg-slate-50/80 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                    selectedClaim?.id === dsp.id ? "bg-amber-50/40 border-l-4 border-l-amber-500" : ""
                                }`}
                            >
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-mono font-bold text-primary_b">{dsp.id}</span>
                                        <span className="text-[10px] text-gray-400">•</span>
                                        <span className="text-xs font-semibold text-text_1">{dsp.service}</span>
                                        <span className="text-[10px] bg-rose-50 text-rose-700 px-1.5 py-0.5 rounded font-bold">
                                            {dsp.deadline}
                                        </span>
                                    </div>
                                    <p className="text-xs text-text_3">
                                        Buyer: <strong className="text-text_2">{dsp.buyer}</strong> vs Provider: <strong className="text-text_2">{dsp.provider}</strong>
                                    </p>
                                    <p className="text-[11px] text-gray-500 italic line-clamp-1">"{dsp.reason}"</p>
                                </div>

                                <div className="text-right shrink-0">
                                    <p className="text-sm font-bold text-amber-600">{formatNaira(dsp.amount)}</p>
                                    <button 
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedClaim(dsp);
                                        }}
                                        className="mt-1 text-xs font-semibold text-primary_b hover:underline inline-flex items-center gap-1"
                                    >
                                        Arbitrate <Eye className="w-3 h-3" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Dispute Resolution Workbench Drawer */}
                <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                        <div className="flex items-center gap-2">
                            <Scale className="w-4 h-4 text-primary_b" />
                            <h3 className="text-sm font-bold text-text_1">Resolution Workbench</h3>
                        </div>
                        {selectedClaim && (
                            <span className="text-xs font-mono font-bold text-amber-600">
                                {formatNaira(selectedClaim.amount)}
                            </span>
                        )}
                    </div>

                    {actionMessage && (
                        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-semibold flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            {actionMessage}
                        </div>
                    )}

                    {selectedClaim ? (
                        <div className="space-y-4 text-xs">
                            <div className="bg-gray-50 p-3 rounded-xl border border-gray-100 space-y-1.5">
                                <div className="flex justify-between">
                                    <span className="text-text_3">Claim ID:</span>
                                    <span className="font-mono font-bold text-text_1">{selectedClaim.id}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-text_3">Paystack Dispute Ref:</span>
                                    <span className="font-mono text-text_1">{selectedClaim.paystackDisputeId}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-text_3">Order Number:</span>
                                    <span className="font-semibold text-text_1">{selectedClaim.orderId}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-text_3">Complainant:</span>
                                    <span className="font-semibold text-text_1">{selectedClaim.buyer}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-text_3">Merchant/Provider:</span>
                                    <span className="font-semibold text-text_1">{selectedClaim.provider}</span>
                                </div>
                            </div>

                            <div>
                                <h4 className="font-bold text-text_1 mb-1">Customer Statement:</h4>
                                <div className="p-2.5 bg-gray-50 rounded-lg text-text_2 border border-gray-100 italic leading-relaxed">
                                    "{selectedClaim.reason}"
                                </div>
                            </div>

                            <div>
                                <h4 className="font-bold text-text_1 mb-1">Uploaded Evidence:</h4>
                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between p-2 rounded-lg bg-gray-50 border border-gray-100 hover:bg-gray-100 cursor-pointer">
                                        <span className="flex items-center gap-1.5 text-text_2 font-medium">
                                            <FileText className="w-3.5 h-3.5 text-primary_b" /> contract_deliverables.pdf
                                        </span>
                                        <span className="text-[10px] text-text_3">1.2 MB</span>
                                    </div>
                                    <div className="flex items-center justify-between p-2 rounded-lg bg-gray-50 border border-gray-100 hover:bg-gray-100 cursor-pointer">
                                        <span className="flex items-center gap-1.5 text-text_2 font-medium">
                                            <FileText className="w-3.5 h-3.5 text-primary_b" /> chat_transcript_whatsapp.png
                                        </span>
                                        <span className="text-[10px] text-text_3">480 KB</span>
                                    </div>
                                </div>
                            </div>

                            <div className="pt-2 border-t border-gray-100 space-y-2">
                                <h4 className="font-bold text-text_1">Execute Final Ruling:</h4>
                                <button
                                    onClick={() => handleResolve("100% Refund to Buyer")}
                                    className="w-full py-2.5 px-3 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-sm"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" /> Full Refund to Buyer
                                </button>
                                <button
                                    onClick={() => handleResolve("Release 100% to Provider")}
                                    className="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-sm"
                                >
                                    <Check className="w-3.5 h-3.5" /> Dismiss & Award to Provider
                                </button>
                                <button
                                    onClick={() => handleResolve("50/50 Split Compromise")}
                                    className="w-full py-2 px-3 bg-gray-100 hover:bg-gray-200 text-text_1 font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-all"
                                >
                                    <Scale className="w-3.5 h-3.5" /> 50% Compromise Split
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="py-12 text-center text-text_3 space-y-2">
                            <Scale className="w-10 h-10 mx-auto text-gray-300" />
                            <p className="text-xs">Select any disputed transaction to inspect evidence and execute resolution.</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default DisputeWallet;
