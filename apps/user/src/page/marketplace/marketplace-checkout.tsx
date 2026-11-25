import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { httpsCallable } from "@/lib/callable";
import { rememberCartPaidByCard } from "@/payment/card-cart";
import { db, functions } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { useCart, type CartItem } from "@/context/cart-context";
import type { Product } from "@easybuka/shared";
import { useNow } from "@/hooks/use-now";
import { effectivePrice } from "@/lib/marketplace/flash-sale";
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
import { EazyBukaGuarantee } from "@/components/marketplace/eazybuka-guarantee";
import { MinOrderNotice } from "@/components/marketplace/min-order-notice";
import { minOrderProgress, useMinOrderAmount } from "@/lib/marketplace/min-order";
import { z } from "zod";
import { fieldErrors, nigerianPhone, personName } from "@/lib/validation";
import { matchCity, matchRegion, useGeoRegions, useShippingQuote } from "@/lib/shipping";
import { reverseGeocode } from "@/lib/utils";
import { clearSavedRefCode, getSavedRefCode } from "@/lib/promo-ref";

/** Recipient and delivery details. Street, city and state only matter for delivery. */
const checkoutSchema = z
    .object({
        fullName: personName,
        phone: nigerianPhone,
        deliveryOption: z.string(),
        street: z.string().trim().max(200, "Street address must be at most 200 characters"),
        stateCode: z.string(),
        knownStateCodes: z.array(z.string()),
        city: z.string().trim().max(60, "City must be at most 60 characters"),
    })
    .superRefine((v, ctx) => {
        if (v.deliveryOption !== "standard_delivery") return;
        if (v.street.length < 5) ctx.addIssue({ code: "custom", path: ["street"], message: "Enter the street address (at least 5 characters)" });
        if (!v.knownStateCodes.includes(v.stateCode)) ctx.addIssue({ code: "custom", path: ["stateCode"], message: "Choose your state" });
        if (v.city.length < 2) ctx.addIssue({ code: "custom", path: ["city"], message: "Choose or type your city / LGA" });
    });

const OTHER_CITY = "__other";

/** What validatePromoCode says a code gives on this cart. */
type AppliedCoupon = {
    code: string;
    title: string;
    discountType: "percentage" | "fixed" | "none";
    discountValue: number;
    discountAmount: number;
    eligibleSubtotal: number;
};

const couponSchema = z
    .string()
    .trim()
    .min(1, "Enter a promo code")
    .max(30, "Promo codes are at most 30 characters")
    .regex(/^[A-Za-z0-9_-]+$/, "Promo codes only use letters and numbers");

