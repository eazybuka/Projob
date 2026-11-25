import React, { useEffect, useState, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";
import { fetchProducts, matchesFilters, rankProducts, type ProductFilters } from "@/lib/search/product-search";
import { DEFAULT_MAX_SPONSORED, fetchSponsored, loadMaxSponsored, mergeProducts, withSponsored } from "@/lib/marketplace/sponsored";
import { type Product, type ProductCategory, DEFAULT_PRODUCT_CATEGORIES } from "@easybuka/shared";
import { ProductCard } from "./components/ProductCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Search,
    SlidersHorizontal,
    X,
    Filter,
    ArrowUpDown,
    Package,
    RotateCcw,
    ShieldCheck,
    Star,
} from "lucide-react";

export default function MarketplaceSearchPage() {
    const [searchParams, setSearchParams] = useSearchParams();

    const [products, setProducts] = useState<Product[]>([]);
    const [categories, setCategories] = useState<ProductCategory[]>(DEFAULT_PRODUCT_CATEGORIES);
    const [loading, setLoading] = useState(true);
    const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

    // Filters state
    const urlQuery = searchParams.get("q") || "";
    const urlCategory = searchParams.get("category") || "all";
    const urlCondition = searchParams.get("condition") || "all";
    const urlState = searchParams.get("state") || "all";
    const urlMinPrice = searchParams.get("minPrice") || "";
    const urlMaxPrice = searchParams.get("maxPrice") || "";
    const urlFreeShipping = searchParams.get("freeShipping") === "true";
    const urlInStockOnly = searchParams.get("inStock") === "true";
    const urlVerifiedOnly = searchParams.get("verified") === "true";
    const urlMinRating = Number(searchParams.get("rating")) || 0;
    const urlSort = searchParams.get("sort") || "featured";

    const [searchQuery, setSearchQuery] = useState(urlQuery);
    const [selectedCategory, setSelectedCategory] = useState(urlCategory);
    const [selectedCondition, setSelectedCondition] = useState(urlCondition);
    const [selectedState, setSelectedState] = useState(urlState);
    const [minPrice, setMinPrice] = useState(urlMinPrice);
    const [maxPrice, setMaxPrice] = useState(urlMaxPrice);
    const [freeShippingOnly, setFreeShippingOnly] = useState(urlFreeShipping);
    const [inStockOnly, setInStockOnly] = useState(urlInStockOnly);
    const [verifiedOnly, setVerifiedOnly] = useState(urlVerifiedOnly);
    const [minRating, setMinRating] = useState(urlMinRating);
    const [sortBy, setSortBy] = useState(urlSort);
    const [maxSponsored, setMaxSponsored] = useState(DEFAULT_MAX_SPONSORED);
    useEffect(() => {
        loadMaxSponsored().then(setMaxSponsored);
    }, []);

    const filters = useMemo<ProductFilters>(() => {
        const num = (v: string) => (v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
        return {
            categoryId: selectedCategory,
            verifiedOnly,
            state: selectedState,
            minPrice: num(minPrice),
            maxPrice: num(maxPrice),
            minRating,
            condition: selectedCondition,
            freeShipping: freeShippingOnly,
            inStock: inStockOnly,
        };
    }, [selectedCategory, verifiedOnly, selectedState, minPrice, maxPrice, minRating, selectedCondition, freeShippingOnly, inStockOnly]);

    // Server-side filters (verified seller, state, price band, rating) only change
    // which candidates come back; every filter is still checked exactly below.
    const { verifiedOnly: fVerified, state: fState, minPrice: fMin, maxPrice: fMax, minRating: fRating } = filters;

    // Fetch matching products from the server's indexes (not the whole
    // catalogue): re-queried 300 ms after typing stops or a server filter changes.
    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        const text = searchQuery.trim();
        const serverFilters: ProductFilters = { categoryId: selectedCategory, verifiedOnly: fVerified, state: fState, minPrice: fMin, maxPrice: fMax, minRating: fRating };
        const timer = setTimeout(() => {
            fetchProducts({ text, filters: serverFilters, max: 200 })
                // Nothing even by the word's first letters (or it failed): fall back to the
                // category's products, which the typo-tolerant ranking below narrows.
                .then((list) => (list.length || !text ? list : fetchProducts({ filters: serverFilters, max: 200 })))
                .catch(() => fetchProducts({ filters: { categoryId: selectedCategory }, max: 200 }))
                // Make sure the category's boosted products are candidates too.
                .then((list) => fetchSponsored(selectedCategory).then((extra) => mergeProducts(list, extra)).catch(() => list))
                .then((list) => {
                    if (!cancelled) setProducts(list);
                })
                .catch((error) => console.error("MarketplaceSearch: error fetching products:", error))
                .finally(() => {
                    if (!cancelled) setLoading(false);
                });
        }, 300);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [searchQuery, selectedCategory, fVerified, fState, fMin, fMax, fRating]);

    // Fetch categories
    useEffect(() => {
        const catRef = collection(db, "product_categories");
        const q = query(catRef, where("isActive", "==", true));

        const unsub = onSnapshot(q, (snap) => {
            const list: ProductCategory[] = snap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<ProductCategory, "id">),
            }));
            list.sort((a, b) => (a.order || 0) - (b.order || 0));
            setCategories(list);
        });

        return () => unsub();
    }, []);

    // Apply URL params when they change
    useEffect(() => {
        setSearchQuery(searchParams.get("q") || "");
        setSelectedCategory(searchParams.get("category") || "all");
        setSelectedCondition(searchParams.get("condition") || "all");
        setSelectedState(searchParams.get("state") || "all");
        setMinPrice(searchParams.get("minPrice") || "");
        setMaxPrice(searchParams.get("maxPrice") || "");
        setFreeShippingOnly(searchParams.get("freeShipping") === "true");
        setInStockOnly(searchParams.get("inStock") === "true");
        setVerifiedOnly(searchParams.get("verified") === "true");
        setMinRating(Number(searchParams.get("rating")) || 0);
        setSortBy(searchParams.get("sort") || "featured");
    }, [searchParams]);

    // Update query params helper
    const updateFilterParams = (updates: Record<string, string | boolean | undefined>) => {
        const next = new URLSearchParams(searchParams);
        Object.entries(updates).forEach(([key, val]) => {
            if (val === undefined || val === "" || val === "all" || val === false) {
                next.delete(key);
            } else {
                next.set(key, String(val));
            }
        });
        setSearchParams(next);
    };

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        updateFilterParams({ q: searchQuery.trim() });
    };

    const handleClearAllFilters = () => {
        setSearchQuery("");
        setSelectedCategory("all");
        setSelectedCondition("all");
        setSelectedState("all");
        setMinPrice("");
        setMaxPrice("");
        setFreeShippingOnly(false);
        setInStockOnly(false);
        setVerifiedOnly(false);
        setMinRating(0);
        setSortBy("featured");
        setSearchParams({});
    };

    // Filter exactly, rank by relevance (typo-tolerant), then sort
    const filteredProducts = useMemo(() => {
        const result = rankProducts(products.filter((p) => matchesFilters(p, filters)), searchQuery);

        switch (sortBy) {
            case "price_asc":
                return [...result].sort((a, b) => a.price - b.price);
            case "price_desc":
                return [...result].sort((a, b) => b.price - a.price);
            case "rating":
                return [...result].sort((a, b) => (b.rating || 0) - (a.rating || 0));
            case "popular":
                return [...result].sort((a, b) => (b.soldCount || 0) - (a.soldCount || 0));
            default:
                // "Featured": paid boosts first (labelled Sponsored), up to the admin's
                // slots per page; then best match when searching, as fetched when browsing.
                return withSponsored(result, Date.now(), maxSponsored);
        }
    }, [maxSponsored, products, searchQuery, filters, sortBy]);

    const activeFilterCount = [
        selectedCategory !== "all",
        selectedCondition !== "all",
        selectedState !== "all",
        Boolean(minPrice),
        Boolean(maxPrice),
        freeShippingOnly,
        inStockOnly,
        verifiedOnly,
        minRating > 0,
    ].filter(Boolean).length;

    return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            {/* SEARCH & HEADER BAR */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-xl">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search products by title, brand, tag..."
                        className="w-full pl-10 pr-10 py-2.5 rounded-2xl bg-white border border-slate-200 text-gray-900 placeholder-gray-400 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400 shadow-2xs"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => {
                                setSearchQuery("");
                                updateFilterParams({ q: undefined });
                            }}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </form>

                {/* Mobile Filter & Sort Triggers */}
                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setMobileFilterOpen(!mobileFilterOpen)}
                        className="lg:hidden flex items-center gap-1.5 h-10 rounded-xl border-slate-200"
                    >
                        <Filter className="w-4 h-4 text-amber-600" />
                        <span>Filters</span>
                        {activeFilterCount > 0 && (
                            <Badge className="bg-amber-400 text-gray-950 px-1.5 py-0 text-[10px]">
                                {activeFilterCount}
                            </Badge>
                        )}
                    </Button>

                    {/* Sort Dropdown */}
                    <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold shadow-2xs">
                        <ArrowUpDown className="w-3.5 h-3.5 text-gray-500" />
                        <select
                            value={sortBy}
                            onChange={(e) => {
                                setSortBy(e.target.value);
                                updateFilterParams({ sort: e.target.value });
                            }}
                            className="bg-transparent text-gray-900 focus:outline-hidden cursor-pointer"
                        >
                            <option value="featured">Featured</option>
                            <option value="popular">Most Popular</option>
                            <option value="price_asc">Price: Low to High</option>
                            <option value="price_desc">Price: High to Low</option>
                            <option value="rating">Highest Rated</option>
                        </select>
                    </div>
                </div>
            </div>

            {/* MAIN CONTENT: FACETED SIDEBAR + PRODUCT GRID */}
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-8 items-start">
                {/* SIDEBAR: FACETED FILTERS (Jumia / Jiji Style) */}
                <div
                    className={`${
                        mobileFilterOpen ? "block" : "hidden"
                    } lg:block lg:col-span-1 p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-6`}
                >
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                            <SlidersHorizontal className="w-4 h-4 text-amber-600" />
                            <h3 className="font-extrabold text-sm text-gray-900">Refine Catalog</h3>
                        </div>
                        {activeFilterCount > 0 && (
                            <button
                                onClick={handleClearAllFilters}
                                className="text-xs font-bold text-amber-700 hover:text-amber-800 cursor-pointer"
                            >
                                Reset All
                            </button>
                        )}
                    </div>

                    {/* Department / Category */}
                    <div className="space-y-2.5">
                        <label className="text-xs font-black text-gray-900 uppercase tracking-wider">
                            Department
                        </label>
                        <div className="space-y-1">
                            <button
                                onClick={() => {
                                    setSelectedCategory("all");
                                    updateFilterParams({ category: "all" });
                                }}
                                className={`w-full text-left px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                                    selectedCategory === "all"
                                        ? "bg-amber-100/70 text-amber-900 font-black"
                                        : "hover:bg-slate-50 text-gray-600"
                                }`}
                            >
                                All Departments ({products.length})
                            </button>
                            {categories.map((cat) => (
                                <button
                                    key={cat.id}
                                    onClick={() => {
                                        setSelectedCategory(cat.id);
                                        updateFilterParams({ category: cat.id });
                                    }}
                                    className={`w-full text-left px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                                        selectedCategory === cat.id
                                            ? "bg-amber-100/70 text-amber-900 font-black"
                                            : "hover:bg-slate-50 text-gray-600"
                                    }`}
                                >
                                    {cat.name}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Price Range */}
                    <div className="space-y-2.5 pt-3 border-t border-slate-100">
                        <label className="text-xs font-black text-gray-900 uppercase tracking-wider">
                            Price (₦)
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            <input
                                type="number"
                                placeholder="Min"
                                value={minPrice}
                                onChange={(e) => {
                                    setMinPrice(e.target.value);
                                    updateFilterParams({ minPrice: e.target.value });
                                }}
                                className="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                            />
                            <input
                                type="number"
                                placeholder="Max"
                                value={maxPrice}
                                onChange={(e) => {
                                    setMaxPrice(e.target.value);
                                    updateFilterParams({ maxPrice: e.target.value });
                                }}
                                className="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                            />
                        </div>
                        {/* Quick price chips */}
                        <div className="flex flex-wrap gap-1.5 pt-1">
                            <button
                                onClick={() => {
                                    setMinPrice("");
                                    setMaxPrice("50000");
                                    updateFilterParams({ minPrice: "", maxPrice: "50000" });
                                }}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-gray-700 cursor-pointer"
                            >
                                Under ₦50k
                            </button>
                            <button
                                onClick={() => {
                                    setMinPrice("50000");
                                    setMaxPrice("100000");
                                    updateFilterParams({ minPrice: "50000", maxPrice: "100000" });
                                }}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-gray-700 cursor-pointer"
                            >
                                ₦50k - ₦100k
                            </button>
                            <button
                                onClick={() => {
                                    setMinPrice("100000");
                                    setMaxPrice("");
                                    updateFilterParams({ minPrice: "100000", maxPrice: "" });
                                }}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-gray-700 cursor-pointer"
                            >
                                Above ₦100k
                            </button>
                        </div>
                    </div>

                    {/* Condition (Jiji Style) */}
                    <div className="space-y-2 pt-3 border-t border-slate-100">
                        <label className="text-xs font-black text-gray-900 uppercase tracking-wider">
                            Condition
                        </label>
                        <div className="space-y-1.5 text-xs text-gray-700">
                            {[
                                { id: "all", label: "Any Condition" },
                                { id: "new", label: "Brand New" },
                                { id: "refurbished", label: "Refurbished" },
                                { id: "used_good", label: "Fairly Used" },
                            ].map((c) => (
                                <label key={c.id} className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="radio"
                                        name="condition"
                                        checked={selectedCondition === c.id}
                                        onChange={() => {
                                            setSelectedCondition(c.id);
                                            updateFilterParams({ condition: c.id });
                                        }}
                                        className="accent-amber-500"
                                    />
                                    <span>{c.label}</span>
                                </label>
                            ))}
                        </div>
                    </div>

                    {/* State / Location (Jiji Proximity) */}
                    <div className="space-y-2 pt-3 border-t border-slate-100">
                        <label className="text-xs font-black text-gray-900 uppercase tracking-wider">
                            Location
                        </label>
                        <select
                            value={selectedState}
                            onChange={(e) => {
                                setSelectedState(e.target.value);
                                updateFilterParams({ state: e.target.value });
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden cursor-pointer"
                        >
                            <option value="all">All Nigeria (Nationwide)</option>
                            <option value="Lagos">Lagos State</option>
                            <option value="Abuja (FCT)">Abuja (FCT)</option>
                            <option value="Rivers">Rivers (Port Harcourt)</option>
                            <option value="Oyo">Oyo (Ibadan)</option>
                            <option value="Kano">Kano State</option>
                        </select>
                    </div>

                    {/* Toggles */}
                    <div className="space-y-2.5 pt-3 border-t border-slate-100">
                        <label className="flex items-center gap-2.5 text-xs font-semibold text-gray-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={freeShippingOnly}
                                onChange={(e) => {
                                    setFreeShippingOnly(e.target.checked);
                                    updateFilterParams({ freeShipping: e.target.checked });
                                }}
                                className="accent-amber-500 rounded"
                            />
                            <span>Free Shipping Only</span>
                        </label>

                        <label className="flex items-center gap-2.5 text-xs font-semibold text-gray-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={inStockOnly}
                                onChange={(e) => {
                                    setInStockOnly(e.target.checked);
                                    updateFilterParams({ inStock: e.target.checked });
                                }}
                                className="accent-amber-500 rounded"
                            />
                            <span>In Stock Only</span>
                        </label>

                        <label className="flex items-center gap-2.5 text-xs font-semibold text-gray-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={verifiedOnly}
                                onChange={(e) => {
                                    setVerifiedOnly(e.target.checked);
                                    updateFilterParams({ verified: e.target.checked });
                                }}
                                className="accent-amber-500 rounded"
                            />
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Verified Sellers Only</span>
                        </label>

                        <label className="flex items-center gap-2.5 text-xs font-semibold text-gray-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={minRating >= 4}
                                onChange={(e) => {
                                    const next = e.target.checked ? 4 : 0;
                                    setMinRating(next);
                                    updateFilterParams({ rating: next ? "4" : undefined });
                                }}
                                className="accent-amber-500 rounded"
                            />
                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                            <span>Rated 4★ &amp; Up</span>
                        </label>
                    </div>
                </div>

                {/* RIGHT: RESULTS GRID (3 cols) */}
                <div className="lg:col-span-3 space-y-4">
                    {/* Active Filters Bar */}
                    <div className="flex items-center justify-between">
                        <div className="text-xs text-gray-600">
                            Showing <strong className="text-gray-950 font-black">{filteredProducts.length}</strong> products
                            {searchQuery && (
                                <span> for &ldquo;<strong className="text-gray-900">{searchQuery}</strong>&rdquo;</span>
                            )}
                        </div>

                        {activeFilterCount > 0 && (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={handleClearAllFilters}
                                className="text-xs text-gray-500 hover:text-red-600 flex items-center gap-1 cursor-pointer"
                            >
                                <RotateCcw className="w-3 h-3" />
                                <span>Clear Filters</span>
                            </Button>
                        )}
                    </div>

                    {/* Products Grid */}
                    {loading ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {[1, 2, 3, 4, 5, 6].map((i) => (
                                <div key={i} className="h-72 rounded-2xl bg-slate-100 animate-pulse" />
                            ))}
                        </div>
                    ) : filteredProducts.length === 0 ? (
                        <div className="p-12 text-center bg-white rounded-3xl border border-slate-200 shadow-xs space-y-4 my-6">
                            <Package className="w-14 h-14 text-gray-300 mx-auto" />
                            <h3 className="font-extrabold text-gray-900 text-lg">No matching products found</h3>
                            <p className="text-xs text-gray-500 max-w-sm mx-auto">
                                We couldn&apos;t find any items matching your exact filters. Try broadening your search or resetting price/location limits.
                            </p>
                            <Button
                                onClick={handleClearAllFilters}
                                className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-bold text-xs"
                            >
                                Reset All Filters
                            </Button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {filteredProducts.map((p) => (
                                <ProductCard key={p.id} product={p} />
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
