import { useState, useEffect } from "react";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Header } from "@/components/ui/header";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { auth, db, functions } from "@/config/firebase";
import { doc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { toast } from "sonner";
import { Wallet, CreditCard } from "lucide-react";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { z } from "zod";
import { TOP_UP_MIN, nairaAmount } from "@/lib/validation";

const PRESETS = [2000, 5000, 10000, 20000, 50000, 100000];

const topUpSchema = z.object({ amount: nairaAmount({ min: TOP_UP_MIN }) });

function TopUpPage() {
    const providerId = auth.currentUser?.uid;
    const [balance, setBalance] = useState<number>(0);
    const [amount, setAmount] = useState<string>("5000");
    const [loading, setLoading] = useState<boolean>(false);
    const [amountError, setAmountError] = useState<string>("");
    const amountValid = topUpSchema.safeParse({ amount }).success;

    useEffect(() => {
        if (!providerId) return;
        const unsub = onSnapshot(doc(db, "wallets", providerId), (snap) => {
            if (snap.exists()) {
                setBalance(Number(snap.data()?.balance) || 0);
            }
        }, (err) => {
            console.warn("Wallet snapshot notice in top-up:", err);
        });
        return () => unsub();
    }, [providerId]);

    const handleProceedTopUp = async (e: React.FormEvent) => {
        e.preventDefault();
        const parsed = topUpSchema.safeParse({ amount });
        if (!parsed.success) {
            const message = parsed.error.issues[0]?.message || "Enter a valid amount";
            setAmountError(message);
            toast.error(message);
            return;
        }
        setAmountError("");
        const num = parsed.data.amount;

        setLoading(true);
        try {
            const topUpFn = httpsCallable<
                { amount: number; origin: string },
                { success: boolean; authorization_url: string; reference: string }
            >(functions, "initializeWalletTopUp");

            const result = await topUpFn({
                amount: num,
                origin: window.location.origin,
            });

            if (result.data?.authorization_url) {
                toast.success("Connecting to Paystack...");
                window.location.href = result.data.authorization_url;
            } else {
                throw new Error("Could not initialize Paystack payment");
            }
        } catch (error: any) {
            console.error("Top-up error:", error);
            toast.error(error.message || "Failed to initiate top up");
            setLoading(false);
        }
    };

    return (
        <div className="max-w-xl pb-16 px-2.5 sm:px-4 md:px-6">
            <div className="pb-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/wallet">Wallet</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Top Up Wallet</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title="Top Up Wallet" />
            <p className="text-sm text-gray-500 -mt-3 mb-6">
                Add funds directly to your wallet using debit card, bank transfer, or USSD via Paystack.
            </p>

            {/* Current Balance Card */}
            <Card className="mb-6 bg-gradient-to-br from-amber-50 to-yellow-50 border border-amber-200 shadow-sm rounded-xl">
                <CardContent className="p-5 flex items-center justify-between">
                    <div>
                        <span className="text-xs text-amber-900 font-semibold flex items-center gap-1.5 uppercase tracking-wider">
                            <Wallet className="w-3.5 h-3.5 text-amber-600" />
                            Current Available Balance
                        </span>
                        <h2 className="text-2xl font-extrabold text-gray-950 mt-1">
                            ₦{balance.toLocaleString("en-NG")}
                        </h2>
                    </div>
                </CardContent>
            </Card>

            <form onSubmit={handleProceedTopUp} className="space-y-6">
                {/* Preset Chips */}
                <div>
                    <Label className="text-xs font-semibold text-gray-700 block mb-2">
                        Select Quick Amount
                    </Label>
                    <div className="grid grid-cols-3 gap-2">
                        {PRESETS.map((amt) => (
                            <button
                                key={amt}
                                type="button"
                                onClick={() => { setAmount(String(amt)); setAmountError(""); }}
                                className={`py-2.5 px-3 text-xs font-bold rounded-lg border transition-all ${
                                    amount === String(amt)
                                        ? "border-amber-500 bg-amber-50 text-amber-900 shadow-sm"
                                        : "border-gray-200 hover:border-gray-300 text-gray-700 bg-white"
                                }`}
                            >
                                ₦{amt.toLocaleString()}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Custom Amount */}
                <div>
                    <Label className="text-xs font-semibold text-gray-700 block mb-1.5">
                        Or Enter Amount to Top Up (₦)
                    </Label>
                    <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-gray-400">
                            ₦
                        </span>
                        <Input
                            type="number"
                            min="100"
                            value={amount}
                            onChange={(e) => {
                                setAmount(e.target.value);
                                setAmountError("");
                            }}
                            placeholder="e.g. 15000"
                            className="pl-8 font-bold text-lg bg-white"
                        />
                    </div>
                    {amountError && <p className="text-[11px] font-semibold text-red-600 mt-1">{amountError}</p>}
                    <span className="text-[11px] text-gray-400 mt-1 block">
                        Minimum top-up is ₦100.
                    </span>
                </div>

                {/* Payment Gateway Info */}
                <div className="p-4 bg-gray-50 border rounded-xl flex items-start gap-3 text-xs text-gray-600">
                    <CreditCard className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
                    <div>
                        <p className="font-semibold text-gray-900">Secure Payment with Paystack</p>
                        <p className="mt-0.5">
                            You will be redirected to Paystack to complete your deposit using your preferred payment method.
                        </p>
                    </div>
                </div>

                <Button
                    type="submit"
                    disabled={loading || !amountValid}
                    className="w-full bg-[#FFDB58] hover:bg-[#E6C34F] text-gray-950 font-bold h-12 shadow-md transition-all"
                >
                    {loading ? (
                        <>
                            <MiniSpinner size="sm" className="mr-2" />
                            Connecting to Paystack...
                        </>
                    ) : (
                        `Proceed to Pay ₦${Number(amount || 0).toLocaleString("en-NG")}`
                    )}
                </Button>
            </form>
        </div>
    );
}

export default TopUpPage;