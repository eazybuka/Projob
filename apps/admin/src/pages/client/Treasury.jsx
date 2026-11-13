import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, Building2, DatabaseZap, LayoutDashboard, Loader2, RefreshCcw, Scale, Send, ShieldAlert } from "lucide-react";
import TreasuryOverview from "../../components/treasury/TreasuryOverview";
import ProviderPayoutWallet from "../../components/treasury/ProviderPayoutWallet";
import ExceptionsPanel from "../../components/treasury/ExceptionsPanel";
import AdjustmentsPanel from "../../components/treasury/AdjustmentsPanel";
import LedgerEntries from "../../components/treasury/LedgerEntries";
import { PLATFORM_ACCOUNTS, errorMessage } from "../../components/treasury/treasuryUtils";
import { fetchTreasuryOverview, runIndexBackfill, runReconciliationNow } from "../../lib/treasuryApi";

const TABS = [
    { id: "overview", label: "Overview", icon: LayoutDashboard, description: "Every figure is read from the ledger" },
    { id: "payouts", label: "Provider Payouts", icon: Send, description: "Withdrawals waiting for an admin, at Paystack, and finished" },
    { id: "exceptions", label: "Exceptions", icon: AlertTriangle, description: "Mismatches found by the daily reconciliation" },
    { id: "adjustments", label: "Adjustments", icon: Scale, description: "Manual corrections: one admin proposes, a different admin approves" },
    { id: "commission", label: "Commission", icon: Building2, description: "Platform revenue, entry by entry" },
    { id: "escrow", label: "Escrow", icon: ShieldAlert, description: "Customer money held against orders, entry by entry" },
];

const Treasury = () => {
    const [activeTab, setActiveTab] = useState("overview");
    const [summary, setSummary] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reconciling, setReconciling] = useState(false);
    const [indexing, setIndexing] = useState(false);

    const loadSummary = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            setSummary(await fetchTreasuryOverview());
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadSummary();
    }, [loadSummary]);

    const reconcile = async () => {
        setReconciling(true);
        try {
            const report = await runReconciliationNow();
            const found = Object.values(report.exceptions || {}).reduce((a, b) => a + b, 0);
            if (found === 0) toast.success("Reconciled: the ledger, wallets and Paystack agree");
            else toast(`${found} mismatch${found === 1 ? "" : "es"} found, ${report.newExceptions} new`, { icon: "⚠️" });
            await loadSummary();
            if (found > 0) setActiveTab("exceptions");
        } catch (err) {
            toast.error(errorMessage(err));
        } finally {
            setReconciling(false);
        }
    };

    // Search, matching and the expert directory read index fields that triggers keep up
    // to date; this fills them on documents written before those triggers existed.
    const rebuildIndexes = async () => {
        if (!window.confirm("Rebuild search and matching indexes and public provider profiles? This reads every expert, provider and product once and can take a few minutes.")) return;
        setIndexing(true);
        try {
            const r = await runIndexBackfill();
            const n = (part) => (part ? `${part.updated} of ${part.scanned}` : "0");
            const profiles = r.publicProfiles ? `${r.publicProfiles.written} of ${r.publicProfiles.scanned}` : "0";
            toast.success(`Indexes rebuilt. Updated experts ${n(r.experts)}, users ${n(r.providers)}, products ${n(r.products)}, public profiles ${profiles}.`, { duration: 8000 });
        } catch (err) {
            toast.error(errorMessage(err));
        } finally {
            setIndexing(false);
        }
    };

    return (
        <div className="pb-12">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
                <div>
                    <div className="flex items-center gap-2 mb-1">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-600 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
                            <span className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-pulse" />
                            Live
                        </span>
                        <span className="text-[10px] text-gray-400 font-medium">From the ledger · Paystack balance fetched live</span>
                    </div>
                    <h1 className="text-xl font-bold text-text_1 tracking-tight">Platform Treasury</h1>
                    <p className="text-sm text-text_3 mt-0.5">Balances, payouts, reconciliation and adjustments</p>
                </div>
                <div className="flex items-center gap-2">
                    <button onClick={loadSummary} disabled={loading}
                        className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600 bg-white border border-gray-200 hover:border-gray-300 hover:bg-gray-50 px-3.5 py-2 rounded-lg transition-all shadow-sm disabled:opacity-50">
                        <RefreshCcw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
                    </button>
                    <button id="rebuild-indexes-btn" onClick={rebuildIndexes} disabled={indexing}
                        title="Fill search and matching index fields on existing experts, providers and products"
                        className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600 bg-white border border-gray-200 hover:border-gray-300 hover:bg-gray-50 px-3.5 py-2 rounded-lg transition-all shadow-sm disabled:opacity-50">
                        {indexing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DatabaseZap className="w-3.5 h-3.5" />}
                        {indexing ? "Rebuilding…" : "Rebuild Indexes"}
                    </button>
                    <button id="treasury-reconcile-btn" onClick={reconcile} disabled={reconciling}
                        className="inline-flex items-center gap-2 text-xs font-semibold text-white bg-primary_b hover:bg-primary_b_dark px-3.5 py-2 rounded-lg transition-all shadow-sm disabled:opacity-60">
                        {reconciling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scale className="w-3.5 h-3.5" />}
                        {reconciling ? "Reconciling…" : "Reconcile Now"}
                    </button>
                </div>
            </div>

            <div className="flex gap-1.5 bg-white border border-gray-200 p-1.5 rounded-xl shadow-sm mb-6 overflow-x-auto">
                {TABS.map(({ id, label, icon: Icon }) => {
                    const isActive = activeTab === id;
                    const count = id === "exceptions" ? summary?.openExceptions : id === "payouts" ? summary?.withdrawalsAwaitingAdmin?.count : 0;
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
                            {count > 0 && (
                                <span className={`text-[10px] px-1.5 rounded-full ${isActive ? "bg-white/20" : "bg-red-100 text-red-700"}`}>{count}</span>
                            )}
                        </button>
                    );
                })}
            </div>

            <div className="mb-5 text-xs text-text_3 flex items-center gap-2">
                <span className="w-1 h-1 bg-primary_b rounded-full" />
                {TABS.find((t) => t.id === activeTab)?.description}
            </div>

            {activeTab === "overview" && (
                <>
                    {error && <p className="mb-4 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">{error}</p>}
                    {loading && !summary && <p className="text-xs text-text_3 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Reading the ledger…</p>}
                    <TreasuryOverview summary={summary} setActiveTab={setActiveTab} />
                </>
            )}
            {activeTab === "payouts" && <ProviderPayoutWallet onChanged={loadSummary} />}
            {activeTab === "exceptions" && <ExceptionsPanel onChanged={loadSummary} />}
            {activeTab === "adjustments" && <AdjustmentsPanel onChanged={loadSummary} />}
            {activeTab === "commission" && (
                <LedgerEntries key="commission" accountId={PLATFORM_ACCOUNTS.commissionRevenue.accountId} title={PLATFORM_ACCOUNTS.commissionRevenue.label} />
            )}
            {activeTab === "escrow" && (
                <LedgerEntries key="escrow" accountId={PLATFORM_ACCOUNTS.escrow.accountId} title={PLATFORM_ACCOUNTS.escrow.label} />
            )}
        </div>
    );
};

export default Treasury;
