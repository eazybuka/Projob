import React, { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import {
    doc,
    getDoc,
    getDocFromCache,
    collection,
    query,
    where,
    onSnapshot,
    updateDoc,
    increment,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { type Product, type ProductVariant } from "@easybuka/shared";
import { useCart } from "@/context/cart-context";
import { useWishlist } from "@/context/wishlist-context";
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
    ShoppingCart,
    Star,
    ShieldCheck,
    Truck,
    MapPin,
    MessageSquare,
    RotateCcw,
    CheckCircle2,
    Minus,
    Plus,
    Flame,
    Share2,
    ArrowLeft,
    PhoneCall,
    Box,
    Clock,
    Heart,
    ThumbsUp,
    Store,
    ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { EazyBukaGuarantee } from "@/components/marketplace/eazybuka-guarantee";
import { fetchByIds, fetchFromStore, fetchSimilar, ROW_SIZE } from "@/lib/marketplace/recommendations";
import { loadRecent, recordView } from "@/lib/marketplace/recently-viewed";
import { ProductRail } from "./components/product-rail";
import { FlashSaleBanner } from "./components/flash-sale-banner";
import { TeamUpBox } from "./components/team-up-box";
import { useNow } from "@/hooks/use-now";
import { liveSale } from "@/lib/marketplace/flash-sale";
import { SELLABLE } from "@/lib/search/product-search";
import { ProductCard } from "./components/ProductCard";
import { useGeoRegions, useSavedDestination, useShippingQuote } from "@/lib/shipping";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { openProviderChat } from "@/lib/provider-chat";
import { providerProfilePath } from "@/lib/provider-profile";
import { SellerPerformance } from "@/components/marketplace/seller-performance";

export default function ProductDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const location = useLocation();
    const navigate = useNavigate();
    const { user } = useAuth();
    const requireAuth = useRequireAuth();
    const { addToCart, isItemInCart } = useCart();
    const { isInWishlist, toggleWishlist } = useWishlist();

    const [product, setProduct] = useState<Product | null>(null);
    const [loading, setLoading] = useState(true);
    const [selectedImage, setSelectedImage] = useState<string>("");
    const [selectedVariant, setSelectedVariant] = useState<ProductVariant | null>(null);
    const [quantity, setQuantity] = useState<number>(1);
    const [similarProducts, setSimilarProducts] = useState<Product[]>([]);
    const [storeProducts, setStoreProducts] = useState<Product[]>([]);
    const [recentProducts, setRecentProducts] = useState<Product[]>([]);
    const [activeTab, setActiveTab] = useState<"description" | "shipping" | "reviews">("description");
    const [reviews, setReviews] = useState<any[]>([]);
    const [loadingReviews, setLoadingReviews] = useState<boolean>(true);
    const [startingChat, setStartingChat] = useState<boolean>(false);

    // Recently viewed: show the others, then record this one (device + account).
    const uid = user?.uid ?? null;
    useEffect(() => {
        if (!id) return;
        let cancelled = false;
        setRecentProducts([]);
        loadRecent(uid)
            .then((list) => fetchByIds(list.map((e) => e.id).filter((pid) => pid !== id).slice(0, ROW_SIZE)))
            .then((list) => { if (!cancelled) setRecentProducts(list); })
            .catch((err) => console.error("Error loading recently viewed products:", err))
            .finally(() => { void recordView(id, uid); });
        return () => {
            cancelled = true;
        };
    }, [id, uid]);

    // Fetch product details
    useEffect(() => {
        if (!id) return;
        let cancelled = false;
        // Show the first copy we have, then keep it fresh (PERF-01). The page used to show nothing
        // until a server read finished, which on a slow phone connection took seconds:
        //   1. a product card hands over the product it was showing (navigation state);
        //   2. a returning visitor's device cache (Firestore persistent cache);
        //   3. the server copy, which replaces either without resetting the photo or option picked.
        let shown = false;
        const show = (data: Product) => {
            if (cancelled) return;
            setProduct(data);
            if (!shown) {
                shown = true;
                setSelectedImage(data.thumbnailUrl || (data.images && data.images[0]) || "");
                if (data.hasVariants && data.variants && data.variants.length > 0) {
                    setSelectedVariant(data.variants[0]);
                }
            }
            setLoading(false);
        };
        const passed = (location.state as { product?: Product } | null)?.product;
        if (passed && passed.id === id) show(passed);
        else setLoading(true);

        const fetchProduct = async () => {
            const docRef = doc(db, "products", id);
            if (!shown) {
                try {
                    const cached = await getDocFromCache(docRef);
                    if (cached.exists()) show({ id: cached.id, ...(cached.data() as Omit<Product, "id">) });
                } catch {
                    // Not in this device's cache: wait for the server.
                }
            }
            try {
                const docSnap = await getDoc(docRef);

                if (docSnap.exists()) {
                    const data = { id: docSnap.id, ...(docSnap.data() as Omit<Product, "id">) };
                    show(data);

                    // Similar items and more from this store (only ones for sale: BUG-044); the
                    // product is already on screen while these load.
                    fetchSimilar(data)
                        .then((list) => { if (!cancelled) setSimilarProducts(list); })
                        .catch((err) => console.error("Error fetching similar products:", err));
                    fetchFromStore(data)
                        .then((list) => { if (!cancelled) setStoreProducts(list); })
                        .catch((err) => console.error("Error fetching the store's products:", err));
                } else if (!cancelled) {
                    setProduct(null);
                    toast.error("Product not found");
                }
            } catch (error) {
                console.error("Error fetching product:", error);
                if (!shown) toast.error("Failed to load product details");
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        fetchProduct();

        // 2. Fetch real customer reviews from product_reviews collection
        const revRef = collection(db, "product_reviews");
        const revQ = query(revRef, where("productId", "==", id));
        const unsubReviews = onSnapshot(
            revQ,
            (snap) => {
                const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
                list.sort((a: any, b: any) => {
                    const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
                    const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
                    return timeB - timeA;
                });
                setReviews(list);
                setLoadingReviews(false);
            },
            (err) => {
                console.error("Error listening to product reviews:", err);
                setLoadingReviews(false);
            }
        );

        return () => {
            cancelled = true;
            unsubReviews();
        };
        // Reload only when the product changes; location.state is just the first copy to show.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    // Star Rating Distribution Calculation (5★ to 1★ percentages)
    const ratingDistribution = useMemo(() => {
        const counts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
        reviews.forEach((r) => {
            const star = Math.min(5, Math.max(1, Math.round(r.rating || 5)));
            counts[star] = (counts[star] || 0) + 1;
        });
        const total = reviews.length || 1;
        return {
            counts,
            percentages: {
                5: Math.round(((counts[5] || 0) / total) * 100),
                4: Math.round(((counts[4] || 0) / total) * 100),
                3: Math.round(((counts[3] || 0) / total) * 100),
                2: Math.round(((counts[2] || 0) / total) * 100),
                1: Math.round(((counts[1] || 0) / total) * 100),
            },
        };
    }, [reviews]);

    const handleHelpfulVote = async (reviewId: string) => {
        try {
            await updateDoc(doc(db, "product_reviews", reviewId), {
                helpfulCount: increment(1),
            });
            toast.success("Thank you for your feedback!");
        } catch (err) {
            console.error("Error voting helpful:", err);
        }
    };

    // Quote delivery to the user's own state, the same way checkout prices it.
    const { regions } = useGeoRegions();
    const destination = useSavedDestination(user?.uid, regions);
    const quoteItems = useMemo(
        () => (product ? [{ productId: product.id, variantId: selectedVariant?.id ?? null, quantity: 1 }] : []),
        [product, selectedVariant?.id]
    );
    const { quote: deliveryQuote, loading: deliveryLoading } = useShippingQuote({
        items: quoteItems,
        stateCode: destination?.stateCode || "",
        cityId: destination?.cityId || "",
        city: destination?.city || "",
        enabled: !!product && !product.shipping?.freeShipping && !!destination,
    });

    // Flash sale (spec 0009): the sale price while it is live (never for products with options).
    // Tick every second for a flash sale or team countdown.
    const now = useNow(product?.flashSale || product?.teamBuy || location.search.includes("team=") ? 1000 : 0);
    const sale = product && !selectedVariant ? liveSale(product, now) : null;
    const currentPrice = sale ? sale.salePrice : selectedVariant?.price || product?.price || 0;
    const comparePrice = sale ? sale.regularPrice : selectedVariant?.compareAtPrice || product?.compareAtPrice || 0;
    const discountPercentage = comparePrice > currentPrice
        ? Math.round(((comparePrice - currentPrice) / comparePrice) * 100)
        : null;

    const inCart = product ? isItemInCart({ productId: product.id }) : false;

    const handleAddToCart = async (): Promise<string | null> => {
        if (!product) return null;
        return addToCart({
            type: "product",
            productId: product.id,
            productTitle: product.title,
            thumbnailUrl: selectedImage || product.thumbnailUrl,
            variantId: selectedVariant?.id,
            variantTitle: selectedVariant?.title,
            price: currentPrice,
            quantity,
            providerId: product.providerId,
            providerName: product.providerName,
            shippingFee: product.shipping?.shippingFee || 0,
            stock: product.stock,
        });
    };

    const handleBuyNow = async () => {
        if (!product) return;
        const added = await handleAddToCart();
        // A guest is asked to sign in by addToCart and comes back here with
        // the item in their cart; only a signed-in buyer goes on to the cart,
        // and only once the item is in it (otherwise the error toast stays in view).
        if (user && added) navigate("/cart");
    };

    const handleChatSeller = async () => {
        if (!product) return;
        if (!requireAuth("message the seller") || !user) return;

        if (user.uid === product.providerId) {
            toast.info("You cannot start a chat with your own listing");
            return;
        }

        setStartingChat(true);
        try {
            const url = await openProviderChat(user, {
                providerId: product.providerId,
                providerName: product.providerName || "Merchant Storefront",
                providerAvatar: product.providerProfileImage || "",
                title: `Inquiry: ${product.title}`,
                lastMessage: `Inquiry regarding "${product.title}"`,
                productTitle: product.title,
            });
            navigate(url);
        } catch (err) {
            console.error("Error creating or opening product chat:", err);
            toast.error("Failed to connect to seller. Please try again.");
        } finally {
            setStartingChat(false);
        }
    };

    const handleShare = () => {
        if (navigator.share) {
            navigator.share({
                title: product?.title,
                url: window.location.href,
            });
        } else {
            navigator.clipboard.writeText(window.location.href);
            toast.success("Product link copied to clipboard!");
        }
    };

    if (loading) {
        return (
            // Same container, spacing and grid as the loaded page, so content lands where the
            // placeholders were instead of moving the page (layout shift ~0.1 on phones, PERF-01).
            <div key="product-skeleton" className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-8">
                <div className="h-8 w-full max-w-md bg-slate-100 rounded animate-pulse" />
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                    <div className="lg:col-span-6 aspect-4/3 sm:aspect-square w-full bg-slate-100 rounded-3xl animate-pulse" />
                    <div className="lg:col-span-6 space-y-4">
                        <div className="h-10 bg-slate-100 rounded animate-pulse" />
                        <div className="h-6 bg-slate-100 rounded w-1/2 animate-pulse" />
                        <div className="h-32 bg-slate-100 rounded-2xl animate-pulse" />
                    </div>
                </div>
            </div>
        );
    }

    if (!product) {
        return (
            <div className="w-full max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
                <Box className="w-16 h-16 text-gray-300 mx-auto" />
                <h2 className="text-xl font-black text-gray-900">Product Not Found</h2>
                <p className="text-xs text-gray-500">The product you are looking for may have been moved or removed.</p>
                <Button onClick={() => navigate("/marketplace")} className="bg-[#FFDB58] text-gray-950 font-bold">
                    Back to Marketplace
                </Button>
            </div>
        );
    }

    // Unpublished (draft), suspended or archived: the link still opens, but it can't be bought (BUG-044).
    const forSale = SELLABLE.includes(product.status);

    return (
        // A different key from the skeleton: React replaces it rather than moving its boxes into
        // the page's places, which browsers count as the page shifting.
        <div key="product" className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-8">
            {/* Breadcrumb Navigation */}
            {/* One line at every width: the trail used to wrap to two lines on phones once the
                title arrived, pushing the whole page down (layout shift, PERF-01). */}
            <div className="flex items-center justify-between gap-4">
                <Breadcrumb className="min-w-0 flex-1">
                    <BreadcrumbList className="flex-nowrap overflow-hidden">
                        <BreadcrumbItem className="hidden sm:inline-flex">
                            <BreadcrumbLink href="/dashboard">Home</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator className="hidden sm:block" />
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/marketplace">Marketplace</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem className="shrink-0">
                            <BreadcrumbLink href={`/marketplace/search?category=${product.categoryId}`} className="whitespace-nowrap">
                                {product.categoryName}
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem className="min-w-0">
                            <BreadcrumbPage className="block truncate max-w-[200px] sm:max-w-xs">
                                {product.title}
                            </BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>

                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => product && toggleWishlist(product)}
                        className={`text-xs flex items-center gap-1.5 rounded-xl cursor-pointer ${
                            product && isInWishlist(product.id)
                                ? "border-rose-300 text-rose-600 bg-rose-50"
                                : "text-gray-600 hover:text-rose-600 border-slate-200"
                        }`}
                    >
                        <Heart className={`w-4 h-4 ${product && isInWishlist(product.id) ? "fill-rose-500 text-rose-500" : ""}`} />
                        <span className="hidden sm:inline">
                            {product && isInWishlist(product.id) ? "Saved" : "Save"}
                        </span>
                    </Button>

                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleShare}
                        className="text-xs text-gray-600 hover:text-gray-900 flex items-center gap-1.5 cursor-pointer"
                    >
                        <Share2 className="w-4 h-4" />
                        <span className="hidden sm:inline">Share</span>
                    </Button>
                </div>
            </div>

            {/* PRODUCT HERO GRID */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* LEFT: GALLERY (5 cols) */}
                <div className="lg:col-span-6 space-y-4">
                    {/* Main Featured Image */}
                    <div className="relative aspect-4/3 sm:aspect-square w-full rounded-3xl bg-slate-50 border border-slate-200/90 overflow-hidden shadow-xs">
                        <img
                            src={selectedImage || product.thumbnailUrl}
                            alt={product.title}
                            className="w-full h-full object-cover object-center"
                        />

                        {/* Top Badges */}
                        <div className="absolute top-3 left-3 flex flex-col gap-1 items-start">
                            {discountPercentage && (
                                <Badge className="bg-rose-500 text-white font-extrabold text-xs px-2.5 py-1 shadow-md border-0">
                                    -{discountPercentage}% OFF
                                </Badge>
                            )}
                            <Badge className="bg-gray-900/90 backdrop-blur-xs text-white text-[11px] font-bold capitalize">
                                {product.condition.replace("_", " ")}
                            </Badge>
                        </div>

                        {/* Top Right Wishlist Heart */}
                        <button
                            type="button"
                            onClick={() => product && toggleWishlist(product)}
                            className="absolute top-3 right-3 p-2.5 rounded-full bg-white/90 hover:bg-white text-gray-500 hover:text-rose-500 shadow-md backdrop-blur-xs transition-transform hover:scale-110 cursor-pointer"
                            title={product && isInWishlist(product.id) ? "Remove from wishlist" : "Save to wishlist"}
                        >
                            <Heart className={`w-5 h-5 ${product && isInWishlist(product.id) ? "fill-rose-500 text-rose-500" : ""}`} />
                        </button>
                    </div>

                    {/* Image Thumbnails */}
                    {product.images && product.images.length > 1 && (
                        <div className="flex items-center gap-3 overflow-x-auto pb-2 scrollbar-none">
                            {product.images.map((imgUrl, idx) => (
                                <button
                                    key={idx}
                                    onClick={() => setSelectedImage(imgUrl)}
                                    className={`relative w-20 h-20 rounded-2xl bg-slate-50 border-2 overflow-hidden shrink-0 transition-all cursor-pointer ${
                                        selectedImage === imgUrl
                                            ? "border-amber-400 ring-2 ring-amber-400/30 scale-105"
                                            : "border-slate-200 hover:border-slate-300 opacity-70 hover:opacity-100"
                                    }`}
                                >
                                    <img src={imgUrl} alt={`View ${idx + 1}`} className="w-full h-full object-cover" />
                                </button>
                            ))}
                        </div>
                    )}

                    <EazyBukaGuarantee />
                </div>

                {/* RIGHT: BUY BOX & SPECS (6 cols) */}
                <div className="lg:col-span-6 space-y-6">
                    {/* Title & Brand */}
                    <div className="space-y-2">
                        <div className="flex items-center gap-2">
                            {product.brand && (
                                <Badge variant="secondary" className="bg-slate-100 text-gray-700 font-bold text-xs">
                                    {product.brand}
                                </Badge>
                            )}
                            <span className="text-xs text-gray-500">•</span>
                            <span className="text-xs font-semibold text-amber-700">
                                {product.categoryName}
                            </span>
                        </div>

                        <h1 className="text-xl sm:text-2xl md:text-3xl font-black text-gray-900 tracking-tight leading-snug">
                            {product.title}
                        </h1>

                        {/* Rating & Sold count */}
                        <div className="flex items-center gap-4 text-xs">
                            <div className="flex items-center gap-1.5 font-black text-gray-900">
                                <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                                <span>{product.reviewCount && product.rating ? product.rating.toFixed(1) : "New"}</span>
                                <span className="text-gray-400 font-normal">
                                    ({product.reviewCount || 0} reviews)
                                </span>
                            </div>
                            <span className="text-gray-300">|</span>
                            <span className="font-semibold text-emerald-700">
                                {product.soldCount || 0}+ orders completed
                            </span>
                        </div>
                    </div>

                    {product.flashSale && !product.hasVariants && <FlashSaleBanner sale={product.flashSale} now={now} />}
                    <TeamUpBox product={product} now={now} />

                    {/* Price Block */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                        <div className="flex items-baseline gap-3">
                            <span className="text-2xl sm:text-3xl font-black text-gray-950">
                                ₦{Number(currentPrice).toLocaleString("en-NG")}
                            </span>
                            {comparePrice > currentPrice && (
                                <>
                                    <span className="text-sm text-gray-400 line-through">
                                        ₦{Number(comparePrice).toLocaleString("en-NG")}
                                    </span>
                                    <Badge className="bg-rose-100 text-rose-800 border border-rose-300 text-[11px] font-black">
                                        Save ₦{Number(comparePrice - currentPrice).toLocaleString("en-NG")}
                                    </Badge>
                                </>
                            )}
                        </div>
                        <p className="text-[11px] text-gray-500">
                            All prices include platform verification and escrow custody.
                        </p>
                    </div>

                    {/* VARIANTS PICKER (If product has variants) */}
                    {product.hasVariants && product.variants && product.variants.length > 0 && (
                        <div className="space-y-2.5">
                            <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                                Select Option: <span className="text-gray-900">{selectedVariant?.title}</span>
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {product.variants.map((v) => (
                                    <button
                                        key={v.id}
                                        onClick={() => setSelectedVariant(v)}
                                        className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                            selectedVariant?.id === v.id
                                                ? "bg-amber-400 border-amber-500 text-gray-950 shadow-xs"
                                                : "bg-white border-slate-200 hover:border-slate-300 text-gray-700"
                                        }`}
                                    >
                                        <span>{v.title}</span>
                                        {v.price !== product.price && (
                                            <span className="ml-1.5 opacity-80">
                                                (₦{Number(v.price).toLocaleString("en-NG")})
                                            </span>
                                        )}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* QUANTITY & STOCK */}
                    <div className="flex items-center gap-6">
                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                                Quantity
                            </label>
                            <div className="flex items-center rounded-xl border border-slate-200 bg-white p-1">
                                <button
                                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                                    disabled={quantity <= 1}
                                    className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                                >
                                    <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="w-10 text-center font-black text-sm text-gray-900">
                                    {quantity}
                                </span>
                                <button
                                    onClick={() => setQuantity((q) => Math.min(product.stock, q + 1))}
                                    disabled={quantity >= product.stock}
                                    className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>

                        <div className="pt-5">
                            {!forSale ? (
                                <span className="text-xs font-bold text-rose-600">
                                    This product isn't available right now
                                </span>
                            ) : product.stock > 0 ? (
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                    <span>{product.stock} units available in stock</span>
                                </span>
                            ) : (
                                <span className="text-xs font-bold text-rose-600">
                                    Out of stock
                                </span>
                            )}
                        </div>
                    </div>

                    {/* ACTION BUTTONS: ADD TO CART & BUY NOW */}
                    <div className="flex flex-col sm:flex-row gap-3 pt-2">
                        <Button
                            onClick={handleAddToCart}
                            disabled={!forSale || product.stock === 0}
                            className={`flex-1 font-bold text-sm h-12 rounded-2xl shadow-xs cursor-pointer ${
                                inCart
                                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                    : "bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950"
                            }`}
                        >
                            <ShoppingCart className="w-4 h-4 mr-2" />
                            {inCart ? "Item in Cart" : "Add to Cart"}
                        </Button>

                        <Button
                            onClick={handleBuyNow}
                            disabled={!forSale || product.stock === 0}
                            className="flex-1 bg-gray-950 hover:bg-gray-800 text-white font-bold text-sm h-12 rounded-2xl shadow-md cursor-pointer"
                        >
                            Buy Now
                        </Button>
                    </div>

                    {/* SELLER SHOWCASE CARD (Linkable to Storefront) */}
                    <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs space-y-3">
                        <div className="flex items-center justify-between">
                            <div
                                onClick={() => navigate(providerProfilePath(product.providerId))}
                                className="flex items-center gap-3 cursor-pointer group/seller"
                                title={`View ${product.providerName}'s profile`}
                            >
                                <img
                                    src={product.providerProfileImage || `https://ui-avatars.com/api/?name=${encodeURIComponent(product.providerName)}&background=FFDB58&color=000&bold=true`}
                                    alt={product.providerName}
                                    className="w-12 h-12 rounded-full object-cover border-2 border-amber-300 group-hover/seller:ring-2 group-hover/seller:ring-amber-400 transition-all shrink-0"
                                />
                                <div>
                                    <div className="flex items-center gap-1.5">
                                        <h4 className="font-extrabold text-xs sm:text-sm text-gray-950 group-hover/seller:text-amber-800 group-hover/seller:underline transition-colors">
                                            {product.providerName}
                                        </h4>
                                        {product.providerVerified && <ShieldCheck className="w-4 h-4 text-emerald-600" aria-label="Verified seller" />}
                                    </div>
                                    <p className="text-[11px] text-gray-500">
                                        {product.providerVerified ? "Verified Seller" : "Seller"} • <span className="text-amber-700 font-bold">View Profile &rarr;</span>
                                    </p>
                                </div>
                            </div>

                            <Button
                                size="sm"
                                onClick={handleChatSeller}
                                disabled={startingChat}
                                className="bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300 font-bold text-xs h-9 rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
                            >
                                <MessageSquare className="w-3.5 h-3.5 text-amber-700" />
                                <span>{startingChat ? "Connecting..." : "Chat with Seller"}</span>
                            </Button>
                        </div>

                        {/* Location & Delivery Info */}
                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px] text-gray-600">
                            <SellerPerformance sellerId={product.providerId} className="col-span-2" />
                            {product.location?.city && (
                                <div className="flex items-center gap-1.5">
                                    <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                    <span>{product.location.city}, {product.location.state}</span>
                                </div>
                            )}
                            <div className="flex items-center gap-1.5">
                                <Truck className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                <span>
                                    {product.shipping?.freeShipping
                                        ? "Free Delivery"
                                        : deliveryQuote && destination
                                            ? `₦${deliveryQuote.totalShipping.toLocaleString("en-NG")} delivery to ${destination.stateName}`
                                            : deliveryLoading
                                                ? "Working out delivery..."
                                                : "Delivery fee shown at checkout"}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* TABBED DETAILS (Description, Shipping Policy, Reviews) */}
            <div className="rounded-3xl bg-white border border-slate-200 shadow-xs overflow-hidden">
                {/* Tab Headers */}
                <div className="flex items-center border-b border-slate-200 px-4 sm:px-6 bg-slate-50/60">
                    <button
                        onClick={() => setActiveTab("description")}
                        className={`py-4 px-3 sm:px-5 font-bold text-xs sm:text-sm border-b-2 transition-all cursor-pointer ${
                            activeTab === "description"
                                ? "border-amber-500 text-amber-900 bg-white"
                                : "border-transparent text-gray-500 hover:text-gray-900"
                        }`}
                    >
                        Product Description & Features
                    </button>
                    <button
                        onClick={() => setActiveTab("shipping")}
                        className={`py-4 px-3 sm:px-5 font-bold text-xs sm:text-sm border-b-2 transition-all cursor-pointer ${
                            activeTab === "shipping"
                                ? "border-amber-500 text-amber-900 bg-white"
                                : "border-transparent text-gray-500 hover:text-gray-900"
                        }`}
                    >
                        Delivery & Pickup Information
                    </button>
                    <button
                        onClick={() => setActiveTab("reviews")}
                        className={`py-4 px-3 sm:px-5 font-bold text-xs sm:text-sm border-b-2 transition-all cursor-pointer ${
                            activeTab === "reviews"
                                ? "border-amber-500 text-amber-900 bg-white"
                                : "border-transparent text-gray-500 hover:text-gray-900"
                        }`}
                    >
                        Customer Reviews ({product.reviewCount || 0})
                    </button>
                </div>

                {/* Tab Content */}
                <div className="p-6 sm:p-8">
                    {activeTab === "description" && (
                        <div className="space-y-4 max-w-3xl">
                            <h3 className="font-extrabold text-base text-gray-900">
                                Detailed Overview
                            </h3>
                            <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                                {product.description}
                            </p>

                            {product.tags && product.tags.length > 0 && (
                                <div className="pt-4 flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-bold text-gray-400 mr-2">Tags:</span>
                                    {product.tags.map((t, idx) => (
                                        <Badge key={idx} variant="outline" className="text-[10px] text-gray-600 bg-slate-50">
                                            #{t}
                                        </Badge>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === "shipping" && (
                        <div className="space-y-5 max-w-3xl">
                            <div className="space-y-2">
                                <h4 className="font-extrabold text-sm text-gray-900 flex items-center gap-2">
                                    <Truck className="w-4 h-4 text-amber-600" />
                                    <span>Courier & Dispatch</span>
                                </h4>
                                <p className="text-xs text-gray-600 leading-relaxed">
                                    Standard delivery typically arrives within {product.shipping?.estimatedDeliveryDays || "1 - 3 business days"}. You will receive courier dispatch updates and a unique 4-digit Delivery PIN to confirm receipt with the driver.
                                </p>
                            </div>

                            {product.shipping?.pickupAvailable && (
                                <div className="space-y-2 pt-2 border-t border-slate-100">
                                    <h4 className="font-extrabold text-sm text-gray-900 flex items-center gap-2">
                                        <MapPin className="w-4 h-4 text-emerald-600" />
                                        <span>In-Store Pickup Available</span>
                                    </h4>
                                    <p className="text-xs text-gray-600 leading-relaxed">
                                        You can also opt for immediate in-store pickup at:
                                        <br />
                                        <strong className="text-gray-900">{product.shipping.pickupAddress || product.location?.address || "Provider registered store premises."}</strong>
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === "reviews" && (
                        <div className="space-y-8 max-w-3xl">
                            {/* RATING SUMMARY & DISTRIBUTION BARS (Amazon Style) */}
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 p-6 rounded-3xl bg-slate-50 border border-slate-200">
                                {/* Left: Big Rating Number */}
                                <div className="md:col-span-5 flex flex-col items-center justify-center text-center p-2 border-b md:border-b-0 md:border-r border-slate-200">
                                    <div className="text-4xl sm:text-5xl font-black text-gray-950 tracking-tight">
                                        {product.reviewCount && product.rating ? product.rating.toFixed(1) : "New"}
                                    </div>
                                    <div className="flex items-center gap-1 text-amber-400 my-2">
                                        {[1, 2, 3, 4, 5].map((s) => (
                                            <Star key={s} className="w-5 h-5 fill-current" />
                                        ))}
                                    </div>
                                    <p className="text-xs font-bold text-gray-700">
                                        {reviews.length || product.reviewCount || 0} Customer Ratings
                                    </p>
                                    {reviews.length > 0 && reviews.every((r) => r.verifiedPurchase) && (
                                        <p className="text-[11px] text-emerald-700 font-medium mt-1 flex items-center gap-1">
                                            <ShieldCheck className="w-3.5 h-3.5" /> All from verified purchases
                                        </p>
                                    )}
                                </div>

                                {/* Right: 5-Star Breakdown Progress Bars */}
                                <div className="md:col-span-7 space-y-2 justify-center flex flex-col">
                                    {[5, 4, 3, 2, 1].map((starNum) => {
                                        const pct = ratingDistribution.percentages[starNum as 1 | 2 | 3 | 4 | 5];
                                        return (
                                            <div key={starNum} className="flex items-center gap-2 text-xs">
                                                <span className="w-8 font-bold text-gray-700 shrink-0 text-right">
                                                    {starNum} ★
                                                </span>
                                                <div className="flex-1 h-3 rounded-full bg-slate-200 overflow-hidden">
                                                    <div
                                                        className="h-full bg-amber-400 rounded-full transition-all duration-500"
                                                        style={{ width: `${pct}%` }}
                                                    />
                                                </div>
                                                <span className="w-10 text-[11px] text-gray-500 text-right font-medium shrink-0">
                                                    {pct}%
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Trust Notice */}
                            <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 flex items-center gap-2.5 text-xs text-amber-900">
                                <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
                                <span>
                                    EazyBuka verifies all reviews: Only buyers who confirmed receipt of this physical item through escrow can submit a review.
                                </span>
                            </div>

                            {/* REVIEWS LIST */}
                            <div className="space-y-4">
                                <h3 className="font-extrabold text-sm text-gray-900">
                                    Customer Feedback & Photos ({reviews.length})
                                </h3>

                                {loadingReviews ? (
                                    <div className="space-y-3">
                                        {[1, 2].map((i) => (
                                            <div key={i} className="h-28 bg-slate-100 rounded-2xl animate-pulse" />
                                        ))}
                                    </div>
                                ) : reviews.length > 0 ? (
                                    <div className="space-y-4">
                                        {reviews.map((rev) => (
                                            <div
                                                key={rev.id}
                                                className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-3"
                                            >
                                                {/* Reviewer Header */}
                                                <div className="flex items-center justify-between">
                                                    <div className="flex items-center gap-2.5">
                                                        <img
                                                            src={
                                                                rev.buyerAvatar ||
                                                                `https://ui-avatars.com/api/?name=${encodeURIComponent(
                                                                    rev.buyerName || "Buyer"
                                                                )}&background=f1f5f9&color=0f172a&bold=true`
                                                            }
                                                            alt={rev.buyerName}
                                                            className="w-9 h-9 rounded-full object-cover border border-slate-200"
                                                        />
                                                        <div>
                                                            <div className="flex items-center gap-1.5">
                                                                <h4 className="text-xs font-bold text-gray-950">
                                                                    {rev.buyerName || "Verified Buyer"}
                                                                </h4>
                                                                {rev.verifiedPurchase && (
                                                                    <Badge className="bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-200">
                                                                        Verified Purchase
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                            <span className="text-[10px] text-gray-400">
                                                                {rev.createdAt?.toMillis
                                                                    ? new Date(rev.createdAt.toMillis()).toLocaleDateString()
                                                                    : "Recently"}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    {/* Rating Stars */}
                                                    <div className="flex items-center gap-0.5 text-amber-400">
                                                        {[1, 2, 3, 4, 5].map((s) => (
                                                            <Star
                                                                key={s}
                                                                className={`w-3.5 h-3.5 ${
                                                                    s <= rev.rating ? "fill-current" : "text-gray-200"
                                                                }`}
                                                            />
                                                        ))}
                                                    </div>
                                                </div>

                                                {/* Title & Comment */}
                                                {rev.title && (
                                                    <h5 className="font-extrabold text-xs text-gray-900">
                                                        {rev.title}
                                                    </h5>
                                                )}
                                                <p className="text-xs text-gray-700 leading-relaxed whitespace-pre-line">
                                                    {rev.comment}
                                                </p>

                                                {/* Customer Photos */}
                                                {rev.images && rev.images.length > 0 && (
                                                    <div className="flex items-center gap-2 pt-1 flex-wrap">
                                                        {rev.images.map((imgUrl: string, idx: number) => (
                                                            <a
                                                                key={idx}
                                                                href={imgUrl}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-200 hover:opacity-90 transition-opacity"
                                                            >
                                                                <img
                                                                    src={imgUrl}
                                                                    alt={`Review attachment ${idx + 1}`}
                                                                    className="w-full h-full object-cover"
                                                                />
                                                            </a>
                                                        ))}
                                                    </div>
                                                )}

                                                {/* Seller Response if any */}
                                                {rev.sellerReply?.comment && (
                                                    <div className="p-3 rounded-xl bg-amber-50/50 border border-amber-200 text-xs space-y-1 ml-4 sm:ml-6">
                                                        <div className="flex items-center gap-1.5 font-bold text-amber-950 text-[11px]">
                                                            <Store className="w-3.5 h-3.5 text-amber-600" />
                                                            <span>Response from Seller:</span>
                                                        </div>
                                                        <p className="text-gray-700 text-xs">
                                                            {rev.sellerReply.comment}
                                                        </p>
                                                    </div>
                                                )}

                                                {/* Helpful Button */}
                                                <div className="pt-1 flex items-center justify-between border-t border-slate-100 text-[11px] text-gray-500">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleHelpfulVote(rev.id)}
                                                        className="flex items-center gap-1.5 text-gray-500 hover:text-gray-900 transition-colors cursor-pointer"
                                                    >
                                                        <ThumbsUp className="w-3.5 h-3.5" />
                                                        <span>Helpful ({rev.helpfulCount || 0})</span>
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="py-12 text-center bg-slate-50/60 rounded-3xl border border-slate-200 p-6 space-y-2">
                                        <Star className="w-8 h-8 text-amber-400 mx-auto" />
                                        <h4 className="font-bold text-xs text-gray-900">No Reviews Yet</h4>
                                        <p className="text-xs text-gray-500 max-w-sm mx-auto">
                                            Be the first to order and review this item once delivered to help fellow tradespeople and clients!
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* RELATED PRODUCTS */}
            <ProductRail title="Similar items" products={similarProducts} />
            <ProductRail
                title={`More from ${product.providerName || "this store"}`}
                products={storeProducts}
                action={
                    <Link
                        to={providerProfilePath(product.providerId, "products")}
                        className="text-xs font-bold text-amber-700 hover:underline shrink-0"
                    >
                        Visit store &rarr;
                    </Link>
                }
            />
            <ProductRail title="Recently viewed" products={recentProducts} />
        </div>
    );
}
