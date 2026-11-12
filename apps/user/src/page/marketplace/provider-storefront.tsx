import React, { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
    collection,
    query,
    where,
    onSnapshot,
    doc,
    getDoc,
    setDoc,
    serverTimestamp,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { type Product } from "@easybuka/shared";
import { ProductCard } from "./components/ProductCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
    Store,
    ShieldCheck,
    Star,
    MapPin,
    MessageSquare,
    Search,
    Package,
    Clock,
    Phone,
    Share2,
    ArrowLeft,
    CheckCircle2,
    Truck,
    Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useRequireAuth } from "@/hooks/use-require-auth";

interface ProviderProfile {
    id: string;
    fullName?: string;
    name?: string;
    businessName?: string;
    displayName?: string;
    profileImage?: string;
    photoURL?: string;
    coverImage?: string;
    bio?: string;
    phone?: string;
    email?: string;
    city?: string;
    state?: string;
    rating?: number;
    reviewCount?: number;
    verified?: boolean;
    createdAt?: any;
}

export default function ProviderStorefrontPage() {
    const { providerId } = useParams<{ providerId: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();
    const requireAuth = useRequireAuth();

    const [provider, setProvider] = useState<ProviderProfile | null>(null);
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [selectedCategory, setSelectedCategory] = useState<string>("all");
    const [startingChat, setStartingChat] = useState<boolean>(false);

    // 1. Fetch provider profile details
    useEffect(() => {
        // Profiles are private to signed-in users; guests see the store name
        // and photo carried on the products instead (storeName below).
        if (!providerId || !user?.uid) return;

        const fetchProvider = async () => {
            try {
                // Try checking 'users' then 'providers' collection
                let docSnap = await getDoc(doc(db, "users", providerId));
                if (!docSnap.exists()) {
                    docSnap = await getDoc(doc(db, "providers", providerId));
                }

                if (docSnap.exists()) {
                    setProvider({ id: docSnap.id, ...(docSnap.data() as Omit<ProviderProfile, "id">) });
                } else {
                    // Fallback stub based on providerId
                    setProvider({
                        id: providerId,
                        businessName: "Provider Store",
                    });
                }
            } catch (err) {
                console.error("Error fetching provider profile:", err);
            }
        };

        fetchProvider();
    }, [providerId, user?.uid]);

    // 2. Fetch all active products by this provider
    useEffect(() => {
        if (!providerId) return;

        const prodRef = collection(db, "products");
        const q = query(
            prodRef,
            where("providerId", "==", providerId),
            where("status", "in", ["active", "out_of_stock"])
        );

        const unsub = onSnapshot(
            q,
            (snap) => {
                const list: Product[] = snap.docs.map((d) => ({
                    id: d.id,
                    ...(d.data() as Omit<Product, "id">),
                }));
                setProducts(list);
                setLoading(false);
            },
            (error) => {
                console.error("Error fetching provider products:", error);
                setLoading(false);
            }
        );

        return () => unsub();
    }, [providerId]);

    // Compute distinct categories in this store
    const categories = useMemo(() => {
        const catMap = new Map<string, { id: string; name: string; count: number }>();
        products.forEach((p) => {
            if (p.categoryId) {
                const existing = catMap.get(p.categoryId);
                if (existing) {
                    existing.count += 1;
                } else {
                    catMap.set(p.categoryId, {
                        id: p.categoryId,
                        name: p.categoryName || "General",
                        count: 1,
                    });
                }
            }
        });
        return Array.from(catMap.values());
    }, [products]);

    // Filter products by search and category
    const filteredProducts = useMemo(() => {
        return products.filter((p) => {
            const matchesCat = selectedCategory === "all" || p.categoryId === selectedCategory;
            const matchesQuery =
                !searchQuery.trim() ||
                p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                (p.description && p.description.toLowerCase().includes(searchQuery.toLowerCase()));
            return matchesCat && matchesQuery;
        });
    }, [products, selectedCategory, searchQuery]);

    // The badge follows the listings, whose providerVerified the rules and
    // syncSellerVerification tie to an admin check of the seller.
    const sellerVerified = products.some((p) => p.providerVerified === true);

    const storeName =
        provider?.businessName ||
        provider?.fullName ||
        provider?.name ||
        provider?.displayName ||
        products[0]?.providerName ||
        "Merchant Storefront";

    const storeAvatar =
        provider?.profileImage ||
        provider?.photoURL ||
        products[0]?.providerProfileImage ||
        `https://ui-avatars.com/api/?name=${encodeURIComponent(storeName)}&background=FFDB58&color=000&bold=true`;

    const storeRating = Number(provider?.rating || products[0]?.providerRating) || 0;
    const storeLocation = provider?.city && provider?.state ? `${provider.city}, ${provider.state}` : products[0]?.location?.city ? `${products[0].location.city}, ${products[0].location.state}` : "Nigeria";

    const handleShare = () => {
        if (navigator.share) {
            navigator.share({
                title: `${storeName} on EazyBuka Marketplace`,
                url: window.location.href,
            });
        } else {
            navigator.clipboard.writeText(window.location.href);
            toast.success("Store link copied to clipboard!");
        }
    };

    const handleChatStore = async () => {
        if (!requireAuth("message this store") || !user) return;

        if (!providerId) return;

        if (user.uid === providerId) {
            toast.info("You cannot start a conversation with your own store");
            return;
        }

        setStartingChat(true);
        try {
            // Deterministic conversation ID for buyer-provider marketplace chat
            const convId = `market_${[user.uid, providerId].sort().join("_")}`;
            const convRef = doc(db, "conversations", convId);
            const convSnap = await getDoc(convRef);

            if (!convSnap.exists()) {
                await setDoc(convRef, {
                    requestId: convId,
                    participants: [user.uid, providerId],
                    userId: user.uid,
                    userName: user.displayName || "Buyer",
                    userProfileImage: user.photoURL || "",
                    expertId: providerId,
                    expertName: storeName,
                    expertProfileImage: storeAvatar,
                    title: `Marketplace: ${storeName}`,
                    type: "marketplace",
                    lastMessage: "",
                    lastMessageAt: serverTimestamp(),
                    lastSenderId: user.uid,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                });
            }

            navigate(
                `/field-experts/message-expert?requestId=${convId}&providerId=${providerId}&storeName=${encodeURIComponent(
                    storeName
                )}`
            );
        } catch (err) {
            console.error("Error creating or opening store conversation:", err);
            toast.error("Failed to connect to seller. Please try again.");
        } finally {
            setStartingChat(false);
        }
    };

    return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-8">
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
                        <BreadcrumbPage>{storeName}</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            {/* STORE HERO BANNER & PROFILE CARD */}
            <div className="relative rounded-3xl bg-white border border-slate-200 overflow-hidden shadow-xs">
                {/* Hero Cover Header with Authentic Marketplace Atmosphere */}
                <div className="h-48 sm:h-64 md:h-72 w-full relative overflow-hidden bg-slate-900">
                    <img
                        src={provider?.coverImage || "/images/marketplace-store-banner.jpg"}
                        alt={`${storeName} Marketplace Cover`}
                        className="w-full h-full object-cover object-center transform transition-transform duration-700 hover:scale-105"
                    />
                    {/* Atmospheric overlays for marketplace depth and high text contrast */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/20" />
                    <div className="absolute inset-0 bg-amber-500/10 mix-blend-overlay" />

                    <div className="absolute top-4 right-4 flex items-center gap-2">
                        <Badge className="bg-black/55 backdrop-blur-md text-amber-300 border border-amber-400/30 text-xs font-bold px-3 py-1 hidden sm:flex items-center gap-1.5 shadow-sm">
                            <Store className="w-3.5 h-3.5" />
                            <span>Official Seller Store</span>
                        </Badge>
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={handleShare}
                            className="bg-white/90 hover:bg-white text-gray-900 font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 backdrop-blur-xs"
                        >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Share Store</span>
                        </Button>
                    </div>
                </div>

                {/* Profile Details Container */}
                <div className="px-5 sm:px-8 pb-6 pt-0 relative">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-16 sm:-mt-20 mb-6">
                        {/* Store Avatar & Names */}
                        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
                            <div className="relative w-28 h-28 sm:w-36 sm:h-36 rounded-3xl border-4 border-white bg-slate-100 shadow-xl overflow-hidden shrink-0">
                                <img
                                    src={storeAvatar}
                                    alt={storeName}
                                    className="w-full h-full object-cover"
                                />
                            </div>

                            <div className="space-y-1.5 pt-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h1 className="text-2xl sm:text-3xl font-black text-gray-950 tracking-tight">
                                        {storeName}
                                    </h1>
                                    {sellerVerified && (
                                        <Badge className="bg-emerald-600 text-white font-black text-[11px] px-2.5 py-0.5 rounded-full flex items-center gap-1 border-0 shadow-xs">
                                            <ShieldCheck className="w-3.5 h-3.5" />
                                            Verified Store
                                        </Badge>
                                    )}
                                </div>

                                <div className="flex items-center gap-4 text-xs text-gray-600 flex-wrap">
                                    <div className="flex items-center gap-1 font-bold text-gray-900">
                                        <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                                        <span>{storeRating ? storeRating.toFixed(1) : "New"}</span>
                                        <span className="text-gray-400 font-normal">
                                            ({products.reduce((acc, p) => acc + (p.reviewCount || 0), 0)} reviews)
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <MapPin className="w-3.5 h-3.5 text-gray-400" />
                                        <span>{storeLocation}</span>
                                    </div>
                                    <div className="flex items-center gap-1 text-emerald-700 font-medium">
                                        <Clock className="w-3.5 h-3.5 text-emerald-600" />
                                        <span>Usually responds in &lt; 30 mins</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex items-center gap-3 pt-2 sm:pt-0">
                            <Button
                                onClick={handleChatStore}
                                disabled={startingChat}
                                className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs sm:text-sm h-11 px-5 rounded-2xl shadow-xs cursor-pointer flex items-center gap-2"
                            >
                                <MessageSquare className="w-4 h-4" />
                                <span>{startingChat ? "Connecting to Seller..." : "Message Provider"}</span>
                            </Button>
                        </div>
                    </div>

                    {/* Store Bio if available */}
                    {provider?.bio && (
                        <p className="text-xs sm:text-sm text-gray-600 max-w-3xl leading-relaxed pt-2 border-t border-slate-100">
                            {provider.bio}
                        </p>
                    )}

                    {/* METRICS STRIP */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-5 border-t border-slate-100">
                        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-center">
                            <p className="text-lg sm:text-xl font-black text-gray-900">{products.length}</p>
                            <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">Active Listings</p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-center">
                            <p className="text-lg sm:text-xl font-black text-gray-900">
                                {products.reduce((acc, p) => acc + (p.soldCount || 0), 0)}+
                            </p>
                            <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">Items Sold</p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-center">
                            <p className="text-lg sm:text-xl font-black text-emerald-700">100%</p>
                            <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">Escrow Protected</p>
                        </div>
                        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-center">
                            <p className="text-lg sm:text-xl font-black text-amber-600">{sellerVerified ? "Verified" : "Not yet"}</p>
                            <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                                {sellerVerified ? "Identity Checked" : "Verified by EazyBuka"}
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* STORE CATALOG CONTROLS */}
            <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h2 className="text-lg sm:text-xl font-black text-gray-950 tracking-tight flex items-center gap-2">
                        <Package className="w-5 h-5 text-amber-600" />
                        <span>Products from this Seller ({filteredProducts.length})</span>
                    </h2>

                    {/* Search inside store */}
                    <div className="relative w-full sm:w-72">
                        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <Input
                            placeholder="Search in this store..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="pl-9 text-xs h-10 rounded-xl bg-white border-slate-200"
                        />
                    </div>
                </div>

                {/* Category Pills */}
                {categories.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                        <button
                            onClick={() => setSelectedCategory("all")}
                            className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                                selectedCategory === "all"
                                    ? "bg-gray-950 text-white shadow-xs"
                                    : "bg-white text-gray-700 border border-slate-200 hover:border-slate-300"
                            }`}
                        >
                            All ({products.length})
                        </button>
                        {categories.map((c) => (
                            <button
                                key={c.id}
                                onClick={() => setSelectedCategory(c.id)}
                                className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                                    selectedCategory === c.id
                                        ? "bg-gray-950 text-white shadow-xs"
                                        : "bg-white text-gray-700 border border-slate-200 hover:border-slate-300"
                                }`}
                            >
                                {c.name} ({c.count})
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* PRODUCTS GRID */}
            {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                    {[1, 2, 3, 4].map((i) => (
                        <div key={i} className="h-72 rounded-2xl bg-slate-100 animate-pulse" />
                    ))}
                </div>
            ) : filteredProducts.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                    {filteredProducts.map((p) => (
                        <ProductCard key={p.id} product={p} />
                    ))}
                </div>
            ) : (
                <div className="py-16 text-center bg-white rounded-3xl border border-slate-200 p-8 space-y-3">
                    <Package className="w-12 h-12 text-gray-300 mx-auto" />
                    <h3 className="text-base font-bold text-gray-900">No products found</h3>
                    <p className="text-xs text-gray-500 max-w-sm mx-auto">
                        {searchQuery
                            ? `No items in this store match "${searchQuery}". Try a different keyword.`
                            : "This seller does not currently have any active listings in this category."}
                    </p>
                    {searchQuery && (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setSearchQuery("")}
                            className="text-xs font-bold rounded-xl"
                        >
                            Clear Search
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}
