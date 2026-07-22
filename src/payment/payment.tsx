import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase";
import { toast } from "sonner";
import { Loader2, CheckCircle, XCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

function PaymentCallback() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const [status, setStatus] = useState<"verifying" | "success" | "failed">("verifying");
    const [message, setMessage] = useState("Verifying your payment...");

    const hasVerified = useRef(false);

    useEffect(() => {
        if (hasVerified.current) return;
        hasVerified.current = true;

        const reference = searchParams.get("reference");

        if (!reference) {
            setStatus("failed");
            setMessage("Invalid payment reference");
            return;
        }

        // Consultation references are prefixed with "consultation_"
        // (set in initializeConsultationPayment cloud function)
        if (reference.startsWith("consultation_")) {
            verifyConsultationPayment(reference);
        } else {
            verifyServicePayment(reference);
        }
    }, []);

    const verifyServicePayment = async (reference: string) => {
        try {
            const verifyPaymentFunc = httpsCallable(functions, "verifyPayment");
            const result = await verifyPaymentFunc({ reference }) as any;

            if (result.data.success) {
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
            const result = await verifyFn({ reference }) as any;

            if (result.data.success) {
                setStatus("success");
                setMessage("Consultation booked! The expert has been notified.");
                toast.success("Consultation confirmed!");
                setTimeout(() => navigate(`/order`), 3000);
            } else {
                setStatus("failed");
                setMessage(result.data.message || "Payment verification failed");
                toast.error("Payment verification failed");
            }
        } catch (error: any) {
            console.error("Consultation payment verification error:", error);
            setStatus("failed");
            setMessage(error.message || "Payment verification failed");
            toast.error("Payment verification failed");
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
            <Card className="max-w-md w-full">
                <CardContent className="p-8 text-center">
                    {status === "verifying" && (
                        <>
                            <Loader2 className="w-16 h-16 animate-spin text-[#FFDB58] mx-auto mb-4" />
                            <h2 className="text-2xl font-bold mb-2">Verifying Payment</h2>
                            <p className="text-gray-600">{message}</p>
                        </>
                    )}

                    {status === "success" && (
                        <>
                            <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
                            <h2 className="text-2xl font-bold text-green-600 mb-2">Payment Successful!</h2>
                            <p className="text-gray-600 mb-6">{message}</p>
                            <Button
                                className="bg-[#FFDB58] hover:bg-[#E6C34F]"
                                onClick={() => navigate("/order")}
                            >
                                View My Bookings
                            </Button>
                        </>
                    )}

                    {status === "failed" && (
                        <>
                            <XCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
                            <h2 className="text-2xl font-bold text-red-600 mb-2">Payment Failed</h2>
                            <p className="text-gray-600 mb-6">{message}</p>
                            <Button variant="outline" onClick={() => navigate("/services")}>
                                Back to Services
                            </Button>
                        </>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}

export default PaymentCallback;