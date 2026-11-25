import { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import type { CourseEnrollment, EventOrder, ProductOrder } from "@easybuka/shared";
import type { Order } from "@/page/order/order.tsx";

// Product orders still moving towards the buyer (payment settled or legacy).
const ACTIVE_DELIVERY = ["order_placed", "confirmed", "processing", "dispatched", "delivery_claimed", "ready_for_pickup"];
const DEAD_PAYMENT = ["payment_failed", "awaiting_payment", "refunded"];
const ACTIVE_CONSULTATION = ["confirmed", "pending", "accepted", "service_started"];
const FINISHED_COURSE = ["completed", "certified", "passed"];

const DELIVERY_LABEL: Record<string, string> = {
    order_placed: "Order placed",
    confirmed: "Confirmed by seller",
    processing: "Being prepared",
    dispatched: "On its way to you",
    delivery_claimed: "Delivered: please confirm",
    ready_for_pickup: "Ready to collect",
};

type ConsultationOrder = Order & {
    consultationName?: string;
    expertiseType?: string;
    expertName?: string;
};

export type NextStepKind = "product" | "event" | "consultation" | "course";

export interface NextStep {
    id: string;
    kind: NextStepKind;
    title: string;
    detail: string;
    href: string;
    image?: string;
}

/** A dated commitment: a booked consultation or a scheduled course exam. */
export interface ScheduleItem {
    id: string;
    kind: "consultation" | "exam";
    title: string;
    subtitle: string;
    /** Parsed start, or null when the stored date isn't machine-readable. */
    date: Date | null;
    dateLabel: string;
    timeLabel: string;
    href: string;
}

export interface DashboardSummary {
    displayName: string;
    location: string | null;
    walletBalance: number | null;
    activeProductOrders: number;
    upcomingTickets: number;
    enrolledCourses: number;
    upcomingConsultations: number;
    nextSteps: NextStep[];
    /** Upcoming consultations and exams, soonest first. */
    schedule: ScheduleItem[];
    loading: boolean;
}

// Stored as "YYYY-MM-DD" (exams) or a free-form date string (consultations).
const parseDay = (value?: string): Date | null => {
    if (!value) return null;
    const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
    return isNaN(d.getTime()) ? null : d;
};

const startOfToday = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
};

const millis = (value: unknown): number => {
    const ts = value as { toMillis?: () => number } | undefined;
    return typeof ts?.toMillis === "function" ? ts.toMillis() : 0;
};

const formatEventDate = (iso: string): string => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "Date to be announced";
    return d.toLocaleString("en-NG", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
    });
};

/**
 * Live, per-user numbers for the dashboard: wallet, orders in flight, tickets,
 * courses and consultations, plus a short "what's next" list built from them.
 * Every listener is scoped to the signed-in user and unsubscribes on cleanup.
 */
