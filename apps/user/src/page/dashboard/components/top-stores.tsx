import { useMemo } from "react";
import { providerProfilePath } from "@/lib/provider-profile";
import { Link } from "react-router-dom";
import { BadgeCheck, ChevronRight, Star } from "lucide-react";
import type { Product } from "@easybuka/shared";
import { SectionHeader } from "./dashboard-section";

interface Store {
    id: string;
    name: string;
    avatar?: string;
    verified: boolean;
    rating: number;
    productCount: number;
    sold: number;
}

const avatarFor = (name: string) =>
    `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=FFDB58&color=000`;

/** Sellers behind the live listings, busiest first, each linking to their storefront. */
export function TopStores({ products }: { products: Product[] }) {
    const stores = useMemo(() => {
        const byId = new Map<string, Store>();
        for (const p of products) {
            if (!p.providerId) continue;
            const store = byId.get(p.providerId) ?? {
                id: p.providerId,
                name: p.providerName || "EazyBuka seller",
                avatar: p.providerProfileImage,
                verified: !!p.providerVerified,
                rating: Number(p.providerRating) || 0,
                productCount: 0,
                sold: 0,
            };
            store.productCount += 1;
            store.sold += Number(p.soldCount) || 0;
            byId.set(p.providerId, store);
        }
        return [...byId.values()]
            .sort((a, b) => b.sold - a.sold || b.productCount - a.productCount)
            .slice(0, 4);
    }, [products]);

    if (stores.length === 0) return null;

    return (
        <section aria-labelledby="top-stores-title">
            <SectionHeader id="top-stores-title" title="Stores on EazyBuka" actionHref="/marketplace" actionLabel="Shop all" />
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {stores.map((store) => (
                    <li key={store.id} className="min-w-0">
                        <Link
                            to={providerProfilePath(store.id, "products")}
                            className="group flex items-center gap-3 rounded-2xl bg-card p-4 ring-1 ring-border transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                        >
                            <img
                                src={store.avatar || avatarFor(store.name)}
                                alt=""
                                className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-[#FFF7D6]"
                            />
                            <div className="min-w-0 flex-1">
                                <p className="flex items-center gap-1 truncate text-sm font-semibold text-foreground">
                                    <span className="truncate">{store.name}</span>
                                    {store.verified && <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Verified seller" />}
                                </p>
                                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <span>{store.productCount} product{store.productCount === 1 ? "" : "s"}</span>
                                    {store.rating > 0 && (
                                        <span className="inline-flex items-center gap-0.5">
                                            <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" aria-hidden />
                                            {store.rating.toFixed(1)}
                                        </span>
                                    )}
                                </p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" aria-hidden />
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    );
}
