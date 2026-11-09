import { useEffect, useState } from "react";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "@/config/firebase";
import type { Product } from "@easybuka/shared";

/** One read of live marketplace listings, shared by the dashboard's product grid and store row. */
export function useMarketplaceProducts(max = 40) {
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        getDocs(query(collection(db, "products"), where("status", "in", ["active", "out_of_stock"]), limit(max)))
            .then((snap) => {
                if (cancelled) return;
                setProducts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) })));
            })
            .catch((err) => console.error("Dashboard: could not load products:", err))
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [max]);

    return { products, loading };
}
