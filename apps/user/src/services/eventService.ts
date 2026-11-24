import {
    collection,
    doc,
    getDoc,
    getDocs,
    query,
    where,
    type DocumentData,
} from "firebase/firestore";
import { httpsCallable } from "@/lib/callable";
import { auth, db, functions } from "@/config/firebase";
import type { EventDocument, EventOrder, EventTicketPass } from "@easybuka/shared";

const EVENTS_COLLECTION = "events";
const ORDERS_COLLECTION = "eventOrders";
const TICKETS_COLLECTION = "eventTickets";
/** Statuses an event is visible in; must match the guest read rule in firestore.rules. */
const PUBLIC_EVENT_STATUSES = ["published", "Active"];

const toTime = (value?: string) => {
    const t = value ? new Date(value).getTime() : NaN;
    return Number.isNaN(t) ? null : t;
};

/**
 * True once an event is over: its end time (or start, if it has no end) is past.
 * Events with no usable date are treated as not ended.
 */
export const hasEventEnded = (event: Pick<EventDocument, "startDateTime" | "endDateTime">, now = Date.now()): boolean => {
    const end = toTime(event.endDateTime) ?? toTime(event.startDateTime);
    return end !== null && end < now;
};

/**
 * Shape a published event for the catalog, filling defaults for older
 * documents. Returns null for events without a title or not public.
 */
const toPublicEvent = (id: string, data: DocumentData): EventDocument | null => {
    const title = String(data.title || data.eventName || "").trim();
    if (!title || !PUBLIC_EVENT_STATUSES.includes(data.status)) return null;
    return {
        ...(data as EventDocument),
        id,
        title,
        bannerUrl: data.bannerUrl || data.eventBannerUrl || "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=800&q=60",
        ticketTiers: data.ticketTiers || [],
        totalCapacity: data.totalCapacity || Number(data.totalTicket) || 100,
        totalTicketsSold: data.totalTicketsSold || Number(data.ticketSoldCount) || 0,
        grossRevenue: data.grossRevenue || 0,
        eventType: data.eventType || "physical",
        category: data.category || "Business & Networking",
    };
};

/**
 * Fetch all published events for user catalog: upcoming first (soonest first),
 * then ended events (most recent first). Events without a title are skipped.
 */
export const getPublishedEvents = async (): Promise<EventDocument[]> => {
    try {
        // Filter on status in the query, not only in code: guests may read
        // published events only, and Firestore refuses a query whose filters
        // don't prove that (rules are not filters).
        const snap = await getDocs(
            query(collection(db, EVENTS_COLLECTION), where("status", "in", PUBLIC_EVENT_STATUSES))
        );
        const events = snap.docs
            .map((docSnap) => toPublicEvent(docSnap.id, docSnap.data()))
            .filter((e): e is EventDocument => e !== null);

        const now = Date.now();
        const start = (e: EventDocument) => toTime(e.startDateTime) ?? Number.MAX_SAFE_INTEGER;
        const upcoming = events.filter((e) => !hasEventEnded(e, now)).sort((a, b) => start(a) - start(b));
        const ended = events.filter((e) => hasEventEnded(e, now)).sort((a, b) => start(b) - start(a));
        return [...upcoming, ...ended];
    } catch (error) {
        console.error("Error fetching published events:", error);
        return [];
    }
};

/**
 * One provider's published events, in no particular order. The status filter
 * is in the query so guests may run it. Throws on failure.
 */
export const getProviderPublishedEvents = async (providerId: string): Promise<EventDocument[]> => {
    const snap = await getDocs(
        query(
            collection(db, EVENTS_COLLECTION),
            where("providerId", "==", providerId),
            where("status", "in", PUBLIC_EVENT_STATUSES)
        )
    );
    return snap.docs
        .map((docSnap) => toPublicEvent(docSnap.id, docSnap.data()))
        .filter((e): e is EventDocument => e !== null);
};

/**
 * Fetch a single event by ID
 */
