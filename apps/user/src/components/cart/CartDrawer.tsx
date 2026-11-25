import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    ShoppingCart,
    Clock,
    Trash2,
    CheckCircle2,
    ArrowRight,
    ExternalLink,
    AlertCircle,
    Star,
    BookOpen,
    Wrench,
    Store,
    ShieldAlert,
    ShoppingBag,
    Check,
} from "lucide-react";
import { useCart, type PendingServiceRequest } from "@/context/cart-context";
import { SERVICES_ENABLED } from "@/lib/features";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { MinOrderNotice } from "@/components/marketplace/min-order-notice";
import { minOrderProgress, useMinOrderAmount } from "@/lib/marketplace/min-order";

export function CartDrawer() {
    const navigate = useNavigate();
    const {
        cartItems,
        pendingRequests,
        isCartOpen,
        setIsCartOpen,
        removeFromCart,
        clearCart,
        cancelPendingRequest,
        hasAcceptedUnpaid,
        cartCount,
        pendingCount,
        selectedItemIds,
        toggleSelectItem,
        selectAllItems,
        deselectAllItems,
        isItemSelected,
        selectedCartItems,
        selectedTotalAmount,
    } = useCart();

    const [activeTab, setActiveTab] = useState<"cart" | "pending">(
        hasAcceptedUnpaid ? "pending" : "cart"
    );
    const [cancellingId, setCancellingId] = useState<string | null>(null);
    const requireAuth = useRequireAuth();

    const selectedServiceItems = selectedCartItems.filter((item) => item.type === "service" || (!item.type && !item.courseId && !item.productId));
    const selectedCourseItems = selectedCartItems.filter((item) => item.type === "course");
    const selectedProductItems = selectedCartItems.filter((item) => item.type === "product");

    // Minimum checkout (spec 0009) counts the selected marketplace products only; checkout re-checks at today's prices.
    const minOrderAmount = useMinOrderAmount();
    const minOrder = minOrderProgress(
        selectedProductItems.reduce((sum, i) => sum + (i.price || 0) * (i.quantity || 1), 0),
        minOrderAmount
    );

    const allSelected = cartItems.length > 0 && selectedItemIds.length === cartItems.length;
    const someSelected = selectedItemIds.length > 0 && selectedItemIds.length < cartItems.length;

    const handleProceedToBooking = () => {
        if (selectedServiceItems.length === 0) return;
        const cartIds = selectedServiceItems.map((item) => item.id).join(",");
        setIsCartOpen(false);
        navigate(`/services/book-service?cartIds=${cartIds}`);
    };

    const handleCheckoutProducts = () => {
        if (selectedProductItems.length === 0 || !minOrder.met) return;
        // A guest's cart is on this device: sign in first. It moves into the
        // account (new ids) and the drawer reopens, ready to check out.
        if (!requireAuth("check out")) return;
        const itemsParam = selectedProductItems.map((item) => item.id).join(",");
        setIsCartOpen(false);
        navigate(`/marketplace/checkout?items=${itemsParam}`);
    };

    const handleViewFullCart = () => {
        if (!requireAuth("view your cart")) return;
        setIsCartOpen(false);
        navigate("/cart");
    };

    const handleCancelRequest = async (requestId: string) => {
        if (window.confirm("Are you sure you want to cancel this booking request?")) {
            setCancellingId(requestId);
            await cancelPendingRequest(requestId);
            setCancellingId(null);
        }
    };

    return (
        <Sheet open={isCartOpen} onOpenChange={setIsCartOpen}>
            <SheetContent
                side="right"
                className="w-full sm:max-w-md p-0 flex flex-col bg-white border-l border-slate-200 shadow-2xl z-50 overflow-hidden"
            >
                {/* Header with gradient bar */}
                <div className="bg-gradient-to-r from-amber-50 via-yellow-50 to-amber-100/60 p-5 border-b border-amber-200/80">
                    <SheetHeader className="p-0 space-y-1">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-xl bg-amber-400/90 text-gray-950 flex items-center justify-center font-bold shadow-xs">
                                    <ShoppingCart className="w-4 h-4" />
                                </div>
                                <SheetTitle className="text-lg font-black text-gray-900 tracking-tight">
                                    Your Order Desk
                                </SheetTitle>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={handleViewFullCart}
                                className="text-xs font-bold text-amber-700 hover:text-amber-800 hover:bg-amber-100/80 rounded-lg h-8 px-2.5 flex items-center gap-1 cursor-pointer"
                            >
                                <span>Full Cart</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                            </Button>
                        </div>
                        <p className="text-xs text-gray-600">
                            {SERVICES_ENABLED
                                ? "Manage active cart items & complete pending service payments."
                                : "Review your items and check out when you're ready."}
                        </p>
                    </SheetHeader>

                    {/* Dual Segmented Tabs — "Pending Payments" lists service requests only */}
                    {SERVICES_ENABLED && (
                    <div className="mt-4 flex p-1 rounded-xl bg-amber-200/50 border border-amber-300/40">
                        <button
                            onClick={() => setActiveTab("cart")}
                            className={`flex-1 flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                activeTab === "cart"
                                    ? "bg-white text-gray-900 shadow-xs"
                                    : "text-gray-700 hover:text-gray-900"
                            }`}
                        >
                            <span>Cart Items</span>
                            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                                {cartCount}
                            </span>
                        </button>

                        <button
                            onClick={() => setActiveTab("pending")}
                            className={`flex-1 flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer relative ${
                                activeTab === "pending"
                                    ? "bg-white text-gray-900 shadow-xs"
                                    : "text-gray-700 hover:text-gray-900"
                            }`}
                        >
                            {hasAcceptedUnpaid && (
                                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                            )}
                            <span>Pending Payments</span>
                            <span
                                className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                    hasAcceptedUnpaid
                                        ? "bg-red-500 text-white animate-pulse"
                                        : "bg-amber-100 text-amber-900 border border-amber-300"
                                }`}
                            >
                                {pendingCount}
                            </span>
                        </button>
                    </div>
                    )}
                </div>

                {/* Content Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {/* TAB 1: ACTIVE CART ITEMS */}
                    {activeTab === "cart" && (
                        <>
                            {cartItems.length === 0 ? (
                                <div className="h-full flex flex-col items-center justify-center text-center p-6 my-auto">
                                    <div className="w-16 h-16 rounded-3xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-3 shadow-inner">
                                        <ShoppingCart className="w-8 h-8 stroke-[1.5]" />
                                    </div>
                                    <h3 className="font-extrabold text-gray-900 text-base mb-1">
                                        Your cart is empty
                                    </h3>
                                    <p className="text-xs text-gray-500 max-w-xs mb-5">
                                        {SERVICES_ENABLED
                                            ? "Shop the marketplace, book on-demand services, or master professional certifications today."
                                            : "Shop the marketplace or master professional certifications today."}
                                    </p>
                                    <div className="flex flex-col gap-2 w-full max-w-xs">
                                        {SERVICES_ENABLED && (
                                            <Button
                                                onClick={() => {
                                                    setIsCartOpen(false);
                                                    navigate("/services");
                                                }}
                                                className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-bold text-xs"
                                            >
                                                <Wrench className="w-3.5 h-3.5 mr-2" />
                                                Browse Services
                                            </Button>
                                        )}
                                        <Button
                                            variant={SERVICES_ENABLED ? "outline" : "default"}
                                            onClick={() => {
                                                setIsCartOpen(false);
                                                navigate("/marketplace");
                                            }}
                                            className={SERVICES_ENABLED
                                                ? "w-full text-xs font-semibold"
                                                : "w-full bg-[#FFDB58] hover:bg-[#E6C34F] text-gray-950 font-bold text-xs"}
                                        >
                                            <Store className="w-3.5 h-3.5 mr-2" />
                                            Shop Marketplace
                                        </Button>
                                        <Button
                                            variant="outline"
                                            onClick={() => {
                                                setIsCartOpen(false);
                                                navigate("/courses");
                                            }}
                                            className="w-full text-xs font-semibold"
                                        >
                                            <BookOpen className="w-3.5 h-3.5 mr-2" />
                                            Explore Courses
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {/* Select All Toolbar */}
                                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80">
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={allSelected ? deselectAllItems : selectAllItems}
                                                className={`w-5 h-5 rounded-md flex items-center justify-center transition-all cursor-pointer ${
                                                    allSelected
                                                        ? "bg-[#FFDB58] border border-amber-500 text-gray-950 shadow-2xs"
                                                        : someSelected
                                                        ? "bg-amber-100 border border-amber-400 text-amber-900"
                                                        : "border-2 border-slate-300 bg-white hover:border-amber-400"
                                                }`}
                                                title={allSelected ? "Deselect all" : "Select all"}
                                            >
                                                {allSelected ? (
                                                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                                                ) : someSelected ? (
                                                    <span className="w-2 h-0.5 bg-amber-900 rounded-full" />
                                                ) : null}
                                            </button>
                                            <span className="text-xs font-bold text-gray-800">
                                                Select All ({selectedCartItems.length}/{cartItems.length})
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2.5">
                                            {someSelected && (
                                                <button
                                                    type="button"
                                                    onClick={deselectAllItems}
                                                    className="text-[11px] font-semibold text-gray-500 hover:text-gray-800 underline cursor-pointer"
                                                >
                                                    Deselect
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={clearCart}
                                                className="text-[11px] font-semibold text-red-600 hover:text-red-700 hover:underline cursor-pointer"
                                            >
                                                Clear all
                                            </button>
                                        </div>
                                    </div>

                                    {/* Items List */}
                                    <div className="space-y-2.5">
                                        {cartItems.map((item) => {
                                            const selected = isItemSelected(item.id);
                                            return (
                                                <div
                                                    key={item.id}
                                                    className={`p-3 rounded-2xl border transition-all flex items-start gap-2.5 relative group ${
                                                        selected
                                                            ? "bg-white border-slate-200/90 shadow-2xs hover:border-amber-300 ring-1 ring-amber-400/20"
                                                            : "bg-slate-50/70 border-slate-200/60 opacity-60 hover:opacity-90"
                                                    }`}
                                                >
                                                    {/* Aesthetic Checkbox Button */}
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            toggleSelectItem(item.id);
                                                        }}
                                                        className={`w-5 h-5 rounded-md flex items-center justify-center transition-all cursor-pointer shrink-0 mt-2.5 ${
                                                            selected
                                                                ? "bg-[#FFDB58] border border-amber-500 text-gray-950 shadow-2xs ring-2 ring-amber-300/40"
                                                                : "border-2 border-slate-300 bg-white hover:border-amber-400"
                                                        }`}
                                                        aria-label={selected ? "Unselect item" : "Select item"}
                                                    >
                                                        {selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                                                    </button>

                                                    <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0 mt-0.5 overflow-hidden">
                                                        {item.type === "course" ? (
                                                            <BookOpen className="w-5 h-5" />
                                                        ) : item.type === "product" ? (
                                                            item.thumbnailUrl ? (
                                                                <img src={item.thumbnailUrl} alt={item.productTitle} className="w-full h-full object-cover" />
                                                            ) : (
                                                                <ShoppingBag className="w-5 h-5" />
                                                            )
                                                        ) : (
                                                            <Wrench className="w-5 h-5" />
                                                        )}
                                                    </div>

                                                    <div className="flex-1 min-w-0 pr-6">
                                                        <div className="flex items-center gap-1.5">
                                                            <Badge
                                                                variant="secondary"
                                                                className={`text-[9px] font-bold uppercase tracking-wider py-0 px-1.5 ${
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
                                                                <span className="text-[10px] text-gray-500 truncate">
                                                                    {item.subcategoryName}
                                                                </span>
                                                            )}
                                                        </div>

                                                        <h4 className="text-xs font-bold text-gray-900 mt-1 truncate">
                                                            {item.type === "course"
                                                                ? item.courseTitle
                                                                : item.type === "product"
                                                                ? item.productTitle
                                                                : item.subServiceName || item.serviceName}
                                                        </h4>
                                                        {item.variantTitle && (
                                                            <span className="text-[10px] text-gray-500 block truncate">
                                                                {item.variantTitle}
                                                            </span>
                                                        )}

                                                        <div className="flex items-center gap-2 mt-1.5">
                                                            <span className="text-xs font-extrabold text-gray-950">
                                                                ₦{((item.price || 0) * (item.quantity || 1)).toLocaleString("en-NG")}
                                                            </span>
                                                            {item.quantity && item.quantity > 1 && (
                                                                <span className="text-[10px] text-gray-500">
                                                                    ({item.quantity}x)
                                                                </span>
                                                            )}
                                                            {item.duration && (
                                                                <span className="text-[10px] text-gray-500 flex items-center gap-1">
                                                                    <Clock className="w-3 h-3 text-gray-400" />
                                                                    {item.duration}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Delete Button */}
                                                    <button
                                                        onClick={() => removeFromCart(item.id)}
                                                        className="absolute top-3 right-3 p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                                        title="Remove from cart"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {/* TAB 2: PENDING PAYMENTS & UNPAID BOOKINGS */}
                    {activeTab === "pending" && (
                        <div className="space-y-3">
                            {pendingRequests.length === 0 ? (
                                <div className="h-full flex flex-col items-center justify-center text-center p-6 my-auto">
                                    <div className="w-16 h-16 rounded-3xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 mb-3 shadow-inner">
                                        <CheckCircle2 className="w-8 h-8 stroke-[1.5]" />
                                    </div>
                                    <h3 className="font-extrabold text-gray-900 text-base mb-1">
                                        No Pending Payments
                                    </h3>
                                    <p className="text-xs text-gray-500 max-w-xs mb-4">
                                        All your bookings and orders have been settled. No action required!
                                    </p>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            setIsCartOpen(false);
                                            navigate("/order");
                                        }}
                                        className="text-xs font-semibold"
                                    >
                                        View Past Bookings
                                    </Button>
                                </div>
                            ) : (
                                <>
                                    <div className="p-3 rounded-xl bg-amber-50/90 border border-amber-200 flex items-start gap-2.5">
                                        <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                        <div className="text-xs text-amber-900">
                                            <p className="font-bold">Resume Payment Anytime</p>
                                            <p className="text-[11px] text-amber-800/90 mt-0.5">
                                                Accepted providers are reserved for you. Complete payment now to confirm your schedule.
                                            </p>
                                        </div>
                                    </div>

                                    <div className="space-y-3">
                                        {pendingRequests.map((req) => (
                                            <PendingRequestCard
                                                key={req.id}
                                                request={req}
                                                onPay={() => {
                                                    setIsCartOpen(false);
                                                    navigate(`/services/payment-summary?requestId=${req.id}`);
                                                }}
                                                onViewMatch={() => {
                                                    setIsCartOpen(false);
                                                    navigate(`/services/match-result/${req.id}`);
                                                }}
                                                onCancel={() => handleCancelRequest(req.id)}
                                                isCancelling={cancellingId === req.id}
                                            />
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer Bar for Active Cart */}
                {activeTab === "cart" && cartItems.length > 0 && (
                    <div className="p-4 bg-gray-50 border-t border-slate-200/80 space-y-3">
                        <div className="flex items-center justify-between text-xs">
                            <div>
                                <span className="font-semibold text-gray-600 block">Total Payable</span>
                                <span className="text-[10px] text-gray-400">
                                    {selectedCartItems.length} of {cartItems.length} items selected
                                </span>
                            </div>
                            <span className="text-base font-black text-gray-950">
                                ₦{selectedTotalAmount.toLocaleString("en-NG")}
                            </span>
                        </div>

                        {cartItems.some(i => i.type === "service" || (!i.type && !i.courseId && !i.productId)) && (
                            <Button
                                onClick={handleProceedToBooking}
                                disabled={selectedServiceItems.length === 0}
                                className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black py-2.5 text-xs rounded-xl shadow-xs cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <span>Proceed to Book Services ({selectedServiceItems.length})</span>
                                <ArrowRight className="w-4 h-4" />
                            </Button>
                        )}

                        {selectedProductItems.length > 0 && <MinOrderNotice progress={minOrder} />}

                        {cartItems.some(i => i.type === "product") && (
                            <Button
                                onClick={handleCheckoutProducts}
                                disabled={selectedProductItems.length === 0 || !minOrder.met}
                                className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black py-2.5 text-xs rounded-xl shadow-xs cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <span>Checkout Marketplace Products ({selectedProductItems.length})</span>
                                <ArrowRight className="w-4 h-4" />
                            </Button>
                        )}

                        {cartItems.some(i => i.type === "course") && !cartItems.some(i => i.type === "service" || (!i.type && !i.courseId && !i.productId)) && !cartItems.some(i => i.type === "product") && (
                            <Button
                                onClick={() => {
                                    if (selectedCourseItems.length === 1 && selectedCourseItems[0].courseId) {
                                        setIsCartOpen(false);
                                        navigate(`/courses/${selectedCourseItems[0].courseId}`);
                                    } else {
                                        handleViewFullCart();
                                    }
                                }}
                                disabled={selectedCourseItems.length === 0}
                                className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black py-2.5 text-xs rounded-xl shadow-xs cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <span>
                                    {selectedCourseItems.length === 1
                                        ? "Go to Course to Enroll"
                                        : `Enroll in ${selectedCourseItems.length} Selected Courses`}
                                </span>
                                <ArrowRight className="w-4 h-4" />
                            </Button>
                        )}

                        <div className="flex items-center justify-center gap-1.5 text-[10px] text-gray-500 font-medium">
                            <ShieldAlert className="w-3 h-3 text-emerald-600" />
                            <span>Protected by EazyBuka Escrow & Customer Guarantee</span>
                        </div>
                    </div>
                )}
            </SheetContent>
        </Sheet>
    );
}

function PendingRequestCard({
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
            className={`p-4 rounded-2xl border transition-all ${
                isAccepted
                    ? "bg-gradient-to-br from-amber-50/50 via-white to-amber-50/30 border-amber-300 shadow-xs"
                    : "bg-white border-slate-200"
            }`}
        >
            {/* Status Pill */}
            <div className="flex items-center justify-between mb-2.5">
                <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                        isAccepted
                            ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                            : "bg-amber-100 text-amber-800 border border-amber-300 animate-pulse"
                    }`}
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full ${
                            isAccepted ? "bg-emerald-600" : "bg-amber-600"
                        }`}
                    />
                    {isAccepted ? "Provider Accepted • Awaiting Payment" : "Matching Provider"}
                </span>

                <span className="text-xs font-black text-gray-950">
                    ₦{(request.totalAmount || 0).toLocaleString("en-NG")}
                </span>
            </div>

            {/* Provider info or match radar */}
            {isAccepted ? (
                <div className="flex items-center gap-2.5 py-2 mb-2 border-y border-amber-100/80">
                    <Avatar className="w-9 h-9 border border-amber-200 ring-1 ring-amber-300">
                        <AvatarImage src={request.acceptedByProfileImage} />
                        <AvatarFallback className="bg-amber-200 font-bold text-xs">
                            {request.acceptedByName?.slice(0, 2).toUpperCase() || "PRO"}
                        </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-gray-900 truncate">
                            {request.acceptedByName || "Verified Provider"}
                        </p>
                        <div className="flex items-center gap-2 text-[10px] text-gray-500">
                            {typeof request.acceptedByRating === "number" && (
                                <span className="flex items-center text-amber-600 font-semibold">
                                    <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400 mr-0.5" />
                                    {request.acceptedByRating.toFixed(1)}
                                </span>
                            )}
                            {request.acceptedByDistance ? (
                                <span>{request.acceptedByDistance.toFixed(1)} km away</span>
                            ) : null}
                        </div>
                    </div>
                </div>
            ) : (
                <p className="text-[11px] text-gray-500 mb-2.5 italic">
                    We notified nearby pros. View the radar status page anytime.
                </p>
            )}

            {/* Services snippet */}
            <div className="space-y-1 mb-3">
                <p className="text-[11px] font-semibold text-gray-800 line-clamp-1">
                    {request.services?.map((s) => s.subServiceName || s.serviceName).join(", ") ||
                        "Service Request"}
                </p>
                {request.preferredDate && (
                    <div className="flex items-center gap-1.5 text-[10px] text-gray-500">
                        <Clock className="w-3 h-3 text-gray-400" />
                        <span>
                            {request.preferredDate} at {request.preferredTime}
                        </span>
                    </div>
                )}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-1">
                {isAccepted ? (
                    <Button
                        onClick={onPay}
                        className="flex-1 bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-extrabold text-xs h-8.5 rounded-xl cursor-pointer shadow-xs"
                    >
                        <span>Complete Payment</span>
                        <ArrowRight className="w-3.5 h-3.5 ml-1" />
                    </Button>
                ) : (
                    <Button
                        variant="outline"
                        onClick={onViewMatch}
                        className="flex-1 border-amber-300 text-amber-800 hover:bg-amber-50 font-bold text-xs h-8.5 rounded-xl cursor-pointer"
                    >
                        View Radar Status
                    </Button>
                )}

                <Button
                    variant="ghost"
                    size="sm"
                    disabled={isCancelling}
                    onClick={onCancel}
                    className="text-gray-500 hover:text-red-600 hover:bg-red-50 text-[11px] font-semibold h-8.5 px-2.5 rounded-xl cursor-pointer"
                >
                    {isCancelling ? "Cancelling..." : "Cancel"}
                </Button>
            </div>
        </div>
    );
}
