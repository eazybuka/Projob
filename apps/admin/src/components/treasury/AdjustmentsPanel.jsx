import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Check, Loader2, Plus, Trash2, X } from "lucide-react";
import { auth } from "../../config/firebase";
import { approveAdjustment, proposeAdjustment, rejectAdjustment, watchAdjustments } from "../../lib/treasuryApi";
import { PLATFORM_ACCOUNTS, StatusBadge, accountLabel, errorMessage, formatDate, formatKobo } from "./treasuryUtils";

// Assets and expenses grow with a debit; everything else (wallets, escrow, revenue, VAT) with a credit.
const DEBIT_NORMAL = new Set([PLATFORM_ACCOUNTS.paystackClearing.accountId, PLATFORM_ACCOUNTS.paystackFees.accountId]);
const USER_WALLET = "user_wallet";
const emptyLine = (account = PLATFORM_ACCOUNTS.commissionRevenue.accountId) => ({ account, uid: "", change: "increase", naira: "" });
const STATUS_TABS = [["proposed", "Awaiting approval"], ["approved", "Approved"], ["rejected", "Rejected"]];

/** A form line → a ledger entry, or null while it's incomplete. */
const toEntry = (line) => {
    const accountId = line.account === USER_WALLET ? (line.uid.trim() ? `user:${line.uid.trim()}:wallet` : "") : line.account;
    const amountKobo = Math.round((Number(line.naira) || 0) * 100);
    if (!accountId || amountKobo <= 0) return null;
    const increaseSide = DEBIT_NORMAL.has(accountId) ? "debit" : "credit";
    const direction = line.change === "increase" ? increaseSide : (increaseSide === "debit" ? "credit" : "debit");
    return { accountId, direction, amountKobo };
};

