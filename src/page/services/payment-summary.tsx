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
import { useLocation, useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { useAuth } from "@/context/auth-context";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

interface CartItem {
    id: string;
    serviceName: string;
    subcategoryName: string;
    subServiceName: string;
    price: number;
    duration: string;
    description?: string;
}

interface BookingDetails {
    date: string;
    time: string;
    address: string;
    phone: string;
    notes: string;
}

interface Provider {
    id: string;
    name: string;
    phone: string;
    email: string;
    profileImage?: string;
    rating: number;
    reviewsCount: number;
    distance: number;
}

function PaymentSummary() {
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useAuth();

    const [loading, setLoading] = useState(false);
    const [promoCode, setPromoCode] = useState("");
    const [cartItems, setCartItems] = useState<CartItem[]>([]);
    const [totalAmount, setTotalAmount] = useState(0);
    const [bookingDetails, setBookingDetails] = useState<BookingDetails | null>(null);
    const [provider, setProvider] = useState<Provider | null>(null);
    const [requestId, setRequestId] = useState<string | null>(null);

    // VAT and transport calculation
    const VAT_PERCENTAGE = 0.075; // 7.5% VAT
    const TRANSPORT_BASE = 1000; // Base transport cost
    const TRANSPORT_PER_KM = 50; // ₦50 per km

    useEffect(() => {
        // Get data from navigation state
        const state = location.state as any;

        if (!state || !state.cartItems || !state.requestId) {
            toast.error("Invalid payment data");
            navigate('/services');
            return;
        }

        setCartItems(state.cartItems);
        setTotalAmount(state.totalAmount);
        setBookingDetails(state.bookingDetails);
        setProvider(state.provider);
        setRequestId(state.requestId);
    }, [location.state]);

    // Calculate costs
    const bookingFee = totalAmount;
    const transportCost = provider
        ? TRANSPORT_BASE + (provider.distance * TRANSPORT_PER_KM)
        : TRANSPORT_BASE;
    const subtotal = bookingFee + transportCost;
    const vat = subtotal * VAT_PERCENTAGE;
    const finalTotal = subtotal + vat;

    const handleProceedToCheckout = async () => {
        if (!user || !requestId) {
            toast.error("Please login to continue");
            return;
        }

        setLoading(true);

        try {
            // Call cloud function to initialize payment
            const initializePayment = httpsCallable(functions, 'initializePayment');

            const result = await initializePayment({
                requestId: requestId,
                cartIds: cartItems.map(item => item.id),
                amount: Math.round(finalTotal), // Round to nearest naira
                email: user.email || '',
                origin: window.location.origin, // so the function redirects back to the right site (local vs Vercel)
                metadata: {
                    userName: user.displayName || 'User',
                    services: cartItems.map(item => item.subServiceName).join(', '),
                    bookingDate: bookingDetails?.date,
                    bookingTime: bookingDetails?.time,
                    providerName: provider?.name,
                    transportCost: Math.round(transportCost),
                    vat: Math.round(vat),
                    bookingFee: bookingFee
                }
            }) as any;

            if (result.data.success) {
                window.location.href = result.data.authorization_url;
            } else {
                toast.error("Failed to initialize payment");
            }
        } catch (error: any) {
            console.error("Payment initialization error:", error);
            toast.error(error.message || "Failed to initialize payment");
        } finally {
            setLoading(false);
        }
    };

    if (!cartItems.length) {
        return (
            <div className="flex items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin text-[#FFDB58]" />
            </div>
        );
    }

    return (
        <div>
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
                {provider && (
                    <Card className="mb-6">
                        <CardContent className="p-4">
                            <h3 className="font-semibold mb-2">Service Provider</h3>
                            <div className="flex items-center gap-3">
                                <img
                                    src={provider.profileImage || 'https://placehold.co/48x48'}
                                    alt={provider.name}
                                    className="w-12 h-12 rounded-full object-cover"
                                />
                                <div>
                                    <p className="font-medium">{provider.name}</p>
                                    <p className="text-sm text-gray-600">
                                        ⭐ {provider.rating} ({provider.reviewsCount} reviews)
                                    </p>
                                    <p className="text-xs text-gray-500">
                                        📍 {provider.distance.toFixed(1)} km away
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                )}

                {/* Services */}
                <div className="mb-6">
                    <h2 className="text-xl font-bold mb-4">Services</h2>
                    {cartItems.map((item, index) => (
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
                {bookingDetails && (
                    <Card className="mb-6">
                        <CardContent className="p-4">
                            <h3 className="font-semibold mb-3">Booking Details</h3>
                            <div className="space-y-2 text-sm">
                                <div className="flex justify-between">
                                    <span className="text-gray-600">Date:</span>
                                    <span className="font-medium">{bookingDetails.date}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-gray-600">Time:</span>
                                    <span className="font-medium">{bookingDetails.time}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-gray-600">Address:</span>
                                    <span className="font-medium text-right max-w-[200px]">
                                        {bookingDetails.address}
                                    </span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                )}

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
                                    {provider && (
                                        <span className="text-xs text-gray-500 ml-1">
                                            (Base ₦{TRANSPORT_BASE} + {provider.distance.toFixed(1)}km × ₦{TRANSPORT_PER_KM})
                                        </span>
                                    )}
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

                <Button
                    className="text-white bg-[#FFDB58] hover:bg-[#E6C34F] w-full h-12 font-bold"
                    onClick={handleProceedToCheckout}
                    disabled={loading}
                >
                    {loading ? (
                        <>
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                            Initializing Payment...
                        </>
                    ) : (
                        `Proceed To Checkout - ₦${Math.round(finalTotal).toLocaleString()}`
                    )}
                </Button>
            </div>
        </div>
    );
}

export default PaymentSummary;