export const getEventById = async (eventId: string): Promise<EventDocument | null> => {
    try {
        const docRef = doc(db, EVENTS_COLLECTION, eventId);
        const snap = await getDoc(docRef);
        if (!snap.exists()) return null;

        const data = snap.data() as any;
        return {
            ...data,
            id: snap.id,
            title: data.title || data.eventName || "Untitled Event",
            bannerUrl: data.bannerUrl || data.eventBannerUrl || "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=800&q=60",
            ticketTiers: data.ticketTiers || [],
            totalCapacity: data.totalCapacity || Number(data.totalTicket) || 100,
            totalTicketsSold: data.totalTicketsSold || Number(data.ticketSoldCount) || 0,
            grossRevenue: data.grossRevenue || 0,
            eventType: data.eventType || "physical",
            category: data.category || "Business & Networking",
        };
    } catch (error) {
        console.error("Error fetching event details:", error);
        return null;
    }
};

export interface EventAccess {
    joinUrl: string;
    instructions: string;
    platform: string;
}

/**
 * The meeting link and joining instructions of an online event. Only ticket
 * holders (and the organiser) get them: they aren't on the public event doc.
 */
export const getEventAccess = async (eventId: string): Promise<EventAccess> => {
    const fn = httpsCallable<{ eventId: string }, EventAccess>(functions, "getEventAccess");
    const { data } = await fn({ eventId });
    return data;
};

/**
 * Initialize payment via Paystack for paid tickets
 */
export const initializeTicketPayment = async (
    eventId: string,
    selectedTiers: { tierId: string; quantity: number }[],
    email: string,
    attendeeDetails?: { name: string; phone?: string; email?: string }
): Promise<{ authorization_url: string; reference: string }> => {
    try {
        const initFn = httpsCallable(functions, "initializeTicketPayment");
        const origin = window.location.origin;
        const res: any = await initFn({
            eventId,
            selectedTiers,
            email,
            origin,
            attendeeDetails,
        });
        return res.data;
    } catch (error: any) {
        console.error("Error initializing ticket payment:", error);
        throw error;
    }
};

/**
 * Verify Paystack ticket payment
 */
export const verifyTicketPayment = async (
    reference: string
): Promise<{ success: boolean; orderId: string; eventId: string }> => {
    try {
        const verifyFn = httpsCallable(functions, "verifyTicketPayment");
        const res: any = await verifyFn({ reference });
        return res.data;
    } catch (error: any) {
        console.error("Error verifying ticket payment:", error);
        throw error;
    }
};

/**
 * Claim free tickets
 */
export const claimFreeTicket = async (
    eventId: string,
    tierId: string,
    quantity: number,
    attendeeDetails: { name: string; phone?: string; email?: string }
): Promise<{ success: boolean; orderId: string; eventId: string }> => {
    try {
        const claimFn = httpsCallable(functions, "claimFreeTicket");
        const res: any = await claimFn({
            eventId,
            tierId,
            quantity,
            attendeeDetails,
        });
        return res.data;
    } catch (error: any) {
        console.error("Error claiming free ticket:", error);
        throw error;
    }
};

/**
 * Fetch tickets purchased by user
 */
export const getUserTickets = async (userId: string): Promise<EventTicketPass[]> => {
    try {
        const q = query(
            collection(db, TICKETS_COLLECTION),
            where("userId", "==", userId)
        );
        const snap = await getDocs(q);
        const tickets: EventTicketPass[] = [];

        snap.forEach((d) => {
            tickets.push({
                id: d.id,
                ...d.data(),
            } as EventTicketPass);
        });

        return tickets;
    } catch (error) {
        console.error("Error fetching user tickets:", error);
        return [];
    }
};

/**
 * Fetch all ticket passes for a given orderId
 */
