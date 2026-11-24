import {
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    query,
    where,
    serverTimestamp,
    runTransaction,
    writeBatch,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { httpsCallable } from "@/lib/callable";
import { db, storage, functions, auth } from "@/config/firebase";
import type { EventDocument, TicketTier } from "@easybuka/shared";
import { compressImage } from "@/lib/compress-image";

const EVENTS_COLLECTION = "events";

/**
 * Upload an event banner to Firebase Storage
 */
export const uploadEventBanner = async (file: File, providerId: string): Promise<string> => {
    try {
        const storageRef = ref(storage, `events/${providerId}/${Date.now()}_${file.name}`);
        const snapshot = await uploadBytes(storageRef, await compressImage(file));
        return await getDownloadURL(snapshot.ref);
    } catch (error) {
        console.error("Error uploading event banner:", error);
        throw error;
    }
};

/**
 * Create a new event
 */
export const createEvent = async (
    eventData: Partial<EventDocument>,
    bannerFile?: File | null
): Promise<string> => {
    try {
        const currentUid = eventData.providerId || auth.currentUser?.uid || "";
        if (!currentUid) {
            throw new Error("You must be logged in as a provider to create an event.");
        }

        const eventRef = doc(collection(db, EVENTS_COLLECTION));
        const eventId = eventRef.id;

        let bannerUrl = eventData.bannerUrl || "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1200&q=80";
        if (bannerFile) {
            try {
                bannerUrl = await uploadEventBanner(bannerFile, currentUid);
            } catch (bannerErr) {
                console.warn("Banner upload error, falling back to default:", bannerErr);
            }
        }

        const totalCapacity = (eventData.ticketTiers || []).reduce(
            (sum, t) => sum + (Number(t.totalStock) || 0),
            0
        );

        // Ensure remainingStock matches totalStock on creation
        const preparedTiers: TicketTier[] = (eventData.ticketTiers || []).map((t, idx) => ({
            ...t,
            id: t.id || `tier_${eventId}_${idx + 1}`,
            remainingStock: Number(t.totalStock) || 0,
        }));

        const newEvent: any = {
            id: eventId,
            providerId: currentUid,
            userId: currentUid, // Dual compatibility with all Firestore rules & legacy schemas
            creator: {
                creatorId: currentUid,
                creatorName: eventData.providerName || "Event Host",
                creatorEmail: eventData.providerEmail || "",
            },
            providerName: eventData.providerName || "Event Host",
            providerAvatar: eventData.providerAvatar || "",
            providerEmail: eventData.providerEmail || "",
            providerPhone: eventData.providerPhone || "",
            title: eventData.title || "Untitled Event",
            category: eventData.category || "Other",
            description: eventData.description || "",
            bannerUrl,
            eventType: eventData.eventType || "physical",
            venueName: eventData.venueName || "",
            venueAddress: eventData.venueAddress || "",
            venueCity: eventData.venueCity || "",
            venueState: eventData.venueState || "",
            virtualPlatform: eventData.virtualPlatform,
            // The meeting link and instructions go in private/access below: this
            // doc is readable by anyone signed in, ticket holders get them from getEventAccess.
            startDateTime: eventData.startDateTime || new Date().toISOString(),
            endDateTime: eventData.endDateTime || new Date().toISOString(),
            timezone: eventData.timezone || "Africa/Lagos",
            ticketTiers: preparedTiers,
            totalCapacity,
            totalTicketsSold: 0,
            grossRevenue: 0,
            // New events wait for admin review; firestore.rules refuses any other starting status.
            status: "pending_approval",
            refundPolicy: eventData.refundPolicy || "flexible_48h",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
        };

        const joinUrl = (eventData.virtualJoinUrl || "").trim();
        const instructions = (eventData.virtualInstructions || "").trim();
        if (newEvent.eventType === "virtual" && (joinUrl || instructions)) {
            // One batch, so an event is never saved without its link.
            const batch = writeBatch(db);
            batch.set(eventRef, newEvent);
            batch.set(doc(db, EVENTS_COLLECTION, eventId, "private", "access"), {
                virtualJoinUrl: joinUrl,
                virtualInstructions: instructions,
                updatedAt: serverTimestamp(),
            });
            await batch.commit();
        } else {
            await setDoc(eventRef, newEvent);
        }
        return eventId;
    } catch (error) {
        console.error("Error creating event:", error);
        throw error;
    }
};

/**
 * Fetch all events for a given provider
 */
export const getProviderEvents = async (providerId: string): Promise<EventDocument[]> => {
    try {
        // Query by providerId (or legacy userId)
        const q1 = query(
            collection(db, EVENTS_COLLECTION),
            where("providerId", "==", providerId)
        );
        const snap = await getDocs(q1);
        const events: EventDocument[] = [];

        snap.forEach((docSnap) => {
            const data = docSnap.data() as any;
            events.push({
                ...data,
                id: docSnap.id,
                title: data.title || data.eventName || "Untitled Event",
                bannerUrl: data.bannerUrl || data.eventBannerUrl || "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1200&q=80",
                ticketTiers: data.ticketTiers || [],
                totalCapacity: data.totalCapacity || Number(data.totalTicket) || 100,
                totalTicketsSold: data.totalTicketsSold || Number(data.ticketSoldCount) || 0,
                grossRevenue: data.grossRevenue || 0,
            });
        });

        // Also check if legacy userId matches
        if (events.length === 0) {
            const q2 = query(
                collection(db, EVENTS_COLLECTION),
                where("userId", "==", providerId)
            );
            const snap2 = await getDocs(q2);
            snap2.forEach((docSnap) => {
                const data = docSnap.data() as any;
                events.push({
                    ...data,
                    id: docSnap.id,
                    title: data.title || data.eventName || "Untitled Event",
                    bannerUrl: data.bannerUrl || data.eventBannerUrl || "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1200&q=80",
                    ticketTiers: data.ticketTiers || [],
                    totalCapacity: data.totalCapacity || Number(data.totalTicket) || 100,
                    totalTicketsSold: data.totalTicketsSold || Number(data.ticketSoldCount) || 0,
                    grossRevenue: data.grossRevenue || 0,
                });
            });
        }

        return events;
    } catch (error) {
        console.error("Error fetching provider events:", error);
        return [];
    }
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
            bannerUrl: data.bannerUrl || data.eventBannerUrl || "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1200&q=80",
            ticketTiers: data.ticketTiers || [],
            totalCapacity: data.totalCapacity || Number(data.totalTicket) || 100,
            totalTicketsSold: data.totalTicketsSold || Number(data.ticketSoldCount) || 0,
            grossRevenue: data.grossRevenue || 0,
        };
    } catch (error) {
        console.error("Error fetching event details:", error);
        return null;
    }
};

