import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Store } from "lucide-react";
import type { Product } from "@easybuka/shared";
import { ProductCard } from "@/page/marketplace/components/ProductCard";
import { Rail, RailItem, ScrollGrid, ScrollGridItem, SectionHeader } from "./dashboard-section";

// A separate deals row only earns its place once there's enough stock that it won't repeat the main grid.
const MIN_PRODUCTS_FOR_DEALS_ROW = 8;
const MIN_DEALS_FOR_ROW = 3;

const millis = (value: unknown): number => {
    const ts = value as { toMillis?: () => number } | undefined;
    return typeof ts?.toMillis === "function" ? ts.toMillis() : 0;
};

const discount = (p: Product) => (p.compareAtPrice ? (p.compareAtPrice - p.price) / p.compareAtPrice : 0);

const gridClass = "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5";

/** Marketplace: an optional "Today's deals" row, then a grid of the newest listings. */
export function ProductRails({ products, loading }: { products: Product[]; loading: boolean }) {
    const { deals, latest } = useMemo(() => {
        const discounted = products
            .filter((p) => p.status === "active" && p.compareAtPrice && p.compareAtPrice > p.price)
            .sort((a, b) => discount(b) - discount(a))
            .slice(0, 10);
        const showDeals = products.length >= MIN_PRODUCTS_FOR_DEALS_ROW && discounted.length >= MIN_DEALS_FOR_ROW;
        const dealIds = new Set(showDeals ? discounted.map((p) => p.id) : []);
        const newest = products
            .filter((p) => !dealIds.has(p.id))
            // In-stock first, then newest.
            .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") || millis(b.createdAt) - millis(a.createdAt))
            .slice(0, 10);
        return { deals: showDeals ? discounted : [], latest: newest };
    }, [products]);

    if (loading) {
        return (
            <section aria-label="Loading marketplace products">
                <SectionHeader title="New in the marketplace" />
                <div className={gridClass} aria-hidden>
                    {[0, 1, 2, 3, 4].map((n) => (
                        <div key={n} className={`space-y-2 ${n > 1 ? "hidden sm:block" : ""} ${n > 2 ? "sm:hidden lg:block" : ""}`}>
                            <div className="aspect-square animate-pulse rounded-2xl bg-muted" />
                            <div className="h-3 w-4/5 animate-pulse rounded bg-muted" />
                            <div className="h-3 w-2/5 animate-pulse rounded bg-muted" />
                        </div>
                    ))}
                </div>
            </section>
        );
    }

    if (products.length === 0) {
        return (
            <section aria-labelledby="marketplace-empty-title" className="flex flex-col items-start gap-4 rounded-2xl bg-[#FFFBEC] p-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FFDB58] text-gray-900">
                        <Store className="h-5 w-5" aria-hidden />
                    </span>
                    <div>
                        <h2 id="marketplace-empty-title" className="font-semibold text-gray-900">Sellers are stocking their shelves</h2>
                        <p className="text-sm text-gray-600">New products show up here as soon as they're listed.</p>
                    </div>
                </div>
                <Link to="/marketplace" className="text-sm font-medium text-gray-900 underline underline-offset-4">
                    Visit the marketplace
                </Link>
            </section>
        );
    }

    return (
        <>
            {deals.length > 0 && (
                <section aria-labelledby="deals-title">
                    <SectionHeader id="deals-title" title="Today's deals" actionHref="/marketplace" />
                    <Rail label="Today's deals">
                        {deals.map((product) => (
                            <RailItem key={product.id}>
                                <ProductCard product={product} />
                            </RailItem>
                        ))}
                    </Rail>
                </section>
            )}

            {latest.length > 0 && (
                <section aria-labelledby="new-arrivals-title">
                    <SectionHeader id="new-arrivals-title" title="New in the marketplace" actionHref="/marketplace" />
                    <ScrollGrid label="New in the marketplace" className="sm:grid-cols-3 lg:grid-cols-5">
                        {latest.map((product) => (
                            <ScrollGridItem key={product.id} width="w-[210px]">
                                <ProductCard product={product} />
                            </ScrollGridItem>
                        ))}
                    </ScrollGrid>
                </section>
            )}
        </>
    );
}
