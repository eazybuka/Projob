import { useEffect, useState, useCallback, useMemo } from "react";
import {
    collection,
    doc,
    onSnapshot,
    orderBy,
    query,
    limit,
    updateDoc,
    deleteDoc,
    writeBatch,
    Timestamp,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";

export type NotificationCategory = "all" | "order" | "consultation" | "message" | "wallet" | "system";

export interface InAppNotification {
    id: string;
    userId: string;
    title: string;
    body: string;
    category: "order" | "consultation" | "message" | "wallet" | "system";
    type: string;
    link?: string;
    data?: Record<string, any>;
    read: boolean;
    createdAt: Timestamp | null;
}

export function useNotifications() {
    const { user } = useAuth();
    const userId = user?.uid;

    const [notifications, setNotifications] = useState<InAppNotification[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!userId) {
            setNotifications([]);
            setLoading(false);
            return;
        }

        setLoading(true);
        const notifCol = collection(db, "users", userId, "notifications");
        const q = query(notifCol, orderBy("createdAt", "desc"), limit(50));

        const unsub = onSnapshot(
            q,
            (snap) => {
                const list: InAppNotification[] = snap.docs.map((d) => {
                    const data = d.data();
                    return {
                        id: d.id,
                        userId: data.userId || userId,
                        title: data.title || "Notification",
                        body: data.body || "",
                        category: data.category || "system",
                        type: data.type || "system",
                        link: data.link || "",
                        data: data.data || {},
                        read: Boolean(data.read),
                        createdAt: data.createdAt || null,
                    };
                });
                setNotifications(list);
                setLoading(false);
            },
            (err) => {
                console.error("Provider notifications listener error:", err);
                setLoading(false);
            }
        );

        return () => unsub();
    }, [userId]);

    const unreadCount = useMemo(() => {
        return notifications.filter((n) => !n.read).length;
    }, [notifications]);

    const markAsRead = useCallback(
        async (notificationId: string) => {
            if (!userId || !notificationId) return;
            try {
                const notifRef = doc(db, "users", userId, "notifications", notificationId);
                await updateDoc(notifRef, { read: true });
            } catch (err) {
                console.error("Failed to mark notification as read:", err);
            }
        },
        [userId]
    );

    const markAllAsRead = useCallback(async () => {
        if (!userId) return;
        const unread = notifications.filter((n) => !n.read);
        if (unread.length === 0) return;

        try {
            const batch = writeBatch(db);
            for (const n of unread) {
                const notifRef = doc(db, "users", userId, "notifications", n.id);
                batch.update(notifRef, { read: true });
            }
            await batch.commit();
        } catch (err) {
            console.error("Failed to mark all notifications as read:", err);
        }
    }, [userId, notifications]);

    const deleteNotification = useCallback(
        async (notificationId: string) => {
            if (!userId || !notificationId) return;
            try {
                const notifRef = doc(db, "users", userId, "notifications", notificationId);
                await deleteDoc(notifRef);
            } catch (err) {
                console.error("Failed to delete notification:", err);
            }
        },
        [userId]
    );

    const clearAll = useCallback(async () => {
        if (!userId || notifications.length === 0) return;
        try {
            const batch = writeBatch(db);
            for (const n of notifications) {
                const notifRef = doc(db, "users", userId, "notifications", n.id);
                batch.delete(notifRef);
            }
            await batch.commit();
        } catch (err) {
            console.error("Failed to clear notifications:", err);
        }
    }, [userId, notifications]);

    return {
        notifications,
        unreadCount,
        loading,
        markAsRead,
        markAllAsRead,
        deleteNotification,
        clearAll,
    };
}
