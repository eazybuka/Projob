import { Award, Heart, ShoppingCart, Star, Store, Users } from "lucide-react";
import type { Product, ProductFlashSale, ProductVariant } from "@easybuka/shared";
import { Button } from "@/components/ui/button";
import { formatCountdown, toMs } from "@/lib/marketplace/flash-sale";
import { formatSold, optionStyle, percentOff, soldOut } from "@/lib/marketplace/product-page";

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

interface PriceBlockProps {
    price: number;
    regular: number | null | undefined;
    /** The flash sale while it is live (real end time only). */
    sale: ProductFlashSale | null;
    now: number;
    /** A live team offer: the price each buyer pays in a team. */
    team: { price: number; size: number } | null;
}

/** Big current price, the struck-through regular price, the discount, and live offers (spec 0009). */
export function PriceBlock({ price, regular, sale, now, team }: PriceBlockProps) {
    const off = percentOff(price, regular);
    return (
        <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-3xl font-black text-gray-950 tabular-nums">{naira(price)}</span>
                {off !== null && (
                    <>
                        <span className="text-sm text-gray-400 line-through tabular-nums">{naira(Number(regular))}</span>
                        <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-xs font-black">-{off}%</span>
                    </>
                )}
            </div>
            {sale && (
                <p className="text-xs font-bold text-rose-700 tabular-nums">
                    Flash sale ends in {formatCountdown(toMs(sale.endsAt) - now)}
                </p>
            )}
            {team && team.price < price && (
                <a href="#team-up" className="inline-flex items-center gap-1.5 text-xs font-bold text-violet-700 hover:underline">
                    <Users className="w-3.5 h-3.5" />
                    {naira(team.price)} each with Team up ({team.size} people)
                </a>
            )}
        </div>
    );
}

interface SocialProofProps {
    product: Product;
    topSellerIn: string | null;
}

/** Sold count, stars that jump to the reviews, and "Top seller in …" (only real numbers). */
export function SocialProof({ product, topSellerIn }: SocialProofProps) {
    const sold = formatSold(product.soldCount);
    const rated = (product.reviewCount || 0) > 0 && (product.rating || 0) > 0;
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            {sold && <span className="font-bold text-gray-900">{sold}</span>}
            {sold && rated && <span className="text-gray-300" aria-hidden>|</span>}
            {rated && (
                <a href="#reviews" className="flex items-center gap-1 font-bold text-gray-900 hover:underline">
                    <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                    {product.rating.toFixed(1)}
                    <span className="font-normal text-gray-500">({product.reviewCount} {product.reviewCount === 1 ? "review" : "reviews"})</span>
                </a>
            )}
            {topSellerIn && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold">
                    <Award className="w-3.5 h-3.5" /> Top seller in {topSellerIn}
                </span>
            )}
        </div>
    );
}

interface OptionPickerProps {
    product: Product;
    selected: ProductVariant | null;
    onSelect: (v: ProductVariant) => void;
}

/** Options as photo swatches (when they all have photos) or chips; sold-out ones greyed out. */
export function OptionPicker({ product, selected, onSelect }: OptionPickerProps) {
    const variants = product.variants || [];
    if (!product.hasVariants || variants.length === 0) return null;
    const style = optionStyle(variants);
    return (
        <fieldset className="space-y-2">
            <legend className="text-xs font-bold text-gray-700">
                Option: <span className="text-gray-950">{selected?.title || "choose one"}</span>
                {selected && soldOut(selected) && <span className="ml-1.5 text-rose-600">(sold out)</span>}
            </legend>
            <div className="flex flex-wrap gap-2">
                {variants.map((v) => {
                    const active = selected?.id === v.id;
                    const out = soldOut(v);
                    const priceNote = v.price !== product.price ? ` · ${naira(v.price)}` : "";
                    return style === "swatch" ? (
                        <button
                            key={v.id}
                            type="button"
                            onClick={() => onSelect(v)}
                            aria-pressed={active}
                            title={`${v.title}${priceNote}${out ? " (sold out)" : ""}`}
                            className={`relative w-16 rounded-xl overflow-hidden border-2 cursor-pointer text-left ${
                                active ? "border-amber-500 ring-2 ring-amber-400/30" : "border-slate-200 hover:border-slate-300"
                            } ${out ? "opacity-40" : ""}`}
                        >
                            <img src={v.imageUrl} alt="" className="w-16 h-16 object-cover" />
                            <span className="block px-1 py-0.5 text-[10px] font-bold text-gray-800 truncate">{v.title}</span>
                            {out && <span className="absolute inset-x-0 top-6 text-center text-[9px] font-black text-white bg-gray-900/70">SOLD OUT</span>}
                        </button>
                    ) : (
                        <button
                            key={v.id}
                            type="button"
                            onClick={() => onSelect(v)}
                            aria-pressed={active}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                                active ? "bg-amber-400 border-amber-500 text-gray-950" : "bg-white border-slate-200 hover:border-slate-300 text-gray-700"
                            } ${out ? "opacity-40 line-through" : ""}`}
                        >
                            {v.title}
                            {priceNote && <span className="ml-1 font-semibold opacity-80">{priceNote.slice(3)}</span>}
                        </button>
                    );
                })}
            </div>
        </fieldset>
    );
}

interface StickyBuyBarProps {
    disabled: boolean;
    inCart: boolean;
    saved: boolean;
    onStore: () => void;
    onWishlist: () => void;
    onAddToCart: () => void;
    onBuyNow: () => void;
}

/** Phones: Store, Wishlist, Add to cart and Buy now always in reach. */
export function StickyBuyBar({ disabled, inCart, saved, onStore, onWishlist, onAddToCart, onBuyNow }: StickyBuyBarProps) {
    return (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] flex items-center gap-2">
            <button type="button" onClick={onStore} className="flex flex-col items-center w-11 text-[10px] font-bold text-gray-600 cursor-pointer">
                <Store className="w-5 h-5" /> Store
            </button>
            <button type="button" onClick={onWishlist} aria-pressed={saved} className="flex flex-col items-center w-11 text-[10px] font-bold text-gray-600 cursor-pointer">
                <Heart className={`w-5 h-5 ${saved ? "fill-rose-500 text-rose-500" : ""}`} /> {saved ? "Saved" : "Save"}
            </button>
            <Button
                onClick={onAddToCart}
                disabled={disabled}
                className={`flex-1 h-11 rounded-xl font-black text-xs ${inCart ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950"}`}
            >
                <ShoppingCart className="w-4 h-4 mr-1" />
                {inCart ? "In cart" : "Add to cart"}
            </Button>
            <Button onClick={onBuyNow} disabled={disabled} className="flex-1 h-11 rounded-xl bg-gray-950 hover:bg-gray-800 text-white font-black text-xs">
                Buy now
            </Button>
        </div>
    );
}
