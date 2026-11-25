import React, { useEffect, useState } from "react";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { auth, functions, storage } from "@/config/firebase";
import { httpsCallable } from "@/lib/callable";
import { type ProductOrder, type ReturnSettingsView, RETURN_REASONS } from "@easybuka/shared";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Camera, X } from "lucide-react";
import { toast } from "sonner";
import { imageFilesError } from "@/lib/validation";
import { compressImage } from "@/lib/compress-image";

interface ReturnRequestModalProps {
    isOpen: boolean;
    onClose: () => void;
    order: ProductOrder;
    settings: ReturnSettingsView;
}

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

/**
 * Ask to return a delivered order (spec 0009 returns window): a reason, details and,
 * for a fault, at least one photo. The server decides what's allowed; this mirrors it.
 */
export const ReturnRequestModal: React.FC<ReturnRequestModalProps> = ({ isOpen, onClose, order, settings }) => {
    const allReturnable = order.items.every((i) => i.returnable !== false);
    const reasons = RETURN_REASONS.filter((r) => r.fault || (settings.changeOfMindAllowed && allReturnable));
    const [reason, setReason] = useState<string>(reasons[0]?.id || "damaged");
    const [details, setDetails] = useState("");
    const [images, setImages] = useState<string[]>([]);
    const [uploading, setUploading] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setReason(RETURN_REASONS[0].id);
            setDetails("");
            setImages([]);
        }
    }, [isOpen]);

    const fault = RETURN_REASONS.find((r) => r.id === reason)?.fault ?? true;
    const sellerShips = settings.returnShipping === "seller" || (settings.returnShipping === "seller_if_fault" && fault);
    const refund = fault ? order.totalAmount : order.totalAmount - (order.shippingFee || 0);

    const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        e.target.value = "";
        if (files.length === 0) return;
        if (images.length + files.length > 3) {
            toast.error("You can add up to 3 photos.");
            return;
        }
        const fileError = imageFilesError(files);
        if (fileError) {
            toast.error(fileError);
            return;
        }
        setUploading(true);
        try {
            const urls = await Promise.all(
                files.map(async (file) => {
                    const fileRef = ref(
                        storage,
                        `product_returns/${order.id}/${auth.currentUser?.uid}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.]/g, "_")}`
                    );
                    await uploadBytes(fileRef, await compressImage(file));
                    return getDownloadURL(fileRef);
                })
            );
            setImages((prev) => [...prev, ...urls]);
        } catch (error) {
            console.error("Error uploading return photo:", error);
            toast.error("Couldn't upload the photo. Please try again.");
        } finally {
            setUploading(false);
        }
    };

    const submit = async () => {
        if (fault && details.trim().length < 10) {
            toast.error("Describe the problem in a sentence or two.");
            return;
        }
        if (fault && images.length === 0) {
            toast.error("Add at least one photo of the problem.");
            return;
        }
        setSubmitting(true);
        try {
            await httpsCallable(functions, "requestOrderReturn")({ orderId: order.id, reason, details: details.trim(), images });
            toast.success("Return requested. The seller has been told.");
            onClose();
        } catch (error) {
            console.error("Error requesting return:", error);
            toast.error((error as Error)?.message || "Couldn't request the return");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-lg rounded-3xl">
                <DialogTitle className="font-black">Return this order</DialogTitle>
                <DialogDescription className="text-xs">
                    Your payment is still held, so you're refunded from it once the item is back with the seller.
                </DialogDescription>

                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label className="text-xs font-bold">Why are you returning it?</Label>
                        <div className="flex flex-wrap gap-2">
                            {reasons.map((r) => (
                                <button
                                    key={r.id}
                                    type="button"
                                    onClick={() => setReason(r.id)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                                        reason === r.id ? "bg-gray-950 text-white border-gray-950" : "bg-white text-gray-800 border-slate-200 hover:bg-slate-50"
                                    }`}
                                >
                                    {r.label}
                                </button>
                            ))}
                        </div>
                        {!allReturnable && settings.changeOfMindAllowed && (
                            <p className="text-[11px] text-gray-500">
                                Some items in this order can only be returned if they're faulty, wrong or not as described.
                            </p>
                        )}
                    </div>

                    <div className="space-y-1.5">
                        <Label htmlFor="return-details" className="text-xs font-bold">
                            What's wrong? {fault ? "" : "(optional)"}
                        </Label>
                        <Textarea
                            id="return-details"
                            value={details}
                            onChange={(e) => setDetails(e.target.value)}
                            maxLength={1000}
                            rows={3}
                            placeholder={fault ? "e.g. The drill's chuck is cracked and it won't hold a bit" : "Anything the seller should know"}
                            className="text-xs rounded-2xl"
                        />
                    </div>

                    <div className="space-y-1.5">
                        <Label className="text-xs font-bold">Photos {fault ? "(at least 1)" : "(optional)"}</Label>
                        <div className="flex flex-wrap gap-2">
                            {images.map((url, i) => (
                                <div key={url} className="relative">
                                    <img src={url} alt={`Return photo ${i + 1}`} className="w-16 h-16 rounded-xl object-cover border border-slate-200" />
                                    <button
                                        type="button"
                                        onClick={() => setImages((prev) => prev.filter((u) => u !== url))}
                                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-gray-950 text-white flex items-center justify-center cursor-pointer"
                                        aria-label="Remove photo"
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
                                </div>
                            ))}
                            {images.length < 3 && (
                                <label className="w-16 h-16 rounded-xl border border-dashed border-slate-300 flex items-center justify-center text-gray-500 cursor-pointer hover:bg-slate-50">
                                    <Camera className="w-5 h-5" />
                                    <input type="file" accept="image/*" multiple className="hidden" onChange={upload} disabled={uploading} />
                                </label>
                            )}
                        </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-gray-700 space-y-1">
                        <p>
                            <strong>Refund:</strong> {naira(refund)}
                            {fault ? " (everything you paid)" : order.shippingFee ? ` (the items; the ${naira(order.shippingFee)} delivery fee isn't refunded)` : ""}
                            {(order.creditAmount || 0) > 0 ? `, plus your ${naira(order.creditAmount || 0)} EazyBuka credit` : ""}.
                        </p>
                        <p>
                            <strong>Postage back:</strong>{" "}
                            {sellerShips ? `${order.providerName} arranges and pays for it.` : "you send it back at your own cost."}
                        </p>
                        <p>The seller has {settings.respondHours} hours to answer; if they don't, the return is accepted.</p>
                    </div>
                </div>

                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={onClose} className="rounded-xl text-xs font-bold">
                        Cancel
                    </Button>
                    <Button
                        onClick={submit}
                        disabled={submitting || uploading}
                        className="rounded-xl text-xs font-black bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950"
                    >
                        {uploading ? "Uploading…" : submitting ? "Sending…" : "Request return"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
