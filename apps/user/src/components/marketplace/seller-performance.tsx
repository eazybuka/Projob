import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { Clock } from "lucide-react";
import type { SellerStats } from "@easybuka/shared";
import { db } from "@/config/firebase";

/** Below this many orders in 90 days the numbers say too little to show. */
const MIN_ORDERS = 3;

/**
 * "Usually ships in 2 days · 96% on time" from seller_stats/{uid} (spec 0009 lifecycle),
 * rebuilt daily from the seller's last 90 days. Shows nothing for new sellers.
 */
export function SellerPerformance({ sellerId, className = "" }: { sellerId: string; className?: string }) {
    const [stats, setStats] = useState<SellerStats | null>(null);
    useEffect(() => {
        if (!sellerId) return;
        let live = true;
        getDoc(doc(db, "seller_stats", sellerId))
            .then((snap) => live && setStats(snap.exists() ? (snap.data() as SellerStats) : null))
            .catch((error) => console.warn("Seller stats unavailable:", error));
        return () => {
            live = false;
        };
    }, [sellerId]);

    if (!stats || stats.orders < MIN_ORDERS) return null;
    const parts: string[] = [];
    if (stats.usualShipDays) parts.push(`Usually ships in ${stats.usualShipDays} ${stats.usualShipDays === 1 ? "day" : "days"}`);
    if (stats.onTimeRate !== null) parts.push(`${stats.onTimeRate}% on time`);
    if (!parts.length) return null;
    return (
        <span className={`flex items-center gap-1.5 ${className}`}>
            <Clock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <span>{parts.join(" · ")}</span>
        </span>
    );
}
