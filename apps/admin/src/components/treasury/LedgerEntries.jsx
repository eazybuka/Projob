import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, RefreshCcw } from "lucide-react";
import { fetchLedgerEntries } from "../../lib/treasuryApi";
import { accountLabel, errorMessage, formatDate, formatKobo } from "./treasuryUtils";

/**
 * One account's ledger history (accountId), or everything a user owns (ownerId),
 * newest first, 25 at a time. Amounts are signed in the account's own terms:
 * + means the balance went up.
 */
const LedgerEntries = ({ accountId, ownerId, title = "Ledger entries" }) => {
    const [entries, setEntries] = useState([]);
    const [balances, setBalances] = useState({});
    const [cursor, setCursor] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const load = useCallback(async (startAfter) => {
        setLoading(true);
        setError("");
        try {
            const page = await fetchLedgerEntries({ accountId, ownerId, startAfter });
            setBalances(page.balances || {});
            setEntries((prev) => (startAfter ? [...prev, ...page.entries] : page.entries));
            setCursor(page.nextCursor);
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setLoading(false);
        }
    }, [accountId, ownerId]);

    useEffect(() => {
        load();
    }, [load]);

    return (
        <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
                <div>
                    <h3 className="text-sm font-bold text-text_1">{title}</h3>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                        {Object.entries(balances).map(([id, kobo]) => (
                            <span key={id} className="text-xs text-text_3">
                                {accountLabel(id)}: <span className="font-semibold text-text_1">{formatKobo(kobo)}</span>
                            </span>
                        ))}
                    </div>
                </div>
                <button
                    onClick={() => load()}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 px-3 py-1.5 rounded-lg disabled:opacity-50"
                >
                    <RefreshCcw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
                </button>
            </div>

            {error && <p className="px-5 py-3 text-xs text-red-600 bg-red-50 border-b border-red-100">{error}</p>}

            <div className="overflow-x-auto">
                <table className="w-full text-xs">
                    <thead className="bg-gray-50 text-[10px] uppercase tracking-wider text-gray-500">
                        <tr>
                            <th className="text-left font-semibold px-5 py-2.5">When</th>
                            <th className="text-left font-semibold px-3 py-2.5">What</th>
                            {ownerId && <th className="text-left font-semibold px-3 py-2.5">Account</th>}
                            <th className="text-right font-semibold px-3 py-2.5">Amount</th>
                            <th className="text-right font-semibold px-5 py-2.5">Balance after</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {entries.map((e) => (
                            <tr key={e.id} className="hover:bg-gray-50/60">
                                <td className="px-5 py-2.5 whitespace-nowrap text-text_3">{formatDate(e.createdAt)}</td>
                                <td className="px-3 py-2.5">
                                    <p className="font-medium text-text_1">{e.description}</p>
                                    <p className="text-[10px] text-gray-400 font-mono">{e.journalId}</p>
                                </td>
                                {ownerId && <td className="px-3 py-2.5 text-text_3 whitespace-nowrap">{accountLabel(e.accountId)}</td>}
                                <td className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap ${e.deltaKobo >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                                    <span className="inline-flex items-center gap-1">
                                        {e.deltaKobo >= 0 ? <ArrowDownLeft className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                                        {formatKobo(Math.abs(e.deltaKobo))}
                                    </span>
                                </td>
                                <td className="px-5 py-2.5 text-right text-text_3 whitespace-nowrap">
                                    {e.balanceAfterKobo === null ? "—" : formatKobo(e.balanceAfterKobo)}
                                </td>
                            </tr>
                        ))}
                        {!loading && entries.length === 0 && !error && (
                            <tr><td colSpan={5} className="px-5 py-8 text-center text-text_3">No ledger entries yet.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>

            {cursor && (
                <div className="px-5 py-3 border-t border-gray-100 text-center">
                    <button onClick={() => load(cursor)} disabled={loading} className="text-xs font-semibold text-primary_b hover:underline disabled:opacity-50">
                        {loading ? "Loading…" : "Load older entries"}
                    </button>
                </div>
            )}
        </div>
    );
};

export default LedgerEntries;
