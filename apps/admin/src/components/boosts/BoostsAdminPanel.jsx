import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc } from "firebase/firestore";
import { Megaphone } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../config/firebase";

// Paid boosts (spec 0009). Sellers buy 7- or 30-day sponsored placement from
// their wallet in the provider app. The backend (functions/src/payments/boosts.ts)
// reads these from platform_settings/boosts and falls back to its default for
// anything outside the ranges below, so keep the two in step. Prices are before VAT.

const DEFAULTS = { enabled: true, price7: 2000, price30: 6000, maxSponsoredPerPage: 4, maxDaysAhead: 90 };
const FIELDS = [
    ["price7", "Price for 7 days (₦, before VAT)", 100, 10000000],
    ["price30", "Price for 30 days (₦, before VAT)", 100, 10000000],
    ["maxSponsoredPerPage", "Sponsored products at the top of a page", 0, 20],
    ["maxDaysAhead", "Furthest a product can be boosted ahead (days)", 30, 365],
];
const inputClass = "px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-400";
const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString("en-NG")}`;

export default function BoostsAdminPanel() {
    const [settings, setSettings] = useState(DEFAULTS);
    const [boosts, setBoosts] = useState([]);

    useEffect(() => {
        Promise.all([
            getDoc(doc(db, "platform_settings", "boosts")),
            getDocs(query(collection(db, "product_boosts"), orderBy("createdAt", "desc"), limit(100))),
        ])
            .then(([settingsSnap, boostSnap]) => {
                setSettings((s) => ({ ...s, ...(settingsSnap.data() || {}) }));
                setBoosts(boostSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
            })
            .catch((err) => {
                console.error("Error loading boosts:", err);
                toast.error("Failed to load boosts");
            });
    }, []);

    const save = async () => {
        const values = {};
        for (const [key, label, min, max] of FIELDS) {
            const n = Number(settings[key]);
            if (!Number.isInteger(n) || n < min || n > max) {
                toast.error(`${label}: a whole number from ${min.toLocaleString()} to ${max.toLocaleString()}`);
                return;
            }
            values[key] = n;
        }
        try {
            await setDoc(doc(db, "platform_settings", "boosts"), { ...values, enabled: !!settings.enabled, updatedAt: serverTimestamp() }, { merge: true });
            toast.success("Boost settings saved. They apply within a minute.");
        } catch (err) {
            console.error("Error saving boost settings:", err);
            toast.error("Failed to save the settings");
        }
    };

    const now = Date.now();
    const revenue = boosts.reduce((sum, b) => sum + (Number(b.price) || 0), 0);
    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="p-5 rounded-2xl bg-white border border-gray-200 space-y-3">
                <div className="flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-amber-600" />
                    <p className="text-sm font-black text-gray-900">Boost prices</p>
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-gray-900 cursor-pointer">
                    <input type="checkbox" checked={!!settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} className="accent-amber-500" />
                    Sellers can buy boosts
                </label>
                {FIELDS.map(([key, label, min, max]) => (
                    <label key={key} className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                        {label}
                        <input type="number" min={min} max={max} value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} w-28`} />
                    </label>
                ))}
                <p className="text-[11px] text-gray-500">Sellers pay 7.5% VAT on top. Boosted products are always labelled “Sponsored”.</p>
                <button onClick={save} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer">Save settings</button>
            </div>

            <div className="lg:col-span-2 p-5 rounded-2xl bg-white border border-gray-200 space-y-3">
                <div className="flex items-center justify-between">
                    <p className="text-sm font-black text-gray-900">Recent boosts</p>
                    <p className="text-[11px] text-gray-500">Last {boosts.length}: {naira(revenue)} before VAT</p>
                </div>
                {boosts.length === 0 ? (
                    <p className="text-[11px] text-gray-500">No boosts bought yet.</p>
                ) : (
                    <div className="divide-y divide-gray-100">
                        {boosts.map((b) => {
                            const live = b.startsAt?.toMillis?.() <= now && now < b.endsAt?.toMillis?.();
                            return (
                                <div key={b.id} className="py-2.5 flex items-center justify-between gap-3 text-[11px]">
                                    <div className="min-w-0">
                                        <p className="font-bold text-gray-900 truncate">{b.productTitle}</p>
                                        <p className="text-gray-600">
                                            {b.days} days · {naira(b.total)} · {b.startsAt?.toDate?.().toLocaleDateString("en-NG")} → {b.endsAt?.toDate?.().toLocaleDateString("en-NG")}
                                        </p>
                                    </div>
                                    <span className={`shrink-0 font-bold ${live ? "text-emerald-700" : "text-gray-400"}`}>{live ? "Running" : now < b.startsAt?.toMillis?.() ? "Queued" : "Ended"}</span>
                                </div>
                            );
                        })}
                    </div>
                )}
                <p className="text-[11px] text-gray-500">Revenue is on the ledger as <span className="font-mono">platform:advertising_revenue</span> (Treasury). To refund a boost, use a ledger adjustment.</p>
            </div>
        </div>
    );
}