const ProposeForm = ({ onDone }) => {
    const [description, setDescription] = useState("");
    const [reason, setReason] = useState("");
    const [lines, setLines] = useState([emptyLine(), emptyLine(USER_WALLET)]);
    const [ledgerOnly, setLedgerOnly] = useState(false);
    const [busy, setBusy] = useState(false);

    const entries = lines.map(toEntry);
    const complete = entries.every(Boolean);
    const debits = entries.filter((e) => e?.direction === "debit").reduce((s, e) => s + e.amountKobo, 0);
    const credits = entries.filter((e) => e?.direction === "credit").reduce((s, e) => s + e.amountKobo, 0);
    const balanced = complete && debits === credits && debits > 0;
    const ready = balanced && description.trim().length >= 5 && reason.trim().length >= 10;

    const update = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

    const submit = async (e) => {
        e.preventDefault();
        if (!ready) return;
        setBusy(true);
        try {
            await proposeAdjustment({ description: description.trim(), reason: reason.trim(), entries, mode: ledgerOnly ? "ledger_only" : "move" });
            toast.success("Proposed. Another admin must approve it before anything moves.");
            setDescription("");
            setReason("");
            setLines([emptyLine(), emptyLine(USER_WALLET)]);
            setLedgerOnly(false);
            onDone?.();
        } catch (err) {
            toast.error(errorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    const input = "w-full text-xs border border-gray-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-primary_b/30";

    return (
        <form onSubmit={submit} className="bg-white border border-gray-200 rounded-2xl shadow-sm p-5 space-y-4">
            <div>
                <h3 className="text-sm font-bold text-text_1">Propose an adjustment</h3>
                <p className="text-[11px] text-text_3 mt-0.5">Nothing moves until a different admin approves it. The lines must balance: what one account gains, another gives up.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-text_1">What it is
                    <input className={`${input} mt-1`} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Goodwill credit for order #8821" />
                </label>
                <label className="text-xs font-semibold text-text_1">Why (kept on the ledger)
                    <input className={`${input} mt-1`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer was charged twice; a Paystack refund wasn't possible" />
                </label>
            </div>

            <div className="space-y-2">
                {lines.map((line, i) => (
                    <div key={i} className="grid grid-cols-12 gap-2 items-center">
                        <select className={`${input} col-span-12 sm:col-span-4`} value={line.account} onChange={(e) => update(i, { account: e.target.value })}>
                            <option value={USER_WALLET}>{"A user's wallet…"}</option>
                            {Object.values(PLATFORM_ACCOUNTS).map((a) => <option key={a.accountId} value={a.accountId}>{a.label}</option>)}
                        </select>
                        <input className={`${input} col-span-12 sm:col-span-3 ${line.account === USER_WALLET ? "" : "invisible"}`}
                            value={line.uid} onChange={(e) => update(i, { uid: e.target.value })} placeholder="User ID" />
                        <select className={`${input} col-span-5 sm:col-span-2`} value={line.change} onChange={(e) => update(i, { change: e.target.value })}>
                            <option value="increase">Increase</option>
                            <option value="decrease">Decrease</option>
                        </select>
                        <input className={`${input} col-span-5 sm:col-span-2`} type="number" min="0" step="0.01" value={line.naira}
                            onChange={(e) => update(i, { naira: e.target.value })} placeholder="₦ amount" />
                        <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} disabled={lines.length <= 2}
                            className="col-span-2 sm:col-span-1 justify-self-end p-2 text-gray-400 hover:text-red-600 disabled:opacity-30" aria-label="Remove line">
                            <Trash2 className="w-4 h-4" />
                        </button>
                    </div>
                ))}
                <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine()])} disabled={lines.length >= 20}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary_b hover:underline disabled:opacity-40">
                    <Plus className="w-3.5 h-3.5" /> Add line
                </button>
            </div>

            <label className="flex items-start gap-2 text-xs text-text_1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5">
                <input type="checkbox" className="mt-0.5" checked={ledgerOnly} onChange={(e) => setLedgerOnly(e.target.checked)} />
                <span>
                    <span className="font-semibold">Ledger only (repair)</span>
                    <span className="block text-[11px] text-text_3 mt-0.5">
                        {"Use to fix a Wallet drift exception: the ledger catches up with a balance the user already sees. The balance shown in the app does not change."}
                    </span>
                </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100">
                <p className={`text-xs font-semibold ${balanced ? "text-emerald-700" : "text-amber-700"}`}>
                    {!complete ? "Fill in every line" : balanced ? "Balanced" : `Not balanced: debits ${formatKobo(debits)} vs credits ${formatKobo(credits)}`}
                </p>
                <button type="submit" disabled={!ready || busy}
                    className="inline-flex items-center gap-2 text-xs font-semibold text-white bg-primary_b hover:bg-primary_b_dark px-4 py-2 rounded-lg disabled:opacity-50">
                    {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Propose
                </button>
            </div>
        </form>
    );
};

const AdjustmentCard = ({ adj, me, onChanged }) => {
    const [busy, setBusy] = useState(false);
    const mine = adj.proposedBy === me;

    const act = async (approve) => {
        let note = "";
        if (approve) {
            if (!window.confirm("Approve and post this adjustment? It moves money immediately.")) return;
        } else {
            const answer = window.prompt(mine ? "Withdraw your proposal? Optional note:" : "Why reject it?");
            if (answer === null) return;
            note = answer;
        }
        setBusy(true);
        try {
            if (approve) await approveAdjustment(adj.id);
            else await rejectAdjustment(adj.id, note);
            toast.success(approve ? "Posted to the ledger" : "Rejected");
            onChanged?.();
        } catch (err) {
            toast.error(errorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <li className="px-5 py-4">
            <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={adj.status} />
                        {adj.mode === "ledger_only" && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-blue-50 text-blue-700 border-blue-200"
                                title="Moves the ledger only; the balance shown in the app is unchanged">Ledger only</span>
                        )}
                        <span className="text-xs font-bold text-text_1">{adj.description}</span>
                    </div>
                    <p className="text-[11px] text-text_3 mt-1">{adj.reason}</p>
                    <p className="text-[10px] text-gray-400 mt-1">
                        Proposed by {mine ? "you" : adj.proposedBy} · {formatDate(adj.proposedAt)}
                        {adj.decidedBy && <> · {adj.status} by {adj.decidedBy === me ? "you" : adj.decidedBy} {formatDate(adj.decidedAt)}</>}
                        {adj.decisionNote && <> · “{adj.decisionNote}”</>}
                    </p>
                    <ul className="mt-2 space-y-0.5">
                        {(adj.entries || []).map((e, i) => (
                            <li key={i} className="text-[11px] text-text_1 flex gap-2">
                                <span className={`w-12 font-semibold uppercase ${e.direction === "debit" ? "text-blue-600" : "text-purple-600"}`}>{e.direction}</span>
                                <span className="flex-1 truncate">{accountLabel(e.accountId)}</span>
                                <span className="font-semibold">{formatKobo(e.amountKobo)}</span>
                            </li>
                        ))}
                    </ul>
                </div>
                {adj.status === "proposed" && (
                    <div className="flex sm:flex-col gap-1.5 self-start">
                        <button onClick={() => act(true)} disabled={busy || mine} title={mine ? "A different admin must approve your proposal" : ""}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 rounded-lg disabled:opacity-40">
                            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Approve
                        </button>
                        <button onClick={() => act(false)} disabled={busy}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 px-3 py-1.5 rounded-lg disabled:opacity-50">
                            <X className="w-3.5 h-3.5" /> {mine ? "Withdraw" : "Reject"}
                        </button>
                    </div>
                )}
            </div>
        </li>
    );
};

/** Two-person adjustments: propose, and an inbox of proposals and past decisions. */
const AdjustmentsPanel = ({ onChanged }) => {
    const [status, setStatus] = useState("proposed");
    const [rows, setRows] = useState([]);
    const me = auth.currentUser?.uid;

    useEffect(() => watchAdjustments(status, setRows, (err) => toast.error(errorMessage(err))), [status]);

    return (
        <div className="space-y-6">
            <ProposeForm onDone={onChanged} />
            <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
                    <h3 className="text-sm font-bold text-text_1">Adjustments</h3>
                    <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
                        {STATUS_TABS.map(([s, label]) => (
                            <button key={s} onClick={() => setStatus(s)}
                                className={`px-3 py-1 rounded-md text-xs font-semibold ${status === s ? "bg-white shadow-sm text-text_1" : "text-gray-500"}`}>
                                {label}
                            </button>
                        ))}
                    </div>
                </div>
                <ul className="divide-y divide-gray-100">
                    {rows.map((adj) => <AdjustmentCard key={adj.id} adj={adj} me={me} onChanged={onChanged} />)}
                    {rows.length === 0 && <li className="px-5 py-10 text-center text-xs text-text_3">Nothing here.</li>}
                </ul>
            </div>
        </div>
    );
};

export default AdjustmentsPanel;
