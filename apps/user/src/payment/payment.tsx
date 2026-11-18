import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/context/auth-context";
import { toast } from "sonner";
import { useCart } from "@/context/cart-context";
import { takeCartPaidByCard } from "./card-cart";
import { CheckCircle, Clock, ShieldAlert, WifiOff, XCircle } from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SERVICES_ENABLED } from "@/lib/features";
import { type PaymentResult, usePaymentConfirmation } from "@/payment/use-payment-confirmation";

interface PaymentKind {
    verifyFn: string;
    successMessage: (result: PaymentResult) => string;
    successToast: string;
    successLabel: string;
    destination: (result: PaymentResult) => string;
    // Where the payment shows up once confirmed, offered while it's still pending.
    lookIn: { to: string; label: string };
    back: { to: string; label: string };
}

const SERVICE: PaymentKind = {
    verifyFn: "verifyPayment",
    successMessage: () => "Payment successful! Your booking is confirmed.",
    successToast: "Payment confirmed!",
    successLabel: "View My Bookings",
    destination: () => "/order",
    lookIn: { to: "/order", label: "View My Bookings" },
    back: SERVICES_ENABLED
        ? { to: "/services", label: "Back to Services" }
        : { to: "/dashboard", label: "Back to Dashboard" },
};

// Route payment reference to its verification endpoint by prefix.
const KINDS: [string, PaymentKind][] = [
    ["topup_", {
        verifyFn: "verifyWalletTopUp",
        successMessage: (r) => `Payment confirmed! ₦${Number(r.amount || 0).toLocaleString("en-NG")} has been added to your EazyBuka Wallet.`,
        successToast: "Wallet credited successfully!",
        successLabel: "Go to Wallet",
        destination: () => "/wallet",
        lookIn: { to: "/wallet", label: "Go to Wallet" },
        back: { to: "/wallet", label: "Back to Wallet" },
    }],
    ["ticket_", {
        verifyFn: "verifyTicketPayment",
        successMessage: () => "Payment confirmed! Your event tickets and QR passes are ready.",
        successToast: "Event tickets booked successfully!",
        successLabel: "View My Tickets",
        destination: (r) => (r.orderId ? `/order/event/${r.orderId}` : "/order"),
        lookIn: { to: "/order", label: "View My Orders" },
        back: { to: "/events", label: "Back to Events" },
    }],
    ["consultation_", {
        verifyFn: "verifyConsultationPayment",
        successMessage: () => "Consultation booked! The expert has been notified.",
        successToast: "Consultation confirmed!",
        successLabel: "Track Consultation",
        destination: (r) => {
            const id = r.orderId || r.bookingId;
            return id ? `/order/consultation/${id}` : "/order";
        },
        lookIn: { to: "/order", label: "View My Orders" },
        back: { to: "/field-experts", label: "Back to Field Experts" },
    }],
    ["course_", {
        verifyFn: "verifyCoursePayment",
        successMessage: () => "Payment confirmed! Your course is unlocked.",
        successToast: "Course unlocked successfully!",
        successLabel: "Start Learning",
        destination: (r) => (r.courseId ? `/courses/${r.courseId}/learn` : "/courses"),
        lookIn: { to: "/courses", label: "Go to Courses" },
        back: { to: "/courses", label: "Back to Courses" },
    }],
    ["mkt_", {
        verifyFn: "verifyMarketplacePayment",
        successMessage: () => "Payment confirmed! Your order is secured in escrow until delivery.",
        successToast: "Marketplace order paid!",
        successLabel: "View My Order",
        // Several sellers means several orders: show them all in the orders list.
        destination: (r) => {
            const ids: string[] = Array.isArray(r.orderIds) ? r.orderIds : [];
            return ids.length > 1 || !r.orderId ? "/order" : `/order/product/${r.orderId}`;
        },
        lookIn: { to: "/order", label: "View My Orders" },
        back: { to: "/marketplace", label: "Back to Marketplace" },
    }],
];

const kindOf = (reference: string) => KINDS.find(([prefix]) => reference.startsWith(prefix))?.[1] || SERVICE;

