import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCart, type PendingServiceRequest } from "@/context/cart-context";
import { SERVICES_ENABLED } from "@/lib/features";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
    Clock,
    Trash2,
    CheckCircle2,
    ArrowRight,
    Star,
    Sparkles,
    BookOpen,
    Wrench,
    ShieldCheck,
    Wallet,
    ArrowUpRight,
    MapPin,
    ShoppingBag,
    Store,
    Minus,
    Plus,
    Check,
} from "lucide-react";
import { toast } from "sonner";
import { EazyBukaGuarantee } from "@/components/marketplace/eazybuka-guarantee";
import { MinOrderNotice } from "@/components/marketplace/min-order-notice";
import { minOrderProgress, useMinOrderAmount } from "@/lib/marketplace/min-order";

export default function CartPage() {
    const navigate = useNavigate();
    const {
        cartItems,
        selectedItemIds,
        toggleSelectItem,
        selectAllItems,
        deselectAllItems,
        isItemSelected,
        selectedCartItems,
        selectedTotalAmount,
        pendingRequests,
        removeFromCart,
        updateQuantity,
        clearCart,
        cancelPendingRequest,
        hasAcceptedUnpaid,
        cartCount,
        pendingCount,
    } = useCart();

    const [cancellingId, setCancellingId] = useState<string | null>(null);

    const serviceCartItems = cartItems.filter((i) => i.type === "service" || (!i.type && !i.courseId && !i.productId));
    const courseCartItems = cartItems.filter((i) => i.type === "course");
    const productCartItems = cartItems.filter((i) => i.type === "product");

    const selectedProductItems = selectedCartItems.filter((i) => i.type === "product");
    const selectedServiceItems = selectedCartItems.filter((i) => i.type === "service" || (!i.type && !i.courseId && !i.productId));
    const selectedCourseItems = selectedCartItems.filter((i) => i.type === "course");

    // Minimum checkout (spec 0009) counts the selected marketplace products only; checkout re-checks at today's prices.
    const minOrderAmount = useMinOrderAmount();
    const minOrder = minOrderProgress(
        selectedProductItems.reduce((sum, i) => sum + (i.price || 0) * (i.quantity || 1), 0),
        minOrderAmount
    );

    const cartSubtotal = selectedTotalAmount;
    const vatEstimate = cartSubtotal * 0.075;
    const estimatedTotal = cartSubtotal + vatEstimate;

    const isAllSelected = cartItems.length > 0 && selectedItemIds.length === cartItems.length;

    const handleBookServices = () => {
        if (selectedServiceItems.length === 0) {
            toast.info("Please select at least 1 service to book");
            return;
        }
        const cartIds = selectedServiceItems.map((item) => item.id).join(",");
        navigate(`/services/book-service?cartIds=${cartIds}`);
    };

    const handleCancelRequest = async (id: string) => {
        if (window.confirm("Cancel this booking request?")) {
            setCancellingId(id);
            await cancelPendingRequest(id);
            setCancellingId(null);
        }
    };

    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-20 space-y-8">
            {/* Breadcrumb & Title */}
            <div className="pt-2">
                <Breadcrumb className="mb-3">
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/dashboard">Home</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Cart & Pending Checkouts</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight flex items-center gap-3">
                            <span>Cart & Order Recovery</span>
                            {pendingCount > 0 && (
                                <Badge className="bg-amber-100 text-amber-900 border border-amber-300 font-extrabold text-xs">
                                    {pendingCount} Awaiting Payment
                                </Badge>
                            )}
                        </h1>
                        <p className="text-xs sm:text-sm text-gray-500 mt-1">
                            {SERVICES_ENABLED
                                ? "Review your selected services and courses, or resume payment for accepted bookings."
                                : "Review your selected products and courses, then check out."}
                        </p>
                    </div>

                    <div className="flex items-center gap-2">
                        {SERVICES_ENABLED ? (
                            <Button
                                variant="outline"
                                onClick={() => navigate("/services")}
                                className="text-xs font-bold rounded-xl"
                            >
                                <Wrench className="w-3.5 h-3.5 mr-1.5" />
                                Browse Services
                            </Button>
                        ) : (
                            <Button
                                variant="outline"
                                onClick={() => navigate("/marketplace")}
                                className="text-xs font-bold rounded-xl"
                            >
                                <Store className="w-3.5 h-3.5 mr-1.5" />
                                Shop Marketplace
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            onClick={() => navigate("/courses")}
                            className="text-xs font-bold rounded-xl"
                        >
                            <BookOpen className="w-3.5 h-3.5 mr-1.5" />
                            Explore Courses
                        </Button>
                    </div>
                </div>
            </div>

            {/* High-priority Pending Alert Banner if Accepted Request exists */}
            {hasAcceptedUnpaid && (
                <div className="rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-amber-500/15 via-yellow-500/10 to-amber-500/5 border-2 border-amber-400 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-400 text-gray-950 flex items-center justify-center shrink-0 shadow-xs font-bold">
                            <Sparkles className="w-5 h-5 animate-spin" />
                        </div>
                        <div>
                            <h3 className="text-sm sm:text-base font-extrabold text-gray-950">
                                Match Confirmed! Complete Your Payment to Lock In Provider
                            </h3>
                            <p className="text-xs text-gray-600 mt-0.5">
                                A verified provider has accepted your booking. Settle payment now before your session timeout expires.
                            </p>
                        </div>
                    </div>

                    <Button
                        onClick={() => {
                            const firstAccepted = pendingRequests.find((r) => r.status === "accepted");
                            if (firstAccepted) {
                                navigate(`/services/payment-summary?requestId=${firstAccepted.id}`);
                            }
                        }}
                        className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-extrabold text-xs px-5 py-2.5 rounded-xl shadow-xs cursor-pointer shrink-0 w-full sm:w-auto"
                    >
                        <span>Pay For Accepted Service</span>
                        <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                    </Button>
                </div>
            )}

            {/* Main 2-Column Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Left 2 Cols: Pending Checkouts & Active Cart */}
                <div className="lg:col-span-2 space-y-8">
                    {/* SECTION 1: PENDING PAYMENTS & UNPAID BOOKINGS (service requests) */}
                    {SERVICES_ENABLED && (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <h2 className="text-lg font-black text-gray-900 tracking-tight">
                                    Pending Bookings & Checkout Recovery
                                </h2>
                                <span className="px-2 py-0.5 rounded-full text-xs font-extrabold bg-amber-100 text-amber-900 border border-amber-200">
                                    {pendingCount}
                                </span>
                            </div>
                        </div>

                        {pendingRequests.length === 0 ? (
                            <div className="p-6 rounded-2xl bg-white border border-slate-200/90 text-center text-gray-500 text-xs">
                                <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-2" />
                                No pending bookings awaiting payment. All your scheduled services are in sync.
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {pendingRequests.map((req) => (
                                    <PendingRequestDetailedCard
                                        key={req.id}
                                        request={req}
                                        onPay={() => navigate(`/services/payment-summary?requestId=${req.id}`)}
                                        onViewMatch={() => navigate(`/services/match-result/${req.id}`)}
                                        onCancel={() => handleCancelRequest(req.id)}
                                        isCancelling={cancellingId === req.id}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                    )}

                    {/* SECTION 2: ACTIVE CART ITEMS */}
                    <div className="space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                            <div className="flex items-center gap-3">
                                {cartItems.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={isAllSelected ? deselectAllItems : selectAllItems}
                                        className="flex items-center gap-2.5 text-xs font-bold text-gray-800 hover:text-gray-950 transition-colors cursor-pointer group"
                                        title={isAllSelected ? "Deselect all items" : "Select all items"}
                                    >
                                        <div
                                            className={`w-5 h-5 rounded-md flex items-center justify-center transition-all cursor-pointer ${
                                                isAllSelected
                                                    ? "bg-[#FFDB58] border border-amber-500 text-gray-950 shadow-2xs ring-2 ring-amber-300/40"
                                                    : selectedItemIds.length > 0
                                                    ? "bg-amber-100 border border-amber-400 text-amber-900"
                                                    : "border-2 border-slate-300 bg-white group-hover:border-amber-400"
                                            }`}
                                        >
                                            {isAllSelected ? (
                                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                                            ) : selectedItemIds.length > 0 ? (
                                                <span className="w-2 h-0.5 bg-amber-900 rounded-full" />
                                            ) : null}
                                        </div>
                                        <span>Select All ({selectedCartItems.length}/{cartCount})</span>
                                    </button>
                                )}

                                <div className="h-4 w-px bg-slate-200 hidden sm:block" />

                                <div className="flex items-center gap-2">
                                    <h2 className="text-base font-black text-gray-900 tracking-tight">
                                        Cart Items
                                    </h2>
                                    <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 text-amber-900 border border-amber-200">
                                        {selectedCartItems.length} selected
                                    </span>
                                </div>
                            </div>

                            {cartItems.length > 0 && (
                                <div className="flex items-center gap-3 text-xs">
                                    {selectedItemIds.length > 0 && selectedItemIds.length < cartItems.length && (
                                        <button
                                            onClick={deselectAllItems}
                                            className="font-semibold text-gray-500 hover:text-gray-800 underline cursor-pointer"
                                        >
                                            Deselect All
                                        </button>
                                    )}
                                    <button
                                        onClick={clearCart}
                                        className="font-semibold text-red-600 hover:text-red-700 hover:underline cursor-pointer"
                                    >
                                        Clear Cart
                                    </button>
                                </div>
                            )}
                        </div>

                        {cartItems.length === 0 ? (
                            <div className="p-8 rounded-2xl bg-white border border-slate-200/90 text-center space-y-3">
                                <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mx-auto">
                                    <ShoppingCart className="w-6 h-6" />
                                </div>
                                <h3 className="font-bold text-gray-900 text-sm">Your cart is empty</h3>
                                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                                    {SERVICES_ENABLED
                                        ? "Shop the marketplace, add on-demand home and business services, or enroll in professional courses to get started."
                                        : "Shop the marketplace or enroll in professional courses to get started."}
                                </p>
                                <div className="flex justify-center gap-3 pt-2">
                                    {SERVICES_ENABLED && (
                                        <Button
                                            size="sm"
                                            onClick={() => navigate("/services")}
                                            className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-bold text-xs rounded-xl"
                                        >
                                            Browse Services
                                        </Button>
                                    )}
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => navigate("/marketplace")}
                                        className="text-xs font-semibold rounded-xl"
                                    >
                                        Shop Marketplace
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => navigate("/courses")}
                                        className="text-xs font-semibold rounded-xl"
                                    >
                                        Explore Courses
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {cartItems.map((item) => {
                                    const selected = isItemSelected(item.id);
                                    return (
                                        <div
                                            key={item.id}
                                            className={`p-4 rounded-2xl border transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
                                                selected
                                                    ? "bg-white border-slate-200/90 shadow-2xs hover:border-amber-300 ring-1 ring-amber-400/20"
                                                    : "bg-slate-50/70 border-slate-200/60 opacity-60 hover:opacity-90"
                                            } ${item.type === "course" ? "cursor-pointer" : ""}`}
                                            onClick={
                                                item.type === "course" && item.courseId
                                                    ? () => navigate(`/courses/${item.courseId}`)
                                                    : undefined
                                            }
                                        >
                                            <div className="flex items-center gap-3.5 min-w-0 flex-1">
                                                {/* Aesthetic Checkbox Button */}
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        toggleSelectItem(item.id);
                                                    }}
                                                    className={`w-5 h-5 rounded-md flex items-center justify-center transition-all cursor-pointer shrink-0 ${
                                                        selected
                                                            ? "bg-[#FFDB58] border border-amber-500 text-gray-950 shadow-2xs ring-2 ring-amber-300/40"
                                                            : "border-2 border-slate-300 bg-white hover:border-amber-400"
                                                    }`}
                                                    aria-label={selected ? "Deselect item from checkout" : "Select item for checkout"}
                                                    title={selected ? "Item selected for checkout" : "Click to select item for checkout"}
                                                >
                                                    {selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                                                </button>

                                                <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0 overflow-hidden">
                                                    {item.type === "course" ? (
                                                        <BookOpen className="w-6 h-6" />
                                                    ) : item.type === "product" ? (
                                                        item.thumbnailUrl ? (
                                                            <img src={item.thumbnailUrl} alt={item.productTitle} className="w-full h-full object-cover" />
                                                        ) : (
                                                            <ShoppingBag className="w-6 h-6" />
                                                        )
                                                    ) : (
                                                        <Wrench className="w-6 h-6" />
                                                    )}
                                                </div>

                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <Badge
                                                            variant="secondary"
                                                            className={`text-[9px] font-extrabold uppercase tracking-wider py-0 px-1.5 ${
                                                                item.type === "course"
                                                                    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                                    : item.type === "product"
                                                                    ? "bg-amber-100 text-amber-900 border-amber-300"
                                                                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                            }`}
                                                        >
                                                            {item.type === "course" ? "Course" : item.type === "product" ? "Product" : "Service"}
                                                        </Badge>
                                                        {item.subcategoryName && (
                                                            <span className="text-[11px] text-gray-500 truncate">
                                                                {item.subcategoryName}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <h4 className="text-sm font-bold text-gray-900 mt-1 truncate">
                                                        {item.type === "course"
                                                            ? item.courseTitle
                                                            : item.type === "product"
                                                            ? item.productTitle
                                                            : item.subServiceName || item.serviceName}
                                                    </h4>
                                                    {item.variantTitle && (
                                                        <span className="text-[11px] text-gray-500 block truncate">
                                                            Variant: {item.variantTitle}
                                                        </span>
                                                    )}

                                                    {item.duration && (
                                                        <div className="flex items-center gap-1 text-xs text-gray-500 mt-1">
                                                            <Clock className="w-3.5 h-3.5 text-gray-400" />
                                                            <span>{item.duration}</span>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-center justify-between sm:justify-end w-full sm:w-auto gap-4 pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-100">
                                                {item.type === "product" && (
                                                    <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                updateQuantity(item.id, (item.quantity || 1) - 1);
                                                            }}
                                                            className="w-7 h-7 rounded-lg flex items-center justify-center text-gray-600 hover:bg-white cursor-pointer"
                                                        >
                                                            <Minus className="w-3 h-3" />
                                                        </button>
                                                        <span className="w-7 text-center font-bold text-xs text-gray-900">
                                                            {item.quantity || 1}
                                                        </span>
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                updateQuantity(item.id, (item.quantity || 1) + 1);
                                                            }}
                                                            className="w-7 h-7 rounded-lg flex items-center justify-center text-gray-600 hover:bg-white cursor-pointer"
                                                        >
                                                            <Plus className="w-3 h-3" />
                                                        </button>
                                                    </div>
                                                )}

                                                <span className="text-base font-black text-gray-950">
                                                    ₦{((item.price || 0) * (item.quantity || 1)).toLocaleString("en-NG")}
                                                </span>

                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        removeFromCart(item.id);
                                                    }}
                                                    className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors cursor-pointer"
                                                    title="Remove item"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* Right 1 Col: Summary & Checkout Card */}
                <div className="space-y-6">
                    <div className="card-modern rounded-2xl p-6 bg-white border border-slate-200/90 shadow-sm sticky top-24 space-y-5">
                        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                            <h3 className="text-base font-black text-gray-900 tracking-tight">
                                Order Summary
                            </h3>
                            <span className="text-xs font-bold text-gray-500">
                                {selectedCartItems.length} of {cartCount} selected
                            </span>
                        </div>

                        <div className="space-y-3 text-xs border-b border-gray-100 pb-4">
                            <div className="flex justify-between text-gray-600">
                                <span>Selected Items Subtotal</span>
                                <span className="font-bold text-gray-900">
                                    ₦{cartSubtotal.toLocaleString("en-NG")}
                                </span>
                            </div>

                            <div className="flex justify-between text-gray-600">
                                <span>VAT (7.5% Estimate)</span>
                                <span className="font-bold text-gray-900">
                                    ₦{Math.round(vatEstimate).toLocaleString("en-NG")}
                                </span>
                            </div>

                            <div className="flex justify-between text-gray-600">
                                <span>Service Guarantee & Escrow</span>
                                <span className="font-bold text-emerald-600">Included (Free)</span>
                            </div>
                        </div>

                        <div className="flex justify-between items-baseline pt-1">
                            <span className="text-xs font-bold text-gray-700">Estimated Total</span>
                            <span className="text-xl font-black text-gray-950">
                                ₦{Math.round(estimatedTotal).toLocaleString("en-NG")}
                            </span>
                        </div>

                        {/* CTAs */}
                        <div className="space-y-2.5 pt-2">
                            {selectedProductItems.length > 0 && <MinOrderNotice progress={minOrder} />}
                            {productCartItems.length > 0 && (
                                <Button
                                    onClick={() => {
                                        if (selectedProductItems.length === 0) {
                                            toast.info("Please select at least 1 marketplace product to checkout");
                                            return;
                                        }
                                        if (!minOrder.met) return;
                                        navigate(`/marketplace/checkout?items=${selectedProductItems.map((i) => i.id).join(",")}`);
                                    }}
                                    disabled={selectedProductItems.length === 0 || !minOrder.met}
                                    className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black py-3 text-xs rounded-xl shadow-xs cursor-pointer flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    <span>
                                        {selectedProductItems.length === 0
                                            ? "Select Products to Checkout"
                                            : `Checkout Marketplace Products (${selectedProductItems.length})`}
                                    </span>
                                    <ArrowRight className="w-4 h-4" />
                                </Button>
                            )}

                            {serviceCartItems.length > 0 && (
                                <Button
                                    onClick={handleBookServices}
                                    disabled={selectedServiceItems.length === 0}
                                    className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-extrabold py-3 text-xs rounded-xl shadow-xs cursor-pointer flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    <span>
                                        {selectedServiceItems.length === 0
                                            ? "Select Services to Book"
                                            : `Book Selected Services (${selectedServiceItems.length})`}
                                    </span>
                                    <ArrowRight className="w-4 h-4" />
                                </Button>
                            )}

                            {courseCartItems.length > 0 && (
                                <>
                                    <Button
                                        onClick={() => navigate(`/courses/${courseCartItems[0].courseId}`)}
                                        className="w-full bg-slate-900 hover:bg-slate-800 text-white font-extrabold py-3 text-xs rounded-xl shadow-xs cursor-pointer flex items-center justify-center gap-2"
                                    >
                                        <span>
                                            {courseCartItems.length === 1
                                                ? "Go to Course to Enroll"
                                                : `Enroll in ${courseCartItems.length} Courses Individually`}
                                        </span>
                                        <ArrowUpRight className="w-4 h-4" />
                                    </Button>
                                    <p className="text-[11px] text-center text-gray-500">
                                        Courses are purchased one at a time — tap a course above to open its enrollment page.
                                    </p>
                                </>
                            )}

                            {cartItems.length > 0 && selectedCartItems.length === 0 && (
                                <p className="text-xs text-center text-amber-700 bg-amber-50 p-2.5 rounded-xl border border-amber-200">
                                    All items are unchecked. Tick the checkbox on any item to checkout.
                                </p>
                            )}

                            {cartItems.length === 0 && pendingRequests.length > 0 && (
                                <p className="text-xs text-center text-gray-500">
                                    Select an accepted booking on the left to complete your payment.
                                </p>
                            )}
                        </div>

                        {/* Trust Badges */}
                        <div className="pt-4 border-t border-gray-100 space-y-2 text-[11px] text-gray-500">
                            {productCartItems.length > 0 ? (
                                <EazyBukaGuarantee variant="compact" />
                            ) : (
                                <div className="flex items-center gap-2">
                                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                                    <span>100% Escrow Protection: funds held safely until approved</span>
                                </div>
                            )}
                            <div className="flex items-center gap-2">
                                <Wallet className="w-4 h-4 text-amber-600 shrink-0" />
                                <span>Seamless payments via EazyBuka Wallet or Paystack</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function PendingRequestDetailedCard({
    request,
    onPay,
    onViewMatch,
    onCancel,
    isCancelling,
}: {
    request: PendingServiceRequest;
    onPay: () => void;
    onViewMatch: () => void;
    onCancel: () => void;
    isCancelling: boolean;
}) {
    const isAccepted = request.status === "accepted";

    return (
        <div
            className={`p-5 rounded-2xl border transition-all ${
                isAccepted
                    ? "bg-gradient-to-br from-amber-50/70 via-white to-amber-50/40 border-amber-300 shadow-xs"
                    : "bg-white border-slate-200"
            }`}
        >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                    <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                            isAccepted
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                : "bg-amber-100 text-amber-800 border border-amber-300 animate-pulse"
                        }`}
                    >
                        <span
                            className={`w-2 h-2 rounded-full ${
                                isAccepted ? "bg-emerald-600" : "bg-amber-600"
                            }`}
                        />
                        {isAccepted ? "Provider Accepted • Payment Required" : "Matching Provider"}
                    </span>

                    <span className="text-xs text-gray-400">Request #{request.id.slice(-6)}</span>
                </div>

                <span className="text-base font-black text-gray-950">
                    ₦{(request.totalAmount || 0).toLocaleString("en-NG")}
                </span>
            </div>

            {/* Provider Section */}
            {isAccepted && (
                <div className="flex items-center justify-between p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 mb-3">
                    <div className="flex items-center gap-3">
                        <Avatar className="w-10 h-10 border border-amber-300 ring-2 ring-amber-200">
                            <AvatarImage src={request.acceptedByProfileImage} />
                            <AvatarFallback className="bg-amber-200 font-black text-xs">
                                {request.acceptedByName?.slice(0, 2).toUpperCase() || "PRO"}
                            </AvatarFallback>
                        </Avatar>
                        <div>
                            <h4 className="text-xs font-bold text-gray-900">
                                {request.acceptedByName || "Assigned Provider"}
                            </h4>
                            <div className="flex items-center gap-2 text-[10px] text-gray-600 mt-0.5">
                                {typeof request.acceptedByRating === "number" && (
                                    <span className="flex items-center text-amber-600 font-bold">
                                        <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400 mr-0.5" />
                                        {request.acceptedByRating.toFixed(1)}
                                    </span>
                                )}
                                {request.acceptedByDistance ? (
                                    <span>• {request.acceptedByDistance.toFixed(1)} km away</span>
                                ) : null}
                            </div>
                        </div>
                    </div>

                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-200">
                        Reserved for You
                    </span>
                </div>
            )}

            {/* Service info */}
            <div className="space-y-1.5 mb-4 text-xs">
                <p className="font-bold text-gray-900">
                    {request.services?.map((s) => s.subServiceName || s.serviceName).join(", ") ||
                        "Requested Services"}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-gray-500 text-[11px]">
                    {request.preferredDate && (
                        <div className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-gray-400" />
                            <span>
                                {request.preferredDate} at {request.preferredTime}
                            </span>
                        </div>
                    )}
                    {request.userAddress && (
                        <div className="flex items-center gap-1 truncate max-w-xs">
                            <MapPin className="w-3.5 h-3.5 text-gray-400" />
                            <span className="truncate">{request.userAddress}</span>
                        </div>
                    )}
                </div>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-3 pt-2 border-t border-gray-100">
                {isAccepted ? (
                    <Button
                        onClick={onPay}
                        className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-extrabold text-xs h-9 px-5 rounded-xl cursor-pointer shadow-xs flex items-center gap-1.5"
                    >
                        <span>Complete Payment</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                ) : (
                    <Button
                        variant="outline"
                        onClick={onViewMatch}
                        className="border-amber-300 text-amber-800 hover:bg-amber-50 font-bold text-xs h-9 px-4 rounded-xl cursor-pointer"
                    >
                        View Radar Match Status
                    </Button>
                )}

                <Button
                    variant="ghost"
                    size="sm"
                    disabled={isCancelling}
                    onClick={onCancel}
                    className="text-gray-400 hover:text-red-600 hover:bg-red-50 text-xs font-semibold h-9 rounded-xl cursor-pointer"
                >
                    {isCancelling ? "Cancelling..." : "Cancel Request"}
                </Button>
            </div>
        </div>
    );
}