/**
 * Update an existing event
 */
export const updateEvent = async (
    eventId: string,
    updateData: Partial<EventDocument>
): Promise<void> => {
    try {
        const docRef = doc(db, EVENTS_COLLECTION, eventId);
        await updateDoc(docRef, {
            ...updateData,
            updatedAt: serverTimestamp(),
        });
    } catch (error) {
        console.error("Error updating event:", error);
        throw error;
    }
};

/**
 * Delete an event
 */
export const deleteEvent = async (eventId: string): Promise<void> => {
    try {
        await deleteDoc(doc(db, EVENTS_COLLECTION, eventId));
    } catch (error) {
        console.error("Error deleting event:", error);
        throw error;
    }
};

/**
 * Fetch attendees for an event
 */
export const getEventAttendees = async (eventId: string): Promise<any[]> => {
    try {
        const attendeesRef = collection(db, EVENTS_COLLECTION, eventId, "attendees");
        const snap = await getDocs(attendeesRef);
        const attendees: any[] = [];

        snap.forEach((d) => {
            attendees.push({
                id: d.id,
                ...d.data(),
            });
        });

        // If subcollection empty, also query top-level eventTickets
        if (attendees.length === 0) {
            // Rules only let an organiser read their own events' tickets, so the query must say so.
            const ticketsQ = query(
                collection(db, "eventTickets"),
                where("eventId", "==", eventId),
                where("providerId", "==", auth.currentUser?.uid || "")
            );
            const ticketsSnap = await getDocs(ticketsQ);
            ticketsSnap.forEach((tDoc) => {
                const tData = tDoc.data();
                attendees.push({
                    id: tDoc.id,
                    ticketId: tDoc.id,
                    buyerName: tData.attendeeName,
                    attendeeName: tData.attendeeName,
                    email: tData.attendeeEmail,
                    tierName: tData.tierName,
                    amount: tData.pricePaid,
                    quantity: 1,
                    status: tData.status,
                    checkedIn: tData.status === "checked_in",
                    createdAt: tData.createdAt,
                });
            });
        }

        return attendees;
    } catch (error) {
        console.error("Error fetching event attendees:", error);
        return [];
    }
};

