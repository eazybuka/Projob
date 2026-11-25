import { useEffect, useState } from "react";
import { httpsCallable } from "@/lib/callable";
import { functions } from "@/config/firebase";
import { BUYER_CANCEL_REASONS, type ProductOrder, formatDeadline } from "@easybuka/shared";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { toast } from "sonner";

interface CancelOrderModalProps {
    order: ProductOrder | null;
    /** "instant" cancels and refunds now; "request" asks the seller (spec 0009 lifecycle). */
    mode: "instant" | "request";
    onClose: () => void;
}

/** The buyer cancels an order, or asks the seller to once it's been accepted. */
export function CancelOrderModal({ order, mode, onClose }: CancelOrderModalProps) {
    const [reason, setReason] = useState<string>("changed_mind");
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        setReason("changed_mind");
        setNote("");
    }, [order?.id]);
    if (!order) return null;

    const paidBy = order.paymentMethod === "paystack" ? "card" : "wallet";
    const submit = async () => {
        setBusy(true);
        try {
            if (mode === "instant") {
                const result = await httpsCallable<object, { refunded: number; to: "card" | "wallet" }>(functions, "cancelProductOrder")({
                    orderId: order.id, reason, note: note.trim(),
                });
                const { refunded, to } = result.data;
                toast.success(
                    refunded > 0
                        ? to === "card"
                            ? `Order cancelled. ₦${refunded.toLocaleString("en-NG")} is on its way back to your card.`
                            : `Order cancelled. ₦${refunded.toLocaleString("en-NG")} is back in your wallet.`
                        : "Order cancelled."
                );
            } else {
                const result = await httpsCallable<object, { respondBy: number }>(functions, "requestOrderCancellation")({
                    orderId: order.id, reason, note: note.trim(),
                });
                toast.success(`Request sent. If the seller doesn't answer by ${formatDeadline(result.data.respondBy)}, the order is cancelled and refunded.`);
            }
            onClose();
        } catch (error) {
            console.error("Cancel failed:", error);
            toast.error((error as Error)?.message || "Couldn't cancel the order");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
            <DialogContent className="max-w-md rounded-3xl">
                <DialogHeader>
                    <DialogTitle>{mode === "instant" ? "Cancel this order?" : "Ask the seller to cancel?"}</DialogTitle>
                    <DialogDescription>
                        {mode === "instant"
                            ? `You'll get your money back in full, to your ${paidBy}${order.creditAmount ? ", and your EazyBuka credit too" : ""}.`
                            : "The seller has already accepted this order. They can approve your request, or ship it to keep the order. If they don't answer within 24 hours, it's cancelled and refunded."}
                    </DialogDescription>
                </DialogHeader>
                <RadioGroup value={reason} onValueChange={setReason} className="space-y-1.5">
                    {BUYER_CANCEL_REASONS.map((r) => (
                        <Label key={r.id} htmlFor={`cancel-${r.id}`} className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 cursor-pointer text-xs font-semibold">
                            <RadioGroupItem id={`cancel-${r.id}`} value={r.id} />
                            {r.label}
                        </Label>
                    ))}
                </RadioGroup>
                <div className="space-y-1.5">
                    <Label htmlFor="cancel-note" className="text-xs font-bold">Anything to add? (optional)</Label>
                    <Textarea id="cancel-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className="text-xs" />
                </div>
                <DialogFooter className="gap-2">
                    <Button variant="ghost" onClick={onClose} disabled={busy}>Keep my order</Button>
                    <Button onClick={submit} disabled={busy} className="bg-rose-600 hover:bg-rose-700 text-white font-bold">
                        {busy ? "Sending..." : mode === "instant" ? "Cancel and refund" : "Send request"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
