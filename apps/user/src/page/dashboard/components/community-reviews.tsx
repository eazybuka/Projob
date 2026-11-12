import { useEffect, useRef, useState } from "react";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import Autoplay from "embla-carousel-autoplay";
import { Quote, Star } from "lucide-react";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import {
    Carousel,
    CarouselContent,
    CarouselItem,
    CarouselNext,
    CarouselPrevious,
} from "@/components/ui/carousel";
import { SectionHeader } from "./dashboard-section";

interface ReviewItem {
    id: string;
    name: string;
    role: string;
    avatar: string;
    rating: number;
    comment: string;
    date: string;
}

const avatarFor = (name: string) =>
    `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=FFDB58&color=000`;

const formatDate = (value: unknown): string => {
    const ts = value as { toDate?: () => Date } | undefined;
    return typeof ts?.toDate === "function"
        ? ts.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
        : "Recently";
};

const stars = (value: unknown): number => {
    const n = Number(value);
    return n >= 1 && n <= 5 ? Math.round(n) : 0;
};

/**
 * Real feedback from customers: past client reviews, marketplace buyers,
 * consultation clients and the user's own reviewed orders. Service names are
 * kept out of the labels while on-demand services are paused.
 */
export function CommunityReviews() {
    const { user } = useAuth();
    const [reviews, setReviews] = useState<ReviewItem[]>([]);
    const [loading, setLoading] = useState(true);
    const autoplay = useRef(Autoplay({ delay: 4000 }));

    useEffect(() => {
        let cancelled = false;

        const load = async () => {
            const list: ReviewItem[] = [];

            // Service reviews are readable only when signed in (services are paused
            // for launch, so guests aren't let into that collection).
            if (user?.uid) {
                try {
                    const snap = await getDocs(query(collection(db, "reviews"), limit(20)));
                    snap.forEach((d) => {
                        const data = d.data();
                        const raw = data.review || data.comment;
                        const comment = typeof raw === "string" ? raw.trim() : "";
                        const name = data.userName || data.clientName || "Verified client";
                        if (!comment) return;
                        list.push({
                            id: `review-${d.id}`,
                            name,
                            role: "Verified client",
                            avatar: data.userProfileImage || data.userAvatar || avatarFor(name),
                            rating: stars(data.rating),
                            comment,
                            date: formatDate(data.createdAt),
                        });
                    });
                } catch (err) {
                    console.warn("Dashboard: could not load reviews:", err);
                }
            }

            try {
                const snap = await getDocs(query(collection(db, "product_reviews"), limit(12)));
                snap.forEach((d) => {
                    const data = d.data();
                    const comment = typeof data.comment === "string" ? data.comment.trim() : "";
                    const name = data.buyerName || "Verified buyer";
                    if (!comment) return;
                    list.push({
                        id: `product-${d.id}`,
                        name,
                        role: "Verified buyer",
                        avatar: data.buyerAvatar || avatarFor(name),
                        rating: stars(data.rating),
                        comment,
                        date: formatDate(data.createdAt),
                    });
                });
            } catch (err) {
                console.warn("Dashboard: could not load product reviews:", err);
            }

            try {
                const snap = await getDocs(query(collection(db, "consultationReviews"), limit(12)));
                snap.forEach((d) => {
                    const data = d.data();
                    const raw = data.comment || data.review;
                    const comment = typeof raw === "string" ? raw.trim() : "";
                    const name = data.userName || "Verified client";
                    if (!comment) return;
                    list.push({
                        id: `consultation-${d.id}`,
                        name,
                        role: data.category || data.expertiseType || "Consultation client",
                        avatar: data.userProfileImage || avatarFor(name),
                        rating: stars(data.rating),
                        comment,
                        date: formatDate(data.createdAt),
                    });
                });
            } catch (err) {
                console.warn("Dashboard: could not load consultation reviews:", err);
            }

            // Top up with the user's own reviewed orders when there's little public feedback yet.
            if (list.length < 5 && user?.uid) {
                try {
                    const snap = await getDocs(query(collection(db, "orders"), where("userId", "==", user.uid), limit(10)));
                    snap.forEach((d) => {
                        const data = d.data();
                        const comment = typeof data.review === "string" ? data.review.trim() : "";
                        const name = data.userName || "Verified client";
                        if (!comment) return;
                        list.push({
                            id: `order-${d.id}`,
                            name,
                            role: "Verified client",
                            avatar: avatarFor(name),
                            rating: stars(data.rating || data.serviceRating),
                            comment,
                            date: formatDate(data.ratedAt || data.createdAt),
                        });
                    });
                } catch (err) {
                    console.warn("Dashboard: could not load order reviews:", err);
                }
            }

            if (!cancelled) {
                setReviews(list);
                setLoading(false);
            }
        };

        load();
        return () => {
            cancelled = true;
        };
    }, [user?.uid]);

    if (loading) return null;

    if (reviews.length === 0) {
        return (
            <section aria-labelledby="reviews-title">
                <SectionHeader id="reviews-title" title="What people are saying" />
                <div className="rounded-2xl border border-dashed border-amber-200 bg-amber-50/30 p-8 text-center">
                    <p className="text-base font-semibold text-foreground">No community reviews yet</p>
                    <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                        Feedback from customers who complete orders, consultations and courses will show up here.
                    </p>
                </div>
            </section>
        );
    }

    return (
        <section aria-labelledby="reviews-title">
            <SectionHeader id="reviews-title" title="What people are saying" />
            <Carousel
                plugins={[autoplay.current]}
                className="w-full"
                onMouseEnter={autoplay.current.stop}
                onMouseLeave={autoplay.current.reset}
                opts={{ align: "start", loop: reviews.length > 3 }}
            >
                <CarouselContent className="-ml-3 md:-ml-4">
                    {reviews.map((review) => (
                        <CarouselItem key={review.id} className="pl-3 md:basis-1/2 md:pl-4 lg:basis-1/3">
                            <figure className="flex h-full min-h-[220px] flex-col rounded-2xl border border-border bg-card p-5">
                                <div className="flex items-center justify-between">
                                    {review.rating > 0 ? (
                                        <div className="flex gap-0.5" aria-label={`${review.rating} out of 5 stars`}>
                                            {[1, 2, 3, 4, 5].map((n) => (
                                                <Star
                                                    key={n}
                                                    className={`h-4 w-4 ${n <= review.rating ? "fill-yellow-400 text-yellow-400" : "fill-muted text-muted"}`}
                                                    aria-hidden
                                                />
                                            ))}
                                        </div>
                                    ) : (
                                        <span />
                                    )}
                                    <Quote className="h-5 w-5 text-amber-300" aria-hidden />
                                </div>
                                <blockquote className="mt-3 flex-1 text-sm leading-relaxed text-foreground/90 line-clamp-4">
                                    "{review.comment}"
                                </blockquote>
                                <figcaption className="mt-4 flex items-center gap-3 border-t border-border pt-4">
                                    <img src={review.avatar} alt="" className="h-9 w-9 rounded-full object-cover ring-2 ring-amber-200" />
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-semibold text-foreground">{review.name}</p>
                                        <p className="truncate text-[11px] text-muted-foreground">{review.role} · {review.date}</p>
                                    </div>
                                </figcaption>
                            </figure>
                        </CarouselItem>
                    ))}
                </CarouselContent>
                <div className="mt-5 flex justify-center gap-2">
                    <CarouselPrevious className="static translate-y-0 hover:bg-amber-100 hover:text-amber-700" />
                    <CarouselNext className="static translate-y-0 hover:bg-amber-100 hover:text-amber-700" />
                </div>
            </Carousel>
        </section>
    );
}
