import { useEffect, useMemo, useState } from "react";
import {
    collection,
    doc,
    getDoc,
    getDocs,
    limit,
    onSnapshot,
    orderBy,
    query,
    where,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import type { CourseDocument, EventDocument, Product } from "@easybuka/shared";
import { getProviderCourses } from "@/services/courseService";
import { getProviderPublishedEvents, hasEventEnded } from "@/services/eventService";
import {
    isPublicExpert,
    resolveProviderIdentity,
    splitEvents,
    type ProviderIdentity,
    type PublicExpert,
    type PublicProfileRecord,
} from "@/lib/provider-profile";

export interface ConsultationReview {
    id: string;
    userName: string;
    rating: number;
    comment: string;
    expertiseType: string;
    createdAt: Date | null;
}

export interface ProviderProfileData {
    identity: ProviderIdentity;
    /** The expert profile, only when verified with a live field. */
    expert: PublicExpert | null;
    products: Product[];
    courses: CourseDocument[];
    upcomingEvents: EventDocument[];
    pastEvents: EventDocument[];
    reviews: ConsultationReview[];
    loading: boolean;
}

const REVIEW_LIMIT = 10;

/**
 * Everything public about one provider, from the documents guests may read:
 * the verified expert profile, active products (live), published courses and
 * events, and consultation reviews. Each source loads and fails on its own, so
 * one refused query doesn't blank the page.
 */
export function useProviderProfile(providerId: string | undefined): ProviderProfileData {
    const [record, setRecord] = useState<PublicProfileRecord | null>(null);
    const [expert, setExpert] = useState<PublicExpert | null>(null);
    const [products, setProducts] = useState<Product[]>([]);
    const [courses, setCourses] = useState<CourseDocument[]>([]);
    const [events, setEvents] = useState<EventDocument[]>([]);
    const [reviews, setReviews] = useState<ConsultationReview[]>([]);
    const [pending, setPending] = useState(0);

    useEffect(() => {
        setRecord(null);
        setExpert(null);
        setProducts([]);
        setCourses([]);
        setEvents([]);
        setReviews([]);
        if (!providerId) {
            setPending(0);
            return;
        }

        let active = true;
        // Record, expert, courses, events, reviews, products.
        setPending(6);
        const settle = () => {
            if (active) setPending((n) => Math.max(0, n - 1));
        };
        // Products are live and settle on their first snapshot.
        let productsSettled = false;
        const settleProducts = () => {
            if (productsSettled) return;
            productsSettled = true;
            settle();
        };

        // The server-kept public record (public; missing for providers the
        // backfill hasn't reached, which just means "use the fallbacks").
        getDoc(doc(db, "publicProfiles", providerId))
            .then((snap) => {
                if (active && snap.exists()) setRecord(snap.data() as PublicProfileRecord);
            })
            .catch((err) => console.error("Error loading public profile:", err))
            .finally(settle);

        // A guest may read only verified experts; anything else is refused,
        // which here just means "not an expert".
        getDoc(doc(db, "field-experts", providerId))
            .then((snap) => {
                if (active && snap.exists()) setExpert({ id: snap.id, ...(snap.data() as Omit<PublicExpert, "id">) });
            })
            .catch((err) => {
                if (err?.code !== "permission-denied") console.error("Error loading expert profile:", err);
            })
            .finally(settle);

        getProviderCourses(providerId)
            .then((list) => active && setCourses(list))
            .catch((err) => console.error("Error loading provider courses:", err))
            .finally(settle);

        getProviderPublishedEvents(providerId)
            .then((list) => active && setEvents(list))
            .catch((err) => console.error("Error loading provider events:", err))
            .finally(settle);

        getDocs(
            query(
                collection(db, "consultationReviews"),
                where("expertId", "==", providerId),
                orderBy("createdAt", "desc"),
                limit(REVIEW_LIMIT)
            )
        )
            .then((snap) => {
                if (!active) return;
                setReviews(
                    snap.docs.map((d) => {
                        const data = d.data();
                        return {
                            id: d.id,
                            userName: data.userName || "Anonymous",
                            rating: Number(data.rating) || 0,
                            comment: data.comment || "",
                            expertiseType: data.expertiseType || "",
                            createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
                        };
                    })
                );
            })
            .catch((err) => console.error("Error loading consultation reviews:", err))
            .finally(settle);

        const unsubProducts = onSnapshot(
            query(
                collection(db, "products"),
                where("providerId", "==", providerId),
                where("status", "in", ["active", "out_of_stock"])
            ),
            (snap) => {
                if (!active) return;
                setProducts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) })));
                settleProducts();
            },
            (err) => {
                console.error("Error loading provider products:", err);
                settleProducts();
            }
        );

        return () => {
            active = false;
            unsubProducts();
        };
    }, [providerId]);

    const shownExpert = isPublicExpert(expert) ? expert : null;

    const identity = useMemo(
        () => resolveProviderIdentity({ record, expert: shownExpert, products, courses, events }),
        [record, shownExpert, products, courses, events]
    );

    const { upcoming, past } = useMemo(() => splitEvents(events, (e) => hasEventEnded(e)), [events]);

    return {
        identity,
        expert: shownExpert,
        products,
        courses,
        upcomingEvents: upcoming,
        pastEvents: past,
        reviews,
        loading: pending > 0,
    };
}
