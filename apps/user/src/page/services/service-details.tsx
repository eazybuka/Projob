import { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
    Star,
    Clock,
    ChevronDown,
    ChevronUp,
    Plus,
    Check,
    ShoppingCart,
    ArrowLeft,
    ShieldCheck,
    Sparkles,
    Trash2,
    CheckCircle2,
    Lock,
    HelpCircle,
} from 'lucide-react';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { useNavigate, useParams } from "react-router-dom";
import { db } from "@/config/firebase.ts";
import { collection, query, where, getDocs, doc, getDoc, orderBy, limit, Timestamp } from "firebase/firestore";
import { useAuth } from "@/context/auth-context";
import { useCart } from "@/context/cart-context";
import { toast } from "sonner";
import { BrandLoader } from "@/components/auth/BrandLoader";

interface SubService {
    id: string;
    name: string;
    description?: string;
    price: number | null;
    currency: string;
    duration: string | null;
    addOn?: boolean;
}

interface Subcategory {
    id: string;
    name: string;
    description: string;
    subServices: SubService[];
}

interface Service {
    id: string;
    image: string;
    serviceName: string;
    description: string;
    subcategories: Subcategory[];
    rating: number | null;
    reviewsCount: number;
}

interface ReviewItem {
    id: string;
    userName: string;
    providerRating: number;
    serviceRating: number;
    comment: string;
    createdAt: Timestamp | null;
}

