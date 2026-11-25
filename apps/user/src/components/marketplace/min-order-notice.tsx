// Minimum checkout (spec 0009): how far the cart is from the admin's minimum.
// Shown on the cart page, the cart drawer and checkout; nothing shows once met.
import { ShoppingBag } from "lucide-react";
import type { MinOrderProgress } from "@/lib/marketplace/min-order";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

export function MinOrderNotice({ progress, className = "" }: { progress: MinOrderProgress; className?: string }) {
    if (progress.met) return null;
    return (
        <div role="status" className={`rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-1.5 ${className}`}>
            <p className="flex items-start gap-2 text-xs text-gray-800">
                <ShoppingBag className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" aria-hidden />
                <span>
                    Add <span className="font-black text-gray-950">{naira(progress.short)}</span> more to check out. The minimum
                    order is {naira(progress.minimum)} (before discounts and delivery).
                </span>
            </p>
            <div
                className="h-1.5 rounded-full bg-amber-100 overflow-hidden"
                role="progressbar"
                aria-label="Progress to the minimum order"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress.percent}
            >
                <div className="h-full rounded-full bg-amber-400 transition-all" style={{ width: `${progress.percent}%` }} />
            </div>
        </div>
    );
}
