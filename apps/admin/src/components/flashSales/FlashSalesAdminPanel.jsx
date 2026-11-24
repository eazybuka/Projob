import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { Zap } from "lucide-react";
import toast from "react-hot-toast";
import { db, functions } from "../../config/firebase";

// Flash sales (spec 0009). Sellers create them in the provider app; the
// backend (functions/src/payments/flash-sales.ts) reads these limits from
// platform_settings/flash_sales and falls back to its default for anything
// outside the ranges below, so keep the two in step. Admins can cancel any sale.

const DEFAULTS = { enabled: true, minDiscountPercent: 10, minDurationHours: 1, maxDurationHours: 72, maxDaysAhead: 30, maxQuantity: 1000 };
const FIELDS = [
    ["minDiscountPercent", "Smallest discount a sale must give (%)", 1, 90],
    ["minDurationHours", "Shortest sale (hours)", 1, 168],
    ["maxDurationHours", "Longest sale (hours)", 1, 720],
    ["maxDaysAhead", "Furthest ahead a sale can be scheduled (days)", 0, 180],
    ["maxQuantity", "Most units in one sale", 1, 100000],
];
const inputClass = "px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-400";
const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString("en-NG")}`;
const phaseOf = (s, now) => s.status !== "active" ? s.status : now >= s.endsAt?.toMillis?.() ? "ended" : now < s.startsAt?.toMillis?.() ? "upcoming" : "live";

export default function FlashSalesAdminPanel() {
    const [settings, setSettings] = useState(DEFAULTS);
    const [sales, setSales] = useState([]);

    const load = async () => {
        try {
            const [settingsSnap, salesSnap] = await Promise.all([
                getDoc(doc(db, "platform_settings", "flash_sales")),
                getDocs(query(collection(db, "flash_sales"), orderBy("createdAt", "desc"), limit(100))),
            ]);
            setSettings((s) => ({ ...s, ...(settingsSnap.data() || {}) }));
            setSales(salesSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        } catch (err) {
            console.error("Error loading flash sales:", err);
            toast.error("Failed to load flash sales");
        }
    };
    useEffect(() => {
        load();
    }, []);

    const save = async () => {
        const values = {};
        for (const [key, label, min, max] of FIELDS) {
            const n = Number(settings[key]);
            if (!Number.isInteger(n) || n < min || n > max) {
                toast.error(`${label}: a whole number from ${min} to ${max.toLocaleString()}`);
                return;
            }
            values[key] = n;
        }
        if (values.maxDurationHours < values.minDurationHours) {
            toast.error("The longest sale can't be shorter than the shortest");
            return;
        }
        try {
            await setDoc(doc(db, "platform_settings", "flash_sales"), { ...values, enabled: !!settings.enabled, updatedAt: serverTimestamp() }, { merge: true });
            toast.success("Flash sale settings saved. They apply within a minute.");
        } catch (err) {
            console.error("Error saving flash sale settings:", err);
            toast.error("Failed to save the settings");
        }
    };

    const cancel = async (s) => {
        if (!window.confirm(`Cancel ${s.providerName || "the seller"}'s flash sale on "${s.productTitle}"? The product goes back to its regular price at once.`)) return;
        try {
            await httpsCallable(functions, "cancelFlashSale")({ saleId: s.id });
            toast.success("Flash sale cancelled");
            load();
        } catch (err) {
            console.error("Error cancelling flash sale:", err);
            toast.error(err?.message || "Failed to cancel the flash sale");
        }
    };

    const now = Date.now();
    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="p-5 rounded-2xl bg-white border border-gray-200 space-y-3">
                <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-amber-600" />
                    <p className="text-sm font-black text-gray-900">Flash sale rules</p>
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-gray-900 cursor-pointer">
                    <input type="checkbox" checked={!!settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} className="accent-amber-500" />
                    Sellers can create flash sales
                </label>
                {FIELDS.map(([key, label, min, max]) => (
                    <label key={key} className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                        {label}
                        <input type="number" min={min} max={max} value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} w-24`} />
                    </label>
                ))}
                <button onClick={save} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer">Save settings</button>
            </div>

            <div className="lg:col-span-2 p-5 rounded-2xl bg-white border border-gray-200 space-y-3">
                <p className="text-sm font-black text-gray-900">Recent flash sales</p>
                {sales.length === 0 ? (
                    <p className="text-[11px] text-gray-500">No flash sales yet.</p>
                ) : (
                    <div className="divide-y divide-gray-100">
                        {sales.map((s) => {
                            const phase = phaseOf(s, now);
                            return (
                                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-[11px]">
                                    <div className="min-w-0">
                                        <p className="font-bold text-gray-900 truncate">{s.productTitle} <span className="font-normal text-gray-500">· {s.providerName}</span></p>
                                        <p className="text-gray-600">
                                            {naira(s.salePrice)} <span className="line-through text-gray-400">{naira(s.regularPrice)}</span> · {s.sold}/{s.quantity} sold ·{" "}
                                            <span className="capitalize font-bold">{phase}</span>
                                        </p>
                                    </div>
                                    {(phase === "live" || phase === "upcoming") && (
                                        <button onClick={() => cancel(s)} className="shrink-0 font-bold text-rose-700 cursor-pointer">Cancel</button>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
