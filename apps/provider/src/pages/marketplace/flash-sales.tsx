// Flash sales (spec 0009): a seller offers a number of units of one product at
// a lower price for a set time. The server (createFlashSale) checks every rule
// (minimum discount, stock, duration), counts units at checkout and ends the
// sale on time. A sale can be cancelled but never extended or restarted, and
// the product's price is locked while it runs.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { collection, doc, getDoc, getDocs, orderBy, query, where, type Timestamp } from "firebase/firestore";
import { ArrowLeft, Plus, Zap } from "lucide-react";
import { toast } from "sonner";
import type { Product } from "@easybuka/shared";
import { db, functions } from "@/config/firebase";
import { httpsCallable } from "@/lib/callable";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface FlashSale {
    id: string;
    productId: string;
    productTitle: string;
    thumbnailUrl: string;
    regularPrice: number;
    salePrice: number;
    quantity: number;
    sold: number;
    startsAt: Timestamp;
    endsAt: Timestamp;
    status: "active" | "ended" | "cancelled";
}

interface Limits {
    minDiscountPercent: number;
    minDurationHours: number;
    maxDurationHours: number;
}

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const inputClass = "w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400";
// <input type="datetime-local"> wants local time without seconds.
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const callError = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

function phaseOf(s: FlashSale, now: number): "upcoming" | "live" | "ended" | "cancelled" {
    if (s.status === "cancelled") return "cancelled";
    if (s.status === "ended" || now >= s.endsAt.toMillis()) return "ended";
    return now < s.startsAt.toMillis() ? "upcoming" : "live";
}
const PHASE_STYLE = {
    upcoming: "bg-sky-50 text-sky-700",
    live: "bg-emerald-50 text-emerald-700",
    ended: "bg-slate-100 text-slate-600",
    cancelled: "bg-rose-50 text-rose-700",
};

