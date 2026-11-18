import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { httpsCallable } from "firebase/functions";
import { Loader2, RefreshCcw, Trash2 } from "lucide-react";
import { functions } from "../../config/firebase";

// Account deletion requests (BUG-069, NDPA 2023). Customers and sellers ask from Settings; each
// must be completed (or rejected, with the reason) within 30 days. "Complete" erases the
// person's personal data and keeps the financial records the law requires, and it is refused
// while money or an order is still outstanding (functions/src/account-deletion.ts).
const call = async (name, data = {}) => (await httpsCallable(functions, name)(data)).data;
const date = (ms) => (ms ? new Date(ms).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "—");
const daysLeft = (ms) => Math.ceil((ms - Date.now()) / 86_400_000);

export default function AccountDeletions() {
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState("");
    const [rejecting, setRejecting] = useState(null);
    const [reason, setReason] = useState("");

    const load = useCallback(async () => {
        setLoading(true);
        try {
            setRows((await call("listAccountDeletions")).requests || []);
        } catch (err) {
            console.error("listAccountDeletions failed:", err);
            toast.error(err?.message || "Could not load deletion requests");
        } finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => { load(); }, [load]);

    const complete = async (row) => {
        if (!window.confirm(`Delete ${row.email || row.uid}'s account and erase their personal data? This can't be undone.`)) return;
        setBusy(row.uid);
        try {
            await call("processAccountDeletion", { uid: row.uid, action: "complete" });
            toast.success("Account deleted; the person has been emailed");
            await load();
        } catch (err) {
            toast.error(err?.message || "Could not delete the account");
        } finally {
            setBusy("");
        }
    };
    const reject = async () => {
        if (!reason.trim()) return toast.error("Say why, so we can tell the person");
        setBusy(rejecting.uid);
        try {
            await call("processAccountDeletion", { uid: rejecting.uid, action: "reject", note: reason.trim() });
            toast.success("Request rejected; the person has been emailed");
            setRejecting(null);
            setReason("");
            await load();
        } catch (err) {
            toast.error(err?.message || "Could not reject the request");
        } finally {
            setBusy("");
        }
    };

    const pending = rows.filter((r) => r.status === "pending");
    const done = rows.filter((r) => r.status !== "pending");

    return (
        <div className="p-4 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900">Account deletions</h1>
                    <p className="text-sm text-gray-500 mt-1 max-w-2xl">
                        Requests to delete an account. Under the NDPA each must be completed, or rejected with the reason, within 30 days.
                        Settle anything listed under &ldquo;Before deleting&rdquo; first (pay out or refund the wallet, finish the order).
                    </p>
                </div>
                <button onClick={load} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-gray-50">
                    <RefreshCcw className="h-4 w-4" /> Refresh
                </button>
            </div>

            {loading ? (
                <div className="flex items-center gap-2 text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading requests…</div>
            ) : pending.length === 0 ? (
                <p className="rounded-xl border bg-white p-6 text-sm text-gray-500">No open deletion requests.</p>
            ) : (
                <div className="space-y-3">
                    {pending.map((r) => {
                        const left = daysLeft(r.respondBy);
                        return (
                            <div key={r.uid} className="rounded-xl border bg-white p-4 space-y-3" data-testid="deletion-request">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                        <p className="font-semibold text-gray-900">{r.email || r.uid}</p>
                                        <p className="text-xs text-gray-500">{r.role || "client"} · requested {date(r.requestedAt)} · {r.reason ? `reason: ${r.reason.replace(/_/g, " ")}` : "no reason given"}</p>
                                    </div>
                                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${left <= 7 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>
                                        Due {date(r.respondBy)} ({left > 0 ? `${left} days left` : "overdue"})
                                    </span>
                                </div>
                                {r.blockers.length > 0 ? (
                                    <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                                        <p className="font-semibold">Before deleting</p>
                                        <ul className="list-disc pl-5 mt-1">{r.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                                    </div>
                                ) : (
                                    <p className="text-sm text-green-700">Nothing outstanding: ready to delete.</p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                    <button
                                        onClick={() => complete(r)}
                                        disabled={!!busy || r.blockers.length > 0}
                                        className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                                    >
                                        {busy === r.uid ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Delete account
                                    </button>
                                    <button onClick={() => { setRejecting(r); setReason(""); }} disabled={!!busy} className="rounded-lg border px-3 py-2 text-sm font-semibold">
                                        Reject with a reason
                                    </button>
                                </div>
                                {rejecting?.uid === r.uid && (
                                    <div className="space-y-2">
                                        <label htmlFor={`reject-${r.uid}`} className="text-xs font-semibold text-gray-700">Why can&rsquo;t we delete it yet? The person is emailed this.</label>
                                        <textarea id={`reject-${r.uid}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500}
                                            className="w-full rounded-lg border p-2 text-sm" placeholder="e.g. An order you placed is still being delivered." />
                                        <div className="flex gap-2">
                                            <button onClick={reject} disabled={!!busy} className="rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white">Send and reject</button>
                                            <button onClick={() => setRejecting(null)} className="rounded-lg border px-3 py-2 text-sm">Cancel</button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {done.length > 0 && (
                <div>
                    <h2 className="text-sm font-semibold text-gray-700 mb-2">Decided</h2>
                    <div className="overflow-x-auto rounded-xl border bg-white">
                        <table className="w-full text-sm">
                            <tbody>
                                {done.map((r) => (
                                    <tr key={r.uid} className="border-b last:border-0">
                                        <td className="p-3 text-gray-900">{r.email || "Deleted account"}</td>
                                        <td className="p-3 text-gray-500">{r.status}</td>
                                        <td className="p-3 text-gray-500">{r.note || ""}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
