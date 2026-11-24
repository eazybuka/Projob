// Buy a paid boost for a product (spec 0009): 7 or 30 days shown first, labelled
// "Sponsored", in search and category pages. Paid from the seller's wallet;
// purchaseBoost checks everything and adds VAT. Prices are the admin's
// (platform_settings/boosts), never fixed here.
import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { Megaphone } from "lucide-react";
import { toast } from "sonner";
import type { Product } from "@easybuka/shared";
import { db, functions } from "@/config/firebase";
import { httpsCallable } from "@/lib/callable";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const VAT = 0.075;
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

interface BoostDialogProps {
    product: Product | null;
    onClose: () => void;
    /** Called with the new end time after a successful purchase. */
    onBoosted: (productId: string, boostedUntilMs: number) => void;
}

export function BoostDialog({ product, onClose, onBoosted }: BoostDialogProps) {
    const { user } = useAuth();
    const [prices, setPrices] = useState<{ 7: number; 30: number } | null>(null);
    const [balance, setBalance] = useState<number | null>(null);
    const [days, setDays] = useState<7 | 30>(7);
    const [buying, setBuying] = useState(false);

    useEffect(() => {
        if (!product || !user?.uid) return;
        Promise.all([getDoc(doc(db, "platform_settings", "boosts")), getDoc(doc(db, "wallets", user.uid))])
            .then(([settings, wallet]) => {
                const s = settings.data() || {};
                setPrices({ 7: Number(s.price7) || 2000, 30: Number(s.price30) || 6000 });
                setBalance(Number(wallet.data()?.balance) || 0);
            })
            .catch((err) => {
                console.error("Could not load boost prices:", err);
                setPrices({ 7: 2000, 30: 6000 });
            });
    }, [product, user?.uid]);

    const price = prices ? prices[days] : 0;
    const vat = Math.round(price * VAT);
    const total = price + vat;
    const boostedUntil = product?.boostedUntil?.toMillis?.() || 0;
    const running = boostedUntil > Date.now();

    const buy = async () => {
        if (!product) return;
        setBuying(true);
        try {
            const { data } = await httpsCallable<{ productId: string; days: number }, { boostedUntil: number }>(functions, "purchaseBoost")({
                productId: product.id,
                days,
            });
            toast.success(`Boosted until ${new Date(data.boostedUntil).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}`);
            onBoosted(product.id, data.boostedUntil);
            onClose();
        } catch (err) {
            toast.error((err as { message?: string })?.message || "Couldn't buy the boost");
        } finally {
            setBuying(false);
        }
    };

    return (
        <Dialog open={!!product} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-md rounded-3xl p-6">
                <DialogHeader>
                    <DialogTitle className="text-base font-black text-gray-950 flex items-center gap-2">
                        <Megaphone className="w-5 h-5 text-amber-600" />
                        Boost “{product?.title}”
                    </DialogTitle>
                </DialogHeader>
                <div className="space-y-4 text-sm">
                    <p className="text-xs text-gray-600">
                        Your product is shown first in search and category pages, labelled <strong>Sponsored</strong>. A few sponsored
                        products share the top of each page and take turns every hour.
                    </p>
                    {running && (
                        <p className="text-xs p-2.5 rounded-xl bg-emerald-50 text-emerald-800">
                            Boosted until {new Date(boostedUntil).toLocaleString("en-NG")}. A new boost adds its days after that.
                        </p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                        {([7, 30] as const).map((d) => (
                            <button
                                key={d}
                                type="button"
                                onClick={() => setDays(d)}
                                className={`p-3 rounded-2xl border text-left cursor-pointer ${days === d ? "border-amber-500 bg-amber-50" : "border-slate-200"}`}
                            >
                                <p className="font-black text-gray-900">{d} days</p>
                                <p className="text-xs text-gray-600">{prices ? naira(prices[d]) : "…"} + VAT</p>
                            </button>
                        ))}
                    </div>
                    <div className="text-xs space-y-1 p-3 rounded-xl bg-slate-50">
                        <div className="flex justify-between"><span>Boost</span><span>{naira(price)}</span></div>
                        <div className="flex justify-between"><span>VAT (7.5%)</span><span>{naira(vat)}</span></div>
                        <div className="flex justify-between font-black text-gray-900"><span>Paid from your wallet</span><span>{naira(total)}</span></div>
                        {balance !== null && <p className={balance < total ? "text-rose-600" : "text-gray-500"}>Wallet balance: {naira(balance)}</p>}
                    </div>
                    <p className="text-[11px] text-gray-500">Boosts can't be refunded from the app.</p>
                    <Button
                        onClick={buy}
                        disabled={buying || !prices || (balance !== null && balance < total)}
                        className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black"
                    >
                        {buying ? "Paying…" : `Pay ${naira(total)} and boost`}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
