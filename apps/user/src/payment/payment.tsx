import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";
import { functions, db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { toast } from "sonner";
import { CheckCircle, XCircle } from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

function PaymentCallback() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { loading } = useAuth();
    const [status, setStatus] = useState<"verifying" | "success" | "failed">("verifying");
    const [message, setMessage] = useState("Verifying your payment...");
    const [orderId, setOrderId] = useState<string | null>(null);

    const hasVerified = useRef(false);

    useEffect(() => {
        // Wait until Firebase Auth restores session from storage
        if (loading) return;
        if (hasVerified.current) return;

        const reference = searchParams.get("reference");

        if (!reference) {
            setStatus("failed");
            setMessage("Invalid payment reference");
            return;
        }

        hasVerified.current = true;

        // Route payment reference to appropriate verification endpoint
        if (reference.startsWith("topup_")) {
            verifyWalletTopUpHandler(reference);
        } else if (reference.startsWith("ticket_")) {
            verifyTicketPaymentHandler(reference);
        } else if (reference.startsWith("consultation_")) {
            verifyConsultationPayment(reference);
        } else if (reference.startsWith("course_")) {
            verifyCoursePayment(reference);
        } else if (reference.startsWith("mkt_")) {
            verifyMarketplacePaymentHandler(reference);
        } else {
            verifyServicePayment(reference);
        }
    }, [loading, searchParams]);

    const verifyWalletTopUpHandler = async (reference: string) => {
        try {
            const verifyFn = httpsCallable(functions, "verifyWalletTopUp");
            const result = (await verifyFn({ reference })) as any;

            if (result.data?.success) {
                setStatus("success");
                setMessage(`Payment confirmed! ₦${Number(result.data.amount || 0).toLocaleString("en-NG")} has been added to your EazyBuka Wallet.`);
                toast.success("Wallet credited successfully!");
                setTimeout(() => navigate("/wallet"), 2500);
            } else {
                setStatus("failed");
                setMessage(result.data?.message || "Wallet top up verification failed");
                toast.error("Payment verification failed");
            }
        } catch (error: any) {
            console.error("Wallet top up verification error:", error);
            setStatus("failed");
            setMessage(error.message || "Wallet top up verification failed");
            toast.error("Payment verification failed");
        }
    };

    const verifyMarketplacePaymentHandler = async (reference: string) => {
        try {
            const verifyFn = httpsCallable<
                { reference: string },
                { success: boolean; message?: string; orderId: string; orderIds: string[] }
            >(functions, "verifyMarketplacePayment");
            const result = await verifyFn({ reference });

            if (result.data?.success) {
                setStatus("success");
                setMessage("Payment confirmed! Your order is secured in escrow until delivery.");
                toast.success("Marketplace order paid!");
                const { orderId, orderIds } = result.data;
                setOrderId(orderId);
                // Several sellers means several orders: show them all in the orders list.
                setTimeout(() => navigate(orderIds.length > 1 ? "/order" : `/order/product/${orderId}`), 2500);
            } else {
                setStatus("failed");
                setMessage(result.data?.message || "Payment verification failed");
                toast.error("Payment verification failed");
            }
        } catch (error: any) {
            console.error("Marketplace payment verification error:", error);
            setStatus("failed");
            setMessage(error.message || "Marketplace payment verification failed");
            toast.error("Payment verification failed");
        }
    };

    const verifyTicketPaymentHandler = async (reference: string) => {
        try {
            const verifyFn = httpsCallable(functions, "verifyTicketPayment");
            const result = (await verifyFn({ reference })) as any;

            if (result.data?.success) {
                setStatus("success");
                setMessage("Payment confirmed! Your event tickets and QR passes are ready.");
                toast.success("Event tickets booked successfully!");
                const returnedOrderId = result.data.orderId;
                setOrderId(returnedOrderId);
                setTimeout(() => navigate(returnedOrderId ? `/order/event/${returnedOrderId}` : "/order"), 2500);
            } else {
                setStatus("failed");
                setMessage(result.data?.message || "Payment verification failed");
                toast.error("Payment verification failed");
            }
        } catch (error: any) {
            console.error("Ticket payment verification error:", error);
            setStatus("failed");
            setMessage(error.message || "Ticket payment verification failed");
            toast.error("Payment verification failed");
        }
    };

    const verifyCoursePayment = async (reference: string) => {
        try {
            const verifyFn = httpsCallable(functions, "verifyCoursePayment");
            const result = (await verifyFn({ reference })) as any;

            if (result.data?.success) {
                setStatus("success");
                setMessage("Payment confirmed! Your course is unlocked.");
                toast.success("Course unlocked successfully!");
                const courseId = result.data.courseId;
                setTimeout(() => navigate(courseId ? `/courses/${courseId}/learn` : "/courses"), 2500);
            } else {
                setStatus("failed");
                setMessage(result.data?.message || "Payment verification failed");
                toast.error("Payment verification failed");
            }
        } catch (error: any) {
            console.error("Course payment verification error:", error);
            setStatus("failed");
            setMessage(error.message || "Payment verification failed");
            toast.error("Payment verification failed");
        }
    };

    const verifyServicePayment = async (reference: string) => {
        try {
            const verifyPaymentFunc = httpsCallable(functions, "verifyPayment");
            const result = (await verifyPaymentFunc({ reference })) as any;

            if (result.data?.success) {
                setStatus("success");
                setMessage("Payment successful! Your booking is confirmed.");
                toast.success("Payment confirmed!");
                setTimeout(() => navigate("/order"), 3000);
            } else {
                setStatus("failed");
                setMessage("Payment verification failed");
                toast.error("Payment verification failed");
            }
        } catch (error: any) {
            console.error("Service payment verification error:", error);
            setStatus("failed");
            setMessage(error.message || "Payment verification failed");
            toast.error("Payment verification failed");
        }
    };

    const verifyConsultationPayment = async (reference: string) => {
        try {
            const verifyFn = httpsCallable(functions, "verifyConsultationPayment");
            const result = (await verifyFn({ reference })) as any;

            if (result.data?.success) {
                setStatus("success");
                setMessage("Consultation booked! The expert has been notified.");
                toast.success("Consultation confirmed!");
                const returnedOrderId = result.data.orderId || result.data.bookingId;
                setOrderId(returnedOrderId);
                setTimeout(() => navigate(returnedOrderId ? `/order/consultation/${returnedOrderId}` : "/order"), 2500);
            } else {
                setStatus("failed");
                setMessage(result.data?.message || "Payment verification failed");
                toast.error("Payment verification failed");
            }
        } catch (error: any) {
            console.error("Consultation payment verification error:", error);
            setStatus("failed");
            setMessage(error.message || "Payment verification failed");
            toast.error("Payment verification failed");
        }
    };

    const ref = searchParams.get("reference") || "";
    const isTicket = ref.startsWith("ticket_");
    const isCourse = ref.startsWith("course_");
    const isConsultation = ref.startsWith("consultation_");

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
            <Card className="max-w-md w-full shadow-md border-gray-200">
                <CardContent className="p-8 text-center">
                    {status === "verifying" && (
                        <>
                            <BrandLoader size="md" />
                            <h2 className="text-2xl font-bold mb-2 text-gray-900">Verifying Payment</h2>
                            <p className="text-gray-600">{message}</p>
                        </>
                    )}

                    {status === "success" && (
                        <>
                            <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
                            <h2 className="text-2xl font-bold text-green-600 mb-2">Payment Successful!</h2>
                            <p className="text-gray-600 mb-6">{message}</p>
                            <Button
                                className="bg-[#FFDB58] hover:bg-[#E6C34F] text-gray-950 font-bold"
                                onClick={() => {
                                    if (isTicket) {
                                        navigate(orderId ? `/order/event/${orderId}` : "/order");
                                    } else if (isCourse) {
                                        navigate("/courses");
                                    } else if (isConsultation) {
                                        navigate(orderId ? `/order/consultation/${orderId}` : "/order");
                                    } else {
                                        navigate("/order");
                                    }
                                }}
                            >
                                {isTicket ? "View My Tickets" : isCourse ? "Go to Courses" : isConsultation ? "Track Consultation" : "View My Bookings"}
                            </Button>
                        </>
                    )}

                    {status === "failed" && (
                        <>
                            <XCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
                            <h2 className="text-2xl font-bold text-red-600 mb-2">Payment Failed</h2>
                            <p className="text-gray-600 mb-6">{message}</p>
                            <Button
                                variant="outline"
                                onClick={() => {
                                    if (isTicket) {
                                        navigate("/events");
                                    } else if (isCourse) {
                                        navigate("/courses");
                                    } else {
                                        navigate("/services");
                                    }
                                }}
                            >
                                {isTicket ? "Back to Events" : isCourse ? "Back to Courses" : "Back to Services"}
                            </Button>
                        </>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}

export default PaymentCallback;