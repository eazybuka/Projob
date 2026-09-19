import { Header } from "@/components/ui/header.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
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
import { useNavigate, useSearchParams } from "react-router-dom";
import { useState, useEffect } from "react";
import { useAuth } from "@/context/auth-context";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "@/config/firebase";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { toast } from "sonner";
import { Loader2, AlertCircle, Wallet, CreditCard, Check } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

// Fee constants (single source of truth for the service payment maths).
const VAT_PERCENTAGE = 0.075; // 7.5% VAT
const TRANSPORT_BASE = 1000; // Base transport cost (₦)
const TRANSPORT_PER_KM = 50; // ₦50 per km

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
    const [searchParams] = useSearchParams();
    const { user } = useAuth();

    const requestId = searchParams.get("requestId");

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

    // Calculate costs from the request's stored distance (never a recomputed guess).
    const bookingFee = request?.totalAmount ?? 0;
    const distance = request?.acceptedByDistance ?? 0;
    const transportCost = TRANSPORT_BASE + distance * TRANSPORT_PER_KM;
    const subtotal = bookingFee + transportCost;
    const vat = subtotal * VAT_PERCENTAGE;
    const finalTotal = subtotal + vat;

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
                amount: Math.round(finalTotal), // Round to nearest naira
                email: user.email || "",
                origin: window.location.origin, // so the function redirects back to the right site (local vs Vercel)
                metadata: {
                    userName: user.displayName || "User",
                    services: request.services.map((item) => item.subServiceName).join(", "),
                    bookingDate: request.preferredDate,
                    bookingTime: request.preferredTime,
                    providerName: request.acceptedByName,
                    transportCost: Math.round(transportCost),
                    vat: Math.round(vat),
                    bookingFee: bookingFee,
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

        const requiredTotal = Math.round(finalTotal);
        if ((walletBalance || 0) < requiredTotal) {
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
                toast.success("Service payment completed with Projob Wallet!");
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
            <div className="flex items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin text-[#FFDB58]" />
            </div>
        );
    }

    if (loadState === "error" || !request) {
        return (
            <div className="max-w-md mx-auto px-5 py-20 text-center">
                <AlertCircle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
                <h2 className="text-xl font-bold text-gray-900 mb-2">
                    We couldn't load this payment
                </h2>
                <p className="text-sm text-gray-500 mb-8">
                    This request is missing, not ready for payment, or the link is invalid.
                </p>
                <Button
                    className="bg-[#FFDB58] text-gray-800 hover:bg-[#E6C34F] font-semibold"
                    onClick={() => navigate("/services")}
                >
                    Back to Services
                </Button>
            </div>
        );
    }

    return (
        <div className="px-2.5 sm:px-4 md:px-6 pb-16">
            <Header
                leftSide={
                    <Input
                        placeholder="Search.."
                        rightIcon={<FaX size={10} />}
                        leftIcon={<FaSearch size={15} />}
                    />
                }
                EnableProfile
            />

            <div className="pb-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/services">Service</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Payment Summary</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <div className="max-w-2xl mx-auto">
                {/* Service Provider Info */}
                <Card className="mb-6">
                    <CardContent className="p-4">
                        <h3 className="font-semibold mb-2">Service Provider</h3>
                        <div className="flex items-center gap-3">
                            <img
                                src={request.acceptedByProfileImage || "https://placehold.co/48x48"}
                                alt={request.acceptedByName}
                                className="w-12 h-12 rounded-full object-cover"
                            />
                            <div>
                                <p className="font-medium">{request.acceptedByName}</p>
                                <p className="text-sm text-gray-600">
                                    ⭐ {(request.acceptedByRating ?? 0).toFixed(1)}
                                </p>
                                {distance > 0 && (
                                    <p className="text-xs text-gray-500">
                                        📍 {distance.toFixed(1)} km away
                                    </p>
                                )}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {/* Services */}
                <div className="mb-6">
                    <h2 className="text-xl font-bold mb-4">Services</h2>
                    {request.services.map((item, index) => (
                        <Card key={index} className="mb-3">
                            <CardContent className="p-4">
                                <div className="flex justify-between">
                                    <div>
                                        <h3 className="font-semibold">{item.subServiceName}</h3>
                                        <p className="text-sm text-gray-600">{item.subcategoryName}</p>
                                        <p className="text-xs text-gray-500">{item.duration}</p>
                                    </div>
                                    <p className="font-bold">₦{item.price.toLocaleString()}</p>
                                </div>
                            </CardContent>
                        </Card>
                    ))}
                </div>

                {/* Booking Details */}
                <Card className="mb-6">
                    <CardContent className="p-4">
                        <h3 className="font-semibold mb-3">Booking Details</h3>
                        <div className="space-y-2 text-sm">
                            <div className="flex justify-between">
                                <span className="text-gray-600">Date:</span>
                                <span className="font-medium">{request.preferredDate}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-600">Time:</span>
                                <span className="font-medium">{request.preferredTime}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-600">Address:</span>
                                <span className="font-medium text-right max-w-[200px]">
                                    {request.userAddress}
                                </span>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {/* Promo Code */}
                <div className="mb-6">
                    <Label className="mb-2 block">Promo Code</Label>
                    <div className="flex gap-2">
                        <Input
                            className="flex-1"
                            placeholder="Enter promo code"
                            value={promoCode}
                            onChange={(e) => setPromoCode(e.target.value)}
                        />
                        <Button variant="outline">Apply</Button>
                    </div>
                </div>

                {/* Payment Summary */}
                <Card className="mb-6">
                    <CardContent className="p-6">
                        <h3 className="text-lg font-bold mb-4">Payment Summary</h3>
                        <div className="space-y-3">
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-600">Booking Fee</span>
                                <span className="font-medium">₦{bookingFee.toLocaleString()}</span>
                            </div>
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-600">
                                    Transportation Cost
                                    <span className="text-xs text-gray-500 ml-1">
                                        (Base ₦{TRANSPORT_BASE} + {distance.toFixed(1)}km × ₦{TRANSPORT_PER_KM})
                                    </span>
                                </span>
                                <span className="font-medium">₦{Math.round(transportCost).toLocaleString()}</span>
                            </div>
                            <div className="flex justify-between text-sm">
                                <span className="text-gray-600">VAT (7.5%)</span>
                                <span className="font-medium">₦{Math.round(vat).toLocaleString()}</span>
                            </div>
                            <div className="border-t pt-3 mt-3">
                                <div className="flex justify-between">
                                    <span className="font-bold text-lg">Total Amount</span>
                                    <span className="font-bold text-xl text-green-600">
                                        ₦{Math.round(finalTotal).toLocaleString()}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {/* Payment Method Selector */}
                <div className="mb-6">
                    <Label className="mb-3 block text-sm font-bold text-gray-900">Choose Payment Method</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* EasyBuka Wallet Option */}
                        <div
                            onClick={() => setPaymentMethod("wallet")}
                            className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                                paymentMethod === "wallet"
                                    ? "border-amber-500 bg-amber-50/50 shadow-sm"
                                    : "border-gray-200 hover:border-gray-300 bg-white"
                            }`}
                        >
                            <div className="flex items-center justify-between mb-2">
                                <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center text-amber-600">
                                        <Wallet className="w-4 h-4" />
                                    </div>
                                    <span className="font-bold text-sm text-gray-900">Projob Wallet</span>
                                </div>
                                <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                    paymentMethod === "wallet" ? "border-amber-500 bg-amber-500 text-white" : "border-gray-300"
                                }`}>
                                    {paymentMethod === "wallet" && <Check className="w-3 h-3" />}
                                </div>
                            </div>
                            <div className="text-xs text-gray-500 flex items-center justify-between">
                                <span>Available Balance:</span>
                                <span className="font-bold text-gray-900">
                                    {walletBalance === null ? "..." : `₦${walletBalance.toLocaleString("en-NG")}`}
                                </span>
                            </div>
                            {walletBalance !== null && walletBalance < Math.round(finalTotal) && (
                                <p className="text-[11px] text-rose-600 font-medium mt-1.5 flex items-center gap-1">
                                    <AlertCircle className="w-3 h-3" /> Insufficient balance (need ₦{(Math.round(finalTotal) - (walletBalance || 0)).toLocaleString()} more)
                                </p>
                            )}
                        </div>

                        {/* Paystack Option */}
                        <div
                            onClick={() => setPaymentMethod("paystack")}
                            className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                                paymentMethod === "paystack"
                                    ? "border-amber-500 bg-amber-50/50 shadow-sm"
                                    : "border-gray-200 hover:border-gray-300 bg-white"
                            }`}
                        >
                            <div className="flex items-center justify-between mb-2">
                                <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-lg bg-blue-100 flex items-center justify-center text-blue-600">
                                        <CreditCard className="w-4 h-4" />
                                    </div>
                                    <span className="font-bold text-sm text-gray-900">Cards / Transfer</span>
                                </div>
                                <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                    paymentMethod === "paystack" ? "border-amber-500 bg-amber-500 text-white" : "border-gray-300"
                                }`}>
                                    {paymentMethod === "paystack" && <Check className="w-3 h-3" />}
                                </div>
                            </div>
                            <p className="text-xs text-gray-500">Pay via Paystack gateway (Card, Bank, USSD)</p>
                        </div>
                    </div>
                </div>

                <Button
                    className="text-gray-950 bg-[#FFDB58] hover:bg-[#E6C34F] w-full h-12 font-bold shadow-md transition-all"
                    onClick={paymentMethod === "wallet" ? handlePayWithWallet : handleProceedToCheckout}
                    disabled={loading || (paymentMethod === "wallet" && walletBalance !== null && walletBalance < Math.round(finalTotal))}
                >
                    {loading ? (
                        <>
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                            {paymentMethod === "wallet" ? "Processing Wallet Payment..." : "Initializing Paystack..."}
                        </>
                    ) : paymentMethod === "wallet" ? (
                        walletBalance !== null && walletBalance < Math.round(finalTotal) ? (
                            `Insufficient Wallet Balance (₦${(walletBalance || 0).toLocaleString()} available)`
                        ) : (
                            `Pay ₦${Math.round(finalTotal).toLocaleString()} from Wallet`
                        )
                    ) : (
                        `Pay with Paystack - ₦${Math.round(finalTotal).toLocaleString()}`
                    )}
                </Button>
            </div>
        </div>
    );
}

export default PaymentSummary;
