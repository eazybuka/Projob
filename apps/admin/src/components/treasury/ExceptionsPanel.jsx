import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { CheckCircle2, Loader2 } from "lucide-react";
import { resolveLedgerException, watchExceptions } from "../../lib/treasuryApi";
import { StatusBadge, errorMessage, formatDate } from "./treasuryUtils";

/** What each kind of mismatch means, and where to start looking. */
const KIND_HELP = {
    trial_balance: "The ledger's two sides don't add up. Nothing should cause this; tell a developer.",
    stored_balance: "An account's stored balance differs from its entries: something wrote a balance outside the ledger.",
    wallet_drift: "The balance the app shows differs from the ledger wallet. Check recent edits to this wallet.",
    charge_missing_journal: "Paystack took this payment but nothing was booked. Check the payment in the app and Paystack.",
    charge_amount_mismatch: "Paystack's amount and the ledger's amount differ for this payment.",
    transfer_missing_journal: "Paystack paid this withdrawal but the app hasn't marked it paid yet.",
    transfer_unknown: "A transfer from our Paystack balance that the app didn't make (e.g. sent from the dashboard).",
    withdrawal_stuck: "This withdrawal has been at Paystack for over a day. Check its status in Paystack.",
    paystack_unreachable: "The daily check couldn't reach Paystack, so charges and transfers weren't matched.",
};

const kindLabel = (kind) => kind.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Reconciliation exceptions: open ones to work through, resolved ones for the record. */
const ExceptionsPanel = ({ onChanged }) => {
    const [status, setStatus] = useState("open");
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState(null);

    useEffect(() => {
        setLoading(true);
        return watchExceptions(status, (r) => {
            setRows(r);
            setLoading(false);
        }, (err) => {
            toast.error(errorMessage(err));
            setLoading(false);
        });
    }, [status]);

    const resolve = async (ex) => {
        const note = window.prompt("What was done about this? (kept on the record)");
        if (!note || note.trim().length < 5) {
            if (note !== null) toast.error("Say what was done, in at least 5 characters");
            return;
        }
        setBusyId(ex.id);
        try {
            await resolveLedgerException(ex.id, note.trim());
            toast.success("Marked resolved");
            onChanged?.();
        } catch (err) {
            toast.error(errorMessage(err));
        } finally {
            setBusyId(null);
        }
    };

    return (
        <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
                <h3 className="text-sm font-bold text-text_1">Reconciliation exceptions</h3>
                <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
                    {["open", "resolved"].map((s) => (
                        <button key={s} onClick={() => setStatus(s)}
                            className={`px-3 py-1 rounded-md text-xs font-semibold capitalize ${status === s ? "bg-white shadow-sm text-text_1" : "text-gray-500"}`}>
                            {s}
                        </button>
                    ))}
                </div>
            </div>

            <ul className="divide-y divide-gray-100">
                {rows.map((ex) => (
                    <li key={ex.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-start gap-3">
                        <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge status={ex.status} />
                                <span className="text-xs font-bold text-text_1">{kindLabel(ex.kind)}</span>
                                <span className="text-[10px] text-gray-400">seen {ex.seenCount || 1}× · last {formatDate(ex.lastSeenAt)}</span>
                            </div>
                            <p className="text-xs text-text_1 mt-1.5 break-words">{ex.message}</p>
                            <p className="text-[11px] text-text_3 mt-1">{KIND_HELP[ex.kind]}</p>
                            {ex.status === "resolved" && (
                                <p className="text-[11px] text-emerald-700 mt-1.5">Resolved {formatDate(ex.resolvedAt)}: {ex.resolution}</p>
                            )}
                        </div>
                        {ex.status === "open" && (
                            <button onClick={() => resolve(ex)} disabled={busyId === ex.id}
                                className="self-start inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-lg disabled:opacity-50">
                                {busyId === ex.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                                Resolve
                            </button>
                        )}
                    </li>
                ))}
                {!loading && rows.length === 0 && (
                    <li className="px-5 py-10 text-center text-xs text-text_3">
                        {status === "open" ? "No open exceptions: the last check found the ledger, wallets and Paystack in agreement." : "Nothing resolved yet."}
                    </li>
                )}
            </ul>
        </div>
    );
};

export default ExceptionsPanel;
