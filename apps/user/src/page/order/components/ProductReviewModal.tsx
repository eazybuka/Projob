import React, { useState } from "react";
import {
    collection,
    addDoc,
    serverTimestamp,
    doc,
    runTransaction,
    updateDoc,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { type ProductOrder, type ProductOrderItem } from "@easybuka/shared";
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
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Star, Upload, CheckCircle2, ShieldCheck, Image as ImageIcon, X } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { fieldErrors, imageFilesError } from "@/lib/validation";

const reviewSchema = z.object({
    rating: z.number().int().min(1, "Choose a star rating").max(5),
    headline: z.string().trim().max(100, "Headline must be at most 100 characters"),
    comment: z.string().trim().min(10, "Please share a brief comment (at least 10 characters)").max(1000, "Comment must be at most 1,000 characters"),
});

interface ProductReviewModalProps {
    isOpen: boolean;
    onClose: () => void;
    order: ProductOrder;
    initialProductId?: string;
    onReviewSubmitted?: () => void;
}

const RATING_LABELS: Record<number, string> = {
    1: "Poor — Did not meet expectations",
    2: "Fair — Below expectations",
    3: "Good — Satisfactory quality",
    4: "Very Good — Highly recommended",
    5: "Exceptional — Outstanding quality!",
};

