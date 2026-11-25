// A seller's public numbers for the product page (spec 0009): seller_stats/{uid} (rebuilt
// daily: shipping speed, on-time rate, items sold, rating) and the handling days on their
// public profile (for "Arrives by" dates). Both are public reads.
import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import type { SellerStats } from "@easybuka/shared";
import { db } from "@/config/firebase";

export interface SellerInfo {
    stats: SellerStats | null;
    /** Days the seller needs to ship after accepting; null when they haven't said. */
    handlingDays: number | null;
}

export function useSellerInfo(sellerId: string | undefined): SellerInfo {
    const [info, setInfo] = useState<SellerInfo>({ stats: null, handlingDays: null });
    useEffect(() => {
        if (!sellerId) return;
        let live = true;
        Promise.all([
            getDoc(doc(db, "seller_stats", sellerId)).catch(() => null),
            getDoc(doc(db, "publicProfiles", sellerId)).catch(() => null),
        ]).then(([stats, profile]) => {
            if (!live) return;
            const days = profile?.data()?.handlingDays;
            setInfo({
                stats: stats?.exists() ? (stats.data() as SellerStats) : null,
                handlingDays: Number.isInteger(days) ? Number(days) : null,
            });
        });
        return () => {
            live = false;
        };
    }, [sellerId]);
    return info;
}
