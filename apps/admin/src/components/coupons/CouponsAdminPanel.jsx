import { useEffect, useState } from "react";
import { Timestamp, collection, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import { Plus, Tag, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../config/firebase";

// Platform promo codes (promo_codes/{CODE}, kind "platform", spec 0007). The
// document ID is the code, so codes are unique and can't be renamed. Checkout
// previews a code through validatePromoCode and placeProductOrder re-checks it,
// refusing inactive, expired or misconfigured ones. Only admins can write them.
// Codes still only in the old marketplace_coupons collection keep working
// until scripts/migrate-legacy-coupons.cjs copies them here.

const inputClass = "w-full px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-400";
const naira = (n) => `₦${Number(n || 0).toLocaleString("en-NG")}`;
const EMPTY = { id: null, code: "", title: "", discountType: "percentage", discountValue: "", minOrderAmount: "", maxDiscountAmount: "", usageLimit: "", perBuyerLimit: "", validUntil: "", isActive: true };

const toDateInput = (ts) => (ts?.toDate ? ts.toDate().toISOString().slice(0, 10) : "");
const isExpired = (c) => c.validUntil?.toMillis && c.validUntil.toMillis() < Date.now();

/**
 * @param {object} f The form values.
 * @param {object[]} coupons Existing coupons.
 * @returns {string | null} The first problem, or null.
 */
function validate(f, coupons) {
    const code = f.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return "Codes are 3–30 letters, numbers, dashes or underscores";
    if (!f.id && coupons.some((c) => c.id === code)) return `"${code}" already exists`;
    if (f.title.trim().length > 60) return "Titles are at most 60 characters";
    const value = Number(f.discountValue);
    if (!Number.isFinite(value) || value <= 0) return "Enter a discount greater than 0";
    if (f.discountType === "percentage" && (value > 100 || !Number.isInteger(value))) return "Percentages must be whole numbers from 1 to 100";
    if (f.discountType === "fixed" && !Number.isInteger(value)) return "Fixed discounts must be whole naira";
    for (const [key, label] of [["minOrderAmount", "Minimum order"], ["maxDiscountAmount", "Maximum discount"]]) {
        if (f[key] !== "" && (!Number.isInteger(Number(f[key])) || Number(f[key]) < 0)) return `${label} must be a whole naira amount`;
    }
    for (const [key, label] of [["usageLimit", "Total uses"], ["perBuyerLimit", "Uses per buyer"]]) {
        if (f[key] !== "" && (!Number.isInteger(Number(f[key])) || Number(f[key]) < 1)) return `${label} must be a whole number of at least 1`;
    }
    if (f.discountType === "fixed" && f.minOrderAmount !== "" && Number(f.minOrderAmount) > 0 && value >= Number(f.minOrderAmount)) {
        return "A fixed discount should be smaller than the minimum order";
    }
    if (f.validUntil && new Date(`${f.validUntil}T23:59:59`) < new Date()) return "The end date is in the past";
    return null;
}

export default function CouponsAdminPanel() {
    const [coupons, setCoupons] = useState([]);
    const [form, setForm] = useState(null);
    const [saving, setSaving] = useState(false);
    const [unmigrated, setUnmigrated] = useState(0);

    const load = async () => {
        try {
            const [snap, legacy] = await Promise.all([
                getDocs(query(collection(db, "promo_codes"), where("kind", "==", "platform"))),
                getDocs(collection(db, "marketplace_coupons")),
            ]);
            const ids = new Set(snap.docs.map((d) => d.id));
            setCoupons(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.id.localeCompare(b.id)));
            setUnmigrated(legacy.docs.filter((d) => !ids.has(String(d.data().code || "").toUpperCase())).length);
        } catch (err) {
            console.error("Error loading coupons:", err);
            toast.error("Failed to load coupons");
        }
    };
    useEffect(() => {
        load();
    }, []);

    const handleSave = async () => {
        const problem = validate(form, coupons);
        if (problem) {
            toast.error(problem);
            return;
        }
        const code = form.code.trim().toUpperCase();
        const data = {
            code,
            kind: "platform",
            title: form.title.trim(),
            discountType: form.discountType,
            discountValue: Number(form.discountValue),
            minOrderAmount: Number(form.minOrderAmount) || 0,
            maxDiscountAmount: form.discountType === "percentage" ? Number(form.maxDiscountAmount) || 0 : 0,
            // Empty = no limit. Total uses count paid checkouts (refunds don't give one back).
            usageLimit: Number(form.usageLimit) || null,
            perBuyerLimit: Number(form.perBuyerLimit) || null,
            // The coupon works through the end of the chosen day.
            validUntil: form.validUntil ? Timestamp.fromDate(new Date(`${form.validUntil}T23:59:59`)) : null,
            isActive: form.isActive,
            updatedAt: serverTimestamp(),
        };
        setSaving(true);
        try {
            if (form.id) {
                await updateDoc(doc(db, "promo_codes", form.id), data);
            } else {
                await setDoc(doc(db, "promo_codes", code), { ...data, usedCount: 0, createdAt: serverTimestamp() });
            }
            toast.success(`Coupon ${code} saved`);
            setForm(null);
            load();
        } catch (err) {
            console.error("Error saving coupon:", err);
            toast.error(err.message || "Failed to save coupon");
        } finally {
            setSaving(false);
        }
    };

    const handleToggle = async (c) => {
        try {
            await updateDoc(doc(db, "promo_codes", c.id), { isActive: !c.isActive, updatedAt: serverTimestamp() });
            toast.success(`${c.code} ${c.isActive ? "switched off" : "switched on"}`);
            load();
        } catch (err) {
            console.error("Error updating coupon:", err);
            toast.error("Failed to update coupon");
        }
    };

    const handleDelete = async (c) => {
        if (!window.confirm(`Delete ${c.code}? Buyers will no longer be able to use it. Past orders keep their discount.`)) return;
        try {
            await deleteDoc(doc(db, "promo_codes", c.id));
            toast.success(`${c.code} deleted`);
            load();
        } catch (err) {
            console.error("Error deleting coupon:", err);
            toast.error("Failed to delete coupon");
        }
    };

    const describe = (c) =>
        c.discountType === "percentage" ?
            `${c.discountValue}% off${c.maxDiscountAmount ? ` (up to ${naira(c.maxDiscountAmount)})` : ""}` :
            `${naira(c.discountValue)} off`;

    return (
        <div className="p-5 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-3">
                <h3 className="font-black text-sm text-gray-900 flex items-center gap-2">
                    <Tag className="w-4 h-4 text-amber-600" />
                    Promo codes ({coupons.length})
                </h3>
                {!form && (
                    <button onClick={() => setForm({ ...EMPTY })} className="flex items-center gap-1 text-xs font-bold text-amber-700 cursor-pointer">
                        <Plus className="w-3.5 h-3.5" /> New coupon
                    </button>
                )}
            </div>
            <p className="text-[11px] text-gray-500">
                Checkout only accepts codes listed here. Discounts apply to items, never to delivery, and the server re-checks every code when the order is placed.
            </p>
            {unmigrated > 0 && (
                <p className="text-[11px] font-bold text-amber-700">
                    {unmigrated} older code{unmigrated === 1 ? " is" : "s are"} not listed here yet but still work at checkout. Run scripts/migrate-legacy-coupons.cjs to move them.
                </p>
            )}

            {form && (
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Code</label>
                            <input value={form.code} disabled={!!form.id} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="e.g. WELCOME10" className={`${inputClass} uppercase disabled:opacity-60`} />
                        </div>
                        <div className="space-y-1 sm:col-span-2">
                            <label className="text-xs font-bold text-gray-700">Title (shown to buyers)</label>
                            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. 10% Welcome Promo" className={inputClass} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Discount type</label>
                            <select value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value })} className={`${inputClass} cursor-pointer`}>
                                <option value="percentage">Percentage of items</option>
                                <option value="fixed">Fixed amount (₦)</option>
                            </select>
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">{form.discountType === "percentage" ? "Percent off" : "Amount off (₦)"}</label>
                            <input type="number" min={1} value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: e.target.value })} className={inputClass} />
                        </div>
                        {form.discountType === "percentage" && (
                            <div className="space-y-1">
                                <label className="text-xs font-bold text-gray-700">Maximum discount (₦, optional)</label>
                                <input type="number" min={0} value={form.maxDiscountAmount} onChange={(e) => setForm({ ...form, maxDiscountAmount: e.target.value })} placeholder="No cap" className={inputClass} />
                            </div>
                        )}
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Minimum order (₦, optional)</label>
                            <input type="number" min={0} value={form.minOrderAmount} onChange={(e) => setForm({ ...form, minOrderAmount: e.target.value })} placeholder="None" className={inputClass} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Total uses (optional)</label>
                            <input type="number" min={1} value={form.usageLimit} onChange={(e) => setForm({ ...form, usageLimit: e.target.value })} placeholder="No limit" className={inputClass} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Uses per buyer (optional)</label>
                            <input type="number" min={1} value={form.perBuyerLimit} onChange={(e) => setForm({ ...form, perBuyerLimit: e.target.value })} placeholder="No limit" className={inputClass} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Last day it works (optional)</label>
                            <input type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} className={inputClass} />
                        </div>
                        <label className="flex items-center gap-2 text-xs font-bold text-gray-800 pt-6 cursor-pointer">
                            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="accent-amber-500" />
                            Active
                        </label>
                    </div>
                    <div className="flex justify-end gap-2">
                        <button onClick={() => setForm(null)} className="px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-bold cursor-pointer">Cancel</button>
                        <button onClick={handleSave} disabled={saving} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer disabled:opacity-60">
                            {saving ? "Saving…" : "Save coupon"}
                        </button>
                    </div>
                </div>
            )}

            <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
                {coupons.length === 0 && <p className="px-3 py-3 text-xs text-gray-500">No coupons yet. Buyers can&apos;t use any promo code until you add one.</p>}
                {coupons.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-xs">
                        <div>
                            <span className="font-black text-gray-900 font-mono">{c.code}</span>
                            {c.title && <span className="text-gray-500"> · {c.title}</span>}
                            {!c.isActive && <span className="ml-2 text-[10px] font-bold text-gray-400">OFF</span>}
                            {isExpired(c) && <span className="ml-2 text-[10px] font-bold text-rose-600">EXPIRED</span>}
                            <p className="text-[11px] text-gray-500 mt-0.5">
                                {describe(c)}
                                {c.minOrderAmount ? ` · min order ${naira(c.minOrderAmount)}` : ""}
                                {c.validUntil?.toDate ? ` · until ${c.validUntil.toDate().toLocaleDateString("en-NG")}` : ""}
                                {` · used ${c.usedCount || 0}${c.usageLimit ? ` of ${c.usageLimit}` : ""}`}
                                {c.perBuyerLimit ? ` · ${c.perBuyerLimit} per buyer` : ""}
                            </p>
                        </div>
                        <div className="flex items-center gap-3">
                            <button onClick={() => handleToggle(c)} className="text-xs font-bold text-gray-700 cursor-pointer">{c.isActive ? "Switch off" : "Switch on"}</button>
                            <button
                                onClick={() => setForm({
                                    id: c.id,
                                    code: c.code || "",
                                    title: c.title || "",
                                    discountType: c.discountType || "percentage",
                                    discountValue: String(c.discountValue ?? ""),
                                    minOrderAmount: c.minOrderAmount ? String(c.minOrderAmount) : "",
                                    maxDiscountAmount: c.maxDiscountAmount ? String(c.maxDiscountAmount) : "",
                                    usageLimit: c.usageLimit ? String(c.usageLimit) : "",
                                    perBuyerLimit: c.perBuyerLimit ? String(c.perBuyerLimit) : "",
                                    validUntil: toDateInput(c.validUntil),
                                    isActive: c.isActive !== false,
                                })}
                                className="text-xs font-bold text-amber-700 cursor-pointer"
                            >
                                Edit
                            </button>
                            <button onClick={() => handleDelete(c)} className="text-rose-600 cursor-pointer" title="Delete">
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
