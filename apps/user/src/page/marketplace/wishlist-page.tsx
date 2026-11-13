import React from "react";
import { providerProfilePath } from "@/lib/provider-profile";
import { Link, useNavigate } from "react-router-dom";
import { useWishlist } from "@/context/wishlist-context";
import { useCart } from "@/context/cart-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
    Heart,
    ShoppingCart,
    Trash2,
    ArrowRight,
    Package,
    Store,
    Flame,
    CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";

export default function WishlistPage() {
    const navigate = useNavigate();
    const { wishlist, removeFromWishlist, clearWishlist } = useWishlist();
    const { addToCart, isItemInCart } = useCart();

    const handleAddToCart = async (item: any) => {
        await addToCart({
            type: "product",
            productId: item.productId,
            productTitle: item.productTitle,
            thumbnailUrl: item.thumbnailUrl,
            price: item.price,
            quantity: 1,
            providerId: item.providerId,
            providerName: item.providerName,
            stock: item.stock,
        });
    };

    const handleAddAllToCart = async () => {
        const availableItems = wishlist.filter((i) => i.stock > 0);
        if (availableItems.length === 0) {
            toast.error("No in-stock items available to add to cart.");
            return;
        }

        for (const item of availableItems) {
            await addToCart({
                type: "product",
                productId: item.productId,
                productTitle: item.productTitle,
                thumbnailUrl: item.thumbnailUrl,
                price: item.price,
                quantity: 1,
                providerId: item.providerId,
                providerName: item.providerName,
                stock: item.stock,
            });
        }
        toast.success(`Added ${availableItems.length} items to your cart!`);
    };

    return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            {/* Breadcrumb */}
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/dashboard">Home</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/marketplace">Marketplace</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage>Wishlist & Saved Items</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <div className="p-2 rounded-2xl bg-rose-50 text-rose-600">
                            <Heart className="w-5 h-5 fill-rose-600" />
                        </div>
                        <h1 className="text-xl sm:text-2xl font-black text-gray-950 tracking-tight">
                            Saved Items
                        </h1>
                        <Badge className="bg-rose-100 text-rose-800 font-black text-xs px-2.5">
                            {wishlist.length}
                        </Badge>
                    </div>
                    <p className="text-xs text-gray-500">
                        Items you have bookmarked for later. Stocks and prices are updated live.
                    </p>
                </div>

                {wishlist.length > 0 && (
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={clearWishlist}
                            className="text-xs font-bold rounded-xl h-10 border-slate-200 text-gray-600 hover:text-rose-600 cursor-pointer"
                        >
                            <Trash2 className="w-4 h-4 mr-1.5" />
                            Clear All
                        </Button>
                        <Button
                            size="sm"
                            onClick={handleAddAllToCart}
                            className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs rounded-xl h-10 shadow-xs cursor-pointer flex items-center gap-1.5"
                        >
                            <ShoppingCart className="w-4 h-4" />
                            <span>Move All to Cart</span>
                        </Button>
                    </div>
                )}
            </div>

            {/* ITEMS LIST / GRID */}
            {wishlist.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {wishlist.map((item) => {
                        const inCart = isItemInCart({ productId: item.productId });
                        const discount = item.compareAtPrice && item.compareAtPrice > item.price
                            ? Math.round(((item.compareAtPrice - item.price) / item.compareAtPrice) * 100)
                            : null;

                        return (
                            <div
                                key={item.productId}
                                className="group relative flex flex-col rounded-3xl bg-white border border-slate-200/90 overflow-hidden shadow-xs hover:shadow-xl transition-all duration-300"
                            >
                                {/* Thumbnail Image */}
                                <div className="relative aspect-4/3 w-full bg-slate-50 overflow-hidden">
                                    <Link to={`/marketplace/product/${item.productId}`}>
                                        <img
                                            src={item.thumbnailUrl || "/placeholder-product.png"}
                                            alt={item.productTitle}
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                        />
                                    </Link>

                                    {/* Discount badge */}
                                    {discount && (
                                        <Badge className="absolute top-2.5 left-2.5 bg-rose-500 text-white font-black text-[10px] border-0">
                                            -{discount}% OFF
                                        </Badge>
                                    )}

                                    {/* Remove button */}
                                    <button
                                        type="button"
                                        onClick={() => removeFromWishlist(item.productId)}
                                        className="absolute top-2.5 right-2.5 p-2 rounded-full bg-white/90 hover:bg-white text-gray-500 hover:text-rose-600 shadow-md transition-colors cursor-pointer"
                                        title="Remove from wishlist"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>

                                {/* Body */}
                                <div className="p-4 flex-1 flex flex-col space-y-2.5">
                                    <div className="flex items-center justify-between text-[11px] text-gray-500">
                                        <span className="font-semibold text-amber-700 truncate max-w-[140px]">
                                            {item.categoryName}
                                        </span>
                                        {item.stock <= 3 && item.stock > 0 ? (
                                            <span className="text-amber-600 font-bold flex items-center gap-0.5">
                                                <Flame className="w-3 h-3 fill-current" /> Only {item.stock} left
                                            </span>
                                        ) : item.stock === 0 ? (
                                            <span className="text-rose-600 font-bold">Out of stock</span>
                                        ) : (
                                            <span className="text-emerald-700 font-medium">In Stock</span>
                                        )}
                                    </div>

                                    <Link
                                        to={`/marketplace/product/${item.productId}`}
                                        className="font-bold text-xs sm:text-sm text-gray-900 group-hover:text-amber-800 transition-colors line-clamp-2 leading-snug"
                                    >
                                        {item.productTitle}
                                    </Link>

                                    <Link
                                        to={providerProfilePath(item.providerId, "products")}
                                        className="text-[11px] text-gray-500 hover:text-amber-800 flex items-center gap-1 truncate"
                                    >
                                        <Store className="w-3 h-3 text-gray-400" />
                                        <span className="truncate">{item.providerName}</span>
                                    </Link>

                                    {/* Price */}
                                    <div className="mt-auto pt-2 flex items-baseline gap-2">
                                        <span className="text-base font-black text-gray-950">
                                            ₦{Number(item.price).toLocaleString("en-NG")}
                                        </span>
                                        {item.compareAtPrice && item.compareAtPrice > item.price && (
                                            <span className="text-xs text-gray-400 line-through">
                                                ₦{Number(item.compareAtPrice).toLocaleString("en-NG")}
                                            </span>
                                        )}
                                    </div>

                                    {/* Add to Cart button */}
                                    <Button
                                        size="sm"
                                        onClick={() => handleAddToCart(item)}
                                        disabled={item.stock === 0}
                                        className={`w-full font-bold text-xs h-10 rounded-xl transition-all shadow-xs cursor-pointer ${
                                            inCart
                                                ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                                : "bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950"
                                        }`}
                                    >
                                        <ShoppingCart className="w-3.5 h-3.5 mr-1.5" />
                                        {inCart ? "Item in Cart" : "Add to Cart"}
                                    </Button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="py-20 text-center bg-white rounded-3xl border border-slate-200 p-8 space-y-4 max-w-xl mx-auto">
                    <div className="w-16 h-16 rounded-full bg-rose-50 flex items-center justify-center text-rose-500 mx-auto shadow-inner">
                        <Heart className="w-8 h-8" />
                    </div>
                    <div className="space-y-1">
                        <h3 className="text-lg font-black text-gray-950">Your Wishlist is Empty</h3>
                        <p className="text-xs text-gray-500 max-w-sm mx-auto">
                            Save products you love as you browse tools, hardware, materials, and equipment to buy them later.
                        </p>
                    </div>
                    <Button
                        onClick={() => navigate("/marketplace")}
                        className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs px-6 h-11 rounded-2xl shadow-xs cursor-pointer"
                    >
                        <span>Explore Marketplace</span>
                        <ArrowRight className="w-4 h-4 ml-1.5" />
                    </Button>
                </div>
            )}
        </div>
    );
}