function PaymentCallback() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { loading } = useAuth();
    const { removeFromCart } = useCart();

    const reference = searchParams.get("reference") || searchParams.get("trxref");
    const kind = kindOf(reference || "");
    const { state, online, checkAgain } = usePaymentConfirmation(reference, kind.verifyFn, !loading);

    useEffect(() => {
        if (state.phase === "success") {
            toast.success(kind.successToast);
            // Paid: the cart lines kept through Paystack can go now (BUG-064).
            if (reference?.startsWith("mkt_")) for (const id of takeCartPaidByCard()) void removeFromCart(id);
            // Replace this page in the history: Back from the order mustn't land here and be sent
            // forward again (UI-06).
            const timer = setTimeout(() => navigate(kind.destination(state.result), { replace: true }), 2500);
            return () => clearTimeout(timer);
        }
        if (state.phase === "failed") toast.error("Payment verification failed");
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state, kind, navigate]);

    const referenceLine = reference && (
        <p className="text-xs text-gray-400 mb-6 break-all">Reference: {reference}</p>
    );
    const offlineNote = !online && (
        <p className="my-2 inline-flex items-center gap-2 text-sm text-amber-700">
            <WifiOff className="w-4 h-4" /> You're offline. We'll check again when you reconnect.
        </p>
    );

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
            <Card className="max-w-md w-full shadow-md border-gray-200">
                <CardContent className="p-8 text-center">
                    {!reference ? (
                        <>
                            <XCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
                            <h2 className="text-2xl font-bold text-red-600 mb-2">Payment Failed</h2>
                            <p className="text-gray-600 mb-6">Invalid payment reference</p>
                            <Button variant="outline" onClick={() => navigate("/dashboard")}>Back to Dashboard</Button>
                        </>
                    ) : state.phase === "confirming" ? (
                        <>
                            <BrandLoader size="md" />
                            <h2 className="text-2xl font-bold mb-2 text-gray-900">Confirming Your Payment</h2>
                            <p className="text-gray-600">This usually takes a few seconds. Please don't close this page.</p>
                            {offlineNote}
                        </>
                    ) : state.phase === "slow" ? (
                        <>
                            <Clock className="w-16 h-16 text-amber-500 mx-auto mb-4" />
                            <h2 className="text-2xl font-bold text-gray-900 mb-2">Still Confirming</h2>
                            <p className="text-gray-600 mb-2">
                                Paystack hasn't confirmed this payment with us yet. If you were debited, it will
                                reflect automatically within a few minutes, so please don't pay again.
                            </p>
                            {offlineNote}
                            {referenceLine}
                            <div className="flex flex-col gap-2">
                                <Button className="bg-[#FFDB58] hover:bg-[#E6C34F] text-gray-950 font-bold" onClick={checkAgain}>
                                    Check Again
                                </Button>
                                <Button variant="outline" onClick={() => navigate(kind.lookIn.to)}>{kind.lookIn.label}</Button>
                            </div>
                        </>
                    ) : state.phase === "success" ? (
                        <>
                            <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
                            <h2 className="text-2xl font-bold text-green-600 mb-2">Payment Successful!</h2>
                            <p className="text-gray-600 mb-6">{kind.successMessage(state.result)}</p>
                            <Button
                                className="bg-[#FFDB58] hover:bg-[#E6C34F] text-gray-950 font-bold"
                                onClick={() => navigate(kind.destination(state.result), { replace: true })}
                            >
                                {kind.successLabel}
                            </Button>
                        </>
                    ) : state.phase === "review" ? (
                        <>
                            <ShieldAlert className="w-16 h-16 text-amber-500 mx-auto mb-4" />
                            <h2 className="text-2xl font-bold text-gray-900 mb-2">Payment Under Review</h2>
                            <p className="text-gray-600 mb-2">{state.message}</p>
                            {referenceLine}
                            <Button variant="outline" onClick={() => navigate(kind.lookIn.to)}>{kind.lookIn.label}</Button>
                        </>
                    ) : (
                        <>
                            <XCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
                            <h2 className="text-2xl font-bold text-red-600 mb-2">Payment Failed</h2>
                            <p className="text-gray-600 mb-2">{state.message}</p>
                            {referenceLine}
                            <Button variant="outline" onClick={() => navigate(kind.back.to)}>{kind.back.label}</Button>
                        </>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}

export default PaymentCallback;
