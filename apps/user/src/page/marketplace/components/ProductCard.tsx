import React from "react";
import { providerProfilePath } from "@/lib/provider-profile";
import { Link, useNavigate } from "react-router-dom";
import { Star, ShieldCheck, MapPin, ShoppingCart, MessageSquare, Flame, Heart, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useCart } from "@/context/cart-context";
import { useWishlist } from "@/context/wishlist-context";
import { type Product } from "@easybuka/shared";
import { toast } from "sonner";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { useNow } from "@/hooks/use-now";
import { formatCountdown, liveSale, salePhase, toMs } from "@/lib/marketplace/flash-sale";
import { isBoosted } from "@/lib/marketplace/sponsored";

interface ProductCardProps {
    product: Product;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product }) => {
    const navigate = useNavigate();
    const { addToCart, isItemInCart } = useCart();
    const { isInWishlist, toggleWishlist } = useWishlist();

    // Flash sale (spec 0009): only cards with a sale tick every second.
    const now = useNow(product.flashSale ? 1000 : 0);
    const sale = liveSale(product, now);
    const upcoming = product.flashSale && !product.hasVariants && salePhase(product.flashSale, now) === "upcoming" ? product.flashSale : null;
    const price = sale ? sale.salePrice : Number(product.price || 0);
    const wasPrice = sale ? sale.regularPrice : product.compareAtPrice && product.compareAtPrice > product.price ? product.compareAtPrice : null;

    const discountPercentage = sale
        ? Math.round(((sale.regularPrice - sale.salePrice) / sale.regularPrice) * 100)
        : product.compareAtPrice && product.compareAtPrice > product.price
        ? Math.round(((product.compareAtPrice - product.price) / product.compareAtPrice) * 100)
        : null;

    const requireAuth = useRequireAuth();
    const inCart = isItemInCart({ productId: product.id });
    const isWishlisted = isInWishlist(product.id);

    const handleAddToCart = async (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();

        await addToCart({
            type: "product",
            productId: product.id,
            productTitle: product.title,
            thumbnailUrl: product.thumbnailUrl || (product.images && product.images[0]) || "",
            price,
            quantity: 1,
            providerId: product.providerId,
            providerName: product.providerName,
            shippingFee: product.shipping?.shippingFee || 0,
            stock: product.stock,
        });
    };

    const handleToggleWishlist = async (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        await toggleWishlist(product);
    };

    const handleChatSeller = (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        if (!requireAuth("message the seller")) return;
        // Redirect to messages with pre-composed query param
        navigate(`/messages?recipientId=${product.providerId}&productId=${product.id}&productTitle=${encodeURIComponent(product.title)}`);
    };

    return (
        <div
            // Hand the product over so its page shows at once, then refreshes (PERF-01).
            onClick={() => navigate(`/marketplace/product/${product.id}`, { state: { product } })}
            className="group relative flex flex-col rounded-3xl bg-white border border-slate-200/80 shadow-xs hover:shadow-xl hover:border-amber-300 transition-all duration-300 overflow-hidden cursor-pointer h-full"
        >
            {/* Top Badges */}
            <div className="absolute top-2.5 left-2.5 z-10 flex flex-col gap-1 items-start">
                {sale && (
                    <Badge className="bg-gray-950 text-amber-300 font-extrabold text-[10px] px-2 py-0.5 shadow-xs border-0 flex items-center gap-1 tabular-nums">
                        <Zap className="w-3 h-3 fill-current" />
                        Ends in {formatCountdown(toMs(sale.endsAt) - now)}
                    </Badge>
                )}
                {upcoming && (
                    <Badge className="bg-white/90 text-gray-900 font-bold text-[10px] px-2 py-0.5 shadow-xs border border-amber-300 flex items-center gap-1 tabular-nums">
                        <Zap className="w-3 h-3 text-amber-500" />
                        Sale in {formatCountdown(toMs(upcoming.startsAt) - now)}
                    </Badge>
                )}
                {discountPercentage && (
                    <Badge className="bg-rose-500 hover:bg-rose-600 text-white font-extrabold text-[10px] tracking-wide px-2 py-0.5 shadow-xs border-0">
                        -{discountPercentage}% OFF
                    </Badge>
                )}
                {product.stock <= 3 && product.stock > 0 && (
                    <Badge className="bg-amber-500 text-gray-950 font-bold text-[9px] px-1.5 py-0.5 flex items-center gap-0.5 shadow-xs border-0">
                        <Flame className="w-2.5 h-2.5 fill-current" />
                        Only {product.stock} left
                    </Badge>
                )}
                {product.stock === 0 && (
                    <Badge className="bg-gray-800 text-white font-bold text-[9px] px-1.5 py-0.5">
                        Out of Stock
                    </Badge>
                )}
            </div>

            {/* Paid placement is always labelled (spec 0009). */}
            {isBoosted(product, now || Date.now()) && (
                <span className="absolute top-12 right-2.5 z-10 px-1.5 py-0.5 rounded-md bg-white/90 text-[9px] font-bold uppercase tracking-wide text-gray-500 shadow-xs">
                    Sponsored
                </span>
            )}

            {/* Top Right Wishlist Heart */}
            <button
                type="button"
                onClick={handleToggleWishlist}
                className="absolute top-2.5 right-2.5 z-10 p-2 rounded-full bg-white/90 hover:bg-white text-gray-400 hover:text-rose-500 shadow-md backdrop-blur-xs transition-all hover:scale-110 cursor-pointer"
                title={isWishlisted ? "Remove from wishlist" : "Save to wishlist"}
            >
                <Heart
                    className={`w-4 h-4 transition-colors ${
                        isWishlisted ? "fill-rose-500 text-rose-500" : "text-gray-500 hover:text-rose-500"
                    }`}
                />
            </button>

            {/* Product Image */}
            <div className="relative aspect-4/3 w-full bg-slate-50 overflow-hidden">
                <img
                    src={product.thumbnailUrl || (product.images && product.images[0]) || "/placeholder-product.png"}
                    alt={product.title}
                    className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
                    loading="lazy"
                />
                {product.shipping?.freeShipping && (
                    <div className="absolute bottom-2 left-2 bg-emerald-600/90 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                        Free Delivery
                    </div>
                )}
            </div>

            {/* Card Content */}
            <div className="flex flex-col flex-1 p-3.5 sm:p-4 space-y-2">
                {/* Category & Rating */}
                <div className="flex items-center justify-between text-[11px] text-gray-500">
                    <span className="font-semibold text-amber-700 truncate max-w-[120px]">
                        {product.categoryName}
                    </span>
                    <div className="flex items-center gap-1 font-bold text-gray-900">
                        <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                        <span>{product.reviewCount && product.rating ? product.rating.toFixed(1) : "New"}</span>
                        <span className="text-gray-400 font-normal">({product.reviewCount || 0})</span>
                    </div>
                </div>

                {/* Title */}
                <h3 className="font-bold text-gray-900 text-xs sm:text-sm line-clamp-2 leading-snug group-hover:text-amber-800 transition-colors">
                    {product.title}
                </h3>

                {/* Seller & Location Badge (Clickable link to provider storefront) */}
                <div className="flex items-center justify-between text-[11px] text-gray-500 pt-0.5 border-t border-slate-100">
                    <div
                        onClick={(e) => {
                            e.stopPropagation();
                            navigate(providerProfilePath(product.providerId, "products"));
                        }}
                        className="flex items-center gap-1 truncate max-w-[130px] hover:text-amber-700 transition-colors cursor-pointer group/seller"
                        title={product.providerVerified ? `Verified seller: view ${product.providerName}'s store` : `View ${product.providerName}'s store`}
                    >
                        {/* Only sellers whose identity EazyBuka checked (KYC) get the shield. */}
                        {product.providerVerified && (
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-label="Verified seller" />
                        )}
                        <span className="truncate text-gray-700 font-medium group-hover/seller:text-amber-800 group-hover/seller:underline">
                            {product.providerName}
                        </span>
                    </div>
                    {product.location?.city && (
                        <div className="flex items-center gap-0.5 text-gray-400 shrink-0">
                            <MapPin className="w-3 h-3 text-gray-400" />
                            <span>{product.location.city}</span>
                        </div>
                    )}
                </div>

                {/* Price & Savings */}
                <div className="mt-auto pt-2 flex items-baseline gap-2">
                    <span className={`text-base sm:text-lg font-black ${sale ? "text-rose-600" : "text-gray-950"}`}>
                        ₦{price.toLocaleString("en-NG")}
                    </span>
                    {wasPrice && (
                        <span className="text-xs text-gray-400 line-through">
                            ₦{Number(wasPrice).toLocaleString("en-NG")}
                        </span>
                    )}
                </div>

                {/* Action Buttons: Add to Cart & Chat */}
                <div className="pt-2 flex items-center gap-2">
                    <Button
                        size="sm"
                        onClick={handleAddToCart}
                        disabled={product.stock === 0}
                        className={`flex-1 font-bold text-xs h-9 rounded-xl transition-all shadow-xs cursor-pointer ${
                            inCart
                                ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                : "bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950"
                        }`}
                    >
                        <ShoppingCart className="w-3.5 h-3.5 mr-1.5" />
                        {inCart ? "In Cart" : "Add to Cart"}
                    </Button>

                    <Button
                        variant="outline"
                        size="icon"
                        onClick={handleChatSeller}
                        className="h-9 w-9 rounded-xl border-slate-200 hover:border-amber-300 hover:bg-amber-50 text-gray-700 shrink-0 cursor-pointer"
                        title="Chat with Seller"
                    >
                        <MessageSquare className="w-4 h-4 text-gray-700" />
                    </Button>
                </div>
            </div>
        </div>
    );
};