export const ProductReviewModal: React.FC<ProductReviewModalProps> = ({
    isOpen,
    onClose,
    order,
    initialProductId,
    onReviewSubmitted,
}) => {
    const { user } = useAuth();

    const [selectedProductId, setSelectedProductId] = useState<string>(
        initialProductId || order.items[0]?.productId || ""
    );
    const [rating, setRating] = useState<number>(5);
    const [hoverRating, setHoverRating] = useState<number>(0);
    const [headline, setHeadline] = useState<string>("");
    const [comment, setComment] = useState<string>("");
    const [images, setImages] = useState<string[]>([]);
    const [uploadingImage, setUploadingImage] = useState<boolean>(false);
    const [submitting, setSubmitting] = useState<boolean>(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    const selectedItem = order.items.find((i) => i.productId === selectedProductId) || order.items[0];

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;

        if (images.length + files.length > 3) {
            toast.error("You can upload a maximum of 3 review photos.");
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
                    `product_reviews/${order.id}/${user?.uid}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.]/g, "_")}`
                );
                await uploadBytes(fileRef, file);
                return await getDownloadURL(fileRef);
            });

            const uploadedUrls = await Promise.all(uploadPromises);
            setImages((prev) => [...prev, ...uploadedUrls]);
            toast.success("Photos attached successfully");
        } catch (error) {
            console.error("Error uploading review image:", error);
            toast.error("Failed to upload image. Please try again.");
        } finally {
            setUploadingImage(false);
        }
    };

    const handleRemoveImage = (indexToRemove: number) => {
        setImages((prev) => prev.filter((_, idx) => idx !== indexToRemove));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user) {
            toast.error("You must be logged in to submit a review.");
            return;
        }
        const parsed = reviewSchema.safeParse({ rating, headline, comment });
        if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            toast.error(parsed.error.issues[0]?.message || "Please check your review");
            return;
        }
        setErrors({});
        if (!selectedItem) {
            toast.error("Please select a product to review.");
            return;
        }

        setSubmitting(true);
        try {
            // 1. Create document in product_reviews
            const reviewData = {
                productId: selectedItem.productId,
                productTitle: selectedItem.title,
                orderId: order.id,
                orderNumber: order.orderNumber,
                buyerId: user.uid,
                buyerName: user.displayName || order.buyerName || "Verified Buyer",
                buyerAvatar: user.photoURL || null,
                rating,
                title: headline.trim() || RATING_LABELS[rating] || "Verified Review",
                comment: comment.trim(),
                images,
                helpfulCount: 0,
                verifiedPurchase: true,
                createdAt: serverTimestamp(),
            };

            await addDoc(collection(db, "product_reviews"), reviewData);

            // 2. Transaction to update product running average rating and reviewCount
            const prodRef = doc(db, "products", selectedItem.productId);
            await runTransaction(db, async (txn) => {
                const prodSnap = await txn.get(prodRef);
                if (prodSnap.exists()) {
                    const prodData = prodSnap.data();
                    const currentCount = prodData.reviewCount || 0;
                    const currentRating = prodData.rating || 5.0;

                    const newCount = currentCount + 1;
                    const newRating = Number((((currentRating * currentCount) + rating) / newCount).toFixed(1));

                    txn.update(prodRef, {
                        rating: newRating,
                        reviewCount: newCount,
                        updatedAt: serverTimestamp(),
                    });
                }
            });

            // 3. Mark reviewed on the order record
            try {
                await updateDoc(doc(db, "product_orders", order.id), {
                    [`reviewedItems.${selectedItem.productId}`]: true,
                    updatedAt: serverTimestamp(),
                });
            } catch (err) {
                // Non-blocking update
                console.warn("Could not flag order review status:", err);
            }

            toast.success("Thank you! Your verified review has been published.");
            onReviewSubmitted?.();
            onClose();
        } catch (error: any) {
            console.error("Failed to submit review:", error);
            toast.error(error.message || "Failed to submit review");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-md sm:max-w-lg max-h-[90vh] flex flex-col p-0 overflow-hidden rounded-3xl bg-white border border-slate-200 shadow-2xl">
                {/* Header Banner */}
                <div className="bg-gradient-to-r from-amber-500 via-amber-400 to-[#FFDB58] p-5 sm:p-6 text-gray-950 shrink-0">
                    <div className="flex items-center gap-2 mb-1.5">
                        <span className="p-1 rounded-lg bg-black/10 text-gray-950">
                            <ShieldCheck className="w-4 h-4" />
                        </span>
                        <span className="text-[11px] font-extrabold uppercase tracking-wider">
                            Verified Purchase Review
                        </span>
                    </div>
                    <DialogTitle className="text-xl font-black text-gray-950 tracking-tight">
                        Rate Your Experience
                    </DialogTitle>
                    <DialogDescription className="text-xs text-gray-900/80 font-medium mt-1">
                        Your honest feedback directly helps other buyers and rewards top-performing hardware providers.
                    </DialogDescription>
                </div>

                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 sm:space-y-5 overscroll-contain">
                    {/* Item Selector (if multiple items in order) */}
                    {order.items.length > 1 && (
                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-gray-700">Choose Item to Review</Label>
                            <div className="grid grid-cols-1 gap-2 max-h-36 overflow-y-auto pr-1">
                                {order.items.map((item) => (
                                    <div
                                        key={item.productId}
                                        onClick={() => setSelectedProductId(item.productId)}
                                        className={`flex items-center gap-3 p-2.5 rounded-xl border transition-all cursor-pointer ${
                                            selectedProductId === item.productId
                                                ? "border-amber-400 bg-amber-50/60 ring-2 ring-amber-300"
                                                : "border-slate-200 hover:border-slate-300 bg-slate-50/50"
                                        }`}
                                    >
                                        <img
                                            src={item.thumbnailUrl || "/placeholder-product.png"}
                                            alt={item.title}
                                            className="w-10 h-10 object-cover rounded-lg shrink-0 border border-slate-200"
                                        />
                                        <div className="flex-1 min-w-0">
                                            <p className="text-xs font-bold text-gray-900 truncate">{item.title}</p>
                                            <p className="text-[11px] text-gray-500">Qty: {item.quantity}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Single Item Thumbnail Display */}
                    {selectedItem && (
                        <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                            <img
                                src={selectedItem.thumbnailUrl || "/placeholder-product.png"}
                                alt={selectedItem.title}
                                className="w-12 h-12 object-cover rounded-xl border border-slate-200 shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                                <h4 className="text-xs font-bold text-gray-900 truncate">{selectedItem.title}</h4>
                                <p className="text-[11px] text-gray-500 font-medium">Sold by {order.providerName}</p>
                            </div>
                        </div>
                    )}

                    {/* Star Rating Interactive Selector */}
                    <div className="space-y-2 text-center py-2 bg-amber-50/40 rounded-2xl border border-amber-100/80">
                        <Label className="text-xs font-extrabold uppercase text-gray-600 tracking-wider">
                            Overall Star Rating
                        </Label>
                        <div className="flex items-center justify-center gap-2">
                            {[1, 2, 3, 4, 5].map((star) => {
                                const activeStar = (hoverRating || rating) >= star;
                                return (
                                    <button
                                        key={star}
                                        type="button"
                                        onMouseEnter={() => setHoverRating(star)}
                                        onMouseLeave={() => setHoverRating(0)}
                                        onClick={() => setRating(star)}
                                        className="p-1 text-amber-400 hover:scale-115 transition-transform cursor-pointer focus:outline-hidden"
                                    >
                                        <Star
                                            className={`w-7 h-7 sm:w-8 sm:h-8 transition-colors ${
                                                activeStar ? "fill-amber-400 text-amber-400" : "text-gray-300 fill-transparent"
                                            }`}
                                        />
                                    </button>
                                );
                            })}
                        </div>
                        <p className="text-xs font-bold text-amber-900 min-h-[18px]">
                            {RATING_LABELS[hoverRating || rating]}
                        </p>
                    </div>

                    {/* Headline */}
                    <div className="space-y-1.5">
                        <Label htmlFor="reviewHeadline" className="text-xs font-bold text-gray-700">
                            Headline / Title (Optional)
                        </Label>
                        <Input
                            id="reviewHeadline"
                            placeholder="e.g. Excellent build quality, prompt delivery!"
                            value={headline}
                            onChange={(e) => setHeadline(e.target.value)}
                            className="text-xs h-10 rounded-xl"
                            maxLength={80}
                        />
                        {errors.headline && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.headline}</p>}
                    </div>

                    {/* Comment */}
                    <div className="space-y-1.5">
                        <Label htmlFor="reviewComment" className="text-xs font-bold text-gray-700 flex items-center justify-between">
                            <span>Written Review</span>
                            <span className="text-[10px] text-gray-400 font-normal">Required</span>
                        </Label>
                        <Textarea
                            id="reviewComment"
                            placeholder="Describe what you liked, condition upon arrival, and how well it worked for your project..."
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            rows={3}
                            className="text-xs rounded-xl resize-none"
                            required
                        />
                        {errors.comment && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.comment}</p>}
                    </div>

                    {/* Photo Attachments */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <Label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                                <ImageIcon className="w-3.5 h-3.5 text-gray-500" />
                                <span>Add Real Photos (Max 3)</span>
                            </Label>
                            <span className="text-[10px] text-gray-400">{images.length}/3 attached</span>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                            {images.map((imgUrl, idx) => (
                                <div key={idx} className="relative w-14 h-14 rounded-xl border border-slate-200 overflow-hidden group">
                                    <img src={imgUrl} alt={`Upload ${idx + 1}`} className="w-full h-full object-cover" />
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
                                <label className="w-14 h-14 rounded-xl border-2 border-dashed border-slate-300 hover:border-amber-400 flex flex-col items-center justify-center text-gray-400 hover:text-amber-600 transition-colors cursor-pointer bg-slate-50">
                                    <Upload className="w-4 h-4" />
                                    <span className="text-[9px] font-bold mt-0.5">
                                        {uploadingImage ? "..." : "+ Add"}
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
                            disabled={submitting || uploadingImage}
                            className="w-full sm:flex-1 bg-gray-950 hover:bg-black text-white font-bold text-xs h-10 rounded-xl cursor-pointer"
                        >
                            {submitting ? "Publishing Review..." : "Submit Verified Review"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
};
