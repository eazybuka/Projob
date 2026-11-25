import { useCallback, useEffect, useState } from "react";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { AlertTriangle, Clock, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import { db, functions } from "../../config/firebase";
import ReturnSettingsPanel from "./ReturnSettingsPanel";

// Order lifecycle (spec 0009): the deadline timings and the orders that need a person.
// The backend (functions/src/payments/order-rules.ts) reads platform_settings/orders and
// falls back to its default for anything outside the ranges below, so keep the two in step.
// advanceProductOrders acts on deadlines every 15 minutes; "stuck" means it couldn't (or a
// person has to decide: pickups not collected, disputes, shipped orders past their date).

const DEFAULTS = {
    acceptHours: 24, defaultHandlingDays: 2, maxHandlingDays: 5, lateShipGraceDays: 2, deliveryGraceDays: 2, fallbackEtaDays: 5,
    autoCompleteHours: 72, pickupDays: 7, cancelResponseHours: 24, maxFailedAttempts: 2,
    minAcceptanceRate: 80, minOnTimeRate: 80, maxCancellationRate: 10, minOrdersForAlert: 5,
};
const FIELDS = [
    ["acceptHours", "Hours a seller has to accept a paid order", 1, 168],
    ["defaultHandlingDays", "Days to ship after accepting (seller hasn't set their own)", 0, 30],
    ["maxHandlingDays", "Most handling days a seller may set", 1, 30],
    ["lateShipGraceDays", "Days after ship-by before a late order is cancelled", 0, 14],
    ["deliveryGraceDays", "Days after the delivery ETA before “Not received”", 0, 14],
    ["fallbackEtaDays", "Delivery ETA when an order has no quote (days)", 1, 30],
    ["autoCompleteHours", "Hours after “delivered” before an order completes", 24, 336],
    ["pickupDays", "Days a buyer has to collect a pickup order", 1, 30],
    ["cancelResponseHours", "Hours a seller has to answer a cancellation request", 1, 168],
    ["maxFailedAttempts", "Failed delivery attempts before cancelling", 1, 5],
];
const ALERT_FIELDS = [
    ["minAcceptanceRate", "Alert below this acceptance rate (%)", 0, 100],
    ["minOnTimeRate", "Alert below this on-time rate (%)", 0, 100],
    ["maxCancellationRate", "Alert above this cancellation rate (%)", 0, 100],
    ["minOrdersForAlert", "Orders (90 days) before alerts apply", 1, 1000],
];
const inputClass = "px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-400";
const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString("en-NG")}`;
const when = (ms) => (ms ? new Date(ms).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) : "—");

export default function OrderLifecycleAdminPanel() {
    const [settings, setSettings] = useState(DEFAULTS);
    const [stuck, setStuck] = useState(null);
    const [loading, setLoading] = useState(false);
    const [busyId, setBusyId] = useState(null);

    const loadStuck = useCallback(async () => {
        setLoading(true);
        try {
            const res = await httpsCallable(functions, "listStuckOrders")({});
            setStuck(res.data.orders || []);
        } catch (err) {
            console.error("Error loading stuck orders:", err);
            toast.error(err.message || "Failed to load stuck orders");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        getDoc(doc(db, "platform_settings", "orders"))
            .then((snap) => setSettings((s) => ({ ...s, ...(snap.data() || {}) })))
            .catch((err) => console.error("Error loading order settings:", err));
        loadStuck();
    }, [loadStuck]);

    const save = async () => {
        const values = {};
        for (const [key, label, min, max] of [...FIELDS, ...ALERT_FIELDS]) {
            const n = Number(settings[key]);
            if (!Number.isInteger(n) || n < min || n > max) {
                toast.error(`${label}: a whole number from ${min} to ${max}`);
                return;
            }
            values[key] = n;
        }
        try {
            await setDoc(doc(db, "platform_settings", "orders"), { ...values, updatedAt: serverTimestamp() }, { merge: true });
            toast.success("Order timings saved. They apply to new deadlines within a minute.");
        } catch (err) {
            console.error("Error saving order settings:", err);
            toast.error("Failed to save the settings");
        }
    };

    const act = async (order, action) => {
        let note = "";
        if (action === "extend") {
            const hours = Number(window.prompt(`Extend the ${order.deadlineField} of order #${order.orderNumber} by how many hours?`, "24"));
            if (!Number.isInteger(hours) || hours < 1) return;
            note = window.prompt("Why? (kept in the order's history)") || "";
            if (!note.trim()) return toast.error("Add a note saying why");
            setBusyId(order.id);
            try {
                await httpsCallable(functions, "adminExtendOrderDeadline")({ orderId: order.id, hours, note });
                toast.success("Deadline extended");
                await loadStuck();
            } catch (err) {
                toast.error(err.message || "Failed to extend");
            } finally {
                setBusyId(null);
            }
            return;
        }
        const resolution = action === "refund" ? "refund" : "release";
        const verb = resolution === "refund" ? "cancel and refund the buyer" : "complete it and pay the seller (ends any return window)";
        note = window.prompt(`Order #${order.orderNumber}: ${verb}? Add a note for both sides.`) ?? null;
        if (note === null) return;
        setBusyId(order.id);
        try {
            await httpsCallable(functions, "adminSettleProductOrder")({ orderId: order.id, resolution, notes: note });
            toast.success(resolution === "refund" ? "Cancelled and refunded" : "Completed; the seller is paid");
            await loadStuck();
        } catch (err) {
            toast.error(err.message || "Failed");
        } finally {
            setBusyId(null);
        }
    };

    const backfill = async () => {
        if (!window.confirm("Give open orders without deadlines their deadlines, counted from now? Safe to run more than once.")) return;
        try {
            const res = await httpsCallable(functions, "runOrderDeadlineBackfill")({});
            const r = res.data || {};
            toast.success(`Deadlines added: ${r.order_placed || 0} waiting, ${r.confirmed || 0} preparing, ${r.dispatched || 0} shipped`);
        } catch (err) {
            toast.error(err.message || "Backfill failed");
        }
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 p-5 rounded-2xl bg-white border border-gray-200 space-y-3 order-1 lg:order-none">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600" />
                        <p className="text-sm font-black text-gray-900">Stuck orders</p>
                        {stuck && <span className="text-[11px] text-gray-500">{stuck.length}</span>}
                    </div>
                    <button onClick={loadStuck} disabled={loading} className="flex items-center gap-1 text-[11px] font-bold text-gray-600 hover:text-gray-900 cursor-pointer">
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
                    </button>
                </div>
                <p className="text-[11px] text-gray-500">
                    Orders past a deadline that need a person: pickups not collected, shipped orders past their arrival date, disputes, and
                    anything the 15-minute scheduler couldn&apos;t move. Every action goes into the order&apos;s history.
                </p>
                {stuck === null ? (
                    <p className="text-[11px] text-gray-500">Loading…</p>
                ) : stuck.length === 0 ? (
                    <p className="text-[11px] text-emerald-700 font-bold">Nothing stuck.</p>
                ) : (
                    <div className="divide-y divide-gray-100">
                        {stuck.map((o) => (
                            <div key={o.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                                <div className="min-w-0">
                                    <p className="font-bold text-gray-900">
                                        #{o.orderNumber || o.id.slice(-6)} · {naira(o.totalAmount)} <span className="font-normal text-gray-500">· {o.providerName} → {o.buyerName}</span>
                                    </p>
                                    <p className="text-gray-600">
                                        <span className="font-bold text-rose-700">{o.reasons.join(", ")}</span> · {o.deliveryStatus.replace(/_/g, " ")}
                                        {o.deadline ? ` · ${o.deadlineField} ${when(o.deadline)}` : ""}
                                        {o.disputeReason ? ` · “${o.disputeReason.slice(0, 80)}”` : ""}
                                    </p>
                                </div>
                                <div className="flex gap-1.5 shrink-0">
                                    {o.deadlineField && (
                                        <button disabled={busyId === o.id} onClick={() => act(o, "extend")} className="px-2.5 py-1 rounded-lg border border-gray-200 font-bold hover:bg-gray-50 cursor-pointer">
                                            <Clock className="w-3 h-3 inline mr-1" />Extend
                                        </button>
                                    )}
                                    <button disabled={busyId === o.id} onClick={() => act(o, "complete")} className="px-2.5 py-1 rounded-lg border border-emerald-200 text-emerald-700 font-bold hover:bg-emerald-50 cursor-pointer">
                                        Complete
                                    </button>
                                    <button disabled={busyId === o.id} onClick={() => act(o, "refund")} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold hover:bg-rose-700 cursor-pointer">
                                        Cancel &amp; refund
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div className="space-y-6">
            <div className="p-5 rounded-2xl bg-white border border-gray-200 space-y-3">
                <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-600" />
                    <p className="text-sm font-black text-gray-900">Order timings</p>
                </div>
                {FIELDS.map(([key, label, min, max]) => (
                    <label key={key} className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                        {label}
                        <input type="number" min={min} max={max} value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} w-20`} />
                    </label>
                ))}
                <p className="text-xs font-black text-gray-900 pt-2">Seller alerts (no automatic pause)</p>
                {ALERT_FIELDS.map(([key, label, min, max]) => (
                    <label key={key} className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                        {label}
                        <input type="number" min={min} max={max} value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} w-20`} />
                    </label>
                ))}
                <p className="text-[11px] text-gray-500">Changes apply to deadlines set from now on; orders keep the deadlines they already have.</p>
                <div className="flex flex-wrap gap-2">
                    <button onClick={save} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer">Save timings</button>
                    <button onClick={backfill} className="px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-bold hover:bg-gray-50 cursor-pointer">Add deadlines to old orders</button>
                </div>
            </div>
            <ReturnSettingsPanel />
            </div>
        </div>
    );
}
