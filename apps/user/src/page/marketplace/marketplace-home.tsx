import React, { useEffect, useState, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    collection,
    query,
    where,
    onSnapshot,
    orderBy,
    limit,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { type Product, type ProductCategory, DEFAULT_PRODUCT_CATEGORIES } from "@easybuka/shared";
import { ProductCard } from "./components/ProductCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Search,
    ShoppingBag,
    ShieldCheck,
    Truck,
    MessageSquare,
    Zap,
    ArrowRight,
    Wrench,
    Cpu,
    Sparkles,
    SprayCan,
    Utensils,
    Filter,
    Flame,
    Tag,
} from "lucide-react";

export default function MarketplaceHomePage() {
    const navigate = useNavigate();

    const [products, setProducts] = useState<Product[]>([]);
    const [categories, setCategories] = useState<ProductCategory[]>(DEFAULT_PRODUCT_CATEGORIES);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedCategory, setSelectedCategory] = useState<string>("all");

    // Flash sale countdown timer (Hours, Minutes, Seconds)
    const [timeLeft, setTimeLeft] = useState({ hours: 4, minutes: 48, seconds: 22 });

    useEffect(() => {
        const updateTimer = () => {
            const now = new Date();
            const midnight = new Date();
            midnight.setHours(24, 0, 0, 0);
            const diff = Math.max(0, midnight.getTime() - now.getTime());

            const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
            const minutes = Math.floor((diff / 1000 / 60) % 60);
            const seconds = Math.floor((diff / 1000) % 60);

            setTimeLeft({ hours, minutes, seconds });
        };

        updateTimer();
        const interval = setInterval(updateTimer, 1000);
        return () => clearInterval(interval);
    }, []);

    // 1. Listen to active products
    useEffect(() => {
        const prodRef = collection(db, "products");
        const q = query(
            prodRef,
            where("status", "in", ["active", "out_of_stock"]),
            limit(30)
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
                console.error("Marketplace: error fetching products:", error);
                setLoading(false);
            }
        );

        return () => unsub();
    }, []);

    // 2. Listen to categories
    useEffect(() => {
        const catRef = collection(db, "product_categories");
        const q = query(catRef, where("isActive", "==", true));

        const unsub = onSnapshot(
            q,
            (snap) => {
                const list: ProductCategory[] = snap.docs.map((d) => ({
                    id: d.id,
                    ...(d.data() as Omit<ProductCategory, "id">),
                }));
                // Sort by order
                list.sort((a, b) => (a.order || 0) - (b.order || 0));
                setCategories(list);
            },
            (error) => {
                console.error("Marketplace: error fetching categories:", error);
            }
        );

        return () => unsub();
    }, []);

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (searchQuery.trim()) {
            navigate(`/marketplace/search?q=${encodeURIComponent(searchQuery.trim())}`);
        }
    };

    // Filter products for category tab
    const filteredProducts = useMemo(() => {
        if (selectedCategory === "all") return products;
        return products.filter((p) => p.categoryId === selectedCategory);
    }, [products, selectedCategory]);

    // Flash deals: products with compareAtPrice discount > 10%
    const flashDeals = useMemo(() => {
        return products
            .filter((p) => p.compareAtPrice && p.compareAtPrice > p.price)
            .sort((a, b) => {
                const discA = ((a.compareAtPrice! - a.price) / a.compareAtPrice!) * 100;
                const discB = ((b.compareAtPrice! - b.price) / b.compareAtPrice!) * 100;
                return discB - discA;
            })
            .slice(0, 4);
    }, [products]);

    const getCategoryIcon = (iconName: string) => {
        switch (iconName) {
            case "Wrench":
                return <Wrench className="w-5 h-5 text-amber-600" />;
            case "Cpu":
                return <Cpu className="w-5 h-5 text-blue-600" />;
            case "Sparkles":
                return <Sparkles className="w-5 h-5 text-rose-500" />;
            case "SprayCan":
                return <SprayCan className="w-5 h-5 text-emerald-600" />;
            case "Utensils":
                return <Utensils className="w-5 h-5 text-orange-600" />;
            default:
                return <ShoppingBag className="w-5 h-5 text-amber-600" />;
        }
    };

    return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-10">
            {/* HERO BANNER SECTION (High Conversion Temu/Jumia Style) */}
            <div className="relative rounded-3xl bg-linear-to-r from-gray-950 via-slate-900 to-amber-950 text-white overflow-hidden shadow-2xl p-6 sm:p-10 md:p-14 border border-amber-500/20">
                {/* Decorative background glow */}
                <div className="absolute top-0 right-0 -mt-10 -mr-10 w-96 h-96 bg-amber-500/15 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute bottom-0 left-1/3 -mb-10 w-80 h-80 bg-rose-500/10 rounded-full blur-3xl pointer-events-none" />

                <div className="relative z-10 max-w-3xl space-y-5">
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-400/20 border border-amber-400/30 text-amber-300 text-xs font-bold tracking-wide">
                        <Zap className="w-3.5 h-3.5 fill-current text-amber-400" />
                        <span>EAZYBUKA OFFICIAL MARKETPLACE</span>
                    </div>

                    <h1 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight leading-tight">
                        Source Genuine Tools, Equipment & Supplies with <span className="text-[#FFDB58]">Escrow Protection</span>
                    </h1>

                    <p className="text-sm sm:text-base text-gray-300 max-w-2xl font-normal leading-relaxed">
                        Shop directly from verified artisans, technicians, and trusted suppliers. Chat directly with sellers, choose pickup or nationwide delivery, and enjoy zero-risk escrow checkout.
                    </p>

                    {/* Integrated Search Bar inside Hero */}
                    <form onSubmit={handleSearchSubmit} className="pt-2 flex flex-col sm:flex-row gap-2 max-w-xl">
                        <div className="relative flex-1">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search drills, wrenches, salon steamers, meters..."
                                className="w-full pl-10 pr-4 py-3 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 text-white placeholder-gray-400 text-sm focus:outline-hidden focus:ring-2 focus:ring-[#FFDB58] focus:bg-white/15 transition-all"
                            />
                        </div>
                        <Button
                            type="submit"
                            className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-bold px-6 py-3 rounded-2xl h-auto shadow-lg text-sm cursor-pointer"
                        >
                            Search Store
                        </Button>
                    </form>
                </div>
            </div>

            {/* TRUST & PROTECTION PILLARS (Jiji + Paystack Assurance) */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                        <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                        <h4 className="font-extrabold text-xs text-gray-900">Escrow Protected</h4>
                        <p className="text-[11px] text-gray-500">Seller paid only upon delivery</p>
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <Truck className="w-5 h-5" />
                    </div>
                    <div>
                        <h4 className="font-extrabold text-xs text-gray-900">Flexible Delivery</h4>
                        <p className="text-[11px] text-gray-500">Nationwide courier or local pickup</p>
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <MessageSquare className="w-5 h-5" />
                    </div>
                    <div>
                        <h4 className="font-extrabold text-xs text-gray-900">Direct Seller Chat</h4>
                        <p className="text-[11px] text-gray-500">Inquire & negotiate in real time</p>
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                        <Sparkles className="w-5 h-5" />
                    </div>
                    <div>
                        <h4 className="font-extrabold text-xs text-gray-900">Verified Quality</h4>
                        <p className="text-[11px] text-gray-500">Authentic trade-tested products</p>
                    </div>
                </div>
            </div>

            {/* CATEGORIES GRID */}
            <div className="space-y-4">
                <div className="flex items-center justify-between">
                    <div>
                        <h2 className="text-lg sm:text-xl font-black text-gray-900 tracking-tight">
                            Explore by Department
                        </h2>
                        <p className="text-xs text-gray-500">
                            Equip your trade with industry-standard tools and machines
                        </p>
                    </div>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => navigate("/marketplace/search")}
                        className="text-xs font-bold text-amber-700 hover:text-amber-800 flex items-center gap-1 cursor-pointer"
                    >
                        <span>View All</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                    {categories.map((cat) => (
                        <div
                            key={cat.id}
                            onClick={() => navigate(`/marketplace/search?category=${cat.id}`)}
                            className="p-4 rounded-2xl bg-white border border-slate-200/80 hover:border-amber-400 hover:shadow-md transition-all cursor-pointer flex flex-col items-center text-center space-y-2 group"
                        >
                            <div className="w-12 h-12 rounded-2xl bg-slate-50 group-hover:bg-amber-50 group-hover:scale-110 transition-all flex items-center justify-center shadow-inner">
                                {getCategoryIcon(cat.icon)}
                            </div>
                            <span className="font-bold text-xs text-gray-900 group-hover:text-amber-800 transition-colors">
                                {cat.name}
                            </span>
                            <span className="text-[10px] text-gray-400">
                                {cat.subcategories ? `${cat.subcategories.length} sub-types` : "Verified Items"}
                            </span>
                        </div>
                    ))}
                </div>
            </div>

            {/* FLASH DEALS & HOT DISCOUNTS (Temu / Jumia Style) */}
            {flashDeals.length > 0 && (
                <div className="p-5 sm:p-7 rounded-3xl bg-linear-to-r from-amber-500/10 via-rose-500/10 to-amber-500/5 border border-amber-300/60 shadow-xs space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-2.5">
                            <div className="w-10 h-10 rounded-2xl bg-rose-500 text-white flex items-center justify-center shadow-xs shrink-0">
                                <Flame className="w-5 h-5 fill-current" />
                            </div>
                            <div>
                                <h2 className="text-base sm:text-lg font-black text-gray-950 flex items-center gap-2">
                                    <span>Hot Deals & Flash Discounts</span>
                                    <Badge className="bg-rose-500 text-white font-extrabold text-[10px]">
                                        Limited Stock
                                    </Badge>
                                </h2>
                                <p className="text-xs text-gray-600">
                                    Special prices on high-demand tools and equipment
                                </p>
                            </div>
                        </div>

                        {/* LIVE COUNTDOWN TIMER */}
                        <div className="flex items-center gap-1.5 font-mono text-xs bg-white/90 px-3.5 py-1.5 rounded-2xl border border-amber-300 shadow-2xs">
                            <span className="text-[10px] font-sans font-bold text-gray-500 uppercase tracking-wider mr-1">
                                Ends in:
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-gray-950 text-[#FFDB58] font-black text-xs">
                                {String(timeLeft.hours).padStart(2, "0")}h
                            </span>
                            <span className="font-bold text-gray-400">:</span>
                            <span className="px-2 py-0.5 rounded-lg bg-gray-950 text-[#FFDB58] font-black text-xs">
                                {String(timeLeft.minutes).padStart(2, "0")}m
                            </span>
                            <span className="font-bold text-gray-400">:</span>
                            <span className="px-2 py-0.5 rounded-lg bg-gray-950 text-rose-400 font-black text-xs animate-pulse">
                                {String(timeLeft.seconds).padStart(2, "0")}s
                            </span>
                        </div>

                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => navigate("/marketplace/search?discount=true")}
                            className="bg-white border-amber-300 text-amber-900 font-bold text-xs h-9 rounded-xl cursor-pointer"
                        >
                            <Tag className="w-3.5 h-3.5 mr-1 text-rose-500" />
                            View All Deals
                        </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {flashDeals.map((prod) => (
                            <ProductCard key={prod.id} product={prod} />
                        ))}
                    </div>
                </div>
            )}

            {/* MAIN CATALOG WITH FILTER PILLS */}
            <div className="space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-lg sm:text-xl font-black text-gray-900 tracking-tight">
                            Featured Products Catalog
                        </h2>
                        <p className="text-xs text-gray-500">
                            Handpicked quality gear from verified EazyBuka service providers
                        </p>
                    </div>

                    {/* Category Filter Chips */}
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                        <button
                            onClick={() => setSelectedCategory("all")}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 cursor-pointer ${
                                selectedCategory === "all"
                                    ? "bg-gray-950 text-white shadow-xs"
                                    : "bg-slate-100 hover:bg-slate-200 text-gray-700"
                            }`}
                        >
                            All ({products.length})
                        </button>
                        {categories.map((cat) => (
                            <button
                                key={cat.id}
                                onClick={() => setSelectedCategory(cat.id)}
                                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 cursor-pointer ${
                                    selectedCategory === cat.id
                                        ? "bg-amber-400 text-gray-950 shadow-xs"
                                        : "bg-slate-100 hover:bg-slate-200 text-gray-700"
                                }`}
                            >
                                {cat.name}
                            </button>
                        ))}
                    </div>
                </div>

                {loading ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        {[1, 2, 3, 4, 5, 6].map((i) => (
                            <div key={i} className="h-72 rounded-2xl bg-slate-100 animate-pulse" />
                        ))}
                    </div>
                ) : filteredProducts.length === 0 ? (
                    <div className="p-12 text-center bg-white rounded-3xl border border-slate-200 shadow-xs space-y-3">
                        <ShoppingBag className="w-12 h-12 text-gray-300 mx-auto" />
                        <h3 className="font-extrabold text-gray-800 text-base">No products found</h3>
                        <p className="text-xs text-gray-500 max-w-sm mx-auto">
                            No listings match this department currently. Check back shortly or browse other categories.
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        {filteredProducts.map((prod) => (
                            <ProductCard key={prod.id} product={prod} />
                        ))}
                    </div>
                )}
            </div>

            {/* SELLER PROMOTION CALLOUT */}
            <div className="p-6 sm:p-8 rounded-3xl bg-linear-to-r from-amber-500/20 via-yellow-400/20 to-amber-200/30 border border-amber-300 flex flex-col md:flex-row items-center justify-between gap-6 shadow-sm">
                <div className="space-y-1.5 text-center md:text-left">
                    <h3 className="text-lg sm:text-xl font-black text-gray-900 tracking-tight">
                        Are you an Artisan, Technician, or Tool Supplier?
                    </h3>
                    <p className="text-xs sm:text-sm text-gray-600 max-w-xl">
                        Open your official store on EazyBuka. Reach clients needing immediate supplies, parts, and equipment with secure escrow payouts straight to your wallet.
                    </p>
                </div>
                <Button
                    onClick={() => navigate("/settings")}
                    className="bg-gray-950 hover:bg-gray-800 text-white font-bold text-xs px-6 py-3 rounded-2xl shrink-0 cursor-pointer shadow-md"
                >
                    Learn More & Apply
                </Button>
            </div>

            {/* PROMOTER CALLOUT (spec 0007) */}
            <div className="p-6 sm:p-8 rounded-3xl bg-white border border-amber-200 flex flex-col md:flex-row items-center justify-between gap-6 shadow-sm">
                <div className="space-y-1.5 text-center md:text-left">
                    <h3 className="text-lg sm:text-xl font-black text-gray-900 tracking-tight">
                        Earn commission sharing products
                    </h3>
                    <p className="text-xs sm:text-sm text-gray-600 max-w-xl">
                        Become an EazyBuka promoter. Share sellers' products with your own promo code and earn on every delivered order.
                    </p>
                </div>
                <Button
                    onClick={() => navigate("/promote")}
                    className="bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 font-bold text-xs px-6 py-3 rounded-2xl shrink-0 cursor-pointer shadow-md"
                >
                    Become a Promoter
                </Button>
            </div>
        </div>
    );
}
