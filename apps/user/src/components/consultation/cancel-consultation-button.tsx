import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { toast } from "sonner";
import { XCircle } from "lucide-react";
import { functions } from "@/config/firebase";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

/** What cancelPaidConsultation says will happen (the server decides; this only shows it). */
interface CancellationTerms {
    allowed: boolean;
    message: string;
    tier?: "grace" | "free" | "late" | "en_route" | "by_expert";
    clientRefund: number;
    expertPayout: number;
    /** Paid by card, so the refund can go back to the card instead of the wallet. */
    cardRefundAvailable?: boolean;
}

type RefundTo = "wallet" | "card";

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

/**
 * "Cancel booking" for a paid consultation that hasn't started. Opening it asks the server
 * for the terms (full refund 24h+ ahead or within 30 minutes of paying, otherwise 75% back),
 * shows the refund, and cancels only when the client confirms.
 */
export function CancelConsultationButton({ orderId, totalAmount }: { orderId: string; totalAmount: number }) {
    const [open, setOpen] = useState(false);
    const [terms, setTerms] = useState<CancellationTerms | null>(null);
    const [loading, setLoading] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const [reason, setReason] = useState("");
    const [refundTo, setRefundTo] = useState<RefundTo>("wallet");

    const openDialog = async () => {
        setOpen(true);
        setTerms(null);
        setRefundTo("wallet");
        setLoading(true);
        try {
            const fn = httpsCallable<{ orderId: string; preview: boolean }, CancellationTerms>(functions, "cancelPaidConsultation");
            const res = await fn({ orderId, preview: true });
            setTerms(res.data);
        } catch (err) {
            console.error("Cancellation preview failed:", err);
            toast.error("We couldn't load the cancellation terms. Please try again.");
            setOpen(false);
        } finally {
            setLoading(false);
        }
    };

    const confirm = async () => {
        try {
            setCancelling(true);
            const fn = httpsCallable<{ orderId: string; reason: string; refundTo: RefundTo }, CancellationTerms>(functions, "cancelPaidConsultation");
            const res = await fn({ orderId, reason: reason.trim().slice(0, 300), refundTo });
            toast.success(refundTo === "card"
                ? `Booking cancelled. ${naira(res.data.clientRefund)} is on its way back to your card (usually 5–10 working days).`
                : `Booking cancelled. ${naira(res.data.clientRefund)} has been refunded to your wallet.`);
            setOpen(false);
        } catch (err) {
            console.error("Cancellation failed:", err);
            toast.error((err as { message?: string })?.message || "We couldn't cancel this booking. Please try again.");
        } finally {
            setCancelling(false);
        }
    };

    const charge = terms ? Math.max(0, totalAmount - terms.clientRefund) : 0;

    return (
        <>
            <Button variant="outline" onClick={openDialog} className="rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold">
                <XCircle className="w-4 h-4 mr-1.5" /> Cancel booking
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-w-md rounded-3xl p-6 text-start">
                    <DialogHeader>
                        <DialogTitle className="text-lg font-black text-slate-950">Cancel this consultation?</DialogTitle>
                        <DialogDescription className="text-xs text-slate-500">
                            Free up to 24 hours before the session, or within 30 minutes of booking if it's at least 3 hours away.
                            After that, 25% of the session price is kept for your expert's reserved time.
                        </DialogDescription>
                    </DialogHeader>

                    {loading && <p className="text-sm text-slate-500 my-4">Checking your refund…</p>}

                    {terms && !terms.allowed && <p className="text-sm text-rose-700 my-4">{terms.message}</p>}

                    {terms?.allowed && (
                        <>
                            <div className="space-y-2.5 my-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs">
                                <div className="flex justify-between text-slate-600">
                                    <span>You paid</span>
                                    <span className="font-bold text-slate-900">{naira(totalAmount)}</span>
                                </div>
                                {charge > 0 && (
                                    <div className="flex justify-between text-amber-800">
                                        <span>{terms.tier === "en_route" ? "Travel allowance to your expert" : "Late-cancellation charge"}</span>
                                        <span className="font-bold">- {naira(charge)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between text-emerald-700 font-black text-sm pt-1 border-t border-slate-200">
                                    <span>{refundTo === "card" ? "Refunded to your card" : "Refunded to your wallet"}</span>
                                    <span>{naira(terms.clientRefund)}</span>
                                </div>
                            </div>
                            <p className="text-xs text-slate-600">{terms.message}</p>
                            {terms.cardRefundAvailable && (
                                <fieldset className="mt-3 space-y-2">
                                    <legend className="text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Where should the refund go?</legend>
                                    {([
                                        ["wallet", "EazyBuka wallet", "Instant. Use it for your next booking."],
                                        ["card", "The card you paid with", "Usually 5–10 working days, depending on your bank."],
                                    ] as const).map(([value, label, hint]) => (
                                        <label
                                            key={value}
                                            className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer text-xs ${refundTo === value ? "border-emerald-500 bg-emerald-50" : "border-slate-200"}`}
                                        >
                                            <input
                                                type="radio"
                                                name="refundTo"
                                                value={value}
                                                checked={refundTo === value}
                                                onChange={() => setRefundTo(value)}
                                                className="mt-0.5 accent-emerald-600"
                                            />
                                            <span>
                                                <span className="block font-bold text-slate-900">{label}</span>
                                                <span className="block text-slate-500">{hint}</span>
                                            </span>
                                        </label>
                                    ))}
                                </fieldset>
                            )}
                            <Textarea
                                placeholder="Reason (optional)"
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                rows={2}
                                maxLength={300}
                                className="rounded-xl text-xs mt-2"
                            />
                        </>
                    )}

                    <DialogFooter className="mt-4 flex flex-col sm:flex-row gap-2">
                        <Button variant="outline" onClick={() => setOpen(false)} className="flex-1 rounded-xl text-xs font-bold">
                            Keep my booking
                        </Button>
                        {terms?.allowed && (
                            <Button onClick={confirm} disabled={cancelling} className="flex-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">
                                {cancelling ? "Cancelling…" : `Cancel and refund ${naira(terms.clientRefund)}${refundTo === "card" ? " to card" : ""}`}
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
