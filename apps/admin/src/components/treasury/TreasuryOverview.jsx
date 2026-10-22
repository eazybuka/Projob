import { AlertCircle, ArrowUpRight, Building2, CheckCircle2, CreditCard, Landmark, Send, ShieldAlert, Wallet } from "lucide-react";
import { PLATFORM_ACCOUNTS, formatDate, formatKobo, formatNaira } from "./treasuryUtils";

// Written out in full so Tailwind keeps these classes.
const TONES = {
    amber: "bg-amber-50 text-amber-600",
    emerald: "bg-emerald-50 text-emerald-600",
    blue: "bg-blue-50 text-blue-600",
    purple: "bg-purple-50 text-purple-600",
};

const StatCard = ({ icon: Icon, label, value, hint, tone, onOpen }) => (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm flex flex-col">
        <div className="flex items-center gap-2">
            <span className={`p-2 rounded-lg ${TONES[tone]}`}>
                <Icon className="w-4 h-4" />
            </span>
            <span className="text-xs font-semibold text-text_3">{label}</span>
        </div>
        <p className="text-2xl font-bold tracking-tight text-text_1 mt-4">{value}</p>
        {hint && <p className="text-[11px] text-text_3 mt-1">{hint}</p>}
        {onOpen && (
            <button onClick={onOpen} className="mt-auto pt-4 self-start text-xs font-semibold text-primary_b hover:underline inline-flex items-center gap-1">
                Open <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
        )}
    </div>
);

/** The Treasury overview: every figure is read from the ledger by getTreasuryOverview. */
const TreasuryOverview = ({ summary, setActiveTab }) => {
    if (!summary) return null;
    const { platform, paystack, trialBalance } = summary;

    return (
        <div className="space-y-6">
            {/* Books balance + Paystack */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className={`rounded-2xl p-5 border shadow-sm ${trialBalance.balanced ? "bg-emerald-50 border-emerald-200" : "bg-red-50 border-red-200"}`}>
                    <div className="flex items-center gap-2">
                        {trialBalance.balanced
                            ? <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                            : <AlertCircle className="w-5 h-5 text-red-600" />}
                        <h3 className={`text-sm font-bold ${trialBalance.balanced ? "text-emerald-800" : "text-red-800"}`}>
                            {trialBalance.balanced ? "The books balance" : "The books do not balance"}
                        </h3>
                    </div>
                    <p className="text-xs text-text_3 mt-2">
                        Assets and expenses {formatKobo(trialBalance.debitNormalKobo)} · liabilities, revenue and equity {formatKobo(trialBalance.creditNormalKobo)}
                    </p>
                    <p className="text-[11px] text-text_3 mt-1">As of {formatDate(summary.generatedAt)}</p>
                </div>

                <div className="rounded-2xl p-5 border border-gray-200 bg-white shadow-sm">
                    <div className="flex items-center gap-2">
                        <CreditCard className="w-5 h-5 text-primary_b" />
                        <h3 className="text-sm font-bold text-text_1">Money at Paystack</h3>
                    </div>
                    <div className="grid grid-cols-3 gap-3 mt-3 text-xs">
                        <div>
                            <p className="text-text_3">Ledger says</p>
                            <p className="font-bold text-text_1 mt-0.5">{formatKobo(paystack.ledgerClearingKobo)}</p>
                        </div>
                        <div>
                            <p className="text-text_3">Paystack balance</p>
                            <p className="font-bold text-text_1 mt-0.5">{paystack.liveBalanceKobo === null ? "Unavailable" : formatKobo(paystack.liveBalanceKobo)}</p>
                        </div>
                        <div>
                            <p className="text-text_3">Settled to bank or unexplained</p>
                            <p className="font-bold text-text_1 mt-0.5">{paystack.differenceKobo === null ? "—" : formatKobo(paystack.differenceKobo)}</p>
                        </div>
                    </div>
                    {paystack.error && <p className="text-[11px] text-red-600 mt-2">Paystack: {paystack.error}</p>}
                    <p className="text-[11px] text-text_3 mt-2">{"Bank settlements aren't in the ledger yet, so the difference includes everything Paystack has paid out to our bank."}</p>
                </div>
            </div>

            {/* Platform money */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
                <StatCard icon={ShieldAlert} tone="amber" label={PLATFORM_ACCOUNTS.escrow.label} value={formatKobo(platform.escrow)}
                    hint="Customer money held against orders" onOpen={() => setActiveTab("escrow")} />
                <StatCard icon={Building2} tone="emerald" label={PLATFORM_ACCOUNTS.commissionRevenue.label} value={formatKobo(platform.commissionRevenue)}
                    hint={`VAT owed to FIRS: ${formatKobo(platform.vatPayable)}`} onOpen={() => setActiveTab("commission")} />
                <StatCard icon={Wallet} tone="blue" label="Customer and provider wallets" value={formatKobo(summary.userWalletsKobo)}
                    hint={`Provider earnings on 48-hour hold: ${formatKobo(summary.providerPendingKobo)}`} />
                <StatCard icon={Send} tone="purple" label="Withdrawals waiting for an admin" value={summary.withdrawalsAwaitingAdmin.count}
                    hint={formatNaira(summary.withdrawalsAwaitingAdmin.amountNaira)} onOpen={() => setActiveTab("payouts")} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
                    <h3 className="text-sm font-bold text-text_1 px-5 py-4 border-b border-gray-100">Platform accounts</h3>
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <tbody className="divide-y divide-gray-100">
                                {Object.entries(PLATFORM_ACCOUNTS).map(([code, { label, accountId }]) => (
                                    <tr key={code}>
                                        <td className="px-5 py-2.5 text-text_1 font-medium">{label}</td>
                                        <td className="px-3 py-2.5 text-[10px] text-gray-400 font-mono">{accountId}</td>
                                        <td className="px-5 py-2.5 text-right font-semibold text-text_1 whitespace-nowrap">{formatKobo(platform[code])}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div className={`rounded-2xl p-5 border shadow-sm ${summary.openExceptions ? "bg-red-50 border-red-200" : "bg-white border-gray-200"}`}>
                    <div className="flex items-center gap-2">
                        <Landmark className={`w-5 h-5 ${summary.openExceptions ? "text-red-600" : "text-primary_b"}`} />
                        <h3 className="text-sm font-bold text-text_1">Reconciliation</h3>
                    </div>
                    <p className="text-3xl font-bold text-text_1 mt-3">{summary.openExceptions}</p>
                    <p className="text-xs text-text_3 mt-1">open exception{summary.openExceptions === 1 ? "" : "s"} from the daily check (03:00 Lagos)</p>
                    <button onClick={() => setActiveTab("exceptions")} className="mt-4 text-xs font-semibold text-primary_b hover:underline inline-flex items-center gap-1">
                        Review <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>
        </div>
    );
};

export default TreasuryOverview;
