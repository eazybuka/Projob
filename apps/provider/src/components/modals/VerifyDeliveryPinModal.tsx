import React, { useState } from "react";
import {
    doc,
    runTransaction,
    increment,
    collection,
    serverTimestamp,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { type ProductOrder } from "@easybuka/shared";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { KeyRound, ShieldCheck, CheckCircle2, Wallet, User } from "lucide-react";
import { toast } from "sonner";

interface VerifyDeliveryPinModalProps {
    isOpen: boolean;
    onClose: () => void;
    order: ProductOrder | null;
    onVerified?: () => void;
}

export const VerifyDeliveryPinModal: React.FC<VerifyDeliveryPinModalProps> = ({
    isOpen,
    onClose,
    order,
    onVerified,
}) => {
    const { user } = useAuth();
    const [pin, setPin] = useState("");
    const [submitting, setSubmitting] = useState(false);

    if (!order) return null;

    const payoutAmount = order.subtotal + (order.shippingFee || 0);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = pin.trim();

        if (trimmed.length < 4) {
            toast.error("Please enter the complete 4-digit PIN.");
            return;
        }

        if (trimmed !== order.deliveryPin) {
            toast.error("Incorrect Delivery PIN. Please confirm with the buyer or dispatch rider.");
            return;
        }

        setSubmitting(true);
        try {
            await runTransaction(db, async (txn) => {
                const orderRef = doc(db, "product_orders", order.id);
                const orderSnap = await txn.get(orderRef);
                if (!orderSnap.exists()) throw new Error("Order not found");

                // Credit Provider Wallet
                const providerWalletRef = doc(db, "wallets", user!.uid);
                txn.set(
                    providerWalletRef,
                    {
                        balance: increment(payoutAmount),
                        updatedAt: serverTimestamp(),
                    },
                    { merge: true }
                );

                // Record in user's subcollection transactions
                const txRef = doc(collection(db, "wallets", user!.uid, "transactions"));
                txn.set(txRef, {
                    type: "credit",
                    amount: payoutAmount,
                    description: `Escrow release for Product Order #${order.id.slice(-6).toUpperCase()}`,
                    orderId: order.id,
                    reference: `ESC-PROD-${Date.now()}`,
                    status: "success",
                    createdAt: serverTimestamp(),
                });

                // Also record in global walletTransactions
                const globalTxRef = doc(collection(db, "walletTransactions"));
                txn.set(globalTxRef, {
                    userId: user!.uid,
                    amount: payoutAmount,
                    type: "credit",
                    category: "marketplace_payout",
                    description: `Escrow release for completed Order #${order.id.slice(-6).toUpperCase()}`,
                    orderId: order.id,
                    status: "completed",
                    createdAt: serverTimestamp(),
                });

                // Update Order status
                txn.update(orderRef, {
                    deliveryStatus: "completed",
                    paymentStatus: "escrow_released",
                    completedAt: serverTimestamp(),
                    "trackingInfo.deliveredAt": serverTimestamp(),
                    updatedAt: serverTimestamp(),
                });
            });

            toast.success("Delivery PIN verified! ₦" + payoutAmount.toLocaleString("en-NG") + " credited to your wallet.");
            setPin("");
            onVerified?.();
            onClose();
        } catch (error) {
            console.error("Error verifying PIN & releasing escrow:", error);
            toast.error("Failed to verify delivery PIN");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-md p-0 overflow-hidden rounded-3xl bg-white border border-slate-200 shadow-2xl">
                {/* Header */}
                <div className="bg-gradient-to-r from-emerald-600 to-teal-700 p-6 text-white shrink-0">
                    <div className="flex items-center justify-between mb-2">
                        <span className="p-1.5 rounded-xl bg-white/10 text-white">
                            <KeyRound className="w-5 h-5" />
                        </span>
                        <Badge className="bg-white/15 text-white border-white/20 font-mono text-[10px] font-bold">
                            #{order.id.slice(-6).toUpperCase()}
                        </Badge>
                    </div>
                    <DialogTitle className="text-xl font-black text-white tracking-tight">
                        Verify Delivery PIN
                    </DialogTitle>
                    <DialogDescription className="text-xs text-white/80 font-medium mt-1">
                        Enter the 4-digit code provided by {order.buyerName} to unlock your escrow payout.
                    </DialogDescription>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-5">
                    {/* Buyer & Payout summary */}
                    <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs shrink-0">
                                <User className="w-4 h-4" />
                            </div>
                            <div>
                                <p className="text-xs font-bold text-gray-900">{order.buyerName}</p>
                                <p className="text-[11px] text-gray-500">{order.buyerPhone}</p>
                            </div>
                        </div>

                        <div className="text-right">
                            <span className="text-[10px] uppercase font-bold text-emerald-800 block">Payout</span>
                            <span className="text-sm font-black text-gray-950">
                                ₦{payoutAmount.toLocaleString("en-NG")}
                            </span>
                        </div>
                    </div>

                    {/* PIN input */}
                    <div className="space-y-2 text-center py-2">
                        <label className="text-xs font-extrabold uppercase text-gray-600 tracking-wider block">
                            Enter 4-Digit Buyer PIN
                        </label>
                        <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={4}
                            autoFocus
                            placeholder="••••"
                            value={pin}
                            onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                            className="text-center font-mono text-2xl tracking-[0.5em] h-14 rounded-2xl font-black max-w-[200px] mx-auto border-2 border-emerald-300 focus:border-emerald-500 focus:ring-emerald-200"
                            required
                        />
                        <p className="text-[11px] text-gray-500">
                            The buyer receives this PIN upon order dispatch to confirm delivery in person.
                        </p>
                    </div>

                    {/* Escrow badge */}
                    <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-gray-600">
                        <Wallet className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Instant settlement into your Projob Provider Wallet balance.</span>
                    </div>

                    <DialogFooter className="pt-2 flex flex-col sm:flex-row gap-2">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={onClose}
                            disabled={submitting}
                            className="w-full sm:w-auto text-xs font-semibold rounded-xl"
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={submitting || pin.length < 4}
                            className="w-full sm:flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-10 rounded-xl cursor-pointer"
                        >
                            {submitting ? "Verifying..." : "Confirm PIN & Release Funds"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
};
