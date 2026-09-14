import { useEffect, useState } from "react";
import { useAuth } from "@/context/auth-context.tsx";
import {
    subscribeToProviderConversations,
    subscribeToIncomingConsultations,
} from "@/services/services.tsx";

// Live badge counts for the provider nav. messagesCount = threads where the client
// sent the last message (awaiting reply); notificationsCount = those plus pending
// consultation requests (the same signals the Notifications feed aggregates).
export const useProviderBadges = () => {
    const { user } = useAuth();
    const expertId = user?.uid || "";

    const [needsReply, setNeedsReply] = useState(0);
    const [pendingRequests, setPendingRequests] = useState(0);

    useEffect(() => {
        if (!expertId) {
            setNeedsReply(0);
            setPendingRequests(0);
            return;
        }

        const unsubConv = subscribeToProviderConversations(expertId, (rows) => {
            setNeedsReply(
                rows.filter((c) => !!c.lastSenderId && c.lastSenderId !== expertId).length
            );
        });
        const unsubReq = subscribeToIncomingConsultations(expertId, (bookings) => {
            setPendingRequests(bookings.filter((b) => b.status === "pending").length);
        });

        return () => {
            unsubConv();
            unsubReq();
        };
    }, [expertId]);

    return {
        messagesCount: needsReply,
        notificationsCount: needsReply + pendingRequests,
    };
};
