import { useState, useEffect } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { db, functions } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { toast } from "sonner";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
    AlertCircle,
    Wallet,
    CreditCard,
    Check,
    ArrowLeft,
    ShieldCheck,
    Lock,
    Clock,
    Calendar,
    MapPin,
    Tag,
    Star,
    CheckCircle2,
} from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { MiniSpinner } from "@/components/ui/mini-spinner";

// Fee constants (single source of truth for the service payment maths).
// Must match backend constants in functions/src/index.ts
const VAT_PERCENTAGE = 0.075; // 7.5% VAT on booking fee only
const MAINTENANCE_FEE_PERCENTAGE = 0.025; // 2.5% maintenance fee for users
const FLAT_TRANSPORT_FEE = 5000; // ₦5,000 flat fee for 15km radius

interface RequestService {
    serviceId: string;
    serviceName: string;
    subcategoryId: string;
    subcategoryName: string;
    subServiceId: string;
    subServiceName: string;
    price: number;
    duration: string;
    description?: string;
}

interface PaymentRequest {
    services: RequestService[];
    totalAmount: number;
    cartIds: string[];
    acceptedByName: string;
    acceptedByProfileImage?: string;
    acceptedByRating?: number;
    acceptedByDistance?: number;
    preferredDate: string;
    preferredTime: string;
    userAddress: string;
    status: string;
    paymentStatus: string;
}

type LoadState = "loading" | "ready" | "error";

interface PaymentInitResult {
    success: boolean;
    authorization_url: string;
    access_code?: string;
    reference?: string;
}

