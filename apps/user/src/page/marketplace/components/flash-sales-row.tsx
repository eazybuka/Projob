import { useEffect, useState } from "react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import type { Product } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { fetchByIds } from "@/lib/marketplace/recommendations";
import { salePhase } from "@/lib/marketplace/flash-sale";
import { ProductRail } from "./product-rail";

/** Live and upcoming flash sales, soonest to end first (spec 0009). Hidden when there are none. */
export function FlashSalesRow() {
    const [products, setProducts] = useState<Product[]>([]);

    useEffect(() => {
        let cancelled = false;
        getDocs(query(collection(db, "flash_sales"), where("status", "==", "active"), orderBy("endsAt", "asc"), limit(30)))
            .then((snap) => fetchByIds(snap.docs.map((d) => String(d.data().productId))))
            .then((list) => {
                if (cancelled) return;
                const now = Date.now();
                // Live sales first, then upcoming ones; anything already over is left out.
                const live = list.filter((p) => salePhase(p.flashSale, now) === "live");
                const upcoming = list.filter((p) => salePhase(p.flashSale, now) === "upcoming");
                setProducts([...live, ...upcoming]);
            })
            .catch((err) => console.error("Error loading flash sales:", err));
        return () => {
            cancelled = true;
        };
    }, []);

    return <ProductRail title="⚡ Flash sales" products={products} />;
}
