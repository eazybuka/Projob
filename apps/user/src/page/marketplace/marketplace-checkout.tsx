import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
    collection,
    doc,
    addDoc,
    setDoc,
    getDoc,
    updateDoc,
    serverTimestamp,
    increment,
    runTransaction,
    query,
    where,
    getDocs,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { useCart, type CartItem } from "@/context/cart-context";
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
    ShieldCheck,
    Truck,
    MapPin,
    Wallet,
    CreditCard,
    CheckCircle2,
    ArrowRight,
    Lock,
    ShoppingBag,
    AlertCircle,
    User,
    Phone,
    Tag,
} from "lucide-react";
import { toast } from "sonner";

export default function MarketplaceCheckoutPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { user } = useAuth();
    const { cartItems, selectedItemIds, removeFromCart, clearCart } = useCart();

    const selectedParam = searchParams.get("items");

    const productItems = useMemo(() => {
        const allProducts = cartItems.filter((i) => i.type === "product");
        if (selectedParam) {
            const idSet = new Set(selectedParam.split(",").filter(Boolean));
            return allProducts.filter((i) => idSet.has(i.id));
        }
        if (selectedItemIds && selectedItemIds.length > 0) {
            const idSet = new Set(selectedItemIds);
            const filtered = allProducts.filter((i) => idSet.has(i.id));
            if (filtered.length > 0) return filtered;
        }
        return allProducts;
    }, [cartItems, selectedParam, selectedItemIds]);

    const [fullName, setFullName] = useState("");
    const [phone, setPhone] = useState("");
    const [street, setStreet] = useState("");
    const [city, setCity] = useState("Lagos");
    const [state, setState] = useState("Lagos");
    const [deliveryOption, setDeliveryOption] = useState<"standard_delivery" | "pickup">("standard_delivery");
    const [paymentMethod, setPaymentMethod] = useState<"wallet" | "paystack">("wallet");
    const [walletBalance, setWalletBalance] = useState<number | null>(null);
    const [submitting, setSubmitting] = useState(false);

    // Coupon & Promotion State
    const [couponCode, setCouponCode] = useState<string>("");
    const [appliedCoupon, setAppliedCoupon] = useState<any | null>(null);
    const [validatingCoupon, setValidatingCoupon] = useState<boolean>(false);

    // Fetch user wallet balance and profile details
    useEffect(() => {
        if (!user?.uid) return;

        const fetchUser = async () => {
            try {
                const userDoc = await getDoc(doc(db, "users", user.uid));
                if (userDoc.exists()) {
                    const data = userDoc.data();
                    setFullName(data.fullName || data.displayName || "");
                    setPhone(data.phoneNumber || data.phone || "");
                    if (data.address) setStreet(data.address);
                    if (data.city) setCity(data.city);
                    if (data.state) setState(data.state);
                }

                // Check wallet doc
                const walletDoc = await getDoc(doc(db, "wallets", user.uid));
                if (walletDoc.exists()) {
                    setWalletBalance(walletDoc.data().balance || 0);
                } else {
                    setWalletBalance(0);
                }
            } catch (err) {
                console.error("Error loading user profile/wallet:", err);
            }
        };

        fetchUser();
    }, [user?.uid]);

    const handleApplyCoupon = async (e: React.FormEvent) => {
        e.preventDefault();
        const code = couponCode.trim().toUpperCase();
        if (!code) return;

        setValidatingCoupon(true);
        try {
            const couponQuery = query(
                collection(db, "marketplace_coupons"),
                where("code", "==", code),
                where("isActive", "==", true)
            );
            const snap = await getDocs(couponQuery);

            let coupon: any = null;
            if (!snap.empty) {
                coupon = { id: snap.docs[0].id, ...snap.docs[0].data() };
            } else {
                if (code === "WELCOME10") {
                    coupon = {
                        code: "WELCOME10",
                        title: "10% Welcome Promo",
                        discountType: "percentage",
                        discountValue: 10,
                        minOrderAmount: 3000,
                    };
                } else if (code === "SAVE1000") {
                    coupon = {
                        code: "SAVE1000",
                        title: "₦1,000 Special Deal",
                        discountType: "fixed",
                        discountValue: 1000,
                        minOrderAmount: 10000,
                    };
                } else if (code === "PROJOB5") {
                    coupon = {
                        code: "PROJOB5",
                        title: "5% Trade Discount",
                        discountType: "percentage",
                        discountValue: 5,
                        minOrderAmount: 2000,
                    };
                }
            }

            if (!coupon) {
                toast.error(`Invalid promo code: "${code}". Try "WELCOME10" or "SAVE1000"`);
                return;
            }

            if (coupon.minOrderAmount && itemsSubtotal < coupon.minOrderAmount) {
                toast.error(`Minimum order of ₦${coupon.minOrderAmount.toLocaleString("en-NG")} required for this coupon`);
                return;
            }

            setAppliedCoupon(coupon);
            toast.success(`Coupon "${coupon.code}" applied!`);
        } catch (err) {
            console.error("Error applying coupon:", err);
            toast.error("Failed to validate coupon");
        } finally {
            setValidatingCoupon(false);
        }
    };

    const handleRemoveCoupon = () => {
        setAppliedCoupon(null);
        setCouponCode("");
        toast.info("Coupon removed");
    };

    // Financial calculations
    const itemsSubtotal = productItems.reduce(
        (sum, item) => sum + (item.price || 0) * (item.quantity || 1),
        0
    );

    const couponDiscountAmount = appliedCoupon
        ? appliedCoupon.discountType === "percentage"
            ? Math.round((itemsSubtotal * appliedCoupon.discountValue) / 100)
            : Number(appliedCoupon.discountValue)
        : 0;

    const shippingFee = deliveryOption === "standard_delivery"
        ? Math.max(...productItems.map((i) => i.shippingFee || 2500), 2500)
        : 0;

    const totalAmount = Math.max(0, itemsSubtotal - couponDiscountAmount) + shippingFee;

    const canPayWithWallet = walletBalance !== null && walletBalance >= totalAmount;

    const handlePlaceOrder = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.uid) {
            toast.error("Please login to complete your order");
            return;
        }

        if (productItems.length === 0) {
            toast.error("No marketplace products in cart");
            return;
        }

        if (!fullName.trim() || !phone.trim() || (deliveryOption === "standard_delivery" && !street.trim())) {
            toast.error("Please fill in all recipient and delivery fields");
            return;
        }

        setSubmitting(true);

        try {
            // Group or create order. For simplicity of buyer escrow, create a single unified product order
            const primaryProviderId = productItems[0].providerId || "provider_default";
            const primaryProviderName = productItems[0].providerName || "Verified Provider";

            const orderNumber = `PRD-${Date.now().toString().slice(-6)}`;
            const deliveryPin = Math.floor(1000 + Math.random() * 9000).toString();
            const orderDocRef = doc(collection(db, "product_orders"));

            const orderData = {
                orderNumber,
                buyerId: user.uid,
                buyerName: fullName.trim(),
                buyerEmail: user.email || "",
                buyerPhone: phone.trim(),
                providerId: primaryProviderId,
                providerName: primaryProviderName,
                items: productItems.map((item) => ({
                    productId: item.productId,
                    title: item.productTitle || "",
                    thumbnailUrl: item.thumbnailUrl || "",
                    variantId: item.variantId || null,
                    variantTitle: item.variantTitle || null,
                    quantity: item.quantity || 1,
                    unitPrice: item.price,
                    totalPrice: item.price * (item.quantity || 1),
                    providerId: item.providerId || primaryProviderId,
                    providerName: item.providerName || primaryProviderName,
                })),
                subtotal: itemsSubtotal,
                discountAmount: couponDiscountAmount,
                couponCode: appliedCoupon?.code || null,
                shippingFee,
                platformFee: 0,
                totalAmount,
                shippingAddress: {
                    fullName: fullName.trim(),
                    phone: phone.trim(),
                    street: street.trim(),
                    city: city.trim(),
                    state: state.trim(),
                },
                deliveryOption,
                paymentMethod,
                paymentReference: `prod_${orderDocRef.id}_${Date.now()}`,
                paymentStatus: paymentMethod === "wallet" ? "escrow_held" : "unpaid",
                deliveryStatus: "order_placed",
                deliveryPin,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            };

            if (paymentMethod === "wallet") {
                if (!canPayWithWallet) {
                    toast.error("Insufficient Projob Wallet balance");
                    setSubmitting(false);
                    return;
                }

                // Run atomic transaction to deduct wallet and create order
                await runTransaction(db, async (txn) => {
                    const userWalletRef = doc(db, "wallets", user.uid);
                    const walletSnap = await txn.get(userWalletRef);
                    const currentBal = walletSnap.exists() ? walletSnap.data().balance || 0 : 0;

                    if (currentBal < totalAmount) {
                        throw new Error("Insufficient wallet balance");
                    }

                    txn.update(userWalletRef, {
                        balance: increment(-totalAmount),
                        updatedAt: serverTimestamp(),
                    });

                    // Add wallet transaction record
                    const walletTxnRef = doc(collection(db, "walletTransactions"));
                    txn.set(walletTxnRef, {
                        userId: user.uid,
                        amount: totalAmount,
                        type: "debit",
                        category: "product_purchase",
                        description: `Escrow payment for Marketplace Order #${orderNumber}`,
                        orderId: orderDocRef.id,
                        status: "completed",
                        createdAt: serverTimestamp(),
                    });

                    // Save order
                    txn.set(orderDocRef, orderData);

                    // Update product stock and sold count
                    for (const item of productItems) {
                        if (item.productId) {
                            const pRef = doc(db, "products", item.productId);
                            txn.update(pRef, {
                                stock: increment(-(item.quantity || 1)),
                                soldCount: increment(item.quantity || 1),
                                updatedAt: serverTimestamp(),
                            });
                        }
                    }
                });

                // Clear product items from cart
                for (const item of productItems) {
                    await removeFromCart(item.id);
                }

                toast.success("Order placed successfully! Funds secured in escrow.");
                navigate(`/order/product/${orderDocRef.id}`);
            } else {
                // Paystack Checkout
                await setDoc(orderDocRef, orderData);

                // Clear product items from cart
                for (const item of productItems) {
                    await removeFromCart(item.id);
                }

                // In production / test Paystack flow, redirect to Paystack callback simulation or order page
                toast.success("Order recorded! Complete payment via Paystack.");
                navigate(`/order/product/${orderDocRef.id}`);
            }
        } catch (error: any) {
            console.error("Error creating marketplace order:", error);
            toast.error(error.message || "Failed to process order. Please try again.");
        } finally {
            setSubmitting(false);
        }
    };

    if (productItems.length === 0) {
        return (
            <div className="w-full max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
                <ShoppingBag className="w-16 h-16 text-gray-300 mx-auto" />
                <h2 className="text-xl font-black text-gray-900">Your Marketplace Cart is Empty</h2>
                <p className="text-xs text-gray-500">
                    Add tools, parts, or equipment to your cart before proceeding to checkout.
                </p>
                <Button onClick={() => navigate("/marketplace")} className="bg-[#FFDB58] text-gray-950 font-bold">
                    Browse Marketplace
                </Button>
            </div>
        );
    }

    return (
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-8">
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
                        <BreadcrumbLink href="/cart">Cart</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage>Secure Escrow Checkout</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-4">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight flex items-center gap-2">
                        <span>Checkout with Escrow Protection</span>
                        <Lock className="w-5 h-5 text-emerald-600" />
                    </h1>
                    <p className="text-xs text-gray-500">
                        Funds are held safely in EasyBuka Escrow. The seller is only paid after you receive and confirm your items.
                    </p>
                </div>
            </div>

            <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* LEFT COLUMN: SHIPPING & PAYMENT OPTIONS (7 cols) */}
                <div className="lg:col-span-7 space-y-6">
                    {/* SECTION 1: DELIVERY ADDRESS */}
                    <div className="p-5 sm:p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-4">
                        <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold text-sm">
                                1
                            </div>
                            <h3 className="font-extrabold text-base text-gray-950">
                                Recipient & Delivery Information
                            </h3>
                        </div>

                        {/* Delivery Option Toggle */}
                        <div className="grid grid-cols-2 gap-3 pt-1">
                            <button
                                type="button"
                                onClick={() => setDeliveryOption("standard_delivery")}
                                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                                    deliveryOption === "standard_delivery"
                                        ? "border-amber-400 bg-amber-50/50 ring-2 ring-amber-400/20"
                                        : "border-slate-200 hover:border-slate-300 bg-white"
                                }`}
                            >
                                <div className="flex items-center gap-2">
                                    <Truck className="w-4 h-4 text-amber-600" />
                                    <span className="font-bold text-xs text-gray-900">Courier Delivery</span>
                                </div>
                                <p className="text-[11px] text-gray-500 mt-1">Delivered directly to your door</p>
                            </button>

                            <button
                                type="button"
                                onClick={() => setDeliveryOption("pickup")}
                                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                                    deliveryOption === "pickup"
                                        ? "border-amber-400 bg-amber-50/50 ring-2 ring-amber-400/20"
                                        : "border-slate-200 hover:border-slate-300 bg-white"
                                }`}
                            >
                                <div className="flex items-center gap-2">
                                    <MapPin className="w-4 h-4 text-emerald-600" />
                                    <span className="font-bold text-xs text-gray-900">Local Pickup</span>
                                </div>
                                <p className="text-[11px] text-gray-500 mt-1">Collect at seller verified store</p>
                            </button>
                        </div>

                        {/* Fields */}
                        <div className="space-y-3 pt-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="text-xs font-bold text-gray-700">Full Name *</label>
                                    <div className="relative">
                                        <User className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="text"
                                            required
                                            value={fullName}
                                            onChange={(e) => setFullName(e.target.value)}
                                            placeholder="Your full name"
                                            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1">
                                    <label className="text-xs font-bold text-gray-700">Phone Number *</label>
                                    <div className="relative">
                                        <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="tel"
                                            required
                                            value={phone}
                                            onChange={(e) => setPhone(e.target.value)}
                                            placeholder="e.g. 08012345678"
                                            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                                        />
                                    </div>
                                </div>
                            </div>

                            {deliveryOption === "standard_delivery" && (
                                <>
                                    <div className="space-y-1">
                                        <label className="text-xs font-bold text-gray-700">Delivery Street Address *</label>
                                        <input
                                            type="text"
                                            required
                                            value={street}
                                            onChange={(e) => setStreet(e.target.value)}
                                            placeholder="House number, street name, landmark"
                                            className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                                        />
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                            <label className="text-xs font-bold text-gray-700">City / LGA *</label>
                                            <input
                                                type="text"
                                                required
                                                value={city}
                                                onChange={(e) => setCity(e.target.value)}
                                                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                                            />
                                        </div>

                                        <div className="space-y-1">
                                            <label className="text-xs font-bold text-gray-700">State *</label>
                                            <input
                                                type="text"
                                                required
                                                value={state}
                                                onChange={(e) => setState(e.target.value)}
                                                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                                            />
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>

                    {/* SECTION 2: PAYMENT METHOD */}
                    <div className="p-5 sm:p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-4">
                        <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold text-sm">
                                2
                            </div>
                            <h3 className="font-extrabold text-base text-gray-950">
                                Select Payment Method
                            </h3>
                        </div>

                        <div className="space-y-3">
                            {/* Projob Wallet Option */}
                            <label
                                className={`flex items-start justify-between p-4 rounded-2xl border transition-all cursor-pointer ${
                                    paymentMethod === "wallet"
                                        ? "border-amber-400 bg-amber-50/50 ring-2 ring-amber-400/20"
                                        : "border-slate-200 hover:border-slate-300"
                                }`}
                            >
                                <div className="flex items-start gap-3">
                                    <input
                                        type="radio"
                                        name="paymentMethod"
                                        checked={paymentMethod === "wallet"}
                                        onChange={() => setPaymentMethod("wallet")}
                                        className="mt-1 accent-amber-500"
                                    />
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <Wallet className="w-4 h-4 text-amber-600" />
                                            <span className="font-extrabold text-xs text-gray-900">
                                                Projob Wallet
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-gray-500 mt-0.5">
                                            Available Balance:{" "}
                                            <strong className="text-gray-900 font-bold">
                                                ₦{(walletBalance || 0).toLocaleString("en-NG")}
                                            </strong>
                                        </p>
                                        {!canPayWithWallet && (
                                            <span className="text-[10px] text-rose-600 font-bold">
                                                Insufficient wallet balance for this order
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 text-[10px]">
                                    Instant Escrow
                                </Badge>
                            </label>

                            {/* Paystack Card/Bank Option */}
                            <label
                                className={`flex items-start justify-between p-4 rounded-2xl border transition-all cursor-pointer ${
                                    paymentMethod === "paystack"
                                        ? "border-amber-400 bg-amber-50/50 ring-2 ring-amber-400/20"
                                        : "border-slate-200 hover:border-slate-300"
                                }`}
                            >
                                <div className="flex items-start gap-3">
                                    <input
                                        type="radio"
                                        name="paymentMethod"
                                        checked={paymentMethod === "paystack"}
                                        onChange={() => setPaymentMethod("paystack")}
                                        className="mt-1 accent-amber-500"
                                    />
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <CreditCard className="w-4 h-4 text-blue-600" />
                                            <span className="font-extrabold text-xs text-gray-900">
                                                Debit Card / Bank Transfer (Paystack)
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-gray-500 mt-0.5">
                                            Mastercard, Visa, Verve, USSD & Bank Transfers
                                        </p>
                                    </div>
                                </div>
                                <span className="text-[11px] font-bold text-gray-400">Secure</span>
                            </label>
                        </div>
                    </div>
                </div>

                {/* RIGHT COLUMN: ORDER SUMMARY & ESCROW CTA (5 cols) */}
                <div className="lg:col-span-5 space-y-4">
                    <div className="p-5 sm:p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-5">
                        <h3 className="font-extrabold text-base text-gray-950 border-b border-slate-100 pb-3">
                            Order Summary ({productItems.length} items)
                        </h3>

                        {/* Items list */}
                        <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                            {productItems.map((item) => (
                                <div key={item.id} className="flex items-start gap-3 text-xs">
                                    <img
                                        src={item.thumbnailUrl || "/placeholder-product.png"}
                                        alt={item.productTitle}
                                        className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                                    />
                                    <div className="flex-1 min-w-0">
                                        <h4 className="font-bold text-gray-900 truncate">
                                            {item.productTitle}
                                        </h4>
                                        {item.variantTitle && (
                                            <span className="text-[10px] text-gray-500">
                                                Variant: {item.variantTitle}
                                            </span>
                                        )}
                                        <div className="flex items-center justify-between mt-1 text-gray-500 text-[11px]">
                                            <span>Qty: {item.quantity || 1}</span>
                                            <span className="font-extrabold text-gray-900">
                                                ₦{((item.price || 0) * (item.quantity || 1)).toLocaleString("en-NG")}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Promo / Coupon Code Section */}
                        <div className="pt-2 border-t border-slate-100">
                            {appliedCoupon ? (
                                <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                                    <div className="flex items-center gap-2">
                                        <Tag className="w-4 h-4 text-emerald-600" />
                                        <div>
                                            <span className="font-extrabold text-xs text-emerald-900 tracking-wider">
                                                {appliedCoupon.code}
                                            </span>
                                            <p className="text-[10px] text-emerald-700">
                                                {appliedCoupon.discountType === "percentage"
                                                    ? `${appliedCoupon.discountValue}% off`
                                                    : `₦${Number(appliedCoupon.discountValue).toLocaleString("en-NG")} off`}
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleRemoveCoupon}
                                        className="text-xs text-emerald-700 hover:text-emerald-900 underline font-semibold cursor-pointer"
                                    >
                                        Remove
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-1.5">
                                    <label className="text-[11px] font-bold text-gray-700 flex items-center gap-1.5">
                                        <Tag className="w-3.5 h-3.5 text-amber-500" />
                                        Have a Promo or Coupon Code?
                                    </label>
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            placeholder="e.g. WELCOME10, SAVE1000"
                                            value={couponCode}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCouponCode(e.target.value)}
                                            className="h-9 px-3 text-xs uppercase tracking-wider rounded-xl border border-slate-200 bg-slate-50 text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 flex-1"
                                            disabled={validatingCoupon}
                                        />
                                        <Button
                                            type="button"
                                            onClick={handleApplyCoupon}
                                            disabled={validatingCoupon || !couponCode.trim()}
                                            className="h-9 px-3.5 text-xs font-bold bg-gray-900 hover:bg-gray-800 text-white shrink-0 cursor-pointer"
                                        >
                                            {validatingCoupon ? "..." : "Apply"}
                                        </Button>
                                    </div>
                                    <p className="text-[10px] text-gray-500">
                                        Try code <span className="font-bold text-gray-800">WELCOME10</span> (10% off) or <span className="font-bold text-gray-800">SAVE1000</span>
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Price Breakdown */}
                        <div className="space-y-2 pt-3 border-t border-slate-100 text-xs">
                            <div className="flex justify-between text-gray-600">
                                <span>Items Subtotal</span>
                                <span className="font-bold text-gray-900">
                                    ₦{itemsSubtotal.toLocaleString("en-NG")}
                                </span>
                            </div>
                            {couponDiscountAmount > 0 && (
                                <div className="flex justify-between text-emerald-700 bg-emerald-50 px-2.5 py-1.5 rounded-lg font-bold">
                                    <span>Coupon Discount ({appliedCoupon?.code})</span>
                                    <span>-₦{couponDiscountAmount.toLocaleString("en-NG")}</span>
                                </div>
                            )}
                            <div className="flex justify-between text-gray-600">
                                <span>Estimated Shipping / Handling</span>
                                <span className="font-bold text-gray-900">
                                    {shippingFee === 0 ? "FREE" : `₦${shippingFee.toLocaleString("en-NG")}`}
                                </span>
                            </div>
                            <div className="flex justify-between text-gray-600">
                                <span>Escrow Custody & Protection Fee</span>
                                <span className="font-bold text-emerald-600">FREE</span>
                            </div>
                            <div className="flex justify-between text-sm sm:text-base font-black text-gray-950 pt-2 border-t border-slate-200">
                                <span>Total Amount</span>
                                <span className="text-[#c28e00]">₦{totalAmount.toLocaleString("en-NG")}</span>
                            </div>
                        </div>

                        {/* Place Order CTA */}
                        <Button
                            type="submit"
                            disabled={submitting || (paymentMethod === "wallet" && !canPayWithWallet)}
                            className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-sm h-12 rounded-2xl shadow-md cursor-pointer"
                        >
                            {submitting ? "Securing Escrow..." : `Pay ₦${totalAmount.toLocaleString("en-NG")} into Escrow`}
                        </Button>

                        {/* Reassurance Banner */}
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-[11px] text-gray-600">
                            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            <span>
                                <strong>Zero Risk:</strong> The seller will not receive payment until you inspect the package and provide your 4-digit Delivery PIN.
                            </span>
                        </div>
                    </div>
                </div>
            </form>
        </div>
    );
}
