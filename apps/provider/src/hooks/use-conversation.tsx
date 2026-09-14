import { useEffect, useState, useCallback } from "react";
import {
    doc,
    getDoc,
    setDoc,
    collection,
    query,
    orderBy,
    onSnapshot,
    addDoc,
    serverTimestamp,
    Timestamp,
} from "firebase/firestore";
import { db, auth } from "@/config/firebase";
import { toast } from "sonner";

// One consultation chat thread, shared across the user app and this provider app.
// The doc id === requestId, so both surfaces (match result, order page) resolve to
// the same thread. Messages are the sender's own content, written client-direct and
// guarded by firestore.rules (participant-based). The parent doc's lastMessage /
// updatedAt are maintained by the deployed onConsultationMessageCreated trigger
// (Admin SDK), not the client — see functions notes / cross-app contract.

export interface ChatMessage {
    id: string;
    senderId: string;
    senderRole: "user" | "expert";
    text: string;
    createdAt: Timestamp | null;
}

// The shared conversation doc (display + routing fields both apps write).
export interface ConversationDoc {
    requestId: string;
    orderId: string | null;
    participants: string[];
    userId: string;
    userName: string;
    userProfileImage?: string;
    expertId: string;
    expertName: string;
    expertProfileImage?: string;
    title: string;
    lastMessage?: string;
    lastMessageAt?: Timestamp | null;
    lastSenderId?: string;
}

// Fields needed to seed the conversation doc the first time either side opens it.
// participants is always [userId, expertId]; both apps must seed it identically.
export interface ConversationSeed {
    requestId: string;
    orderId?: string | null;
    userId: string;
    userName: string;
    userProfileImage?: string;
    expertId: string;
    expertName: string;
    expertProfileImage?: string;
    title: string;
}

// requestId opens/reads the thread (works for any existing thread, e.g. from the
// inbox). seed is optional and only used to create the doc the first time — pass it
// when you have the client/expert display fields (from a booking); omit it when you
// only know the thread already exists.
export const useConversation = (
    requestId: string | null,
    seed?: ConversationSeed | null
) => {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [conversation, setConversation] = useState<ConversationDoc | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!requestId) {
            setLoading(false);
            return;
        }

        let cancelled = false;
        let unsubscribe: (() => void) | undefined;

        const start = async () => {
            const convoRef = doc(db, "conversations", requestId);

            try {
                const existing = await getDoc(convoRef);
                if (existing.exists()) {
                    if (!cancelled) setConversation(existing.data() as ConversationDoc);
                } else if (seed && !cancelled) {
                    // Seed the thread. Either participant may create it (rules allow a
                    // participant-owned create); we list both participants so the other
                    // app can read immediately.
                    const payload: ConversationDoc = {
                        requestId: seed.requestId,
                        orderId: seed.orderId ?? null,
                        participants: [seed.userId, seed.expertId],
                        userId: seed.userId,
                        userName: seed.userName,
                        userProfileImage: seed.userProfileImage ?? "",
                        expertId: seed.expertId,
                        expertName: seed.expertName,
                        expertProfileImage: seed.expertProfileImage ?? "",
                        title: seed.title,
                        lastMessage: "",
                        lastMessageAt: null,
                        lastSenderId: "",
                    };
                    await setDoc(convoRef, {
                        ...payload,
                        createdAt: serverTimestamp(),
                        updatedAt: serverTimestamp(),
                    });
                    if (!cancelled) setConversation(payload);
                }
            } catch (e) {
                // A create can lose the race with the other app; that's fine — we still
                // subscribe below. Only log unexpected failures.
                console.error("❌ useConversation seed error:", e);
            }

            if (cancelled) return;

            const messagesRef = collection(db, "conversations", requestId, "messages");
            const q = query(messagesRef, orderBy("createdAt", "asc"));

            unsubscribe = onSnapshot(
                q,
                (snap) => {
                    const msgs = snap.docs.map(
                        (d) => ({ id: d.id, ...d.data() } as ChatMessage)
                    );
                    setMessages(msgs);
                    setLoading(false);
                },
                (err) => {
                    console.error("❌ useConversation messages error:", err);
                    setLoading(false);
                }
            );
        };

        start();

        return () => {
            cancelled = true;
            if (unsubscribe) unsubscribe();
        };
        // Only re-run when the thread changes; seed's other fields are only used to
        // seed the doc once.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [requestId]);

    const sendMessage = useCallback(
        async (text: string) => {
            const trimmed = text.trim();
            const uid = auth.currentUser?.uid;
            if (!trimmed || !requestId || !uid) return;

            try {
                const messagesRef = collection(db, "conversations", requestId, "messages");
                await addDoc(messagesRef, {
                    senderId: uid,
                    senderRole: "expert",
                    text: trimmed,
                    createdAt: serverTimestamp(),
                });
            } catch (e) {
                console.error("❌ sendMessage error:", e);
                toast.error("Couldn't send your message. Please try again.");
            }
        },
        [requestId]
    );

    return { messages, conversation, loading, sendMessage };
};