export default function MarketplaceCheckoutPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { user } = useAuth();
    const { cartItems, selectedItemIds, removeFromCart, clearCart } = useCart();

    const selectedParam = searchParams.get("items");

    // Team buying (spec 0009): ?team=start&product=ID starts a team, ?team=<groupId>&product=ID joins one.
    // The one item comes from the product (at the team price), not from the cart.
    const teamParam = searchParams.get("team");
    const teamProductId = searchParams.get("product");
    const teamMode = !!teamParam && !!teamProductId;
    const [teamItem, setTeamItem] = useState<CartItem | null>(null);
    const [teamError, setTeamError] = useState<string | null>(null);
    useEffect(() => {
        if (!teamMode || !teamProductId || !user?.uid) return;
        let cancelled = false;
        Promise.all([
            getDoc(doc(db, "products", teamProductId)),
            teamParam !== "start" ? getDoc(doc(db, "group_buys", teamParam!)) : Promise.resolve(null),
        ])
            .then(([productSnap, groupSnap]) => {
                if (cancelled) return;
                const p = productSnap.data() as Product | undefined;
                const groupPrice = Number(groupSnap?.data()?.teamPrice);
                const price = teamParam === "start" ? Number(p?.teamBuy?.price) : groupPrice;
                if (!p || !(price > 0)) {
                    setTeamError("This team offer isn't available any more.");
                    return;
                }
                setTeamItem({
                    id: `team-${teamProductId}`,
                    userId: user.uid,
                    type: "product",
                    productId: teamProductId,
                    productTitle: p.title,
                    thumbnailUrl: p.thumbnailUrl || p.images?.[0] || "",
                    price,
                    quantity: 1,
                    providerId: p.providerId,
                    providerName: p.providerName,
                    shippingFee: p.shipping?.shippingFee || 0,
                    stock: p.stock,
                } as CartItem);
            })
            .catch((err) => {
                console.error("Could not load the team offer:", err);
                if (!cancelled) setTeamError("Couldn't load the team offer. Please try again.");
            });
        return () => {
            cancelled = true;
        };
    }, [teamMode, teamParam, teamProductId, user?.uid]);

    const productItems = useMemo(() => {
        if (teamMode) return teamItem ? [teamItem] : [];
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
    }, [cartItems, selectedParam, selectedItemIds, teamMode, teamItem]);

    const [fullName, setFullName] = useState("");
    const [phone, setPhone] = useState("");
    const [street, setStreet] = useState("");
    // Delivery destination: a state code, and a listed city id or OTHER_CITY with a typed name.
    const [stateCode, setStateCode] = useState("");
    const [cityId, setCityId] = useState("");
    const [otherCity, setOtherCity] = useState("");
    const [savedAddress, setSavedAddress] = useState<{ state: string; city: string; stateCode?: string; cityId?: string } | null>(null);
    const { regions } = useGeoRegions();
    const region = regions.find((r) => r.code === stateCode);
    const listedCity = region?.cities.find((c) => c.id === cityId);
    const city = cityId === OTHER_CITY ? otherCity.trim() : listedCity?.name || "";
    const [deliveryOption, setDeliveryOption] = useState<"standard_delivery" | "pickup">("standard_delivery");
    const [paymentMethod, setPaymentMethod] = useState<"wallet" | "paystack">("wallet");
    const [walletBalance, setWalletBalance] = useState<number | null>(null);
    // EazyBuka credit (invite rewards): spendable here, up to the admin's share of the checkout.
    const [creditBalance, setCreditBalance] = useState(0);
    const [maxCreditPercent, setMaxCreditPercent] = useState(50);
    const [useCredit, setUseCredit] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    // Coupon & Promotion State
    const [couponCode, setCouponCode] = useState<string>("");
    const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
    const [validatingCoupon, setValidatingCoupon] = useState<boolean>(false);
    // How long a share link counts, from the admin's promoter settings; null until read.
    const [refWindowDays, setRefWindowDays] = useState<number | null>(null);
    useEffect(() => {
        getDoc(doc(db, "platform_settings", "promoters"))
            .then((snap) => {
                const days = Number(snap.data()?.attributionWindowDays);
                setRefWindowDays(Number.isInteger(days) && days >= 1 && days <= 90 ? days : 7);
            })
            .catch((err) => {
                console.error("Error loading promoter settings:", err);
                setRefWindowDays(7);
            });
    }, []);

    // Fetch user wallet balance and profile details
    useEffect(() => {
        if (!user?.uid) return;

        const fetchUser = async () => {
            try {
                const userDoc = await getDoc(doc(db, "users", user.uid));
                if (userDoc.exists()) {
                    const data = userDoc.data();
                    // Pre-fill only what the buyer hasn't typed yet: this read can land after
                    // they start filling the form (QA BUG-035). Profiles keep first/last name.
                    const savedName = (data.fullName || data.displayName || `${data.firstName || ""} ${data.lastName || ""}`).trim();
                    setFullName((typed) => typed || savedName);
                    setPhone((typed) => typed || data.phoneNumber || data.phone || "");
                    if (data.address) setStreet((typed) => typed || data.address);
                    if (data.state || data.city || data.stateCode) {
                        setSavedAddress({ state: data.state || "", city: data.city || "", stateCode: data.stateCode || "", cityId: data.cityId || "" });
                    } else if (data.location?.latitude && data.location?.longitude) {
                        // No saved address: suggest the state/city of the synced GPS location.
                        reverseGeocode(data.location.latitude, data.location.longitude)
                            .then((place) => setSavedAddress({ state: place.state, city: place.city || "" }))
                            .catch((err) => console.warn("Could not look up state from location:", err));
                    }
                }

                // EazyBuka credit and its limit; a failure just hides the option.
                Promise.all([getDoc(doc(db, "reward_credits", user.uid)), getDoc(doc(db, "platform_settings", "referrals"))])
                    .then(([creditDoc, settingsDoc]) => {
                        setCreditBalance(Math.max(0, Math.floor(Number(creditDoc.data()?.balance) || 0)));
                        const pct = Number(settingsDoc.data()?.maxCreditPercent);
                        if (Number.isInteger(pct) && pct >= 0 && pct <= 100) setMaxCreditPercent(pct);
                    })
                    .catch((err) => console.warn("Could not load EazyBuka credit:", err));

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

    // Fill the dropdowns from the profile address once the states have loaded.
    useEffect(() => {
        if (!savedAddress || regions.length === 0 || stateCode) return;
        const savedRegion = regions.find((r) => r.code === savedAddress.stateCode) || matchRegion(regions, savedAddress.state);
        if (!savedRegion) return;
        setStateCode(savedRegion.code);
        const savedCity = savedRegion.cities.find((c) => c.id === savedAddress.cityId) || matchCity(savedRegion, savedAddress.city);
        if (savedCity) {
            setCityId(savedCity.id);
        } else if (savedAddress.city) {
            setCityId(OTHER_CITY);
            setOtherCity(savedAddress.city);
        }
    }, [savedAddress, regions, stateCode]);

    // `quiet` is for a code saved from a promoter's share link: if it no
    // longer applies, it's dropped without bothering the buyer.
    const applyCode = async (code: string, quiet = false) => {
        setValidatingCoupon(true);
        try {
            // The server works out the discount on this cart, the same way
            // placeProductOrder will, including which sellers' items it covers.
            const validateFn = httpsCallable<
                { code: string; items: { productId: string; variantId: string | null; quantity: number }[] },
                AppliedCoupon
            >(functions, "validatePromoCode");
            const { data: coupon } = await validateFn({
                code,
                items: productItems.map((item) => ({
                    productId: item.productId as string,
                    variantId: item.variantId || null,
                    quantity: item.quantity || 1,
                })),
            });
            setAppliedCoupon(coupon);
            setCouponCode(coupon.code);
            toast.success(`Coupon "${coupon.code}" applied!`);
        } catch (err) {
            console.error("Error applying coupon:", err);
            if (quiet) {
                clearSavedRefCode();
                setCouponCode("");
            } else {
                toast.error((err as { message?: string })?.message || "Failed to validate coupon");
            }
        } finally {
            setValidatingCoupon(false);
        }
    };

    const handleApplyCoupon = async (e: React.FormEvent) => {
        e.preventDefault();
        const parsedCode = couponSchema.safeParse(couponCode);
        if (!parsedCode.success) {
            toast.error(parsedCode.error.issues[0]?.message || "Enter a valid promo code");
            return;
        }
        await applyCode(parsedCode.data.toUpperCase());
    };

    const handleRemoveCoupon = () => {
        setAppliedCoupon(null);
        setCouponCode("");
        clearSavedRefCode();
        toast.info("Coupon removed");
    };

    // Financial calculations
    // Today's prices, not the ones saved when each item went into the cart: a
    // flash sale may have started or ended since (spec 0009). The server charges
    // these and refuses to charge more than the total shown here (expectedTotal).
    const [liveProducts, setLiveProducts] = useState<Map<string, Product>>(new Map());
    const productIdsKey = productItems.map((i) => i.productId).join(",");
    useEffect(() => {
        let cancelled = false;
        const ids = [...new Set(productIdsKey.split(",").filter(Boolean))];
        if (!ids.length) return;
        Promise.all(ids.map((id) => getDoc(doc(db, "products", id))))
            .then((snaps) => {
                if (cancelled) return;
                setLiveProducts(new Map(snaps.filter((d) => d.exists()).map((d) => [d.id, { id: d.id, ...(d.data() as Omit<Product, "id">) }])));
            })
            .catch((err) => console.warn("Could not refresh cart prices:", err));
        return () => {
            cancelled = true;
        };
    }, [productIdsKey]);
    const now = useNow(15_000);
    const unitPriceOf = (item: (typeof productItems)[number]): number => {
        if (teamMode) return item.price || 0; // the team price; the server checks it
        const p = item.productId ? liveProducts.get(item.productId) : undefined;
        if (!p) return item.price || 0;
        if (item.variantId) return Number(p.variants?.find((v) => v.id === item.variantId)?.price ?? item.price ?? 0);
        return effectivePrice(p, now);
    };
    const itemsSubtotal = productItems.reduce(
        (sum, item) => sum + unitPriceOf(item) * (item.quantity || 1),
        0
    );

    // Minimum checkout (spec 0009): items at today's prices, before coupons, credit and delivery. Team orders are exempt.
    const minOrderAmount = useMinOrderAmount();
    const minOrder = minOrderProgress(itemsSubtotal, teamMode ? 0 : minOrderAmount);

    const couponDiscountAmount = appliedCoupon ? Math.min(appliedCoupon.discountAmount, itemsSubtotal) : 0;

    // Delivery fees come from the server (quoteShipping), priced the same way
    // placeProductOrder will charge them: one fee per seller, by destination.
    const isDelivery = deliveryOption === "standard_delivery";
    const quoteItems = useMemo(() => productItems.map((item) => ({
        productId: item.productId as string,
        variantId: item.variantId || null,
        quantity: item.quantity || 1,
    })), [productItems]);
    // A discount was worked out for the cart as it was; drop it if that
    // changes. A code saved from a share link is (re)applied to the new cart.
    const cartSignature = JSON.stringify(quoteItems);
    useEffect(() => {
        setAppliedCoupon(null);
        const saved = refWindowDays === null ? null : getSavedRefCode(refWindowDays);
        if (saved && quoteItems.length > 0) applyCode(saved, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cartSignature, refWindowDays]);
    const { quote, loading: quoteLoading, error: quoteError, retry: retryQuote } = useShippingQuote({
        items: quoteItems,
        stateCode,
        cityId: cityId === OTHER_CITY ? "" : cityId,
        city,
        enabled: isDelivery,
    });
    const undeliverable = quote?.sellers.filter((s) => !s.available) || [];
    const shippingReady = !isDelivery || (!!quote && !quoteLoading && !quoteError);
    const shippingFee = isDelivery ? quote?.totalShipping ?? 0 : 0;
    const payBlockedReason = !isDelivery ? null :
        !stateCode ? "Choose your delivery state to see delivery fees" :
        quoteLoading || !quote ? "Working out delivery fees…" :
        quoteError ? "Couldn't work out delivery fees" :
        undeliverable.length > 0 ? `Remove ${undeliverable.map((s) => s.providerName).join(", ")}'s items or choose pickup` :
        null;

    const totalBeforeCredit = Math.max(0, itemsSubtotal - couponDiscountAmount) + shippingFee;
    // Same rule as the server (creditToUse in functions/src/referrals.ts), which decides the final figure.
    const creditApplied = useCredit ? Math.max(0, Math.floor(Math.min(creditBalance, (totalBeforeCredit * maxCreditPercent) / 100))) : 0;
    const totalAmount = totalBeforeCredit - creditApplied;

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

        const parsed = checkoutSchema.safeParse({
            fullName, phone, deliveryOption, street, stateCode, knownStateCodes: regions.map((r) => r.code), city,
        });
        if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            toast.error(parsed.error.issues[0]?.message || "Please check your delivery details");
            return;
        }
        setErrors({});
        if (!minOrder.met) {
            toast.error(`The minimum order is ₦${minOrder.minimum.toLocaleString("en-NG")}. Add ₦${minOrder.short.toLocaleString("en-NG")} more to check out.`);
            return;
        }
        if (payBlockedReason) {
            toast.error(payBlockedReason);
            return;
        }

        setSubmitting(true);

        try {
            if (paymentMethod === "wallet" && !canPayWithWallet) {
                toast.error("Insufficient EazyBuka Wallet balance");
                setSubmitting(false);
                return;
            }

            // Prices, stock, coupon, shipping and the wallet debit are all
            // computed and applied by the server; we only say what to buy.
            const placeOrderFn = httpsCallable<
                {
                    items: { productId: string; variantId: string | null; quantity: number }[];
                    couponCode: string | null;
                    deliveryOption: string;
                    shippingAddress: { fullName: string; phone: string; street: string; city: string; state: string; stateCode: string; cityId: string };
                    paymentMethod: "wallet" | "paystack";
                    useCredit: boolean;
                    expectedTotal: number;
                    team?: { mode: "start" } | { mode: "join"; groupId: string };
                    origin: string;
                },
                {
                    success: boolean;
                    orderId: string;
                    orderIds: string[];
                    orderNumber: string;
                    totalAmount: number;
                    authorization_url?: string;
                }
            >(functions, "placeProductOrder");

            const result = await placeOrderFn({
                items: productItems.map((item) => ({
                    productId: item.productId as string,
                    variantId: item.variantId || null,
                    quantity: item.quantity || 1,
                })),
                couponCode: appliedCoupon?.code || null,
                deliveryOption,
                shippingAddress: {
                    fullName: fullName.trim(),
                    phone: phone.trim(),
                    street: street.trim(),
                    city,
                    state: region?.name || "",
                    stateCode: isDelivery ? stateCode : "",
                    cityId: isDelivery && cityId !== OTHER_CITY ? cityId : "",
                },
                paymentMethod,
                useCredit: creditApplied > 0,
                expectedTotal: totalAmount,
                ...(teamMode ? { team: teamParam === "start" ? { mode: "start" as const } : { mode: "join" as const, groupId: teamParam! } } : {}),
                origin: window.location.origin,
            });
            const { orderId, orderIds, authorization_url } = result.data;
            // Credit can pay for everything, in which case there is no card payment.
            const alreadyPaid = paymentMethod === "wallet" || result.data.totalAmount === 0;

            // The share link has done its job.
            if (appliedCoupon) clearSavedRefCode();

            if (!alreadyPaid) {
                // Paystack confirms the payment to our server (webhook); the
                // callback page then shows the result. The cart keeps these items until then
                // (BUG-064): a buyer who goes Back or closes Paystack still has them, and the
                // callback page removes them once the payment is confirmed.
                if (!authorization_url) throw new Error("Could not start card payment. Please try again.");
                if (!teamMode) rememberCartPaidByCard(productItems.map((item) => item.id));
                window.location.href = authorization_url;
                return;
            }

            // Wallet: paid already; clear the bought items from the cart.
            // A team item was never in the cart.
            if (!teamMode) {
                for (const item of productItems) {
                    await removeFromCart(item.id);
                }
            }

            toast.success("Order placed successfully! Funds secured in escrow.");
            // Several sellers means several orders: show them all in the orders list.
            navigate(orderIds.length > 1 ? "/order" : `/order/product/${orderId}`);
        } catch (error: any) {
            console.error("Error creating marketplace order:", error);
            toast.error(error.message || "Failed to process order. Please try again.");
        } finally {
            setSubmitting(false);
        }
    };

    if (teamMode && !teamItem) {
        return (
            <div className="w-full max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
                <p className="text-sm text-gray-600">{teamError || "Loading the team offer…"}</p>
                {teamError && (
                    <Button onClick={() => navigate(`/marketplace/product/${teamProductId}`)} className="bg-[#FFDB58] text-gray-950 font-bold">
                        Back to the product
                    </Button>
                )}
            </div>
        );
    }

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
                        Funds are held safely in EazyBuka Escrow. The seller is only paid after you receive and confirm your items.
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
                                <p className="text-[11px] text-gray-500 mt-1">Collect from the seller</p>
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
                                    {errors.fullName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.fullName}</p>}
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
                                    {errors.phone && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.phone}</p>}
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
                                        {errors.street && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.street}</p>}
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                            <label className="text-xs font-bold text-gray-700">State *</label>
                                            <select
                                                value={stateCode}
                                                onChange={(e) => {
                                                    setStateCode(e.target.value);
                                                    setCityId("");
                                                    setOtherCity("");
                                                }}
                                                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 cursor-pointer"
                                            >
                                                <option value="">-- Select state --</option>
                                                {regions.map((r) => (
                                                    <option key={r.code} value={r.code}>{r.name}</option>
                                                ))}
                                            </select>
                                            {errors.stateCode && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.stateCode}</p>}
                                        </div>

                                        <div className="space-y-1">
                                            <label className="text-xs font-bold text-gray-700">City / LGA *</label>
                                            <select
                                                value={cityId}
                                                onChange={(e) => setCityId(e.target.value)}
                                                disabled={!region}
                                                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 cursor-pointer"
                                            >
                                                <option value="">-- Select city --</option>
                                                {region?.cities.map((c) => (
                                                    <option key={c.id} value={c.id}>{c.name}</option>
                                                ))}
                                                <option value={OTHER_CITY}>Other (type it)</option>
                                            </select>
                                            {cityId === OTHER_CITY && (
                                                <input
                                                    type="text"
                                                    value={otherCity}
                                                    onChange={(e) => setOtherCity(e.target.value)}
                                                    placeholder="Your city or LGA"
                                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 mt-1.5"
                                                />
                                            )}
                                            {errors.city && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.city}</p>}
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
                            {/* EazyBuka Wallet Option */}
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
                                                EazyBuka Wallet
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
                                                ₦{(unitPriceOf(item) * (item.quantity || 1)).toLocaleString("en-NG")}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Promo / Coupon Code Section (no coupons on a team price) */}
                        {!teamMode && (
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
                                                {appliedCoupon.discountType === "none"
                                                    ? "Promoter code applied"
                                                    : appliedCoupon.discountType === "percentage"
                                                    ? `${appliedCoupon.discountValue}% off`
                                                    : `₦${Number(appliedCoupon.discountValue).toLocaleString("en-NG")} off`}
                                                {appliedCoupon.discountType !== "none" && appliedCoupon.eligibleSubtotal < itemsSubtotal && " selected items"}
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
                                            placeholder="Promo code"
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
                                </div>
                            )}
                        </div>
                        )}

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
                            <div className="space-y-1">
                                <div className="flex justify-between text-gray-600">
                                    <span>Delivery</span>
                                    <span className="font-bold text-gray-900">
                                        {!isDelivery ? "Pickup (FREE)" :
                                            !stateCode ? "Choose your state" :
                                            quoteLoading || (!quote && !quoteError) ? "Calculating…" :
                                            quoteError ? "—" :
                                            shippingFee === 0 ? "FREE" : `₦${shippingFee.toLocaleString("en-NG")}`}
                                    </span>
                                </div>
                                {isDelivery && quoteError && !quoteLoading && (
                                    <div className="flex justify-between text-[11px] text-red-600">
                                        <span>Couldn't work out delivery fees.</span>
                                        <button type="button" onClick={retryQuote} className="font-bold underline cursor-pointer">Retry</button>
                                    </div>
                                )}
                                {isDelivery && quote && !quoteLoading && quote.sellers.map((s) => (
                                    <div key={s.providerId} className="pl-2 text-[11px] text-gray-500 space-y-0.5">
                                        <div className="flex justify-between gap-2">
                                            <span className="truncate">{s.providerName}</span>
                                            {s.available ? (
                                                <span className="shrink-0">
                                                    {s.fee === 0 ? "FREE" : `₦${s.fee.toLocaleString("en-NG")}`}
                                                    {s.etaMinDays !== null && s.etaMaxDays !== null && (
                                                        <> · {s.etaMinDays === s.etaMaxDays ? s.etaMinDays : `${s.etaMinDays}–${s.etaMaxDays}`} days</>
                                                    )}
                                                </span>
                                            ) : (
                                                <span className="shrink-0 font-bold text-red-600">
                                                    Doesn't deliver to {region?.name || "this state"}
                                                </span>
                                            )}
                                        </div>
                                        {s.available && s.freeAbove && s.fee > 0 && (
                                            <p className="text-emerald-700">Free delivery on orders from this seller over ₦{s.freeAbove.toLocaleString("en-NG")}</p>
                                        )}
                                    </div>
                                ))}
                            </div>
                            {creditBalance > 0 && (
                                <label className="flex items-center justify-between gap-2 bg-amber-50 px-2.5 py-1.5 rounded-lg cursor-pointer">
                                    <span className="flex items-center gap-2 font-bold text-gray-900">
                                        <input
                                            type="checkbox"
                                            checked={useCredit}
                                            onChange={(e) => setUseCredit(e.target.checked)}
                                            className="accent-amber-500"
                                        />
                                        Use EazyBuka credit
                                        <span className="font-normal text-gray-500">(₦{creditBalance.toLocaleString("en-NG")})</span>
                                    </span>
                                    {creditApplied > 0 && (
                                        <span className="font-bold text-emerald-700">-₦{creditApplied.toLocaleString("en-NG")}</span>
                                    )}
                                </label>
                            )}
                            {creditBalance > 0 && useCredit && maxCreditPercent < 100 && creditApplied < creditBalance && (
                                <p className="text-[11px] text-gray-500 -mt-1">Credit can pay up to {maxCreditPercent}% of an order.</p>
                            )}
                            <div className="flex justify-between text-gray-600">
                                <span>Escrow Custody & Protection Fee</span>
                                <span className="font-bold text-emerald-600">FREE</span>
                            </div>
                            <div className="flex justify-between text-sm sm:text-base font-black text-gray-950 pt-2 border-t border-slate-200">
                                <span>Total Amount</span>
                                <span className="text-[#c28e00]">₦{totalAmount.toLocaleString("en-NG")}</span>
                            </div>
                        </div>

                        <MinOrderNotice progress={minOrder} />

                        {/* Place Order CTA */}
                        <Button
                            type="submit"
                            disabled={submitting || !minOrder.met || !shippingReady || !!payBlockedReason || (paymentMethod === "wallet" && !canPayWithWallet)}
                            className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-sm h-12 rounded-2xl shadow-md cursor-pointer"
                        >
                            {submitting ? "Securing Escrow..." : `Pay ₦${totalAmount.toLocaleString("en-NG")} into Escrow`}
                        </Button>

                        {payBlockedReason && (
                            <p className="text-[11px] font-semibold text-center text-amber-700">{payBlockedReason}</p>
                        )}

                        <EazyBukaGuarantee variant="compact" />
                    </div>
                </div>
            </form>
        </div>
    );
}
