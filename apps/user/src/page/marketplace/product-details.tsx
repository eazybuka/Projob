import { useEffect, useState, useMemo } from "react";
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
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Box, Heart, Minus, Plus, Share2, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { fetchByIds, fetchCategoryBestSellers, fetchFromStore, fetchSimilar, isTopSeller, ROW_SIZE } from "@/lib/marketplace/recommendations";
import { loadRecent, recordView } from "@/lib/marketplace/recently-viewed";
import { firstAvailable, percentOff } from "@/lib/marketplace/product-page";
import { useSellerInfo } from "@/lib/marketplace/seller-info";
import { ProductRail } from "./components/product-rail";
import { FlashSaleBanner } from "./components/flash-sale-banner";
import { TeamUpBox } from "./components/team-up-box";
import { ProductGallery } from "./components/product-page/product-gallery";
import { OptionPicker, PriceBlock, SocialProof, StickyBuyBar } from "./components/product-page/buy-box";
import { DeliveryStrip, ItemDetails, SellerCard } from "./components/product-page/info-sections";
import { ReviewsSection, type ProductReviewDoc } from "./components/product-page/reviews-section";
import { AddedToCartSheet, YouMayAlsoLike } from "./components/product-page/more-to-love";
import { useNow } from "@/hooks/use-now";
import { liveSale } from "@/lib/marketplace/flash-sale";
import { SELLABLE } from "@/lib/search/product-search";
import { useGeoRegions, useSavedDestination, useShippingQuote } from "@/lib/shipping";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { openProviderChat } from "@/lib/provider-chat";
import { providerProfilePath } from "@/lib/provider-profile";

