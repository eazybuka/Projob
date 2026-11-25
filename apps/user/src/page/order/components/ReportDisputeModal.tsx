import React, { useEffect, useState } from "react";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { auth, functions, storage } from "@/config/firebase";
import { httpsCallable } from "@/lib/callable";
import { type ProductOrder } from "@easybuka/shared";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
    AlertTriangle,
    ShieldAlert,
    Upload,
    X,
    CheckCircle2,
    PackageX,
    HelpCircle,
    Truck,
    Camera,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { imageFilesError } from "@/lib/validation";
import { compressImage } from "@/lib/compress-image";

const disputeDetailsSchema = z
    .string()
    .trim()
    .min(15, "Please provide a bit more detail (at least 15 characters) so support can assist you quickly.")
    .max(1000, "Keep the details under 1,000 characters");

interface ReportDisputeModalProps {
    isOpen: boolean;
    onClose: () => void;
    order: ProductOrder;
    onDisputeSubmitted?: () => void;
    /** Open on this category ("not_received" from the order page's "Not received" button). */
    initialCategory?: string;
}

const DISPUTE_CATEGORIES = [
    {
        id: "not_received",
        label: "Package Never Arrived / Driver No-Show",
        icon: Truck,
        desc: "Order marked delivered or driver never showed up at delivery address.",
    },
    {
        id: "damaged",
        label: "Received Damaged or Broken Item",
        icon: PackageX,
        desc: "Goods arrived cracked, broken, or spoiled during transit.",
    },
    {
        id: "wrong_item",
        label: "Wrong Item or Specification Delivered",
        icon: AlertTriangle,
        desc: "Color, size, model, or brand differs from what was ordered.",
    },
    {
        id: "missing_items",
        label: "Missing Items from the Package",
        icon: HelpCircle,
        desc: "Package was opened or partial quantity arrived.",
    },
    {
        id: "not_as_described",
        label: "Item Defective / Not Working as Described",
        icon: ShieldAlert,
        desc: "Hardware does not turn on, perform, or match listing specifications.",
    },
    {
        id: "other",
        label: "Other Issue / Unresolved Dispute",
        icon: HelpCircle,
        desc: "Any other problem requiring EazyBuka support intervention.",
    },
];

