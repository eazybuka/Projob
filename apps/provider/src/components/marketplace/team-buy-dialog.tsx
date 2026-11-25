// Team price for a product (spec 0009, "Team up"): buyers pay this price when
// a team of `size` forms within the admin's window; if it doesn't, they're
// refunded automatically. setTeamBuy checks the discount and size.
import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { Users } from "lucide-react";
import { toast } from "sonner";
import type { Product } from "@easybuka/shared";
import { db, functions } from "@/config/firebase";
import { httpsCallable } from "@/lib/callable";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface TeamBuyDialogProps {
    product: Product | null;
    onClose: () => void;
    onSaved: (productId: string, teamBuy: { price: number; size: number } | null) => void;
}

const inputClass = "w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400";

export function TeamBuyDialog({ product, onClose, onSaved }: TeamBuyDialogProps) {
    const [limits, setLimits] = useState({ maxTeamSize: 3, minDiscountPercent: 10, windowHours: 24 });
    const [price, setPrice] = useState("");
    const [size, setSize] = useState("2");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!product) return;
        setPrice(product.teamBuy ? String(product.teamBuy.price) : "");
        setSize(product.teamBuy ? String(product.teamBuy.size) : "2");
        getDoc(doc(db, "platform_settings", "team_buys"))
            .then((snap) => {
                const s = snap.data() || {};
                setLimits((l) => ({
                    maxTeamSize: Number(s.maxTeamSize) || l.maxTeamSize,
                    minDiscountPercent: Number(s.minDiscountPercent) || l.minDiscountPercent,
                    windowHours: Number(s.windowHours) || l.windowHours,
                }));
            })
            .catch(() => undefined);
    }, [product]);

    if (!product) return null;
    const maxPrice = Math.floor((product.price * (100 - limits.minDiscountPercent)) / 100);
    const sizes = Array.from({ length: limits.maxTeamSize - 1 }, (_, i) => i + 2);

    const save = async (off = false) => {
        setSaving(true);
        try {
            const { data } = await httpsCallable<object, { teamBuy: { price: number; size: number } | null }>(functions, "setTeamBuy")(
                off ? { productId: product.id, off: true } : { productId: product.id, teamPrice: Number(price), teamSize: Number(size) }
            );
            toast.success(off ? "Team price removed" : "Team price saved");
            onSaved(product.id, data.teamBuy);
            onClose();
        } catch (err) {
            toast.error((err as { message?: string })?.message || "Couldn't save the team price");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-md rounded-3xl p-6">
                <DialogHeader>
                    <DialogTitle className="text-base font-black text-gray-950 flex items-center gap-2">
                        <Users className="w-5 h-5 text-violet-600" />
                        Team price for “{product.title}”
                    </DialogTitle>
                </DialogHeader>
                {product.hasVariants ? (
                    <p className="text-sm text-gray-600">Team prices are for products without options (sizes, colours) for now.</p>
                ) : (
                    <div className="space-y-4 text-sm">
                        <p className="text-xs text-gray-600">
                            Buyers pay the team price when {`${size}`} people buy within {limits.windowHours} hours. You ship once the team is
                            full; if it doesn't fill, everyone is refunded and the stock comes back.
                        </p>
                        <label className="block space-y-1 text-xs font-bold text-gray-700">
                            Team price (₦)
                            <input type="number" min={1} value={price} onChange={(e) => setPrice(e.target.value)} className={inputClass} />
                            <span className="block font-normal text-gray-500">
                                Regular price ₦{product.price.toLocaleString("en-NG")}. At least {limits.minDiscountPercent}% off: ₦{maxPrice.toLocaleString("en-NG")} or less.
                            </span>
                        </label>
                        <label className="block space-y-1 text-xs font-bold text-gray-700">
                            Team size
                            <select value={size} onChange={(e) => setSize(e.target.value)} className={inputClass}>
                                {sizes.map((n) => <option key={n} value={n}>{n} people</option>)}
                            </select>
                        </label>
                        <div className="flex gap-2">
                            <Button onClick={() => save(false)} disabled={saving || !price} className="flex-1 bg-violet-600 hover:bg-violet-700 text-white font-black">
                                {saving ? "Saving…" : "Save team price"}
                            </Button>
                            {product.teamBuy && (
                                <Button variant="outline" onClick={() => save(true)} disabled={saving} className="text-rose-700 border-rose-200">
                                    Remove
                                </Button>
                            )}
                        </div>
                        {product.teamBuy && <p className="text-[11px] text-gray-500">Teams already forming keep their price.</p>}
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
