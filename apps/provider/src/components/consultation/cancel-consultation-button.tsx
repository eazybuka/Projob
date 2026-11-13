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

interface CancellationTerms {
    allowed: boolean;
    message: string;
    clientRefund: number;
}

/**
 * An expert cancelling a paid consultation before it starts. The client always gets a full
 * refund and the cancellation counts against the expert's reliability (cancelPaidConsultation).
 */
export function CancelConsultationButton({ orderId }: { orderId: string }) {
    const [open, setOpen] = useState(false);
    const [terms, setTerms] = useState<CancellationTerms | null>(null);
    const [cancelling, setCancelling] = useState(false);
    const [reason, setReason] = useState("");

    const openDialog = async () => {
        setOpen(true);
        setTerms(null);
        try {
            const fn = httpsCallable<{ orderId: string; preview: boolean }, CancellationTerms>(functions, "cancelPaidConsultation");
            setTerms((await fn({ orderId, preview: true })).data);
        } catch (err) {
            console.error("Cancellation preview failed:", err);
            toast.error("We couldn't check this booking. Please try again.");
            setOpen(false);
        }
    };

    const confirm = async () => {
        if (reason.trim().length < 5) {
            toast.error("Please tell the client why you're cancelling.");
            return;
        }
        try {
            setCancelling(true);
            const fn = httpsCallable<{ orderId: string; reason: string }, CancellationTerms>(functions, "cancelPaidConsultation");
            await fn({ orderId, reason: reason.trim().slice(0, 300) });
            toast.success("Consultation cancelled. The client has been refunded in full.");
            setOpen(false);
        } catch (err) {
            console.error("Cancellation failed:", err);
            toast.error((err as { message?: string })?.message || "We couldn't cancel this booking. Please try again.");
        } finally {
            setCancelling(false);
        }
    };

    return (
        <>
            <Button variant="outline" onClick={openDialog} className="rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold">
                <XCircle className="w-4 h-4 mr-1.5" /> Cancel consultation
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-w-md rounded-3xl p-6 text-start">
                    <DialogHeader>
                        <DialogTitle className="text-lg font-black text-slate-950">Cancel this consultation?</DialogTitle>
                        <DialogDescription className="text-xs text-slate-500">
                            The client gets a full refund and you won't be paid. Cancelling counts against your reliability, like a no-show.
                        </DialogDescription>
                    </DialogHeader>
                    {!terms && <p className="text-sm text-slate-500 my-4">Checking the booking…</p>}
                    {terms && !terms.allowed && <p className="text-sm text-rose-700 my-4">{terms.message}</p>}
                    {terms?.allowed && (
                        <Textarea
                            placeholder="Tell the client why (required)"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            rows={3}
                            maxLength={300}
                            className="rounded-xl text-xs my-3"
                        />
                    )}
                    <DialogFooter className="flex flex-col sm:flex-row gap-2">
                        <Button variant="outline" onClick={() => setOpen(false)} className="flex-1 rounded-xl text-xs font-bold">
                            Keep the booking
                        </Button>
                        {terms?.allowed && (
                            <Button onClick={confirm} disabled={cancelling} className="flex-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">
                                {cancelling ? "Cancelling…" : "Cancel and refund the client"}
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