// Product page (spec 0009, Phase 2 item 10), mobile first: swipeable photos, the price and
// live offers, real social proof, delivery dates and protections, options, a sticky buy bar
// on phones, reviews inline, the seller, item details, and an endless "You may also like".
// Every number shown is real; no invented urgency.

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
    const [reviews, setReviews] = useState<ProductReviewDoc[]>([]);
    const [topSellerIn, setTopSellerIn] = useState<string | null>(null);
    const [addedOpen, setAddedOpen] = useState(false);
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
                    // The first option still in stock, so the page doesn't open on a sold-out one.
                    const first = firstAvailable(data.variants);
                    setSelectedVariant(first);
                    if (first?.imageUrl) setSelectedImage(first.imageUrl);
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
                    // "Top seller in {category}": in the category's 10 best sellers by units sold.
                    setTopSellerIn(null);
                    if (data.categoryId && (data.soldCount || 0) > 0) {
                        fetchCategoryBestSellers(data.categoryId)
                            .then((page) => { if (!cancelled && isTopSeller(data.id, page.products)) setTopSellerIn(data.categoryName || "its category"); })
                            .catch((err) => console.warn("Top sellers unavailable:", err));
                    }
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
                // Sorted newest first by the reviews section.
                setReviews(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductReviewDoc, "id">) })));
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
    const discountPercentage = percentOff(currentPrice, comparePrice);
    const seller = useSellerInfo(product?.providerId);
    // A team price shows only while it's a real discount on a product without options (as the server checks).
    const teamOffer = product?.teamBuy && !product.hasVariants && product.teamBuy.price < (product.price || 0) ? product.teamBuy : null;
    const stockLeft = selectedVariant ? Number(selectedVariant.stock) || 0 : Number(product?.stock) || 0;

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
            stock: selectedVariant ? selectedVariant.stock : product.stock,
        });
    };

    // Add to cart, then show what's in the cart against the minimum order.
    const handleAddWithSheet = async () => {
        const added = await handleAddToCart();
        if (added && user) setAddedOpen(true);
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
            // Same container and grid as the loaded page, so content lands where the
            // placeholders were instead of moving the page (layout shift, PERF-01).
            <div key="product-skeleton" className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-28 space-y-6">
                <div className="h-6 w-full max-w-md bg-slate-100 rounded animate-pulse" />
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
                    <div className="lg:col-span-6 aspect-square w-full bg-slate-100 sm:rounded-3xl animate-pulse" />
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
    const canBuy = forSale && stockLeft > 0;
    const saved = isInWishlist(product.id);
    const sellerQuote = deliveryQuote?.sellers.find((q) => q.providerId === product.providerId) || null;
    const images = (() => {
        const list = product.images?.length ? [...product.images] : product.thumbnailUrl ? [product.thumbnailUrl] : [];
        // Option photos the seller chose are part of the gallery too.
        for (const v of product.variants || []) if (v.imageUrl && !list.includes(v.imageUrl)) list.push(v.imageUrl);
        return list;
    })();

    return (
        // A different key from the skeleton: React replaces it rather than moving its boxes.
        <div key="product" className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-28 sm:pb-12 space-y-8">
            {/* One line at every width (wrapping shifted the page, PERF-01). */}
            <div className="flex items-center justify-between gap-4">
                <Breadcrumb className="min-w-0 flex-1">
                    <BreadcrumbList className="flex-nowrap overflow-hidden">
                        <BreadcrumbItem className="hidden sm:inline-flex">
                            <BreadcrumbLink href="/marketplace">Marketplace</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator className="hidden sm:block" />
                        <BreadcrumbItem className="shrink-0">
                            <BreadcrumbLink href={`/marketplace/search?category=${product.categoryId}`} className="whitespace-nowrap">
                                {product.categoryName}
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem className="min-w-0">
                            <BreadcrumbPage className="block truncate max-w-[200px] sm:max-w-xs">{product.title}</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
                <Button variant="ghost" size="sm" onClick={handleShare} className="text-xs text-gray-600 hover:text-gray-900 gap-1.5 cursor-pointer">
                    <Share2 className="w-4 h-4" />
                    <span className="hidden sm:inline">Share</span>
                </Button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
                {/* PHOTOS */}
                <div className="lg:col-span-6 lg:sticky lg:top-20">
                    <ProductGallery
                        images={images}
                        title={product.title}
                        focus={selectedImage}
                        badges={
                            <>
                                {discountPercentage !== null && (
                                    <span className="px-2 py-1 rounded-md bg-rose-600 text-white text-xs font-black shadow">-{discountPercentage}%</span>
                                )}
                                {product.condition !== "new" && (
                                    <span className="px-2 py-1 rounded-md bg-gray-900/85 text-white text-[11px] font-bold capitalize">
                                        {product.condition.replace(/_/g, " ")}
                                    </span>
                                )}
                            </>
                        }
                        corner={
                            <button
                                type="button"
                                onClick={() => toggleWishlist(product)}
                                aria-pressed={saved}
                                aria-label={saved ? "Remove from wishlist" : "Save to wishlist"}
                                className="p-2.5 rounded-full bg-white/90 hover:bg-white text-gray-500 hover:text-rose-500 shadow-md cursor-pointer"
                            >
                                <Heart className={`w-5 h-5 ${saved ? "fill-rose-500 text-rose-500" : ""}`} />
                            </button>
                        }
                    />
                </div>

                {/* BUY BOX */}
                <div className="lg:col-span-6 space-y-5">
                    <div className="space-y-2">
                        <h1 className="text-lg sm:text-2xl font-black text-gray-900 tracking-tight leading-snug">{product.title}</h1>
                        <SocialProof product={product} topSellerIn={topSellerIn} />
                    </div>

                    <PriceBlock price={currentPrice} regular={comparePrice} sale={sale} now={now} team={teamOffer} />
                    {product.flashSale && !product.hasVariants && <FlashSaleBanner sale={product.flashSale} now={now} />}

                    <OptionPicker
                        product={product}
                        selected={selectedVariant}
                        onSelect={(v) => {
                            setSelectedVariant(v);
                            setQuantity(1);
                            if (v.imageUrl) setSelectedImage(v.imageUrl);
                        }}
                    />

                    <div className="flex items-center gap-4">
                        <div className="flex items-center rounded-xl border border-slate-200 bg-white p-1" aria-label="Quantity">
                            <button
                                type="button"
                                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                                disabled={quantity <= 1}
                                aria-label="One fewer"
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            >
                                <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-10 text-center font-black text-sm text-gray-900 tabular-nums">{quantity}</span>
                            <button
                                type="button"
                                onClick={() => setQuantity((q) => Math.min(Math.max(1, stockLeft), q + 1))}
                                disabled={quantity >= stockLeft}
                                aria-label="One more"
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            >
                                <Plus className="w-3.5 h-3.5" />
                            </button>
                        </div>
                        <span className={`text-xs font-bold ${!forSale || stockLeft === 0 ? "text-rose-600" : stockLeft <= 5 ? "text-amber-700" : "text-emerald-700"}`}>
                            {!forSale ? "Not available right now" : stockLeft === 0 ? "Out of stock" : stockLeft <= 5 ? `Only ${stockLeft} left` : "In stock"}
                        </span>
                    </div>

                    {/* Phones use the sticky bar at the bottom instead. */}
                    <div className="hidden sm:flex gap-3">
                        <Button
                            onClick={handleAddWithSheet}
                            disabled={!canBuy}
                            className={`flex-1 font-bold text-sm h-12 rounded-2xl ${inCart ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950"}`}
                        >
                            <ShoppingCart className="w-4 h-4 mr-2" />
                            {inCart ? "Item in cart" : "Add to cart"}
                        </Button>
                        <Button onClick={handleBuyNow} disabled={!canBuy} className="flex-1 bg-gray-950 hover:bg-gray-800 text-white font-bold text-sm h-12 rounded-2xl">
                            Buy now
                        </Button>
                    </div>

                    <DeliveryStrip
                        product={product}
                        quote={sellerQuote}
                        loading={deliveryLoading}
                        stateName={destination?.stateName || null}
                        handlingDays={seller.handlingDays}
                        now={now || Date.now()}
                    />

                    <div id="team-up" className="scroll-mt-20">
                        <TeamUpBox product={product} now={now} />
                    </div>

                    <SellerCard
                        product={product}
                        stats={seller.stats}
                        chatting={startingChat}
                        onVisit={() => navigate(providerProfilePath(product.providerId))}
                        onChat={handleChatSeller}
                    />
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                <div className="lg:col-span-7 space-y-8">
                    <ReviewsSection
                        reviews={reviews}
                        loading={loadingReviews}
                        rating={product.rating || 0}
                        reviewCount={product.reviewCount || 0}
                        onHelpful={handleHelpfulVote}
                    />
                </div>
                <div className="lg:col-span-5">
                    <ItemDetails product={product} />
                </div>
            </div>

            <ProductRail
                title={`More from ${product.providerName || "this store"}`}
                products={storeProducts}
                action={
                    <Link to={providerProfilePath(product.providerId, "products")} className="text-xs font-bold text-amber-700 hover:underline shrink-0">
                        Visit store &rarr;
                    </Link>
                }
            />
            <ProductRail title="Recently viewed" products={recentProducts} />
            <YouMayAlsoLike product={product} similar={similarProducts} exclude={storeProducts.map((p) => p.id)} />

            <StickyBuyBar
                disabled={!canBuy}
                inCart={inCart}
                saved={saved}
                onStore={() => navigate(providerProfilePath(product.providerId))}
                onWishlist={() => toggleWishlist(product)}
                onAddToCart={handleAddWithSheet}
                onBuyNow={handleBuyNow}
            />
            <AddedToCartSheet open={addedOpen} product={product} imageUrl={selectedImage} onClose={() => setAddedOpen(false)} />
        </div>
    );
}
