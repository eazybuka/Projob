import { useMemo, useState } from "react";
import { ShieldCheck, Star, Store, ThumbsUp } from "lucide-react";
import { type ReviewFilter, filterReviews, reviewPhotos } from "@/lib/marketplace/product-page";

/** A product review as stored in product_reviews (written by submitProductReview). */
export interface ProductReviewDoc {
    id: string;
    rating: number;
    title?: string;
    comment: string;
    images?: string[];
    buyerName?: string;
    buyerAvatar?: string;
    verifiedPurchase?: boolean;
    helpfulCount?: number;
    sellerReply?: { comment?: string };
    createdAt?: { toMillis?: () => number } | null;
}

const FIRST = 3;

interface ReviewsSectionProps {
    reviews: ProductReviewDoc[];
    loading: boolean;
    rating: number;
    reviewCount: number;
    onHelpful: (id: string) => void;
}

/**
 * Reviews inline on the page (spec 0009): customer photos first, then filters (with photos,
 * 5★…1★) and the newest reviews, with "See all". Only buyers whose delivery went through can review.
 */
export function ReviewsSection({ reviews, loading, rating, reviewCount, onHelpful }: ReviewsSectionProps) {
    const [filter, setFilter] = useState<ReviewFilter>("all");
    const [all, setAll] = useState(false);
    const [photo, setPhoto] = useState<string | null>(null);
    const photos = useMemo(() => reviewPhotos(reviews), [reviews]);
    const shown = useMemo(() => filterReviews(reviews, filter), [reviews, filter]);
    const counts = useMemo(() => {
        const c: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
        for (const r of reviews) c[Math.min(5, Math.max(1, Math.round(r.rating || 0)))]++;
        return c;
    }, [reviews]);
    const total = reviews.length || reviewCount;
    const chips: Array<{ id: ReviewFilter; label: string; n: number }> = [
        { id: "all", label: "All", n: reviews.length },
        { id: "photos", label: "With photos", n: filterReviews(reviews, "photos").length },
        ...[5, 4, 3, 2, 1].map((s) => ({ id: s as ReviewFilter, label: `${s}★`, n: counts[s] })),
    ];

    return (
        <section id="reviews" className="space-y-4 scroll-mt-20" aria-labelledby="reviews-title">
            <div className="flex items-end justify-between gap-3">
                <h2 id="reviews-title" className="font-black text-base text-gray-950">
                    Reviews {total > 0 && <span className="text-gray-500 font-bold">({total})</span>}
                </h2>
                {total > 0 && rating > 0 && (
                    <span className="flex items-center gap-1 text-sm font-black text-gray-950">
                        <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                        {rating.toFixed(1)}
                    </span>
                )}
            </div>

            {loading ? (
                <div className="space-y-3">
                    {[1, 2].map((i) => <div key={i} className="h-24 bg-slate-100 rounded-2xl animate-pulse" />)}
                </div>
            ) : reviews.length === 0 ? (
                <p className="text-xs text-gray-500 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                    No reviews yet. Only buyers whose order was delivered can review, so every review here is from a real purchase.
                </p>
            ) : (
                <>
                    {photos.length > 0 && (
                        <div className="flex gap-2 overflow-x-auto scrollbar-none -mx-3 px-3 sm:mx-0 sm:px-0" aria-label="Customer photos">
                            {photos.map((src) => (
                                <button key={src} type="button" onClick={() => setPhoto(src)} className="w-20 h-20 rounded-xl overflow-hidden border border-slate-200 shrink-0 cursor-zoom-in">
                                    <img src={src} alt="Customer photo" className="w-full h-full object-cover" loading="lazy" />
                                </button>
                            ))}
                        </div>
                    )}

                    <div className="flex gap-1.5 overflow-x-auto scrollbar-none" role="tablist" aria-label="Filter reviews">
                        {chips.map((c) => (
                            <button
                                key={String(c.id)}
                                type="button"
                                role="tab"
                                aria-selected={filter === c.id}
                                disabled={c.n === 0 && c.id !== "all"}
                                onClick={() => {
                                    setFilter(c.id);
                                    setAll(false);
                                }}
                                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                                    filter === c.id ? "bg-gray-950 text-white border-gray-950" : "bg-white text-gray-700 border-slate-200"
                                }`}
                            >
                                {c.label} ({c.n})
                            </button>
                        ))}
                    </div>

                    <ul className="space-y-3">
                        {(all ? shown : shown.slice(0, FIRST)).map((r) => (
                            <li key={r.id} className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <img
                                            src={r.buyerAvatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(r.buyerName || "Buyer")}&background=f1f5f9&color=0f172a&bold=true`}
                                            alt=""
                                            className="w-8 h-8 rounded-full object-cover border border-slate-200"
                                        />
                                        <div className="min-w-0">
                                            <p className="text-xs font-bold text-gray-950 truncate">{r.buyerName || "Verified buyer"}</p>
                                            <p className="text-[10px] text-gray-400">
                                                {r.createdAt?.toMillis ? new Date(r.createdAt.toMillis()).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : ""}
                                                {r.verifiedPurchase && (
                                                    <span className="ml-1.5 text-emerald-700 font-bold inline-flex items-center gap-0.5">
                                                        <ShieldCheck className="w-3 h-3" /> Verified purchase
                                                    </span>
                                                )}
                                            </p>
                                        </div>
                                    </div>
                                    <span className="flex text-amber-400 shrink-0" aria-label={`${r.rating} out of 5`}>
                                        {[1, 2, 3, 4, 5].map((s) => <Star key={s} className={`w-3.5 h-3.5 ${s <= r.rating ? "fill-current" : "text-gray-200"}`} />)}
                                    </span>
                                </div>
                                {r.title && <p className="font-extrabold text-xs text-gray-900">{r.title}</p>}
                                <p className="text-xs text-gray-700 leading-relaxed whitespace-pre-line">{r.comment}</p>
                                {r.images && r.images.length > 0 && (
                                    <div className="flex gap-2 flex-wrap">
                                        {r.images.map((src) => (
                                            <button key={src} type="button" onClick={() => setPhoto(src)} className="w-16 h-16 rounded-xl overflow-hidden border border-slate-200 cursor-zoom-in">
                                                <img src={src} alt="" className="w-full h-full object-cover" loading="lazy" />
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {r.sellerReply?.comment && (
                                    <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 text-xs ml-4">
                                        <p className="flex items-center gap-1 font-bold text-amber-950 text-[11px]">
                                            <Store className="w-3.5 h-3.5 text-amber-600" /> Seller's reply
                                        </p>
                                        <p className="text-gray-700">{r.sellerReply.comment}</p>
                                    </div>
                                )}
                                <button type="button" onClick={() => onHelpful(r.id)} className="flex items-center gap-1.5 text-[11px] text-gray-500 hover:text-gray-900 cursor-pointer">
                                    <ThumbsUp className="w-3.5 h-3.5" /> Helpful ({r.helpfulCount || 0})
                                </button>
                            </li>
                        ))}
                    </ul>
                    {shown.length > FIRST && (
                        <button
                            type="button"
                            onClick={() => setAll((a) => !a)}
                            className="w-full py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-gray-800 hover:bg-slate-50 cursor-pointer"
                        >
                            {all ? "Show fewer" : `See all ${shown.length} reviews`}
                        </button>
                    )}
                </>
            )}

            {photo && (
                <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => setPhoto(null)}>
                    <img src={photo} alt="Customer photo" className="max-w-full max-h-full object-contain" />
                </div>
            )}
        </section>
    );
}
