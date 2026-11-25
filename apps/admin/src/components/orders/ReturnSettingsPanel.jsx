import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc } from "firebase/firestore";
import { RotateCcw } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../config/firebase";

// Returns window (spec 0009 Phase 3): platform_settings/returns. The backend
// (functions/src/payments/return-rules.ts) falls back to its default for anything
// outside these ranges, so keep the two in step. windowDays 0 turns returns off:
// delivery then pays the seller at once, as before.

const DEFAULTS = {
    windowDays: 7, respondHours: 48, sendBackDays: 7, receiveDays: 7,
    changeOfMindAllowed: true, returnShipping: "seller_if_fault", nonReturnableCategoryIds: [],
};
const FIELDS = [
    ["windowDays", "Days after delivery a buyer may return (0 = returns off)", 0, 30],
    ["respondHours", "Hours a seller has to answer (silence accepts)", 1, 168],
    ["sendBackDays", "Days the buyer has to send it back", 1, 30],
    ["receiveDays", "Days the seller has to confirm it arrived (silence refunds)", 1, 30],
];
const SHIPPING = [
    ["seller_if_fault", "Seller if it's faulty, else the buyer"],
    ["buyer", "Always the buyer"],
    ["seller", "Always the seller"],
];
const inputClass = "px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-400";

export default function ReturnSettingsPanel() {
    const [settings, setSettings] = useState(DEFAULTS);
    const [categories, setCategories] = useState([]);

    useEffect(() => {
        getDoc(doc(db, "platform_settings", "returns"))
            .then((snap) => setSettings((s) => ({ ...s, ...(snap.data() || {}) })))
            .catch((err) => console.error("Error loading return settings:", err));
        getDocs(collection(db, "product_categories"))
            .then((snap) => setCategories(snap.docs.map((d) => ({ id: d.id, name: d.data().name || d.id })).sort((a, b) => a.name.localeCompare(b.name))))
            .catch((err) => console.error("Error loading categories:", err));
    }, []);

    const toggleCategory = (id) => {
        const list = settings.nonReturnableCategoryIds || [];
        setSettings({ ...settings, nonReturnableCategoryIds: list.includes(id) ? list.filter((c) => c !== id) : [...list, id] });
    };

    const save = async () => {
        const values = {};
        for (const [key, label, min, max] of FIELDS) {
            const n = Number(settings[key]);
            if (!Number.isInteger(n) || n < min || n > max) {
                toast.error(`${label}: a whole number from ${min} to ${max}`);
                return;
            }
            values[key] = n;
        }
        try {
            await setDoc(doc(db, "platform_settings", "returns"), {
                ...values,
                changeOfMindAllowed: Boolean(settings.changeOfMindAllowed),
                returnShipping: settings.returnShipping,
                nonReturnableCategoryIds: settings.nonReturnableCategoryIds || [],
                updatedAt: serverTimestamp(),
            }, { merge: true });
            toast.success("Return settings saved. They apply within a minute; orders already delivered keep their window.");
        } catch (err) {
            console.error("Error saving return settings:", err);
            toast.error("Failed to save the return settings");
        }
    };

    return (
        <div className="p-5 rounded-2xl bg-white border border-gray-200 space-y-3">
            <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-600" />
                <p className="text-sm font-black text-gray-900">Returns</p>
            </div>
            <p className="text-[11px] text-gray-500">
                The seller&apos;s money stays held until the window closes, so a return is refunded from it. A buyer who keeps the item, or
                leaves a 4★+ review, pays the seller early.
            </p>
            {FIELDS.map(([key, label, min, max]) => (
                <label key={key} className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                    {label}
                    <input type="number" min={min} max={max} value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} w-20`} />
                </label>
            ))}
            <label className="flex items-center gap-2 text-[11px] text-gray-700">
                <input type="checkbox" checked={Boolean(settings.changeOfMindAllowed)} onChange={(e) => setSettings({ ...settings, changeOfMindAllowed: e.target.checked })} />
                Allow change-of-mind returns (items refunded; the seller keeps the delivery fee)
            </label>
            <label className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                Who arranges and pays the postage back
                <select value={settings.returnShipping} onChange={(e) => setSettings({ ...settings, returnShipping: e.target.value })} className={inputClass}>
                    {SHIPPING.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
            </label>
            {categories.length > 0 && (
                <div className="space-y-1">
                    <p className="text-[11px] font-bold text-gray-700">Categories that can&apos;t be returned for a change of mind</p>
                    <div className="flex flex-wrap gap-1.5">
                        {categories.map((c) => {
                            const on = (settings.nonReturnableCategoryIds || []).includes(c.id);
                            return (
                                <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => toggleCategory(c.id)}
                                    className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${on ? "bg-gray-900 text-white border-gray-900" : "border-gray-200 text-gray-700 hover:bg-gray-50"}`}
                                >
                                    {c.name}
                                </button>
                            );
                        })}
                    </div>
                    <p className="text-[11px] text-gray-500">Applies to orders placed from now on. Faulty items can always be returned.</p>
                </div>
            )}
            <button onClick={save} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer">Save returns</button>
        </div>
    );
}