export default function ProviderFlashSalesPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const [sales, setSales] = useState<FlashSale[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [limits, setLimits] = useState<Limits>({ minDiscountPercent: 10, minDurationHours: 1, maxDurationHours: 72 });
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({ productId: "", salePrice: "", quantity: "", startsAt: "", endsAt: "" });

    const load = useCallback(async () => {
        if (!user?.uid) return;
        try {
            const [saleSnap, productSnap, settings] = await Promise.all([
                getDocs(query(collection(db, "flash_sales"), where("providerId", "==", user.uid), orderBy("createdAt", "desc"))),
                getDocs(query(collection(db, "products"), where("providerId", "==", user.uid))),
                getDoc(doc(db, "platform_settings", "flash_sales")),
            ]);
            setSales(saleSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FlashSale, "id">) })));
            setProducts(productSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) })));
            const s = settings.data() || {};
            setLimits((l) => ({
                minDiscountPercent: Number(s.minDiscountPercent) || l.minDiscountPercent,
                minDurationHours: Number(s.minDurationHours) || l.minDurationHours,
                maxDurationHours: Number(s.maxDurationHours) || l.maxDurationHours,
            }));
        } catch (err) {
            console.error("Error loading flash sales:", err);
            toast.error("Couldn't load your flash sales");
        } finally {
            setLoading(false);
        }
    }, [user?.uid]);

    useEffect(() => {
        load();
    }, [load]);

    // Products that can go on sale: on sale in the store, no options, no sale already.
    const eligible = useMemo(
        () => products.filter((p) => ["active", "out_of_stock"].includes(p.status) && !p.hasVariants && !p.flashSale),
        [products]
    );
    const chosen = products.find((p) => p.id === form.productId);
    const maxSalePrice = chosen ? Math.floor((chosen.price * (100 - limits.minDiscountPercent)) / 100) : null;

    const startNew = () => {
        const start = new Date(Date.now() + 5 * 60_000);
        const end = new Date(start.getTime() + 24 * 60 * 60_000);
        setForm({ productId: eligible[0]?.id || "", salePrice: "", quantity: "", startsAt: localInput(start), endsAt: localInput(end) });
        setCreating(true);
    };

    const create = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.productId) return toast.error("Choose a product");
        setSaving(true);
        try {
            await httpsCallable(functions, "createFlashSale")({
                productId: form.productId,
                salePrice: Number(form.salePrice),
                quantity: Number(form.quantity),
                startsAt: new Date(form.startsAt).getTime(),
                endsAt: new Date(form.endsAt).getTime(),
            });
            toast.success("Flash sale scheduled");
            setCreating(false);
            await load();
        } catch (err) {
            toast.error(callError(err, "Couldn't create the flash sale"));
        } finally {
            setSaving(false);
        }
    };

    const cancel = async (s: FlashSale) => {
        if (!window.confirm(`Cancel the flash sale on "${s.productTitle}"? It can't be restarted; you can create a new one later.`)) return;
        try {
            await httpsCallable(functions, "cancelFlashSale")({ saleId: s.id });
            toast.success("Flash sale cancelled");
            await load();
        } catch (err) {
            toast.error(callError(err, "Couldn't cancel the flash sale"));
        }
    };

    const now = Date.now();

    return (
        <div className="w-full max-w-5xl mx-auto px-3 sm:px-6 py-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <Button variant="ghost" size="icon" onClick={() => navigate("/marketplace")} aria-label="Back">
                        <ArrowLeft className="w-4 h-4" />
                    </Button>
                    <div>
                        <h1 className="text-xl font-black text-gray-900 flex items-center gap-2">
                            <Zap className="w-5 h-5 text-amber-500" /> Flash sales
                        </h1>
                        <p className="text-xs text-gray-500">
                            Sell a set number of units at a lower price for a limited time. Buyers see a countdown.
                        </p>
                    </div>
                </div>
                {!creating && (
                    <Button onClick={startNew} disabled={eligible.length === 0} className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-bold">
                        <Plus className="w-4 h-4 mr-1" /> New flash sale
                    </Button>
                )}
            </div>

            {!loading && !creating && eligible.length === 0 && products.length > 0 && (
                <p className="text-xs text-gray-500">
                    None of your products can go on sale right now. A product needs to be live, without options (sizes, colours), and not already on sale.
                </p>
            )}

            {creating && (
                <form onSubmit={create} className="p-5 rounded-2xl bg-white border border-slate-200 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <label className="space-y-1 text-xs font-bold text-gray-700 sm:col-span-2">
                            Product
                            <select value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} className={inputClass}>
                                {eligible.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.title} · {naira(p.price)} · {p.stock} in stock
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="space-y-1 text-xs font-bold text-gray-700">
                            Sale price (₦)
                            <input type="number" min={1} required value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: e.target.value })} className={inputClass} />
                            {maxSalePrice !== null && (
                                <span className="block font-normal text-gray-500">
                                    At least {limits.minDiscountPercent}% off: {naira(maxSalePrice)} or less
                                </span>
                            )}
                        </label>
                        <label className="space-y-1 text-xs font-bold text-gray-700">
                            Units at this price
                            <input type="number" min={1} max={chosen?.stock} required value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className={inputClass} />
                            {chosen && <span className="block font-normal text-gray-500">Up to {chosen.stock} (your stock)</span>}
                        </label>
                        <label className="space-y-1 text-xs font-bold text-gray-700">
                            Starts
                            <input type="datetime-local" required value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} className={inputClass} />
                        </label>
                        <label className="space-y-1 text-xs font-bold text-gray-700">
                            Ends
                            <input type="datetime-local" required value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className={inputClass} />
                            <span className="block font-normal text-gray-500">
                                Between {limits.minDurationHours} and {limits.maxDurationHours} hours
                            </span>
                        </label>
                    </div>
                    <p className="text-[11px] text-gray-500">
                        Once the sale starts it can't be extended, and the product's regular price can't change until it ends.
                        You can cancel it at any time.
                    </p>
                    <div className="flex gap-2">
                        <Button type="submit" disabled={saving} className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-bold">
                            {saving ? "Saving…" : "Schedule sale"}
                        </Button>
                        <Button type="button" variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
                    </div>
                </form>
            )}

            {loading ? (
                <p className="text-sm text-gray-500">Loading…</p>
            ) : sales.length === 0 ? (
                <p className="text-sm text-gray-500">No flash sales yet.</p>
            ) : (
                <div className="space-y-3">
                    {sales.map((s) => {
                        const phase = phaseOf(s, now);
                        const pct = s.quantity ? Math.min(100, Math.round((s.sold / s.quantity) * 100)) : 0;
                        return (
                            <div key={s.id} className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-3">
                                <img src={s.thumbnailUrl || "/placeholder-product.png"} alt="" className="w-14 h-14 rounded-xl object-cover border border-slate-200" />
                                <div className="flex-1 min-w-0 space-y-1">
                                    <div className="flex items-center gap-2">
                                        <p className="font-bold text-sm text-gray-900 truncate">{s.productTitle}</p>
                                        <Badge className={`${PHASE_STYLE[phase]} border-0 capitalize`}>{phase}</Badge>
                                    </div>
                                    <p className="text-xs text-gray-600">
                                        {naira(s.salePrice)} <span className="line-through text-gray-400">{naira(s.regularPrice)}</span> ·{" "}
                                        {s.sold}/{s.quantity} sold ({pct}%)
                                    </p>
                                    <p className="text-[11px] text-gray-500">
                                        {s.startsAt.toDate().toLocaleString("en-NG")} → {s.endsAt.toDate().toLocaleString("en-NG")}
                                    </p>
                                </div>
                                {(phase === "upcoming" || phase === "live") && (
                                    <Button variant="outline" size="sm" onClick={() => cancel(s)} className="text-rose-700 border-rose-200">
                                        Cancel sale
                                    </Button>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