/**
 * Validate and check in an attendee via scanned code
 */
export const checkInAttendee = async (
    eventId: string,
    scannedCode: string
): Promise<{
    success: boolean;
    resultCode: "VALID" | "ALREADY_CHECKED_IN" | "INVALID_TICKET" | "WRONG_EVENT" | "CANCELLED";
    message: string;
    ticket?: any;
}> => {
    try {
        // First try Cloud Function for atomic server validation
        const validateFn = httpsCallable(functions, "validateAndCheckInTicket");
        const res: any = await validateFn({ eventId, scannedCode });
        return res.data;
    } catch (error: any) {
        console.warn("Cloud function check-in failed, falling back to direct Firestore:", error);

        // Fallback: direct Firestore check
        let searchCode = scannedCode.trim();
        let searchId = scannedCode.trim();

        try {
            const parsed = JSON.parse(scannedCode);
            if (parsed.ticketCode) searchCode = parsed.ticketCode;
            if (parsed.ticketId) searchId = parsed.ticketId;
        } catch (_) {}

        // Another organiser's ticket is unreadable under the rules: treat it as not found.
        let ticketDoc = await getDoc(doc(db, "eventTickets", searchId)).catch(() => null);
        if (!ticketDoc?.exists()) {
            const q = query(
                collection(db, "eventTickets"),
                where("ticketCode", "==", searchCode),
                where("providerId", "==", auth.currentUser?.uid || "")
            );
            const qSnap = await getDocs(q);
            if (!qSnap.empty) {
                ticketDoc = qSnap.docs[0];
            }
        }

        if (!ticketDoc?.exists()) {
            return {
                success: false,
                resultCode: "INVALID_TICKET",
                message: "Invalid Ticket: No ticket found matching code.",
            };
        }

        const data = ticketDoc.data()!;
        if (data.eventId !== eventId) {
            return {
                success: false,
                resultCode: "WRONG_EVENT",
                message: "Invalid Ticket: This ticket is for a different event.",
            };
        }

        // Cancelled event or refunded ticket: never let it in.
        if (data.status === "cancelled" || data.status === "refunded") {
            return {
                success: false,
                resultCode: "CANCELLED",
                message: "Invalid Ticket: This ticket was cancelled and refunded.",
                ticket: data,
            };
        }

        if (data.status === "checked_in") {
            return {
                success: false,
                resultCode: "ALREADY_CHECKED_IN",
                message: "Duplicate: Guest has already been checked in.",
                ticket: data,
            };
        }

        // Re-check and check in inside one transaction, so two scans of the
        // same ticket can't both let a guest in.
        const ticketRef = ticketDoc.ref;
        const alreadyIn = await runTransaction(db, async (t) => {
            const fresh = await t.get(ticketRef);
            if (fresh.data()?.status === "checked_in") return true;
            t.update(ticketRef, { status: "checked_in", checkedInAt: serverTimestamp() });
            return false;
        });
        if (alreadyIn) {
            return {
                success: false,
                resultCode: "ALREADY_CHECKED_IN",
                message: "Duplicate: Guest has already been checked in.",
                ticket: data,
            };
        }

        // Also update subcollection attendee doc if it exists
        try {
            await updateDoc(doc(db, EVENTS_COLLECTION, eventId, "attendees", ticketDoc.id), {
                status: "checked_in",
                checkedIn: true,
                checkedInAt: serverTimestamp(),
            });
        } catch (_) {}

        return {
            success: true,
            resultCode: "VALID",
            message: `Check-in successful! Welcome, ${data.attendeeName || "Guest"}.`,
            ticket: {
                id: ticketDoc.id,
                ...data,
            },
        };
    }
};
