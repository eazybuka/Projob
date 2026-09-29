import { useEffect, useState } from "react";
import { useAuth } from "@/context/auth-context.tsx";
import {
    subscribeToProviderConversations,
    subscribeToIncomingConsultations,
    subscribeToIncomingBookings,
} from "@/services/services.tsx";
import { useNotifications } from "@/hooks/use-notifications";

// Live badge counts for the provider nav.
// messagesCount = threads where the client sent the last message (awaiting reply)
// notificationsCount = unread in-app notifications + pending incoming requests (services & consultations)
export const useProviderBadges = () => {
    const { user } = useAuth();
    const providerId = user?.uid || "";

    const { unreadCount: unreadNotifCount } = useNotifications();
    const [needsReply, setNeedsReply] = useState(0);
    const [pendingConsultations, setPendingConsultations] = useState(0);
    const [pendingBookings, setPendingBookings] = useState(0);

    useEffect(() => {
        if (!providerId) {
            setNeedsReply(0);
            setPendingConsultations(0);
            setPendingBookings(0);
            return;
        }

        const unsubConv = subscribeToProviderConversations(providerId, (rows) => {
            setNeedsReply(
                rows.filter((c) => !!c.lastSenderId && c.lastSenderId !== providerId).length
            );
        });
        const unsubConsult = subscribeToIncomingConsultations(providerId, (consultations) => {
            setPendingConsultations(consultations.filter((b) => b.status === "pending").length);
        });
        const unsubBookings = subscribeToIncomingBookings(providerId, (bookings) => {
            setPendingBookings(bookings.filter((b) => b.status === "pending").length);
        });

        return () => {
            unsubConv();
            unsubConsult();
            unsubBookings();
        };
    }, [providerId]);

    return {
        messagesCount: needsReply,
        notificationsCount: Math.max(unreadNotifCount, 0) + pendingConsultations + pendingBookings,
    };
};