export const ReportDisputeModal: React.FC<ReportDisputeModalProps> = ({
    isOpen,
    onClose,
    order,
    onDisputeSubmitted,
    initialCategory,
}) => {
    const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || "damaged");
    useEffect(() => {
        if (isOpen) setSelectedCategory(initialCategory || "damaged");
    }, [isOpen, initialCategory]);
    const [details, setDetails] = useState<string>("");
    const [images, setImages] = useState<string[]>([]);
    const [uploadingImage, setUploadingImage] = useState<boolean>(false);
    const [submitting, setSubmitting] = useState<boolean>(false);

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;

        if (images.length + files.length > 3) {
            toast.error("You can upload up to 3 dispute evidence photos.");
            return;
        }
        const fileError = imageFilesError(Array.from(files));
        if (fileError) {
            toast.error(fileError);
            return;
        }

        setUploadingImage(true);
        try {
            const uploadPromises = Array.from(files).map(async (file) => {
                const fileRef = ref(
                    storage,
                    `product_disputes/${order.id}/${auth.currentUser?.uid}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.]/g, "_")}`
                );
                await uploadBytes(fileRef, await compressImage(file));
                return await getDownloadURL(fileRef);
            });

            const urls = await Promise.all(uploadPromises);
            setImages((prev) => [...prev, ...urls]);
            toast.success("Evidence photo uploaded");
        } catch (error) {
            console.error("Error uploading dispute image:", error);
            toast.error("Failed to upload evidence photo. Please try again.");
        } finally {
            setUploadingImage(false);
        }
    };

    const handleRemoveImage = (idxToRemove: number) => {
        setImages((prev) => prev.filter((_, i) => i !== idxToRemove));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        const parsedDetails = disputeDetailsSchema.safeParse(details);
        if (!parsedDetails.success) {
            toast.error(parsedDetails.error.issues[0].message);
            return;
        }

        const categoryObj = DISPUTE_CATEGORIES.find((c) => c.id === selectedCategory);

        setSubmitting(true);
        try {
            // The server freezes the order (no deadlines run) and alerts support (spec 0009).
            await httpsCallable(functions, "openProductOrderDispute")({
                orderId: order.id,
                category: selectedCategory,
                label: categoryObj?.label || selectedCategory,
                details: details.trim(),
                images,
            });

            toast.success("Dispute logged successfully. Escrow funds have been frozen and support has been alerted.");
            onDisputeSubmitted?.();
            onClose();
        } catch (error: any) {
            console.error("Error submitting dispute:", error);
            toast.error(error.message || "Failed to submit dispute. Please try again.");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-md sm:max-w-lg max-h-[92vh] flex flex-col p-0 overflow-hidden rounded-3xl bg-white border border-slate-200 shadow-2xl">
                {/* Header Banner */}
                <div className="bg-gradient-to-r from-rose-600 via-red-600 to-amber-600 p-5 sm:p-6 text-white shrink-0">
                    <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                            <span className="p-1.5 rounded-xl bg-white/15 text-white">
                                <ShieldAlert className="w-5 h-5" />
                            </span>
                            <span className="text-[11px] font-black uppercase tracking-wider">
                                EazyBuka Buyer Protection
                            </span>
                        </div>
                        <Badge className="bg-white/20 text-white border-white/20 font-mono text-[10px] font-bold">
                            #{order.orderNumber || order.id.slice(-6).toUpperCase()}
                        </Badge>
                    </div>

                    <DialogTitle className="text-xl font-black text-white tracking-tight">
                        Report an Issue / Dispute
                    </DialogTitle>
                    <DialogDescription className="text-xs text-white/90 font-medium mt-1">
                        Freezes your escrow funds immediately. The seller will not receive payment until this issue is satisfactorily resolved.
                    </DialogDescription>
                </div>

                {/* Form Body - Scrollable */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 overscroll-contain">
                    {/* Reason Category Pills */}
                    <div className="space-y-2">
                        <Label className="text-xs font-bold text-gray-700 block">
                            Select Reason for Dispute
                        </Label>
                        <div className="grid grid-cols-1 gap-2">
                            {DISPUTE_CATEGORIES.map((cat) => {
                                const isSelected = selectedCategory === cat.id;
                                const IconComponent = cat.icon;
                                return (
                                    <div
                                        key={cat.id}
                                        onClick={() => setSelectedCategory(cat.id)}
                                        className={`flex items-start gap-3 p-3 rounded-2xl border transition-all cursor-pointer ${
                                            isSelected
                                                ? "bg-rose-50/80 border-rose-400 ring-2 ring-rose-200"
                                                : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60"
                                        }`}
                                    >
                                        <div
                                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                                                isSelected
                                                    ? "bg-rose-600 text-white"
                                                    : "bg-slate-100 text-slate-600"
                                            }`}
                                        >
                                            <IconComponent className="w-4 h-4" />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className={`text-xs font-bold ${isSelected ? "text-rose-950" : "text-gray-900"}`}>
                                                {cat.label}
                                            </p>
                                            <p className="text-[11px] text-gray-500 mt-0.5">
                                                {cat.desc}
                                            </p>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Detailed Description */}
                    <div className="space-y-1.5">
                        <Label htmlFor="disputeDetails" className="text-xs font-bold text-gray-700 flex items-center justify-between">
                            <span>Explain what happened in detail</span>
                            <span className="text-[10px] text-gray-400 font-normal">Min 15 characters</span>
                        </Label>
                        <Textarea
                            id="disputeDetails"
                            placeholder="Please provide details of what is wrong (e.g. package arrived crushed, courier refused to hand over, seller dispatched wrong item model)..."
                            value={details}
                            onChange={(e) => setDetails(e.target.value)}
                            rows={3}
                            className="text-xs rounded-xl resize-none"
                            required
                        />
                    </div>

                    {/* Photo Evidence Attachments */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <Label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                                <Camera className="w-3.5 h-3.5 text-gray-500" />
                                <span>Attach Photo Evidence (Optional)</span>
                            </Label>
                            <span className="text-[10px] text-gray-400">{images.length}/3 photos</span>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                            {images.map((imgUrl, idx) => (
                                <div key={idx} className="relative w-16 h-16 rounded-xl border border-slate-200 overflow-hidden group">
                                    <img src={imgUrl} alt={`Evidence ${idx + 1}`} className="w-full h-full object-cover" />
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveImage(idx)}
                                        className="absolute top-1 right-1 bg-black/70 hover:bg-black text-white p-0.5 rounded-full transition-opacity"
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
                                </div>
                            ))}

                            {images.length < 3 && (
                                <label className="w-16 h-16 rounded-xl border-2 border-dashed border-slate-300 hover:border-rose-400 flex flex-col items-center justify-center text-gray-400 hover:text-rose-600 transition-colors cursor-pointer bg-slate-50">
                                    <Upload className="w-4 h-4" />
                                    <span className="text-[9px] font-bold mt-0.5">
                                        {uploadingImage ? "..." : "+ Photo"}
                                    </span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        className="hidden"
                                        onChange={handleImageUpload}
                                        disabled={uploadingImage}
                                    />
                                </label>
                            )}
                        </div>
                    </div>

                    {/* Protection Policy Notice */}
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200/90 text-xs text-amber-900 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                            <p className="font-bold">What happens next?</p>
                            <p className="text-[11px] text-amber-800/90 mt-0.5 leading-relaxed">
                                1. Payout to <strong>{order.providerName}</strong> is frozen.<br />
                                2. The seller is notified to provide a replacement, correct shipment, or refund.<br />
                                3. If unresolved within 48 hours, EazyBuka Admin steps in to execute a full wallet refund.
                            </p>
                        </div>
                    </div>

                    {/* Sticky Footer */}
                    <DialogFooter className="pt-3 pb-1 sticky bottom-0 bg-white/95 backdrop-blur-xs flex flex-col sm:flex-row gap-2 border-t border-slate-100 mt-2">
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
                            disabled={submitting || uploadingImage || details.trim().length < 15}
                            className="w-full sm:flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs h-10 rounded-xl cursor-pointer"
                        >
                            {submitting ? "Opening Dispute..." : "Submit Dispute & Freeze Escrow"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
};
