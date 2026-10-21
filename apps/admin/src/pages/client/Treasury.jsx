import { useState } from "react";
import TreasuryOverview from "../../components/treasury/TreasuryOverview";
import CommissionWallet from "../../components/treasury/CommissionWallet";
import DisputeWallet from "../../components/treasury/DisputeWallet";
import ProviderPayoutWallet from "../../components/treasury/ProviderPayoutWallet";
import { Building2, ShieldAlert, Send, LayoutDashboard } from "lucide-react";

const TABS = [
    { id: "overview", label: "Treasury Overview", icon: LayoutDashboard, description: "Platform-wide financial snapshot" },
    { id: "commission", label: "Commission Wallet", icon: Building2, description: "Platform revenue and fee collection" },
    { id: "dispute", label: "Dispute Reserve", icon: ShieldAlert, description: "Escrowed and held dispute funds" },
    { id: "payout", label: "Provider Payouts", icon: Send, description: "Outgoing provider settlements" },
];

const Treasury = () => {
    const [activeTab, setActiveTab] = useState("overview");

    return (
        <div className="pb-12">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
                <div>
                    <div className="flex items-center gap-2 mb-1">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-600 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
                            <span className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-pulse" />
                            Live
                        </span>
                        <span className="text-[10px] text-gray-400 font-medium">Powered by Paystack</span>
                    </div>
                    <h1 className="text-xl font-bold text-text_1 tracking-tight">Platform Treasury</h1>
                    <p className="text-sm text-text_3 mt-0.5">Manage platform wallets, settlements and fund flows</p>
                </div>
                <div className="flex items-center gap-2">
                    <button id="treasury-export-btn" className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600 bg-white border border-gray-200 hover:border-gray-300 hover:bg-gray-50 px-3.5 py-2 rounded-lg transition-all shadow-sm">
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                        Export Report
                    </button>
                    <button id="treasury-reconcile-btn" className="inline-flex items-center gap-2 text-xs font-semibold text-white bg-primary_b hover:bg-primary_b_dark px-3.5 py-2 rounded-lg transition-all shadow-sm">
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                        Reconcile Now
                    </button>
                </div>
            </div>

            <div className="flex gap-1.5 bg-white border border-gray-200 p-1.5 rounded-xl shadow-sm mb-6 overflow-x-auto">
                {TABS.map(({ id, label, icon: Icon }) => {
                    const isActive = activeTab === id;
                    return (
                        <button
                            key={id}
                            id={`treasury-tab-${id}`}
                            onClick={() => setActiveTab(id)}
                            className={`flex items-center gap-2.5 px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all flex-shrink-0 ${
                                isActive
                                    ? "bg-primary_b text-white shadow-sm"
                                    : "text-gray-500 hover:text-gray-800 hover:bg-gray-50"
                            }`}
                        >
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span>{label}</span>
                        </button>
                    );
                })}
            </div>

            <div className="mb-5 text-xs text-text_3 flex items-center gap-2">
                <span className="w-1 h-1 bg-primary_b rounded-full" />
                {TABS.find((t) => t.id === activeTab)?.description}
            </div>

            {activeTab === "overview" && <TreasuryOverview setActiveTab={setActiveTab} />}
            {activeTab === "commission" && <CommissionWallet />}
            {activeTab === "dispute" && <DisputeWallet />}
            {activeTab === "payout" && <ProviderPayoutWallet />}
        </div>
    );
};

export default Treasury;