export function useDashboardSummary(): DashboardSummary {
    const { user } = useAuth();
    const uid = user?.uid;

    const [profileName, setProfileName] = useState("");
    const [location, setLocation] = useState<string | null>(null);
    const [walletBalance, setWalletBalance] = useState<number | null>(null);
    const [productOrders, setProductOrders] = useState<ProductOrder[]>([]);
    const [eventOrders, setEventOrders] = useState<EventOrder[]>([]);
    const [enrollments, setEnrollments] = useState<CourseEnrollment[]>([]);
    const [consultations, setConsultations] = useState<ConsultationOrder[]>([]);
    const [loadedSources, setLoadedSources] = useState<Set<string>>(new Set());

    useEffect(() => {
        if (!uid) return;

        const markLoaded = (source: string) =>
            setLoadedSources((prev) => (prev.has(source) ? prev : new Set(prev).add(source)));

        const unsubs = [
            onSnapshot(doc(db, "users", uid), (snap) => {
                const data = snap.data();
                if (!data) return;
                setProfileName(data.fullName || data.name || data.displayName || "");
                const loc = data.city
                    ? `${data.city}${data.state ? `, ${data.state}` : ""}`
                    : data.address || data.location?.address;
                setLocation(typeof loc === "string" && loc ? loc : null);
            }, (err) => console.warn("Dashboard: user profile listener failed:", err)),

            onSnapshot(doc(db, "wallets", uid), (snap) => {
                setWalletBalance(snap.exists() ? Number(snap.data()?.balance) || 0 : 0);
            }, (err) => console.warn("Dashboard: wallet listener failed:", err)),

            // Active orders only: the dashboard shows nothing about delivered or cancelled ones,
            // and a long-time buyer's whole history would otherwise stream on every visit.
            onSnapshot(query(collection(db, "product_orders"), where("buyerId", "==", uid), where("deliveryStatus", "in", ACTIVE_DELIVERY)), (snap) => {
                setProductOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductOrder, "id">) })));
                markLoaded("products");
            }, (err) => {
                console.warn("Dashboard: product orders listener failed:", err);
                markLoaded("products");
            }),

            onSnapshot(query(collection(db, "eventOrders"), where("userId", "==", uid)), (snap) => {
                setEventOrders(snap.docs.map((d) => ({ ...(d.data() as EventOrder), id: d.id })));
                markLoaded("events");
            }, (err) => {
                console.warn("Dashboard: event orders listener failed:", err);
                markLoaded("events");
            }),

            onSnapshot(query(collection(db, "courseEnrollments"), where("userId", "==", uid)), (snap) => {
                setEnrollments(snap.docs.map((d) => ({ ...(d.data() as CourseEnrollment), id: d.id })));
                markLoaded("courses");
            }, (err) => {
                console.warn("Dashboard: course enrollments listener failed:", err);
                markLoaded("courses");
            }),

            onSnapshot(query(collection(db, "orders"), where("userId", "==", uid), where("orderStatus", "in", ACTIVE_CONSULTATION)), (snap) => {
                setConsultations(
                    snap.docs
                        .map((d) => ({ id: d.id, ...d.data() } as ConsultationOrder))
                        .filter((o) => o.orderType === "consultation")
                );
                markLoaded("consultations");
            }, (err) => {
                console.warn("Dashboard: orders listener failed:", err);
                markLoaded("consultations");
            }),
        ];

        return () => unsubs.forEach((unsub) => unsub());
    }, [uid]);

    return useMemo(() => {
        const now = Date.now();

        const activeProducts = productOrders
            .filter((o) => ACTIVE_DELIVERY.includes(o.deliveryStatus) && !DEAD_PAYMENT.includes(o.paymentStatus))
            // Parcels already on the road first, then newest.
            .sort((a, b) =>
                Number(b.deliveryStatus === "dispatched") - Number(a.deliveryStatus === "dispatched")
                || millis(b.createdAt) - millis(a.createdAt)
            );

        const upcomingEvents = eventOrders
            .filter((o) => ["paid", "free"].includes(o.paymentStatus) && Date.parse(o.eventStartDateTime) > now)
            .sort((a, b) => Date.parse(a.eventStartDateTime) - Date.parse(b.eventStartDateTime));

        const activeConsultations = consultations.filter((o) => ACTIVE_CONSULTATION.includes(o.orderStatus));

        const coursesInProgress = enrollments
            .filter((e) => !FINISHED_COURSE.includes(e.status || ""))
            .sort((a, b) => millis(b.enrolledAt) - millis(a.enrolledAt));

        const nextSteps: NextStep[] = [
            ...activeProducts.slice(0, 2).map((o): NextStep => {
                const first = o.items?.[0];
                const extra = (o.items?.length || 0) - 1;
                return {
                    id: `product-${o.id}`,
                    kind: "product",
                    title: `${first?.title || "Marketplace order"}${extra > 0 ? ` + ${extra} more` : ""}`,
                    detail: DELIVERY_LABEL[o.deliveryStatus] || "In progress",
                    href: `/order/product/${o.id}`,
                    image: first?.thumbnailUrl,
                };
            }),
            ...upcomingEvents.slice(0, 1).map((o): NextStep => ({
                id: `event-${o.id}`,
                kind: "event",
                title: o.eventTitle,
                detail: formatEventDate(o.eventStartDateTime),
                href: `/order/event/${o.id}`,
                image: o.eventBannerUrl,
            })),
            // Consultations live in the schedule below, not here.
            ...coursesInProgress.slice(0, 1).map((e): NextStep => {
                const done = e.progress?.completedLessonIds?.length || 0;
                return {
                    id: `course-${e.id}`,
                    kind: "course",
                    title: e.courseTitle,
                    detail: done > 0 ? `${done} lesson${done === 1 ? "" : "s"} completed` : "Start your first lesson",
                    href: `/courses/${e.courseId}/learn`,
                };
            }),
        ].slice(0, 4);

        const today = startOfToday();
        const schedule: ScheduleItem[] = [
            ...activeConsultations.map((o): ScheduleItem => {
                const date = parseDay(o.preferredDate);
                return {
                    id: `consultation-${o.id}`,
                    kind: "consultation",
                    title: o.consultationName || `${o.expertiseType || "Expert"} consultation`,
                    subtitle: o.expertName || o.providerName || "Field expert",
                    date,
                    dateLabel: date ? "" : o.preferredDate || "Date to be confirmed",
                    timeLabel: o.preferredTime || "",
                    href: `/order/consultation/${o.id}`,
                };
            }),
            ...enrollments
                .filter((e) => e.examSchedule?.status === "scheduled")
                .map((e): ScheduleItem => {
                    const date = parseDay(e.examSchedule.scheduledDate);
                    return {
                        id: `exam-${e.id}`,
                        kind: "exam",
                        title: `${e.courseTitle} exam`,
                        subtitle: "Certificate exam",
                        date,
                        dateLabel: date ? "" : e.examSchedule.scheduledDate || "Date to be confirmed",
                        timeLabel: e.examSchedule.scheduledTime || "",
                        href: `/courses/${e.courseId}/exam`,
                    };
                }),
        ]
            // Drop anything already in the past; undated items stay, listed last.
            .filter((item) => !item.date || item.date.getTime() >= today)
            .sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity))
            .slice(0, 5);

        const fallbackName = user?.displayName || user?.email?.split("@")[0] || "there";

        return {
            displayName: profileName || fallbackName,
            location,
            walletBalance,
            activeProductOrders: activeProducts.length,
            upcomingTickets: upcomingEvents.length,
            enrolledCourses: enrollments.length,
            upcomingConsultations: activeConsultations.length,
            nextSteps,
            schedule,
            loading: !!uid && loadedSources.size < 4,
        };
    }, [productOrders, eventOrders, consultations, enrollments, profileName, location, walletBalance, loadedSources, uid, user?.displayName, user?.email]);
}
