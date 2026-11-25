// Minimum marketplace checkout (spec 0009). The cart's items total, at
// today's prices and before coupons, credit and delivery, must reach the
// admin's minimum: platform_settings/marketplace.minOrderAmount, ₦10,000
// unless set (0 turns it off). Team-up orders are exempt. placeProductOrder
// (functions/src/payments/checkout-minimum.ts) enforces it; this file only
// tells the buyer early. Keep parseMinOrderAmount in step with the server's.
import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/config/firebase";

export const DEFAULT_MIN_ORDER_AMOUNT = 10000;
const MAX_MIN_ORDER_AMOUNT = 1_000_000;

export function parseMinOrderAmount(raw: Record<string, unknown> | undefined): number {
    const n = raw?.minOrderAmount;
    return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_MIN_ORDER_AMOUNT ? n : DEFAULT_MIN_ORDER_AMOUNT;
}

export interface MinOrderProgress {
    /** The minimum in naira (0 = none). */
    minimum: number;
    met: boolean;
    /** Naira still to add; 0 once met. */
    short: number;
    /** 0–100, for a progress bar. */
    percent: number;
}

export function minOrderProgress(itemsTotal: number, minimum: number): MinOrderProgress {
    if (minimum <= 0) return { minimum: 0, met: true, short: 0, percent: 100 };
    const short = Math.max(0, minimum - itemsTotal);
    return { minimum, met: short === 0, short, percent: Math.min(100, Math.max(0, Math.floor((itemsTotal / minimum) * 100))) };
}

let minOrder: Promise<number> | null = null;
/** The admin's minimum, read once per visit; the default if it can't be read (the server decides anyway). */
export function loadMinOrderAmount(): Promise<number> {
    minOrder ??= getDoc(doc(db, "platform_settings", "marketplace"))
        .then((snap) => parseMinOrderAmount(snap.data()))
        .catch(() => {
            minOrder = null; // try again next time
            return DEFAULT_MIN_ORDER_AMOUNT;
        });
    return minOrder;
}

/** The minimum order amount; the default until the admin's setting has loaded. */
export function useMinOrderAmount(): number {
    const [amount, setAmount] = useState(DEFAULT_MIN_ORDER_AMOUNT);
    useEffect(() => {
        let cancelled = false;
        loadMinOrderAmount().then((n) => {
            if (!cancelled) setAmount(n);
        });
        return () => {
            cancelled = true;
        };
    }, []);
    return amount;
}
