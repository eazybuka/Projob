import React, { createContext, useContext, useState } from "react";
import type { EventDocument, TicketTier } from "@easybuka/shared";
import { createEvent } from "@/services/eventService";
import { useAuth } from "@/context/auth-context";
import { auth } from "@/config/firebase";

interface EventCreationContextType {
    eventData: Partial<EventDocument>;
    updateEventData: (data: Partial<EventDocument>) => void;
    bannerFile: File | null;
    setBannerFile: (file: File | null) => void;
    ticketTiers: TicketTier[];
    addTicketTier: (tier: TicketTier) => void;
    removeTicketTier: (id: string) => void;
    updateTicketTier: (id: string, updated: Partial<TicketTier>) => void;
    resetForm: () => void;
    isSubmitting: boolean;
    submitEvent: () => Promise<string>;
}

const defaultInitialData: Partial<EventDocument> = {
    title: "",
    category: "Business & Networking",
    description: "",
    eventType: "physical",
    venueName: "",
    venueAddress: "",
    venueCity: "Lagos",
    venueState: "Lagos State",
    virtualPlatform: "Zoom",
    virtualJoinUrl: "",
    virtualInstructions: "",
    startDateTime: "",
    endDateTime: "",
    refundPolicy: "flexible_48h",
};

const defaultTiers: TicketTier[] = [
    {
        id: "tier_1",
        name: "General Admission",
        description: "Standard event access",
        type: "paid",
        price: 5000,
        totalStock: 100,
        remainingStock: 100,
        maxPerOrder: 5,
        perks: ["General entry", "Event badge"],
    },
];

const EventCreationContext = createContext<EventCreationContextType | null>(null);

export const EventCreationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user } = useAuth();
    const [eventData, setEventData] = useState<Partial<EventDocument>>(defaultInitialData);
    const [bannerFile, setBannerFile] = useState<File | null>(null);
    const [ticketTiers, setTicketTiers] = useState<TicketTier[]>(defaultTiers);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const updateEventData = (data: Partial<EventDocument>) => {
        setEventData((prev) => ({ ...prev, ...data }));
    };

    const addTicketTier = (tier: TicketTier) => {
        setTicketTiers((prev) => [...prev, tier]);
    };

    const removeTicketTier = (id: string) => {
        setTicketTiers((prev) => prev.filter((t) => t.id !== id));
    };

    const updateTicketTier = (id: string, updated: Partial<TicketTier>) => {
        setTicketTiers((prev) =>
            prev.map((t) => (t.id === id ? { ...t, ...updated } : t))
        );
    };

    const resetForm = () => {
        setEventData(defaultInitialData);
        setBannerFile(null);
        setTicketTiers(defaultTiers);
    };

    const submitEvent = async (): Promise<string> => {
        setIsSubmitting(true);
        try {
            const providerId = user?.uid || auth.currentUser?.uid || "";
            if (!providerId) {
                throw new Error("You must be logged in as a provider to create an event. Please sign in.");
            }
            const providerName = (user as any)?.displayName || (user as any)?.firstName || auth.currentUser?.displayName || "Host";
            const providerEmail = user?.email || auth.currentUser?.email || "";

            const payload: Partial<EventDocument> = {
                ...eventData,
                providerId,
                providerName,
                providerEmail,
                ticketTiers,
                status: "pending_approval",
            };

            const eventId = await createEvent(payload, bannerFile);
            resetForm();
            return eventId;
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <EventCreationContext.Provider
            value={{
                eventData,
                updateEventData,
                bannerFile,
                setBannerFile,
                ticketTiers,
                addTicketTier,
                removeTicketTier,
                updateTicketTier,
                resetForm,
                isSubmitting,
                submitEvent,
            }}
        >
            {children}
        </EventCreationContext.Provider>
    );
};

export const useEventCreation = () => {
    const context = useContext(EventCreationContext);
    if (!context) {
        throw new Error("useEventCreation must be used within an EventCreationProvider");
    }
    return context;
};
