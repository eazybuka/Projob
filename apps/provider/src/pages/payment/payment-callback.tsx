import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/context/auth-context.tsx";
import { toast } from "sonner";
import { CheckCircle, Clock, ShieldAlert, WifiOff, XCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { usePaymentConfirmation } from "@/pages/payment/use-payment-confirmation.ts";

export default function PaymentCallback() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { loading } = useAuth();

    const reference = searchParams.get("reference") || searchParams.get("trxref");
    // Providers only pay through Paystack to top up their wallet.
    const isTopUp = !!reference?.startsWith("topup_");
    const { state, online, checkAgain } = usePaymentConfirmation(
        isTopUp ? reference : null,
        "verifyWalletTopUp",
        !loading
    );

    useEffect(() => {
        if (state.phase === "success") {
            toast.success("Wallet credited successfully!");
            const timer = setTimeout(() => navigate("/wallet"), 2500);
            return () => clearTimeout(timer);
        }
        if (state.phase === "failed") toast.error("Top-up verification failed.");
    }, [state, navigate]);

    const walletButton = (label: string) => (
        <Button
            className="w-full bg-[#FFDB58] hover:bg-[#FFDB58]/90 text-black font-semibold mt-4"
            onClick={() => navigate("/wallet")}
        >
            {label}
        </Button>
    );
    const referenceLine = reference && <p className="text-xs text-gray-400 break-all">Reference: {reference}</p>;
    const offlineNote = !online && (
        <p className="inline-flex items-center gap-2 text-sm text-amber-700">
            <WifiOff className="w-4 h-4" /> You're offline. We'll check again when you reconnect.
        </p>
    );

    return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-gray-50">
            <Card className="max-w-md w-full p-6 text-center shadow-lg border">
                <CardContent className="space-y-6 pt-4">
                    {!isTopUp ? (
                        <div className="flex flex-col items-center space-y-4">
                            <XCircle className="w-16 h-16 text-red-500" />
                            <h2 className="text-2xl font-bold text-gray-800">Verification Failed</h2>
                            <p className="text-red-600 text-sm">
                                {reference ? "Unrecognized payment reference." : "Invalid payment reference"}
                            </p>
                            {walletButton("Back to Wallet")}
                        </div>
                    ) : state.phase === "confirming" ? (
                        <div className="flex flex-col items-center space-y-4">
                            <BrandLoader size="lg" />
                            <h2 className="text-xl font-bold text-gray-800">Confirming Your Payment</h2>
                            <p className="text-gray-500 text-sm">This usually takes a few seconds. Please don't close this page.</p>
                            {offlineNote}
                        </div>
                    ) : state.phase === "slow" ? (
                        <div className="flex flex-col items-center space-y-4">
                            <Clock className="w-16 h-16 text-amber-500" />
                            <h2 className="text-2xl font-bold text-gray-800">Still Confirming</h2>
                            <p className="text-gray-600 text-sm">
                                Paystack hasn't confirmed this top-up with us yet. If you were debited, your wallet will
                                be credited automatically within a few minutes, so please don't pay again.
                            </p>
                            {offlineNote}
                            {referenceLine}
                            <Button
                                className="w-full bg-[#FFDB58] hover:bg-[#FFDB58]/90 text-black font-semibold mt-4"
                                onClick={checkAgain}
                            >
                                Check Again
                            </Button>
                            <Button variant="outline" className="w-full" onClick={() => navigate("/wallet")}>
                                Go to Wallet
                            </Button>
                        </div>
                    ) : state.phase === "success" ? (
                        <div className="flex flex-col items-center space-y-4">
                            <CheckCircle className="w-16 h-16 text-green-500 animate-bounce" />
                            <h2 className="text-2xl font-bold text-gray-800">Top-Up Successful!</h2>
                            <p className="text-gray-600 text-sm">
                                Payment confirmed! ₦{Number(state.result.amount || 0).toLocaleString("en-NG")} has been
                                credited to your provider wallet.
                            </p>
                            {walletButton("Go to Wallet")}
                        </div>
                    ) : state.phase === "review" ? (
                        <div className="flex flex-col items-center space-y-4">
                            <ShieldAlert className="w-16 h-16 text-amber-500" />
                            <h2 className="text-2xl font-bold text-gray-800">Payment Under Review</h2>
                            <p className="text-gray-600 text-sm">{state.message}</p>
                            {referenceLine}
                            {walletButton("Go to Wallet")}
                        </div>
                    ) : (
                        <div className="flex flex-col items-center space-y-4">
                            <XCircle className="w-16 h-16 text-red-500" />
                            <h2 className="text-2xl font-bold text-gray-800">Verification Failed</h2>
                            <p className="text-red-600 text-sm">{state.message}</p>
                            {referenceLine}
                            {walletButton("Back to Wallet")}
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
