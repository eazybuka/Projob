import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { Zap } from "lucide-react";
import type { ProductFlashSale } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { formatCountdown, percentSold, salePhase, toMs } from "@/lib/marketplace/flash-sale";

interface FlashSaleBannerProps {
    sale: ProductFlashSale;
    now: number;
}

/** Countdown and "% sold" for a product's flash sale; units sold come live from flash_sales/{id}. */
export function FlashSaleBanner({ sale, now }: FlashSaleBannerProps) {
    const [sold, setSold] = useState<number | null>(null);

    useEffect(() => {
        const unsub = onSnapshot(
            doc(db, "flash_sales", sale.id),
            (snap) => setSold(Number(snap.data()?.sold) || 0),
            (err) => console.warn("Could not follow the flash sale:", err)
        );
        return () => unsub();
    }, [sale.id]);

    const phase = salePhase(sale, now);
    if (phase === "over") return null;
    const pct = sold === null ? 0 : percentSold(sold, sale.quantity);
    const left = sold === null ? null : Math.max(0, sale.quantity - sold);
    const off = Math.round(((sale.regularPrice - sale.salePrice) / sale.regularPrice) * 100);

    return (
        <div className="p-4 rounded-2xl bg-gray-950 text-white space-y-2.5" aria-label="Flash sale">
            <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 font-black text-amber-300 text-sm">
                    <Zap className="w-4 h-4 fill-current" />
                    {phase === "live" ? `Flash sale · ${off}% off` : "Flash sale coming"}
                </span>
                <span className="text-xs text-gray-300 tabular-nums">
                    {phase === "live" ? "Ends in " : "Starts in "}
                    <strong className="text-white">{formatCountdown(toMs(phase === "live" ? sale.endsAt : sale.startsAt) - now)}</strong>
                </span>
            </div>
            {phase === "upcoming" ? (
                <p className="text-xs text-gray-300">
                    ₦{sale.salePrice.toLocaleString("en-NG")} instead of ₦{sale.regularPrice.toLocaleString("en-NG")}, for {sale.quantity} units only.
                </p>
            ) : (
                <div className="space-y-1">
                    <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                        <div className="h-full bg-amber-400 rounded-full transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="text-[11px] text-gray-300">
                        {left === null ? "Checking stock…" : left === 0 ? "Sold out at the sale price" : `${pct}% sold · ${left} left at this price`}
                    </p>
                </div>
            )}
        </div>
    );
}
