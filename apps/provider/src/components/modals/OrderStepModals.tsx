import React, { useEffect, useState } from "react";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { httpsCallable } from "@/lib/callable";
import { auth, functions, storage } from "@/config/firebase";
import { DECLINE_REASONS, type ProductOrder, formatDeadline, timeLeft } from "@easybuka/shared";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Camera, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { imageFilesError } from "@/lib/validation";
import { compressImage } from "@/lib/compress-image";

// Order steps a seller takes from the orders page (spec 0009 lifecycle). Each one is a server
// call: the server checks the order, sets the next deadline and tells the buyer.

interface StepModalProps {
    order: ProductOrder | null;
    onClose: () => void;
}

/** Decline a paid order, with a reason. The buyer is refunded in full. */
export function DeclineOrderModal({ order, onClose }: StepModalProps) {
    const [reason, setReason] = useState<string>("out_of_stock");
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        setReason("out_of_stock");
        setNote("");
    }, [order?.id]);
    if (!order) return null;

    const submit = async () => {
        setBusy(true);
        try {
            await httpsCallable(functions, "declineProductOrder")({ orderId: order.id, reason, note: note.trim() });
            toast.success("Order declined. The buyer has been refunded.");
            onClose();
        } catch (error) {
            console.error("Decline failed:", error);
            toast.error((error as Error)?.message || "Couldn't decline the order");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
            <DialogContent className="max-w-md rounded-3xl">
                <DialogHeader>
                    <DialogTitle>Decline order #{order.orderNumber}?</DialogTitle>
                    <DialogDescription>
                        The buyer gets a full refund straight away. Declined orders count towards your cancellation rate, which buyers can see.
                    </DialogDescription>
                </DialogHeader>
                <RadioGroup value={reason} onValueChange={setReason} className="space-y-2">
                    {DECLINE_REASONS.map((r) => (
                        <Label
                            key={r.id}
                            htmlFor={`decline-${r.id}`}
                            className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer has-[[data-state=checked]]:border-amber-500 has-[[data-state=checked]]:bg-amber-50"
                        >
                            <RadioGroupItem id={`decline-${r.id}`} value={r.id} className="mt-0.5" />
                            <span className="text-xs">
                                <span className="font-bold text-gray-900 block">{r.label}</span>
                                {"hint" in r && <span className="text-gray-500">{r.hint}</span>}
                            </span>
                        </Label>
                    ))}
                </RadioGroup>
                <div className="space-y-1.5">
                    <Label htmlFor="decline-note" className="text-xs font-bold">Note for the buyer (optional)</Label>
                    <Textarea id="decline-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className="text-xs" />
                </div>
                <DialogFooter className="gap-2">
                    <Button variant="ghost" onClick={onClose} disabled={busy}>Keep the order</Button>
                    <Button onClick={submit} disabled={busy} className="bg-rose-600 hover:bg-rose-700 text-white font-bold">
                        {busy ? "Declining..." : "Decline and refund"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export type NoteStep = "delivered" | "failed" | "ready" | "approve_cancel" | "accept_return" | "refuse_return" | "return_received" | "return_problem";

const STEP_COPY: Record<NoteStep, { title: string; body: (o: ProductOrder) => string; noteLabel: string; noteRequired: boolean; cta: string; fn: string; done: string }> = {
    delivered: {
        title: "Mark as delivered",
        body: () =>
            "Tell the buyer it's been handed over. They have 72 hours to confirm or report a problem; after that the order completes and you're paid. A photo of the handover protects you if they say it never came.",
        noteLabel: "Note (optional), e.g. who received it",
        noteRequired: false,
        cta: "Mark delivered",
        fn: "markOrderDeliveryClaimed",
        done: "Marked delivered. The buyer has 72 hours to confirm.",
    },
    failed: {
        title: "Delivery attempt failed",
        body: () =>
            "Record what happened so the buyer can sort it out. After the second failed attempt the order is cancelled: the buyer gets the items refunded and you keep the delivery fee.",
        noteLabel: "What happened?",
        noteRequired: true,
        cta: "Record failed attempt",
        fn: "recordFailedDelivery",
        done: "Failed attempt recorded. The buyer has been told.",
    },
    ready: {
        title: "Ready for pickup",
        body: () => "The buyer is told the order is ready and has 7 days to collect it. Take their delivery PIN when they collect.",
        noteLabel: "Pickup note (optional), e.g. opening hours or where to ask",
        noteRequired: false,
        cta: "Mark ready",
        fn: "markReadyForPickup",
        done: "The buyer has been told it's ready to collect.",
    },
    approve_cancel: {
        title: "Approve the cancellation?",
        body: (o) =>
            `The buyer asked to cancel (${o.cancellationRequest?.reason?.toLowerCase() || "no reason given"}${o.cancellationRequest?.note ? `: "${o.cancellationRequest.note}"` : ""}). ` +
            "Approving refunds them in full and doesn't count against you. To keep the order, close this and ship it with tracking instead.",
        noteLabel: "",
        noteRequired: false,
        cta: "Approve and refund",
        fn: "respondToCancellation",
        done: "Cancellation approved. The buyer has been refunded.",
    },
    // Returns window (spec 0009 Phase 3)
    accept_return: {
        title: "Accept the return",
        body: (o) =>
            `The buyer is returning it: ${o.returnRequest?.label?.toLowerCase() || "no reason given"}. ` +
            (o.returnRequest?.shippedBy === "seller"
                ? "You arrange and pay for collecting it. "
                : "They send it back at their cost. ") +
            "Once it's back with you, confirm it arrived and they're refunded " +
            (o.returnRequest?.fault ? "in full." : "for the items; you keep the delivery fee."),
        noteLabel: "Where to send it, or how you'll collect it (optional)",
        noteRequired: false,
        cta: "Accept return",
        fn: "respondToReturn",
        done: "Return accepted. The buyer has been told how to send it back.",
    },
    refuse_return: {
        title: "Refuse the return",
        body: () => "EazyBuka support will look at the buyer's photos and your reason, then decide. Your payment stays held until they do.",
        noteLabel: "Why are you refusing? Support reads this",
        noteRequired: true,
        cta: "Refuse and send to support",
        fn: "respondToReturn",
        done: "Sent to EazyBuka support. They'll contact you both.",
    },
    return_received: {
        title: "Did the item come back?",
        body: (o) =>
            "Confirm only once you have it. The buyer is refunded " +
            (o.returnRequest?.fault ? "in full now." : "for the items now, and you keep the delivery fee.") +
            " If something's wrong with what came back, report a problem instead.",
        noteLabel: "",
        noteRequired: false,
        cta: "Yes, refund the buyer",
        fn: "confirmReturnReceived",
        done: "Return complete. The buyer has been refunded.",
    },
    return_problem: {
        title: "Problem with the returned item",
        body: () => "For example: it's not the item you sent, it's been damaged since, or nothing arrived. EazyBuka support decides; your payment stays held.",
        noteLabel: "What's wrong?",
        noteRequired: true,
        cta: "Send to support",
        fn: "reportReturnProblem",
        done: "Sent to EazyBuka support. They'll contact you both.",
    },
};

/** Steps that can carry one photo, and the Storage folder each one goes in. */
const PHOTO_FOLDER: Partial<Record<NoteStep, string>> = { delivered: "product_delivery", return_problem: "product_returns" };

/** One order step that takes a note (and, for "delivered", an optional photo). */
export function OrderNoteModal({ order, step, onClose }: StepModalProps & { step: NoteStep | null }) {
    const [note, setNote] = useState("");
    const [photo, setPhoto] = useState<string | null>(null);
    const [uploading, setUploading] = useState(false);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        setNote("");
        setPhoto(null);
    }, [order?.id, step]);
    if (!order || !step) return null;
    const copy = STEP_COPY[step];

    const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        const problem = imageFilesError([file]);
        if (problem) {
            toast.error(problem);
            return;
        }
        setUploading(true);
        try {
            const fileRef = ref(storage, `${PHOTO_FOLDER[step] || "product_delivery"}/${order.id}/${auth.currentUser?.uid}/${Date.now()}.jpg`);
            await uploadBytes(fileRef, await compressImage(file));
            setPhoto(await getDownloadURL(fileRef));
        } catch (error) {
            console.error("Delivery photo upload failed:", error);
            toast.error("Couldn't upload the photo. Try again.");
        } finally {
            setUploading(false);
        }
    };

    const submit = async () => {
        const minNote = step === "failed" ? 3 : 10;
        if (copy.noteRequired && note.trim().length < minNote) {
            toast.error(step === "failed" ? "Say what happened" : "Explain in a sentence or two");
            return;
        }
        setBusy(true);
        try {
            const data: Record<string, unknown> = { orderId: order.id };
            if (step === "approve_cancel") data.approve = true;
            else if (step !== "return_received") data.note = note.trim();
            if (step === "accept_return") data.accept = true;
            if (step === "refuse_return") data.accept = false;
            if (step === "delivered" && photo) data.photoUrl = photo;
            if (step === "return_problem" && photo) data.images = [photo];
            const result = await httpsCallable<Record<string, unknown>, { cancelled?: boolean }>(functions, copy.fn)(data);
            toast.success(step === "failed" && result.data.cancelled ? "That was the last attempt: the order is cancelled and you keep the delivery fee." : copy.done);
            onClose();
        } catch (error) {
            console.error(`${copy.fn} failed:`, error);
            toast.error((error as Error)?.message || "Something went wrong. Try again.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
            <DialogContent className="max-w-md rounded-3xl">
                <DialogHeader>
                    <DialogTitle>{copy.title}</DialogTitle>
                    <DialogDescription>{copy.body(order)}</DialogDescription>
                </DialogHeader>
                {step === "failed" && (order.failedAttempts || 0) > 0 && (
                    <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                        This will be attempt {(order.failedAttempts || 0) + 1}. If it's the last one allowed, the order is cancelled now.
                    </p>
                )}
                {copy.noteLabel && (
                    <div className="space-y-1.5">
                        <Label htmlFor="step-note" className="text-xs font-bold">{copy.noteLabel}</Label>
                        <Textarea id="step-note" rows={2} maxLength={step === "failed" || step === "delivered" || step === "ready" ? 300 : 500} value={note} onChange={(e) => setNote(e.target.value)} className="text-xs" />
                    </div>
                )}
                {PHOTO_FOLDER[step] && (
                    <div className="space-y-1.5">
                        <Label className="text-xs font-bold">{step === "delivered" ? "Handover photo (optional)" : "Photo (optional)"}</Label>
                        {photo ? (
                            <div className="relative w-28 h-28">
                                <img src={photo} alt="Handover" className="w-28 h-28 rounded-xl object-cover border border-slate-200" />
                                <button
                                    type="button"
                                    onClick={() => setPhoto(null)}
                                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-gray-900 text-white flex items-center justify-center cursor-pointer"
                                    aria-label="Remove photo"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        ) : (
                            <label className="flex items-center justify-center gap-2 h-20 rounded-xl border-2 border-dashed border-slate-300 text-xs font-bold text-gray-600 cursor-pointer hover:bg-slate-50">
                                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                                {uploading ? "Uploading..." : "Take or choose a photo"}
                                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={upload} disabled={uploading} />
                            </label>
                        )}
                    </div>
                )}
                <DialogFooter className="gap-2">
                    <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
                    <Button onClick={submit} disabled={busy || uploading} className="bg-gray-950 hover:bg-black text-white font-bold">
                        {busy ? "Saving..." : copy.cta}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** A deadline with the time left, refreshed every minute. Red once it's close or past. */
export function DeadlineChip({ label, at }: { label: string; at: number }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(id);
    }, []);
    const left = at - now;
    const tone = left <= 0 ? "bg-rose-600 text-white" : left < 3 * 3600_000 ? "bg-rose-100 text-rose-800" : "bg-slate-100 text-slate-700";
    const words = left <= 0 ? "overdue" : `${timeLeft(at, now)} left`;
    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${tone}`} title={formatDeadline(at)}>
            {label} {formatDeadline(at)} · {words}
        </span>
    );
}
