import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Check, Loader2, X } from "lucide-react";
import { updateWithdrawalStatus } from "../../lib/services";
import { watchWithdrawals } from "../../lib/treasuryApi";
import { StatusBadge, errorMessage, formatDate, formatNaira } from "./treasuryUtils";

const WAITING = ["pending", "transfer_error", "awaiting_otp"];
const AT_PAYSTACK = ["processing", "approved"];
const FINISHED = ["completed", "failed", "reversed", "rejected"];

const millis = (w) => w.updatedAt?.toMillis?.() || w.createdAt?.toMillis?.() || 0;
const byNewest = (rows) => [...rows].sort((a, b) => millis(b) - millis(a));

const WithdrawalTable = ({ title, rows, actions, emptyText }) => (
    <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
        <h3 className="text-sm font-bold text-text_1 px-5 py-4 border-b border-gray-100">
            {title} <span className="text-text_3 font-medium">({rows.length})</span>
        </h3>
        <div className="overflow-x-auto">
            <table className="w-full text-xs">
                <thead className="bg-gray-50 text-[10px] uppercase tracking-wider text-gray-500">
                    <tr>
                        <th className="text-left font-semibold px-5 py-2.5">Provider</th>
                        <th className="text-left font-semibold px-3 py-2.5">Bank</th>
                        <th className="text-right font-semibold px-3 py-2.5">Amount</th>
                        <th className="text-left font-semibold px-3 py-2.5">Requested</th>
                        <th className="text-left font-semibold px-3 py-2.5">Status</th>
                        {actions && <th className="text-right font-semibold px-5 py-2.5">Action</th>}
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                    {rows.map((w) => (
                        <tr key={w.id} className="align-top">
                            <td className="px-5 py-2.5">
                                <p className="font-medium text-text_1">{w.userName || w.userId}</p>
                                <p className="text-[10px] text-gray-400">{w.userEmail || w.id}</p>
                            </td>
                            <td className="px-3 py-2.5 text-text_3">
                                {w.bankDetails?.bankName || "—"}
                                {w.bankDetails?.accountNumber && <span> •••• {String(w.bankDetails.accountNumber).slice(-4)}</span>}
                                {w.bankDetails?.accountName && <p className="text-[10px] text-gray-400">{w.bankDetails.accountName}</p>}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-text_1 whitespace-nowrap">{formatNaira(w.amount)}</td>
                            <td className="px-3 py-2.5 text-text_3 whitespace-nowrap">{formatDate(w.createdAt)}</td>
                            <td className="px-3 py-2.5">
                                <StatusBadge status={w.status} />
                                {(w.transferError || w.rejectionReason || w.approvalReason) && (
                                    <p className="text-[10px] text-gray-500 mt-1 max-w-[220px]">{w.transferError || w.rejectionReason || w.approvalReason}</p>
                                )}
                            </td>
                            {actions && <td className="px-5 py-2.5 text-right whitespace-nowrap">{actions(w)}</td>}
                        </tr>
                    ))}
                    {rows.length === 0 && (
                        <tr><td colSpan={actions ? 6 : 5} className="px-5 py-8 text-center text-text_3">{emptyText}</td></tr>
                    )}
                </tbody>
            </table>
        </div>
    </div>
);

/** Withdrawal approval queue: live lists of what needs an admin, what's at Paystack, and what finished. */
const ProviderPayoutWallet = ({ onChanged }) => {
    const [waiting, setWaiting] = useState([]);
    const [atPaystack, setAtPaystack] = useState([]);
    const [finished, setFinished] = useState([]);
    const [busyId, setBusyId] = useState(null);

    useEffect(() => {
        const onError = (err) => toast.error(errorMessage(err));
        const unsubs = [
            watchWithdrawals(WAITING, (rows) => setWaiting(byNewest(rows)), onError),
            watchWithdrawals(AT_PAYSTACK, (rows) => setAtPaystack(byNewest(rows)), onError),
            watchWithdrawals(FINISHED, (rows) => setFinished(byNewest(rows).slice(0, 25)), onError),
        ];
        return () => unsubs.forEach((u) => u());
    }, []);

    const decide = async (w, approve) => {
        let note = "";
        if (!approve) {
            note = window.prompt(`Reason for rejecting ${formatNaira(w.amount)} to ${w.userName || w.userId}? The money goes back to their wallet.`) || "";
            if (!note.trim()) return;
        } else if (!window.confirm(`Send ${formatNaira(w.amount)} to ${w.userName || w.userId} through Paystack now?`)) {
            return;
        }
        setBusyId(w.id);
        try {
            await updateWithdrawalStatus(w.userId, w.id, approve ? "approved" : "rejected", note);
            toast.success(approve ? "Approved and sent to Paystack" : "Rejected; the money is back in their wallet");
            onChanged?.();
        } catch (err) {
            toast.error(errorMessage(err));
        } finally {
            setBusyId(null);
        }
    };

    const actions = (w) => {
        if (w.status === "awaiting_otp") {
            return <span className="text-[10px] text-orange-700">Turn off transfer OTP in Paystack, then finalise it there</span>;
        }
        const busy = busyId === w.id;
        return (
            <div className="inline-flex gap-1.5">
                <button onClick={() => decide(w, true)} disabled={busy}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 rounded-lg disabled:opacity-50">
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    {w.status === "transfer_error" ? "Retry" : "Approve"}
                </button>
                <button onClick={() => decide(w, false)} disabled={busy}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 px-2.5 py-1.5 rounded-lg disabled:opacity-50">
                    <X className="w-3.5 h-3.5" /> Reject
                </button>
            </div>
        );
    };

    return (
        <div className="space-y-6">
            <WithdrawalTable title="Waiting for an admin" rows={waiting} actions={actions} emptyText="Nothing waiting. Withdrawals under the auto-approve limit go straight to Paystack." />
            <WithdrawalTable title="At Paystack" rows={atPaystack} emptyText="No transfers in progress." />
            <WithdrawalTable title="Recently finished" rows={finished} emptyText="No finished withdrawals yet." />
        </div>
    );
};

export default ProviderPayoutWallet;
