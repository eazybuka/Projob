import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase.ts";
import { useAuth } from "@/context/auth-context.tsx";
import { toast } from "sonner";
import { CheckCircle, XCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";

export default function PaymentCallback() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { loading } = useAuth();
    const [status, setStatus] = useState<"verifying" | "success" | "failed">("verifying");
    const [message, setMessage] = useState("Verifying your payment...");

    const hasVerified = useRef(false);

    useEffect(() => {
        if (loading) return;
        if (hasVerified.current) return;

        const reference = searchParams.get("reference");

        if (!reference) {
            setStatus("failed");
            setMessage("Invalid payment reference");
            return;
        }

        hasVerified.current = true;

        if (reference.startsWith("topup_")) {
            verifyWalletTopUpHandler(reference);
        } else {
            setStatus("failed");
            setMessage("Unrecognized payment reference.");
        }
    }, [loading, searchParams]);

    const verifyWalletTopUpHandler = async (reference: string) => {
        try {
            const verifyFn = httpsCallable(functions, "verifyWalletTopUp");
            const result = (await verifyFn({ reference })) as any;

            if (result.data?.success) {
                setStatus("success");
                setMessage(`Payment confirmed! ₦${Number(result.data.amount || 0).toLocaleString("en-NG")} has been credited to your provider wallet.`);
                toast.success("Wallet credited successfully!");
                setTimeout(() => navigate("/wallet"), 2500);
            } else {
                setStatus("failed");
                setMessage(result.data?.message || "Payment verification failed.");
                toast.error("Top-up verification failed.");
            }
        } catch (err: any) {
            console.error("Top-up verification error:", err);
            setStatus("failed");
            setMessage(err.message || "An error occurred while verifying the deposit.");
            toast.error("Error verifying payment.");
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-gray-50">
            <Card className="max-w-md w-full p-6 text-center shadow-lg border">
                <CardContent className="space-y-6 pt-4">
                    {status === "verifying" && (
                        <div className="flex flex-col items-center space-y-4">
                            <BrandLoader size="lg" />
                            <h2 className="text-xl font-bold text-gray-800">Verifying Payment</h2>
                            <p className="text-gray-500 text-sm">Please wait while we confirm your transaction with Paystack...</p>
                        </div>
                    )}

                    {status === "success" && (
                        <div className="flex flex-col items-center space-y-4">
                            <CheckCircle className="w-16 h-16 text-green-500 animate-bounce" />
                            <h2 className="text-2xl font-bold text-gray-800">Top-Up Successful!</h2>
                            <p className="text-gray-600 text-sm">{message}</p>
                            <Button
                                className="w-full bg-[#FFDB58] hover:bg-[#FFDB58]/90 text-black font-semibold mt-4"
                                onClick={() => navigate("/wallet")}
                            >
                                Go to Wallet
                            </Button>
                        </div>
                    )}

                    {status === "failed" && (
                        <div className="flex flex-col items-center space-y-4">
                            <XCircle className="w-16 h-16 text-red-500" />
                            <h2 className="text-2xl font-bold text-gray-800">Verification Failed</h2>
                            <p className="text-red-600 text-sm">{message}</p>
                            <Button
                                className="w-full bg-[#FFDB58] hover:bg-[#FFDB58]/90 text-black font-semibold mt-4"
                                onClick={() => navigate("/wallet")}
                            >
                                Back to Wallet
                            </Button>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
