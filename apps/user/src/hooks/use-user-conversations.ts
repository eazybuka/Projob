import { useEffect, useState, useMemo, useCallback } from "react";
import {
    collection,
    onSnapshot,
    query,
    where,
    doc,
    updateDoc,
    arrayUnion,
    Timestamp,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";

export interface UserConversation {
    id: string;
    requestId: string;
    orderId?: string | null;
    userId: string;
    userName: string;
    userProfileImage?: string;
    expertId: string;
    expertName: string;
    expertProfileImage?: string;
    title?: string;
    lastMessage: string;
    lastMessageAt: Timestamp | null;
    lastSenderId: string;
    readBy?: string[];
    createdAt?: Timestamp | null;
    updatedAt?: Timestamp | null;
}

function timestampToMillis(ts: Timestamp | null | undefined): number {
    if (!ts) return 0;
    if (typeof (ts as any).toMillis === "function") return (ts as any).toMillis();
    if (typeof (ts as any).toDate === "function") return (ts as any).toDate().getTime();
    if (ts instanceof Date) return ts.getTime();
    return 0;
}

export function useUserConversations() {
    const { user } = useAuth();
    const userId = user?.uid;

    const [conversations, setConversations] = useState<UserConversation[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!userId) {
            setConversations([]);
            setLoading(false);
            return;
        }

        setLoading(true);

        // Single-field query on participants array-contains userId.
        // NOTE: We do NOT combine with orderBy("updatedAt", "desc") here because
        // in Firestore, array-contains + orderBy(different_field) requires a composite
        // index. Sorting is performed client-side in JS for 100% reliability.
        const convsQuery = query(
            collection(db, "conversations"),
            where("participants", "array-contains", userId)
        );

        let convList: UserConversation[] = [];
        let activeOrdersList: UserConversation[] = [];

        const updateCombined = () => {
            const map = new Map<string, UserConversation>();

            // 1. Add active order placeholders first
            activeOrdersList.forEach((item) => {
                map.set(item.id, item);
                if (item.requestId) map.set(item.requestId, item);
            });

            // 2. Overwrite with actual conversation docs (they have real messages/timestamps)
            convList.forEach((c) => {
                map.set(c.id, c);
                if (c.requestId) map.set(c.requestId, c);
            });

            // Deduplicate unique conversations
            const unique = Array.from(new Set(Array.from(map.values())));

            // Sort newest activity first
            unique.sort((a, b) => {
                const ta = Math.max(
                    timestampToMillis(a.lastMessageAt),
                    timestampToMillis(a.updatedAt),
                    timestampToMillis(a.createdAt)
                );
                const tb = Math.max(
                    timestampToMillis(b.lastMessageAt),
                    timestampToMillis(b.updatedAt),
                    timestampToMillis(b.createdAt)
                );
                return tb - ta;
            });

            setConversations(unique);
            setLoading(false);
        };

        // 1. Listen to user's conversation threads
        // NOTE: Conversations may use "participants" array OR direct userId/expertId fields.
        // If this query fails due to missing index or permissions, we fall back to orders-based discovery.
        const unsubConvs = onSnapshot(
            convsQuery,
            (snap) => {
                convList = snap.docs.map((docSnap) => {
                    const data = docSnap.data();
                    return {
                        id: docSnap.id,
                        requestId: data.requestId || docSnap.id,
                        orderId: data.orderId || null,
                        userId: data.userId || "",
                        userName: data.userName || "Client",
                        userProfileImage: data.userProfileImage || "",
                        expertId: data.expertId || "",
                        expertName: data.expertName || data.providerName || "Field Expert",
                        expertProfileImage: data.expertProfileImage || data.providerProfileImage || "",
                        title: data.title || "Consultation",
                        lastMessage: data.lastMessage || "",
                        lastMessageAt: data.lastMessageAt || null,
                        lastSenderId: data.lastSenderId || "",
                        readBy: Array.isArray(data.readBy) ? data.readBy : [],
                        createdAt: data.createdAt || null,
                        updatedAt: data.updatedAt || null,
                    };
                });
                updateCombined();
            },
            (err: any) => {
                // Graceful degradation: if participants query fails, rely on orders-based discovery.
                // This can happen if conversations use userId/expertId fields instead of participants array.
                const isPermissionError =
                    err?.code === "permission-denied" ||
                    err?.code === "firestore/permission-denied" ||
                    String(err?.code || "").includes("permission") ||
                    String(err?.message || "").toLowerCase().includes("permission") ||
                    String(err?.message || "").toLowerCase().includes("insufficient");

                if (isPermissionError || err?.code === "invalid-argument") {
                    console.warn("User conversations listener (graceful fallback):", err?.message || err);
                    convList = [];
                    updateCombined();
                } else {
                    console.warn("User conversations listener note:", err);
                    setLoading(false);
                }
            }
        );

        // 2. Listen to active orders to auto-discover chats for confirmed/in-progress bookings
        const ordersQuery = query(
            collection(db, "orders"),
            where("userId", "==", userId)
        );

        const unsubOrders = onSnapshot(
            ordersQuery,
            (snap) => {
                activeOrdersList = snap.docs
                    .map((d) => {
                        const o = d.data();
                        const threadId = o.requestId || d.id;
                        return {
                            id: threadId,
                            requestId: o.requestId || d.id,
                            orderId: d.id,
                            userId: o.userId || userId,
                            userName: o.userName || "Client",
                            userProfileImage: o.userProfileImage || "",
                            expertId: o.expertId || o.providerId || "",
                            expertName: o.expertName || o.providerName || "Specialist",
                            expertProfileImage: o.expertProfileImage || o.providerProfileImage || "",
                            title: o.consultationName || o.service?.serviceName || "Service Booking",
                            lastMessage: "",
                            lastMessageAt: null,
                            lastSenderId: "",
                            readBy: [],
                            createdAt: o.createdAt || null,
                            updatedAt: o.updatedAt || null,
                        };
                    })
                    .filter((item) => Boolean(item.expertId)); // only when an expert/provider is assigned

                updateCombined();
            },
            (err) => {
                console.warn("Active orders listener note:", err);
            }
        );

        return () => {
            unsubConvs();
            unsubOrders();
        };
    }, [userId]);

    // Mark a thread as read by the current user
    const markAsRead = useCallback(
        async (conversationId: string) => {
            if (!conversationId || !userId) return;
            try {
                const convRef = doc(db, "conversations", conversationId);
                await updateDoc(convRef, {
                    readBy: arrayUnion(userId),
                });
            } catch (err) {
                // Non-blocking: conversation doc might still be initializing
            }
        },
        [userId]
    );

    // Compute unread count for badge / red dot
    const unreadCount = useMemo(() => {
        if (!userId) return 0;
        return conversations.filter((c) => {
            if (!c.lastMessage || !c.lastSenderId) return false;
            // If the user sent the last message, it's not unread for them
            if (c.lastSenderId === userId) return false;
            // If user has already read the message
            if (c.readBy && c.readBy.includes(userId)) return false;
            return true;
        }).length;
    }, [conversations, userId]);

    return {
        conversations,
        unreadCount,
        loading,
        markAsRead,
    };
}
