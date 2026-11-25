import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { QueryDocumentSnapshot } from "firebase/firestore";
import { CheckCircle2 } from "lucide-react";
import type { Product } from "@easybuka/shared";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { MinOrderNotice } from "@/components/marketplace/min-order-notice";
import { useCart } from "@/context/cart-context";
import { minOrderProgress, useMinOrderAmount } from "@/lib/marketplace/min-order";
import { fetchCategoryBestSellers } from "@/lib/marketplace/recommendations";
import { ProductCard } from "../ProductCard";

interface YouMayAlsoLikeProps {
    product: Product;
    /** Similar items (Phase 1 recommendations), shown first. */
    similar: Product[];
    /** Already on the page elsewhere; not repeated. */
    exclude: string[];
}

/**
 * "You may also like" (spec 0009): similar items first, then the category's best sellers,
 * loading more as the buyer scrolls. Boosted products carry their "Sponsored" label (ProductCard).
 */
export function YouMayAlsoLike({ product, similar, exclude }: YouMayAlsoLikeProps) {
    const [more, setMore] = useState<Product[]>([]);
    const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
    const [done, setDone] = useState(false);
    const [busy, setBusy] = useState(false);
    const sentinel = useRef<HTMLDivElement>(null);

    // A different product: start again.
    useEffect(() => {
        setMore([]);
        setCursor(null);
        setDone(false);
    }, [product.id]);

    const loadMore = async () => {
        if (busy || done || !product.categoryId) return;
        setBusy(true);
        try {
            const page = await fetchCategoryBestSellers(product.categoryId, cursor);
            setMore((m) => [...m, ...page.products]);
            setCursor(page.cursor);
            if (!page.cursor) setDone(true);
        } catch (error) {
            console.error("Could not load best sellers:", error);
            setDone(true);
        } finally {
            setBusy(false);
        }
    };

    useEffect(() => {
        const el = sentinel.current;
        if (!el || done) return;
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) void loadMore();
        }, { rootMargin: "600px" });
        io.observe(el);
        return () => io.disconnect();
        // loadMore reads the latest cursor through state on each call.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [done, cursor, busy, product.id]);

    const skip = new Set([product.id, ...exclude]);
    const seen = new Set<string>();
    const list = [...similar, ...more].filter((p) => {
        if (skip.has(p.id) || seen.has(p.id)) return false;
        seen.add(p.id);
        return true;
    });

    if (list.length === 0 && done) return null;
    return (
        <section className="space-y-3" aria-labelledby="also-like">
            <h2 id="also-like" className="font-black text-base text-gray-950">You may also like</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {list.map((p) => <ProductCard key={p.id} product={p} />)}
            </div>
            {!done && (
                <div ref={sentinel} className="py-6 text-center text-[11px] text-gray-400">
                    {busy ? "Loading more…" : ""}
                </div>
            )}
        </section>
    );
}

interface AddedToCartSheetProps {
    open: boolean;
    product: Product;
    imageUrl: string;
    onClose: () => void;
}

/** After Add to cart: what was added and how far the cart is from the minimum order (spec 0009). */
export function AddedToCartSheet({ open, product, imageUrl, onClose }: AddedToCartSheetProps) {
    const navigate = useNavigate();
    const { cartItems } = useCart();
    const minimum = useMinOrderAmount();
    const itemsTotal = cartItems.filter((i) => i.type === "product").reduce((sum, i) => sum + (i.price || 0) * (i.quantity || 1), 0);
    const progress = minOrderProgress(itemsTotal, minimum);
    return (
        <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
            <SheetContent side="bottom" className="rounded-t-3xl max-w-xl mx-auto">
                <SheetHeader>
                    <SheetTitle className="flex items-center gap-2">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" /> Added to your cart
                    </SheetTitle>
                    <SheetDescription className="sr-only">The item is in your cart.</SheetDescription>
                </SheetHeader>
                <div className="px-4 pb-4 space-y-3">
                    <div className="flex items-center gap-3">
                        <img src={imageUrl || product.thumbnailUrl} alt="" className="w-14 h-14 rounded-xl object-cover border border-slate-200" />
                        <p className="text-xs font-bold text-gray-900 line-clamp-2">{product.title}</p>
                    </div>
                    {progress.minimum > 0 && (progress.met ? (
                        <p className="text-xs font-bold text-emerald-700">Your cart is over the ₦{progress.minimum.toLocaleString("en-NG")} minimum order.</p>
                    ) : (
                        <MinOrderNotice progress={progress} />
                    ))}
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={onClose} className="flex-1 h-11 rounded-xl font-bold text-xs">Keep shopping</Button>
                        <Button
                            onClick={() => {
                                onClose();
                                navigate("/cart");
                            }}
                            className="flex-1 h-11 rounded-xl bg-gray-950 hover:bg-gray-800 text-white font-bold text-xs"
                        >
                            {progress.met ? "Checkout" : "View cart"}
                        </Button>
                    </div>
                </div>
            </SheetContent>
        </Sheet>
    );
}
