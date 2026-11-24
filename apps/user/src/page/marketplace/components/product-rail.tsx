import type { ReactNode } from "react";
import type { Product } from "@easybuka/shared";
import { ProductCard } from "./ProductCard";

interface ProductRailProps {
    title: string;
    products: Product[];
    /** Optional link or button on the right of the title, e.g. "Visit store". */
    action?: ReactNode;
}

/** A titled, horizontally scrolling row of product cards. Renders nothing when empty. */
export function ProductRail({ title, products, action }: ProductRailProps) {
    if (products.length === 0) return null;
    return (
        <section className="space-y-3 pt-4" aria-label={title}>
            <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg sm:text-xl font-black text-gray-900 tracking-tight">{title}</h2>
                {action}
            </div>
            <div className="-mx-3 px-3 sm:mx-0 sm:px-0 flex gap-3 sm:gap-4 overflow-x-auto snap-x snap-mandatory pb-2">
                {products.map((p) => (
                    <div key={p.id} className="snap-start shrink-0 w-[46%] sm:w-[30%] lg:w-[23%]">
                        <ProductCard product={p} />
                    </div>
                ))}
            </div>
        </section>
    );
}