function PaymentSummary() {
    const navigate = useNavigate();
    const { id } = useParams<{ id?: string }>();
    const [searchParams] = useSearchParams();
    const { user } = useAuth();

    const requestId = searchParams.get("requestId") || id;

    const [loadState, setLoadState] = useState<LoadState>("loading");
    const [request, setRequest] = useState<PaymentRequest | null>(null);
    const [loading, setLoading] = useState(false);
    const [promoCode, setPromoCode] = useState("");
    const [walletBalance, setWalletBalance] = useState<number | null>(null);
    const [paymentMethod, setPaymentMethod] = useState<"wallet" | "paystack">("wallet");

    // Live listener for user's wallet balance
    useEffect(() => {
        if (!user?.uid) return;
        const unsub = onSnapshot(doc(db, "wallets", user.uid), (snap) => {
            if (snap.exists()) {
                setWalletBalance(Number(snap.data()?.balance) || 0);
            } else {
                setWalletBalance(0);
            }
        });
        return () => unsub();
    }, [user?.uid]);

    // Load the service request by id so the page survives a refresh (no router state).
    useEffect(() => {
        if (!requestId) {
            setLoadState("error");
            return;
        }

        let active = true;

        (async () => {
            try {
                const snap = await getDoc(doc(db, "serviceRequests", requestId));
                if (!active) return;

                if (!snap.exists()) {
                    setLoadState("error");
                    return;
                }

                const data = snap.data();
                // Only accepted (or already confirmed) requests can be paid for.
                if (data.status !== "accepted" && data.status !== "confirmed") {
                    setLoadState("error");
                    return;
                }

                setRequest({
                    services: data.services || [],
                    totalAmount: data.totalAmount || 0,
                    cartIds: data.cartIds || [],
                    acceptedByName: data.acceptedByName || "Provider",
                    acceptedByProfileImage: data.acceptedByProfileImage || "",
                    acceptedByRating: data.acceptedByRating || 0,
                    acceptedByDistance: data.acceptedByDistance || 0,
                    preferredDate: data.preferredDate || "",
                    preferredTime: data.preferredTime || "",
                    userAddress: data.userAddress || data.userLocation?.address || "",
                    status: data.status,
                    paymentStatus: data.paymentStatus || "unpaid",
                });
                setLoadState("ready");
            } catch (error) {
                console.error("PaymentSummary: failed to load request:", error);
                if (active) setLoadState("error");
            }
        })();

        return () => {
            active = false;
        };
    }, [requestId]);

    // Calculate costs using Jami's standard pricing formula
    const bookingFee = request?.totalAmount ?? 0;
    const distance = request?.acceptedByDistance ?? 0; // For UI display only

    // VAT on booking fee (7.5%)
    const bookingFeeVat = Math.round(bookingFee * VAT_PERCENTAGE);

    // Maintenance fee on booking fee (2.5% - company service fee)
    const maintenanceFee = Math.round(bookingFee * MAINTENANCE_FEE_PERCENTAGE);

    // Flat transportation fee (₦5,000 for 15km radius)
    const transportCost = FLAT_TRANSPORT_FEE;

    // Total: booking + vat + maintenance + transport
    const finalTotal = bookingFee + bookingFeeVat + maintenanceFee + transportCost;
    const roundedTotal = Math.round(finalTotal);

    const handleProceedToCheckout = async () => {
        if (!user || !requestId || !request) {
            toast.error("Please login to continue");
            return;
        }

        setLoading(true);

        try {
            const initializePayment = httpsCallable<
                Record<string, unknown>,
                PaymentInitResult
            >(functions, "initializePayment");

            const result = await initializePayment({
                requestId: requestId,
                cartIds: request.cartIds,
                amount: roundedTotal,
                email: user.email || "",
                origin: window.location.origin,
                metadata: {
                    userName: user.displayName || "User",
                    services: request.services.map((item) => item.subServiceName).join(", "),
                    bookingDate: request.preferredDate,
                    bookingTime: request.preferredTime,
                    providerName: request.acceptedByName,
                    bookingFee: bookingFee,
                    bookingFeeVat: bookingFeeVat,
                    maintenanceFee: maintenanceFee,
                    transportCost: transportCost,
                },
            });

            if (result.data.success) {
                window.location.href = result.data.authorization_url;
            } else {
                toast.error("Failed to initialize payment");
            }
        } catch (error) {
            console.error("PaymentSummary: payment initialization error:", error);
            const message = error instanceof Error ? error.message : "Failed to initialize payment";
            toast.error(message);
        } finally {
            setLoading(false);
        }
    };

    const handlePayWithWallet = async () => {
        if (!user || !requestId || !request) {
            toast.error("Please login to continue");
            return;
        }

        if ((walletBalance || 0) < roundedTotal) {
            toast.error(`Insufficient balance. Please top up your wallet or pay with Paystack.`);
            return;
        }

        setLoading(true);
        try {
            const payFn = httpsCallable<any, any>(functions, "payWithWallet");
            const result = await payFn({
                paymentType: "service",
                targetId: requestId,
            });

            if (result.data?.success) {
                toast.success("Service payment completed with EazyBuka Wallet!");
                const returnedOrderId = result.data.orderId || result.data.trackOrderId;
                navigate(returnedOrderId ? `/order/${returnedOrderId}` : "/order");
            } else {
                throw new Error(result.data?.message || "Wallet payment failed");
            }
        } catch (error: any) {
            console.error("Wallet payment error:", error);
            toast.error(error.message || "Failed to process wallet payment");
            setLoading(false);
        }
    };

    if (loadState === "loading") {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <BrandLoader size="md" message="Preparing secure payment summary..." />
            </div>
        );
    }

    if (loadState === "error" || !request) {
        return (
            <div className="max-w-md mx-auto px-5 py-20 text-center">
                <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center text-amber-500 mx-auto mb-4 shadow-2xs">
                    <AlertCircle className="w-8 h-8" />
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-950 mb-2 tracking-tight">
                    We couldn't load this payment
                </h2>
                <p className="text-sm text-slate-500 mb-8 leading-relaxed">
                    This request is missing, not ready for payment, or the link is invalid.
                </p>
                <Button
                    className="bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-bold px-6 py-3 rounded-xl shadow-xs cursor-pointer"
                    onClick={() => navigate("/services")}
                >
                    Back to Services
                </Button>
            </div>
        );
    }

    return (
        <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pb-28 lg:pb-16 pt-2">
            {/* Top Navigation & Breadcrumb Trail */}
            <div className="flex items-center justify-between py-3 mb-4">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate(-1)}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 transition-all shadow-2xs cursor-pointer group"
                        title="Go back"
                        aria-label="Go back"
                    >
                        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    </button>

                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/services" className="text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-900">
                                    Service
                                </BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage className="text-xs sm:text-sm font-bold text-slate-900">
                                    Payment Summary
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>

                <div className="flex items-center gap-2">
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-bold px-2.5 py-1">
                        <Lock className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                        256-Bit SSL Escrow
                    </Badge>
                </div>
            </div>

            {/* Main Content Layout: 2-Column Responsive Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                {/* Left Column: Provider, Services & Payment Method (col-span-2) */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Provider Info Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                                <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                    Service Provider
                                </h3>
                                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-bold gap-1">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                    Confirmed Specialist
                                </Badge>
                            </div>

                            <div className="flex items-center gap-4">
                                {request.acceptedByProfileImage ? (
                                    <img
                                        src={request.acceptedByProfileImage}
                                        alt={request.acceptedByName}
                                        className="w-14 h-14 rounded-2xl object-cover ring-2 ring-amber-200 shadow-2xs shrink-0"
                                    />
                                ) : (
                                    <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-black text-lg flex items-center justify-center ring-2 ring-amber-200 shadow-2xs shrink-0">
                                        {(request.acceptedByName || "P").charAt(0).toUpperCase()}
                                    </div>
                                )}

                                <div className="flex-1 min-w-0">
                                    <h4 className="font-black text-slate-950 text-base sm:text-lg leading-tight truncate">
                                        {request.acceptedByName}
                                    </h4>

                                    <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                                        <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-800 bg-amber-50 border border-amber-200/80 rounded-md px-2 py-0.5">
                                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                                            {(request.acceptedByRating ?? 0).toFixed(1)}
                                        </span>

                                        {distance > 0 && (
                                            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                                                <MapPin className="w-3.5 h-3.5 text-amber-600" />
                                                {distance.toFixed(1)} km away
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Booked Services Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                                <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                    Services
                                </h3>
                                <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-xs font-semibold">
                                    {request.services.length} {request.services.length === 1 ? "Item" : "Items"}
                                </Badge>
                            </div>

                            <div className="space-y-3">
                                {request.services.map((item, index) => (
                                    <div
                                        key={index}
                                        className="flex justify-between items-start gap-3 p-3.5 rounded-xl bg-slate-50/80 border border-slate-100"
                                    >
                                        <div className="min-w-0">
                                            <h4 className="font-bold text-slate-900 text-sm sm:text-base">
                                                {item.subServiceName}
                                            </h4>
                                            <p className="text-xs text-slate-500 mt-0.5">
                                                {item.subcategoryName} · {item.duration}
                                            </p>
                                        </div>
                                        <p className="font-black text-slate-950 text-sm sm:text-base whitespace-nowrap">
                                            ₦{item.price.toLocaleString()}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>

                    {/* Booking Logistics Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6 space-y-3.5">
                            <h3 className="font-extrabold text-base sm:text-lg text-slate-900 pb-3 border-b border-slate-100">
                                Booking Details
                            </h3>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs sm:text-sm">
                                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                        <Calendar className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Date</p>
                                        <p className="font-bold text-slate-900">{request.preferredDate}</p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                        <Clock className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase font-bold text-slate-400">Time</p>
                                        <p className="font-bold text-slate-900">{request.preferredTime}</p>
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs sm:text-sm">
                                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                                    <MapPin className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[10px] uppercase font-bold text-slate-400">Service Address</p>
                                    <p className="font-bold text-slate-900 leading-snug">{request.userAddress}</p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Payment Method Selector */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6">
                            <h3 className="font-extrabold text-base sm:text-lg text-slate-900 mb-1">
                                Choose Payment Method
                            </h3>
                            <p className="text-xs text-slate-500 mb-4">
                                Funds are held safely in escrow and only released after your satisfaction.
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                {/* EazyBuka Wallet Option */}
                                <div
                                    onClick={() => setPaymentMethod("wallet")}
                                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                                        paymentMethod === "wallet"
                                            ? "border-amber-400 bg-amber-50/60 shadow-xs"
                                            : "border-slate-200 hover:border-slate-300 bg-white"
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                                                <Wallet className="w-4 h-4" />
                                            </div>
                                            <span className="font-extrabold text-sm text-slate-900">EazyBuka Wallet</span>
                                        </div>
                                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                            paymentMethod === "wallet" ? "border-amber-500 bg-amber-500 text-white" : "border-slate-300"
                                        }`}>
                                            {paymentMethod === "wallet" && <Check className="w-3 h-3" />}
                                        </div>
                                    </div>
                                    <div className="text-xs text-slate-500 flex items-center justify-between pt-1">
                                        <span>Available Balance:</span>
                                        <span className="font-black text-slate-900">
                                            {walletBalance === null ? "..." : `₦${walletBalance.toLocaleString("en-NG")}`}
                                        </span>
                                    </div>
                                    {walletBalance !== null && walletBalance < roundedTotal && (
                                        <p className="text-[11px] text-rose-600 font-semibold mt-2 flex items-center gap-1">
                                            <AlertCircle className="w-3 h-3 shrink-0" />
                                            Insufficient balance (need ₦{(roundedTotal - (walletBalance || 0)).toLocaleString()} more)
                                        </p>
                                    )}
                                </div>

                                {/* Paystack Gateway Option */}
                                <div
                                    onClick={() => setPaymentMethod("paystack")}
                                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                                        paymentMethod === "paystack"
                                            ? "border-amber-400 bg-amber-50/60 shadow-xs"
                                            : "border-slate-200 hover:border-slate-300 bg-white"
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center">
                                                <CreditCard className="w-4 h-4" />
                                            </div>
                                            <span className="font-extrabold text-sm text-slate-900">Cards / Transfer</span>
                                        </div>
                                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                            paymentMethod === "paystack" ? "border-amber-500 bg-amber-500 text-white" : "border-slate-300"
                                        }`}>
                                            {paymentMethod === "paystack" && <Check className="w-3 h-3" />}
                                        </div>
                                    </div>
                                    <p className="text-xs text-slate-500 pt-1">Pay via Paystack gateway (Card, Bank, USSD)</p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Promo Code Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6">
                            <Label className="text-xs font-bold text-slate-700 mb-2 block">Promo Code</Label>
                            <div className="flex gap-2">
                                <div className="relative flex-1">
                                    <Tag className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                                    <Input
                                        className="pl-10 h-10 rounded-xl border-slate-200 text-sm font-medium uppercase focus-visible:ring-amber-400"
                                        placeholder="Enter promo code"
                                        value={promoCode}
                                        onChange={(e) => setPromoCode(e.target.value)}
                                    />
                                </div>
                                <Button variant="outline" className="h-10 px-4 rounded-xl border-slate-200 font-bold text-xs cursor-pointer">
                                    Apply
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Right Column: Sticky Financial Summary Sidebar (Desktop) */}
                <div className="lg:col-span-1">
                    <div className="sticky top-24 space-y-4">
                        <Card className="rounded-2xl border-slate-200 shadow-md bg-white overflow-hidden">
                            <CardContent className="p-5 sm:p-6">
                                <h3 className="font-extrabold text-lg text-slate-900 pb-3 border-b border-slate-100 mb-4">
                                    Payment Summary
                                </h3>

                                <div className="space-y-3 text-xs sm:text-sm">
                                    <div className="flex justify-between text-slate-600">
                                        <span>Booking Fee</span>
                                        <span className="font-bold text-slate-900">₦{bookingFee.toLocaleString()}</span>
                                    </div>

                                    <div className="flex justify-between text-slate-600">
                                        <div>
                                            <span>VAT (7.5%)</span>
                                            <span className="block text-[10px] text-slate-400 mt-0.5">
                                                On booking fee
                                            </span>
                                        </div>
                                        <span className="font-bold text-slate-900">
                                            ₦{bookingFeeVat.toLocaleString()}
                                        </span>
                                    </div>

                                    <div className="flex justify-between text-slate-600">
                                        <div>
                                            <span>Service Fee (2.5%)</span>
                                            <span className="block text-[10px] text-slate-400 mt-0.5">
                                                Company maintenance
                                            </span>
                                        </div>
                                        <span className="font-bold text-slate-900">
                                            ₦{maintenanceFee.toLocaleString()}
                                        </span>
                                    </div>

                                    <div className="flex justify-between text-slate-600">
                                        <div>
                                            <span>Transportation Cost</span>
                                            <span className="block text-[10px] text-slate-400 mt-0.5">
                                                Flat fee for 15km radius
                                            </span>
                                        </div>
                                        <span className="font-bold text-slate-900 whitespace-nowrap">
                                            ₦{transportCost.toLocaleString()}
                                        </span>
                                    </div>

                                    <Separator className="my-3" />

                                    <div className="flex justify-between items-center pt-1">
                                        <span className="font-black text-base text-slate-900">Total Amount</span>
                                        <span className="font-black text-2xl text-emerald-600">
                                            ₦{roundedTotal.toLocaleString()}
                                        </span>
                                    </div>
                                </div>

                                {/* Primary Payment Button */}
                                <Button
                                    className="w-full h-13 mt-6 rounded-xl bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-black text-base shadow-md hover:shadow-lg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                    onClick={paymentMethod === "wallet" ? handlePayWithWallet : handleProceedToCheckout}
                                    disabled={loading || (paymentMethod === "wallet" && walletBalance !== null && walletBalance < roundedTotal)}
                                >
                                    {loading ? (
                                        <>
                                            <MiniSpinner size="sm" className="mr-2" />
                                            {paymentMethod === "wallet" ? "Processing Wallet Payment..." : "Initializing Paystack..."}
                                        </>
                                    ) : paymentMethod === "wallet" ? (
                                        walletBalance !== null && walletBalance < roundedTotal ? (
                                            `Insufficient Wallet Balance (₦${(walletBalance || 0).toLocaleString()} available)`
                                        ) : (
                                            `Pay ₦${roundedTotal.toLocaleString()} from Wallet`
                                        )
                                    ) : (
                                        `Pay with Paystack - ₦${roundedTotal.toLocaleString()}`
                                    )}
                                </Button>
                            </CardContent>
                        </Card>

                        {/* Trust & Escrow Guarantee Badges */}
                        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3 text-xs text-slate-600 shadow-2xs">
                            <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                                    <ShieldCheck className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="font-bold text-slate-900">100% Escrow Protection</p>
                                    <p className="text-[11px] text-slate-500">Funds released only after satisfactory job completion.</p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                                    <Lock className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="font-bold text-slate-900">Secure Payment Gateway</p>
                                    <p className="text-[11px] text-slate-500">Industry-standard banking encryption protocols.</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default PaymentSummary;