export const getTicketsByOrderId = async (orderId: string): Promise<EventTicketPass[]> => {
    try {
        // Rules let a buyer read only their own tickets, so the query must filter on userId.
        const q = query(
            collection(db, TICKETS_COLLECTION),
            where("orderId", "==", orderId),
            where("userId", "==", auth.currentUser?.uid || "")
        );
        const snap = await getDocs(q);
        const tickets: EventTicketPass[] = [];
        snap.forEach((docSnap) => {
            tickets.push({
                id: docSnap.id,
                ...docSnap.data(),
            } as EventTicketPass);
        });

        if (tickets.length > 0) {
            return tickets;
        }

        // Fallback: Check if order exists in eventOrders collection
        // Refused when the order isn't the buyer's or doesn't exist (the id may be a ticket id or code).
        const orderSnap = await getDoc(doc(db, ORDERS_COLLECTION, orderId)).catch(() => null);
        if (orderSnap?.exists()) {
            const orderData = orderSnap.data() as any;
            const items = orderData.items || [];
            const fallbackTickets: EventTicketPass[] = [];

            let idx = 1;
            for (const item of items) {
                const qty = item.quantity || 1;
                for (let k = 0; k < qty; k++) {
                    const ticketId = `TKT_${orderId}_${idx++}`;
                    fallbackTickets.push({
                        id: ticketId,
                        orderId,
                        eventId: orderData.eventId,
                        eventTitle: orderData.eventTitle || "Event",
                        eventBannerUrl: orderData.eventBannerUrl || "",
                        eventStartDateTime: orderData.eventStartDateTime || "",
                        venueDisplay: orderData.venueDisplay || "Venue TBA",
                        providerId: orderData.providerId || "",
                        userId: orderData.userId || "",
                        attendeeName: orderData.userName || "Guest",
                        attendeeEmail: orderData.userEmail || "",
                        tierId: item.tierId || "",
                        tierName: item.tierName || "General Admission",
                        pricePaid: item.unitPrice || 0,
                        ticketCode: `${(orderData.eventId || "EVT").substring(0, 4).toUpperCase()}-PASS-${idx - 1}`,
                        qrPayload: JSON.stringify({
                            ticketId,
                            orderId,
                            eventId: orderData.eventId,
                            userId: orderData.userId,
                        }),
                        status: "valid",
                        createdAt: orderData.createdAt,
                    } as EventTicketPass);
                }
            }

            if (fallbackTickets.length > 0) {
                return fallbackTickets;
            }
        }

        return [];
    } catch (error) {
        console.error("Error fetching tickets by orderId:", error);
        return [];
    }
};

/**
 * Fetch a single ticket pass by ID, orderId, or ticketCode
 */
export const getTicketPassById = async (ticketId: string): Promise<EventTicketPass | null> => {
    try {
        // 1. Check direct doc in eventTickets
        // Rules deny reading a ticket that isn't yours, or one that doesn't exist, so a
        // refused read just means "not a ticket id": go on to the order and code lookups.
        const docRef = doc(db, TICKETS_COLLECTION, ticketId);
        const snap = await getDoc(docRef).catch(() => null);
        if (snap?.exists()) {
            return {
                id: snap.id,
                ...snap.data(),
            } as EventTicketPass;
        }

        // 2. Check if ticketId is an orderId
        const tickets = await getTicketsByOrderId(ticketId);
        if (tickets.length > 0) {
            return tickets[0];
        }

        // 3. Check by ticketCode
        const codeQuery = query(
            collection(db, TICKETS_COLLECTION),
            where("ticketCode", "==", ticketId),
            where("userId", "==", auth.currentUser?.uid || "")
        );
        const codeSnap = await getDocs(codeQuery);
        if (!codeSnap.empty) {
            const first = codeSnap.docs[0];
            return {
                id: first.id,
                ...first.data(),
            } as EventTicketPass;
        }

        return null;
    } catch (error) {
        console.error("Error fetching ticket pass:", error);
        return null;
    }
};

/**
 * Fetch user's event order by ID
 */
export const getEventOrderById = async (orderId: string): Promise<EventOrder | null> => {
    try {
        const docRef = doc(db, ORDERS_COLLECTION, orderId);
        const snap = await getDoc(docRef);
        if (snap.exists()) {
            return {
                id: snap.id,
                ...snap.data(),
            } as EventOrder;
        }
        return null;
    } catch (error) {
        console.error("Error fetching event order:", error);
        return null;
    }
};
