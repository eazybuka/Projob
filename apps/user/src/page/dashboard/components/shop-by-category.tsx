import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, getDocs, query, where } from "firebase/firestore";
import { Car, Cpu, Hammer, LayoutGrid, ShoppingBag, Sparkles, SprayCan, Utensils, Wrench, type LucideIcon } from "lucide-react";
import { db } from "@/config/firebase";
import { DEFAULT_PRODUCT_CATEGORIES, type ProductCategory } from "@easybuka/shared";
import { SectionHeader } from "./dashboard-section";

// Category docs store a lucide icon name.
const CATEGORY_ICONS: Record<string, LucideIcon> = { Wrench, Cpu, Sparkles, SprayCan, Utensils, Car, Hammer };
const TINTS = [
    "bg-amber-50 text-amber-700",
    "bg-sky-50 text-sky-700",
    "bg-rose-50 text-rose-600",
    "bg-emerald-50 text-emerald-700",
    "bg-orange-50 text-orange-700",
    "bg-slate-100 text-slate-700",
    "bg-violet-50 text-violet-700",
];

const tileClass =
    "group flex w-[76px] shrink-0 flex-col items-center gap-2 text-center focus-visible:outline-none sm:w-auto";
const iconClass =
    "flex h-14 w-14 items-center justify-center rounded-full transition group-hover:scale-105 group-focus-visible:ring-2 group-focus-visible:ring-amber-400";

export function ShopByCategory() {
    const [categories, setCategories] = useState<ProductCategory[]>(DEFAULT_PRODUCT_CATEGORIES);

    useEffect(() => {
        let cancelled = false;
        getDocs(query(collection(db, "product_categories"), where("isActive", "==", true)))
            .then((snap) => {
                if (cancelled || snap.empty) return;
                setCategories(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductCategory, "id">) })));
            })
            .catch((err) => console.warn("Dashboard: could not load product categories:", err));
        return () => {
            cancelled = true;
        };
    }, []);

    const shown = [...categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).slice(0, 7);

    return (
        <section aria-labelledby="shop-by-category-title">
            <SectionHeader id="shop-by-category-title" title="Shop by category" />
            <div className="-mx-3 flex gap-3 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-8 sm:gap-4 sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
                {shown.map((cat, i) => {
                    const Icon = CATEGORY_ICONS[cat.icon] || ShoppingBag;
                    return (
                        <Link key={cat.id} to={`/marketplace/search?category=${encodeURIComponent(cat.id)}`} className={tileClass}>
                            <span className={`${iconClass} ${TINTS[i % TINTS.length]}`}>
                                <Icon className="h-6 w-6" aria-hidden />
                            </span>
                            <span className="line-clamp-2 text-xs leading-tight text-gray-700">{cat.name}</span>
                        </Link>
                    );
                })}
                <Link to="/marketplace" className={tileClass}>
                    <span className={`${iconClass} bg-[#FFDB58] text-gray-900`}>
                        <LayoutGrid className="h-6 w-6" aria-hidden />
                    </span>
                    <span className="text-xs leading-tight text-gray-700">All</span>
                </Link>
            </div>
        </section>
    );
}