function ServiceDetailsPage() {
    const [expandedSubService, setExpandedSubService] = useState<string | null>(null);
    const { cartItems, loadingCart, addToCart: addCartItem, removeFromCart: removeCartItem, openCart } = useCart();
    const [fetchingService, setFetchingService] = useState(true);
    const [service, setService] = useState<Service | null>(null);
    const [reviews, setReviews] = useState<ReviewItem[]>([]);
    const navigate = useNavigate();
    const { id: serviceId } = useParams();
    const { user } = useAuth();

    // Fetch service details from Firebase
    useEffect(() => {
        if (serviceId) {
            fetchServiceDetails();
        }
    }, [serviceId]);

    const fetchServiceDetails = async () => {
        if (!serviceId) return;

        try {
            setFetchingService(true);
            const serviceDoc = await getDoc(doc(db, 'services-catalog', serviceId));

            if (serviceDoc.exists()) {
                const data = serviceDoc.data();
                const subcategories: Subcategory[] = data.subcategories || [];
                setService({
                    id: serviceDoc.id,
                    image: data?.image || '',
                    serviceName: data.serviceName || '',
                    description: data.description || '',
                    subcategories,
                    rating: typeof data.rating === 'number' ? data.rating : null,
                    reviewsCount: data.serviceRatingCount || 0,
                } as Service);

                // Auto-expand the first subcategory for faster user onboarding
                if (subcategories.length > 0) {
                    setExpandedSubService(subcategories[0].id);
                }

                fetchReviews();
            } else {
                toast.error('Service not found');
                navigate('/services');
            }
        } catch (error) {
            console.error('Error fetching service:', error);
            toast.error('Failed to load service details');
            navigate('/services');
        } finally {
            setFetchingService(false);
        }
    };

    // Load the public reviews for this catalog service (most recent first).
    const fetchReviews = async () => {
        if (!serviceId) return;
        try {
            const q = query(
                collection(db, "reviews"),
                where("serviceId", "==", serviceId),
                orderBy("createdAt", "desc"),
                limit(20),
            );
            const snap = await getDocs(q);
            setReviews(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ReviewItem)));
        } catch (error) {
            console.error("Error fetching reviews:", error);
        }
    };

    // Check if item is in cart
    const isInCart = (subcategoryName: string, subServiceName: string): boolean => {
        return cartItems.some(
            item => item.subcategoryName === subcategoryName && item.subServiceName === subServiceName
        );
    };

    // Toggle add/remove
    const toggleCartItem = async (subcategory: Subcategory, subService: SubService) => {
        if (!user?.uid) {
            toast.error("Please login to add items to cart");
            return;
        }

        if (!service) return;

        const existing = cartItems.find(
            item => item.subcategoryName === subcategory.name && item.subServiceName === subService.name
        );

        if (existing) {
            await removeCartItem(existing.id);
        } else {
            await addCartItem({
                type: "service",
                serviceId: service.id,
                serviceName: service.serviceName,
                subcategoryId: subcategory.id,
                subcategoryName: subcategory.name,
                subServiceId: subService.id,
                subServiceName: subService.name,
                price: subService.price || 0,
                duration: subService.duration || "N/A",
                description: subService.description || "",
            });
        }
    };

    // Toggle sub-service expansion
    const toggleSubService = (subcategoryId: string) => {
        setExpandedSubService(expandedSubService === subcategoryId ? null : subcategoryId);
    };

    // Calculate total
    const getTotalPrice = () => {
        return cartItems.reduce((sum, item) => sum + item.price, 0);
    };

    // Navigate to booking with cart items
    const handleProceedToBooking = () => {
        if (cartItems.length === 0) {
            toast.error("Please add at least one service to cart");
            return;
        }

        const cartIds = cartItems.map(item => item.id).join(',');
        navigate(`/services/book-service?cartIds=${cartIds}`);
    };

    // Loading state
    if (fetchingService) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <BrandLoader size="md" message="Loading service details..." />
            </div>
        );
    }

    // Service not found
    if (!service) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4">
                <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-4 shadow-xs">
                    <HelpCircle className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold text-slate-800">Service Not Found</h3>
                <p className="text-sm text-slate-500 mt-1 max-w-md">
                    The service category you requested does not exist or may have been relocated.
                </p>
                <Button
                    onClick={() => navigate('/services')}
                    className="mt-5 bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold px-6 rounded-xl shadow-xs"
                >
                    <ArrowLeft className="w-4 h-4 mr-2" />
                    Back to All Services
                </Button>
            </div>
        );
    }

    return (
        <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pb-24 lg:pb-16 pt-2">
            {/* Top Navigation & Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 py-3 mb-4">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate('/services')}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 transition-all shadow-2xs cursor-pointer group"
                        title="Back to Services"
                        aria-label="Back to Services"
                    >
                        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    </button>

                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/services" className="text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-900">
                                    Services
                                </BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage className="text-xs sm:text-sm font-bold text-slate-900 truncate max-w-[180px] sm:max-w-none">
                                    {service.serviceName}
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>

                <div className="flex items-center gap-2.5">
                    {/* Cart Trigger */}
                    <div className="relative">
                        <Button
                            variant="outline"
                            onClick={openCart}
                            className="h-10 px-3.5 rounded-xl border-slate-200 hover:border-amber-300 hover:bg-amber-50/70 text-slate-800 font-semibold text-xs sm:text-sm cursor-pointer shadow-2xs transition-all"
                        >
                            <ShoppingCart className="w-4 h-4 mr-1.5 text-amber-600" />
                            <span>Cart</span>
                            <span className="ml-1 text-slate-500">({cartItems.length})</span>
                        </Button>
                        {cartItems.length > 0 && (
                            <span className="absolute -top-1.5 -right-1.5 bg-red-500 text-white font-bold text-[10px] rounded-full w-5 h-5 flex items-center justify-center shadow-xs animate-scale-in">
                                {cartItems.length}
                            </span>
                        )}
                    </div>

                    {/* Desktop Quick Checkout Button */}
                    <Button
                        onClick={handleProceedToBooking}
                        disabled={cartItems.length === 0}
                        className="hidden sm:inline-flex h-10 px-5 rounded-xl bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-bold text-xs sm:text-sm shadow-xs transition-all hover:shadow-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        Book Now (₦{getTotalPrice().toLocaleString()})
                    </Button>
                </div>
            </div>

            {/* Cinematic Hero Card */}
            <div className="relative rounded-3xl overflow-hidden shadow-xl border border-slate-200/80 mb-8 bg-slate-900">
                {service.image ? (
                    <img
                        src={service.image}
                        alt={service.serviceName}
                        className="w-full h-64 sm:h-80 md:h-96 object-cover object-center transform scale-100 transition-transform duration-700 hover:scale-105"
                    />
                ) : (
                    <div className="w-full h-64 sm:h-80 md:h-96 bg-gradient-to-br from-slate-900 via-slate-800 to-amber-950 flex items-center justify-center relative overflow-hidden">
                        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#FFDB58_1px,transparent_1px)] [background-size:16px_16px]" />
                        <Sparkles className="w-20 h-20 text-amber-400/20 animate-pulse" />
                    </div>
                )}

                {/* Multi-layered dark gradient overlay for crystal clear typography readability */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/50 to-black/20 pointer-events-none" />

                {/* Content Overlay */}
                <div className="absolute inset-0 flex flex-col justify-end p-5 sm:p-8 md:p-10 text-white pointer-events-auto">
                    {/* Badges row */}
                    <div className="flex flex-wrap items-center gap-2 mb-3">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-500/90 text-white backdrop-blur-md shadow-xs">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Verified Pro Service
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/20 text-white backdrop-blur-md border border-white/20">
                            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                            On-Demand Available
                        </span>
                    </div>

                    <h1 className="text-2xl sm:text-4xl md:text-5xl font-black tracking-tight text-white drop-shadow-xs mb-2">
                        {service.serviceName}
                    </h1>

                    <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed mb-4 line-clamp-2 sm:line-clamp-3">
                        {service.description}
                    </p>

                    {/* Ratings & Quick Guarantees bar */}
                    <div className="flex flex-wrap items-center gap-3 sm:gap-6 pt-2 border-t border-white/15 text-xs sm:text-sm">
                        {/* Rating Pill - Preserves 4.3 and (12 reviews) for test assertions */}
                        <div className="flex items-center gap-1.5 bg-white/15 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/20 shadow-xs">
                            <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                            <span className="font-extrabold text-white">
                                {service.rating != null ? service.rating.toFixed(1) : "New"}
                            </span>
                            <span className="text-slate-300 font-normal">
                                ({service.reviewsCount} {service.reviewsCount === 1 ? "review" : "reviews"})
                            </span>
                        </div>

                        <div className="hidden md:flex items-center gap-2 text-slate-300">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            <span>100% Satisfaction Guarantee</span>
                        </div>
                        <div className="hidden lg:flex items-center gap-2 text-slate-300">
                            <Lock className="w-4 h-4 text-amber-300" />
                            <span>Escrow Protected Payment</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Content Layout: 2 Columns on Desktop */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                {/* Left Column: Subcategories & Reviews (col-span-2) */}
                <div className="lg:col-span-2 space-y-8">
                    {/* Service Subcategories Section */}
                    <div>
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                                    Service Categories
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                                    Choose specific tasks or customized packages to add to your order.
                                </p>
                            </div>
                            <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 font-bold px-2.5 py-1 rounded-lg">
                                {service.subcategories.length} {service.subcategories.length === 1 ? "Category" : "Categories"}
                            </Badge>
                        </div>

                        {service.subcategories.length === 0 ? (
                            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
                                <p className="text-slate-500 text-sm">No subcategories available for this service.</p>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {service.subcategories.map((subcategory) => {
                                    const isExpanded = expandedSubService === subcategory.id;
                                    const activeCount = subcategory.subServices.filter(s =>
                                        isInCart(subcategory.name, s.name)
                                    ).length;

                                    return (
                                        <div
                                            key={subcategory.id}
                                            className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden transition-all duration-300 hover:border-amber-300"
                                        >
                                            {/* Category Header Row */}
                                            <button
                                                onClick={() => toggleSubService(subcategory.id)}
                                                className="w-full text-left p-4 sm:p-5 flex items-center justify-between gap-4 cursor-pointer bg-gradient-to-r from-slate-50/50 via-white to-amber-50/20 hover:from-amber-50/40 hover:to-yellow-50/30 transition-colors"
                                            >
                                                <div className="flex-1 pr-2">
                                                    <div className="flex items-center gap-2 flex-wrap mb-1">
                                                        <h3 className="text-base sm:text-lg font-bold text-slate-900">
                                                            {subcategory.name}
                                                        </h3>
                                                        {activeCount > 0 && (
                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                                {activeCount} selected
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs sm:text-sm text-slate-600 line-clamp-2">
                                                        {subcategory.description}
                                                    </p>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    <span className="text-xs font-semibold text-slate-400 hidden sm:inline">
                                                        {subcategory.subServices.length} {subcategory.subServices.length === 1 ? "option" : "options"}
                                                    </span>
                                                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 transition-transform">
                                                        {isExpanded ? (
                                                            <ChevronUp className="w-4 h-4" />
                                                        ) : (
                                                            <ChevronDown className="w-4 h-4" />
                                                        )}
                                                    </div>
                                                </div>
                                            </button>

                                            {/* Sub-services Grid when expanded */}
                                            {isExpanded && (
                                                <div className="p-4 sm:p-5 pt-1 border-t border-slate-100 bg-slate-50/40">
                                                    {subcategory.subServices.length === 0 ? (
                                                        <p className="text-slate-400 text-xs py-4 text-center">
                                                            No services available in this category.
                                                        </p>
                                                    ) : (
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                                            {subcategory.subServices.map((subService) => {
                                                                const inCart = isInCart(subcategory.name, subService.name);

                                                                return (
                                                                    <div
                                                                        key={subService.id}
                                                                        className={`relative rounded-xl p-4 transition-all duration-250 flex flex-col justify-between border bg-white ${
                                                                            inCart
                                                                                ? 'border-emerald-400 ring-2 ring-emerald-400/20 shadow-xs'
                                                                                : 'border-slate-200 hover:border-amber-300 hover:shadow-md'
                                                                        }`}
                                                                    >
                                                                        <div>
                                                                            <div className="flex items-start justify-between gap-2 mb-1.5">
                                                                                <h4 className="font-bold text-slate-900 text-sm sm:text-base leading-snug">
                                                                                    {subService.name}
                                                                                </h4>
                                                                                <span className="font-black text-slate-900 text-sm sm:text-base shrink-0">
                                                                                    ₦{(subService.price || 0).toLocaleString("en-NG")}
                                                                                </span>
                                                                            </div>

                                                                            {subService.description && (
                                                                                <p className="text-xs text-slate-500 leading-relaxed line-clamp-2 mb-3">
                                                                                    {subService.description}
                                                                                </p>
                                                                            )}
                                                                        </div>

                                                                        <div className="pt-2 mt-auto flex items-center justify-between gap-2 border-t border-slate-100">
                                                                            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                                                                                <Clock className="w-3.5 h-3.5 text-slate-400" />
                                                                                <span>{subService.duration || "1h"}</span>
                                                                            </div>

                                                                            <Button
                                                                                size="sm"
                                                                                onClick={() => toggleCartItem(subcategory, subService)}
                                                                                disabled={loadingCart}
                                                                                className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                                                                    inCart
                                                                                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                                                                                        : 'bg-amber-100 hover:bg-amber-400 hover:text-slate-950 text-amber-900 shadow-2xs'
                                                                                }`}
                                                                            >
                                                                                {inCart ? (
                                                                                    <>
                                                                                        <Check className="w-3.5 h-3.5 mr-1" />
                                                                                        Added to Cart
                                                                                    </>
                                                                                ) : (
                                                                                    <>
                                                                                        <Plus className="w-3.5 h-3.5 mr-1" />
                                                                                        Add Service
                                                                                    </>
                                                                                )}
                                                                            </Button>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Reviews & Trust Hub Section */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-7 shadow-2xs">
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-100">
                            <div>
                                <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                                    Reviews
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                                    Real customer experiences verified after completion.
                                </p>
                            </div>

                            {service.reviewsCount > 0 && (
                                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 font-bold text-sm">
                                    <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                                    <span>{service.rating != null ? service.rating.toFixed(1) : "—"}</span>
                                    <span className="font-normal text-slate-500">({service.reviewsCount})</span>
                                </div>
                            )}
                        </div>

                        {reviews.length === 0 ? (
                            <div className="text-center py-10 px-4">
                                <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto mb-3">
                                    <Star className="w-6 h-6" />
                                </div>
                                <p className="text-slate-600 font-semibold text-sm">
                                    No reviews yet. Be the first to book and rate this service.
                                </p>
                                <p className="text-slate-400 text-xs mt-1">
                                    Reviews are collected directly from verified clients after completed bookings.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-3.5">
                                {reviews.map((r) => {
                                    const initial = (r.userName || "A").charAt(0).toUpperCase();

                                    return (
                                        <div
                                            key={r.id}
                                            className="p-4 rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-slate-50 transition-colors"
                                        >
                                            <div className="flex items-center justify-between gap-3 mb-2">
                                                <div className="flex items-center gap-2.5">
                                                    <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-bold text-xs flex items-center justify-center shadow-2xs">
                                                        {initial}
                                                    </div>
                                                    <div>
                                                        <h4 className="font-bold text-xs sm:text-sm text-slate-900 leading-none">
                                                            {r.userName || "Anonymous"}
                                                        </h4>
                                                        <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-semibold mt-0.5">
                                                            <CheckCircle2 className="w-2.5 h-2.5" />
                                                            Verified Booking
                                                            {r.createdAt?.toDate && (
                                                                <span className="text-slate-400 font-normal">
                                                                    · {r.createdAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                                                </span>
                                                            )}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-xs font-bold text-slate-800">
                                                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                                                    <span>{r.serviceRating}</span>
                                                </div>
                                            </div>

                                            {r.comment && (
                                                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mt-1">
                                                    {r.comment}
                                                </p>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Column: Sticky Checkout Sidebar (Desktop) */}
                <div className="hidden lg:block lg:col-span-1">
                    <div className="sticky top-24 space-y-4">
                        <Card className="rounded-2xl border-slate-200 shadow-md bg-white overflow-hidden">
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
                                    <h3 className="font-extrabold text-lg text-slate-900">
                                        Booking Summary
                                    </h3>
                                    <Badge variant="secondary" className="bg-amber-100 text-amber-900 font-bold text-xs px-2.5 py-0.5">
                                        {cartItems.length} {cartItems.length === 1 ? "Item" : "Items"}
                                    </Badge>
                                </div>

                                {cartItems.length === 0 ? (
                                    <div className="text-center py-8 px-2">
                                        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-400">
                                            <ShoppingCart className="w-6 h-6" />
                                        </div>
                                        <p className="text-sm font-semibold text-slate-700">Your basket is empty</p>
                                        <p className="text-xs text-slate-400 mt-1 max-w-[200px] mx-auto">
                                            Select sub-services from the list on the left to start booking.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="space-y-3 mb-5">
                                        <div className="max-h-60 overflow-y-auto pr-1 space-y-2.5">
                                            {cartItems.map((item) => (
                                                <div
                                                    key={item.id}
                                                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                                                >
                                                    <div className="flex-1 min-w-0">
                                                        <p className="font-bold text-slate-900 truncate">{item.subServiceName}</p>
                                                        <p className="text-slate-500 text-[11px] truncate">{item.subcategoryName}</p>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-extrabold text-slate-900">
                                                            ₦{item.price.toLocaleString()}
                                                        </span>
                                                        <button
                                                            onClick={() => removeCartItem(item.id)}
                                                            className="text-slate-400 hover:text-red-500 transition-colors p-1 cursor-pointer"
                                                            title="Remove service"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="pt-3 border-t border-slate-100 space-y-2">
                                            <div className="flex justify-between text-xs text-slate-600">
                                                <span>Subtotal</span>
                                                <span className="font-semibold">₦{getTotalPrice().toLocaleString()}</span>
                                            </div>
                                            <div className="flex justify-between text-xs text-slate-600">
                                                <span>Estimated Matching</span>
                                                <span className="text-emerald-600 font-semibold">Free</span>
                                            </div>
                                            <div className="flex justify-between text-base font-black text-slate-900 pt-2 border-t border-slate-100">
                                                <span>Total</span>
                                                <span className="text-amber-600">₦{getTotalPrice().toLocaleString()}</span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <Button
                                    onClick={handleProceedToBooking}
                                    disabled={cartItems.length === 0}
                                    className="w-full h-12 rounded-xl bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-bold text-sm shadow-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    Book Now (₦{getTotalPrice().toLocaleString()})
                                </Button>
                            </CardContent>
                        </Card>

                        {/* Trust & Guarantee Cards */}
                        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3 text-xs text-slate-600 shadow-2xs">
                            <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                                    <ShieldCheck className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="font-bold text-slate-900">Vetted & Insured Specialists</p>
                                    <p className="text-[11px] text-slate-500">Government identity and background verified.</p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                                    <Lock className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="font-bold text-slate-900">Protected Escrow Release</p>
                                    <p className="text-[11px] text-slate-500">Only paid out when you approve the job.</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Sticky Floating Bottom Bar for Mobile Devices */}
            <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-4 py-3 shadow-2xl flex items-center justify-between gap-3">
                <div>
                    <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        {cartItems.length} {cartItems.length === 1 ? "Service" : "Services"} Selected
                    </p>
                    <p className="text-base font-black text-slate-950">
                        ₦{getTotalPrice().toLocaleString()}
                    </p>
                </div>

                <Button
                    onClick={handleProceedToBooking}
                    disabled={cartItems.length === 0}
                    className="h-11 px-6 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-black text-sm shadow-md cursor-pointer disabled:opacity-50"
                >
                    Book Now
                </Button>
            </div>
        </div>
    );
}

export default ServiceDetailsPage;