import { useEffect, useRef, useState, useCallback } from "react";
import {
    doc,
    getDoc,
    setDoc,
    collection,
    query,
    orderBy,
    onSnapshot,
    addDoc,
    arrayUnion,
    serverTimestamp,
    Timestamp,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, auth, functions } from "@/config/firebase";
import { toast } from "sonner";

export interface ChatMessage {
    id: string;
    senderId: string;
    senderRole?: "user" | "expert";
    text: string;
    createdAt: Timestamp | null;
}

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
    isResolved?: boolean;
    resolvedAt?: Timestamp;
}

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

const TYPING_STALE_MS = 8000;
const TYPING_WRITE_THROTTLE_MS = 2000;
const TYPING_IDLE_MS = 3500;

export const useConversation = (
    requestIdOrSeed: string | ConversationSeed | null,
    optionalSeed?: ConversationSeed | null
) => {
    const seed: ConversationSeed | null =
        typeof requestIdOrSeed === "object"
            ? requestIdOrSeed
            : optionalSeed ?? null;

    const requestId: string | null =
        typeof requestIdOrSeed === "string"
            ? requestIdOrSeed
            : seed?.requestId ?? null;

    const myId = auth.currentUser?.uid ?? null;

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [conversation, setConversation] = useState<ConversationDoc | null>(null);
    const [loading, setLoading] = useState(true);
    const [peerTyping, setPeerTyping] = useState(false);

    const otherId =
        conversation?.participants?.find((p) => p && p !== myId) ||
        (seed
            ? myId === seed.expertId
                ? seed.userId
                : seed.expertId
            : conversation?.userId || null);

    const myRole: "user" | "expert" =
        myId && (conversation?.userId === myId || seed?.userId === myId)
            ? "user"
            : "expert";

    // 1. Load conversation doc / heal participants / stream messages
    useEffect(() => {
        if (!requestId || !myId) {
            setLoading(false);
            return;
        }

        let cancelled = false;
        let unsubscribeMessages: (() => void) | undefined;
        let unsubscribeConv: (() => void) | undefined;

        const start = async () => {
            const convoRef = doc(db, "conversations", requestId);

            try {
                // Threads are created and joined only on the server (openConversation):
                // it works out who the two parties are and refuses anyone else.
                const existing = await getDoc(convoRef).catch(() => null);
                const data = existing?.exists() ? (existing.data() as ConversationDoc) : null;
                if (data && !cancelled) setConversation(data);
                const parts: string[] = Array.isArray(data?.participants) ? data.participants : [];
                if ((!data || !parts.includes(myId)) && !cancelled) {
                    const other = [seed?.userId, seed?.expertId].find((uid) => uid && uid !== myId) || "";
                    await httpsCallable(functions, "openConversation")({
                        conversationId: requestId,
                        recipientId: other,
                        title: seed?.title || "",
                    });
                }
            } catch (e) {
                console.warn("⚠️ useConversation bootstrap note:", e);
            }

            if (cancelled) return;

            // Listen to conversation doc
            unsubscribeConv = onSnapshot(convoRef, (snap) => {
                if (snap.exists() && !cancelled) {
                    setConversation(snap.data() as ConversationDoc);
                }
            });

            // Stream messages
            const messagesRef = collection(db, "conversations", requestId, "messages");
            const q = query(messagesRef, orderBy("createdAt", "asc"));

            unsubscribeMessages = onSnapshot(
                q,
                (snap) => {
                    const msgs = snap.docs.map(
                        (d) => ({ id: d.id, ...d.data() } as ChatMessage)
                    );
                    if (!cancelled) {
                        setMessages(msgs);
                        setLoading(false);
                    }
                },
                (err) => {
                    console.error("❌ useConversation messages error:", err);
                    if (!cancelled) setLoading(false);
                }
            );
        };

        start();

        return () => {
            cancelled = true;
            if (unsubscribeMessages) unsubscribeMessages();
            if (unsubscribeConv) unsubscribeConv();
        };
    }, [requestId, myId, seed?.requestId, seed?.userId, seed?.expertId]);

    // 2. Watch client's typing presence
    useEffect(() => {
        if (!requestId || !otherId) return;

        const typingRef = doc(db, "conversations", requestId, "typing", otherId);
        let staleTimer: ReturnType<typeof setTimeout> | null = null;

        const unsub = onSnapshot(
            typingRef,
            (snap) => {
                if (snap.exists()) {
                    const d = snap.data();
                    const isTyping = Boolean(d?.isTyping || d?.typing);
                    const stamp = d?.updatedAt?.toMillis?.() || Date.now();
                    const isFresh = Date.now() - stamp < TYPING_STALE_MS;
                    const active = isTyping && isFresh;

                    setPeerTyping(active);
                    if (staleTimer) clearTimeout(staleTimer);
                    if (active) {
                        staleTimer = setTimeout(() => setPeerTyping(false), TYPING_STALE_MS);
                    }
                } else {
                    setPeerTyping(false);
                }
            },
            () => setPeerTyping(false)
        );

        return () => {
            if (staleTimer) clearTimeout(staleTimer);
            unsub();
        };
    }, [requestId, otherId]);

    // 3. Broadcast typing
    const lastTypingWrite = useRef(0);
    const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const setTyping = useCallback(
        (isTyping: boolean) => {
            if (!requestId || !myId) return;
            const ref = doc(db, "conversations", requestId, "typing", myId);

            if (isTyping) {
                const now = Date.now();
                if (now - lastTypingWrite.current > TYPING_WRITE_THROTTLE_MS) {
                    lastTypingWrite.current = now;
                    setDoc(ref, { isTyping: true, typing: true, updatedAt: serverTimestamp() }, { merge: true }).catch(
                        () => undefined
                    );
                }
                if (idleTimer.current) clearTimeout(idleTimer.current);
                idleTimer.current = setTimeout(() => setTyping(false), TYPING_IDLE_MS);
            } else {
                lastTypingWrite.current = 0;
                if (idleTimer.current) {
                    clearTimeout(idleTimer.current);
                    idleTimer.current = null;
                }
                setDoc(ref, { isTyping: false, typing: false, updatedAt: serverTimestamp() }, { merge: true }).catch(
                    () => undefined
                );
            }
        },
        [requestId, myId]
    );

    // Stop advertising typing on unmount
    useEffect(() => {
        return () => {
            if (idleTimer.current) clearTimeout(idleTimer.current);
            if (requestId && myId) {
                const ref = doc(db, "conversations", requestId, "typing", myId);
                setDoc(ref, { isTyping: false, typing: false, updatedAt: serverTimestamp() }, { merge: true }).catch(
                    () => undefined
                );
            }
        };
    }, [requestId, myId]);

    // 4. Mark as read when conversation is open
    const markAsRead = useCallback(async () => {
        if (!requestId || !myId) return;
        try {
            const convRef = doc(db, "conversations", requestId);
            await setDoc(
                convRef,
                {
                    readBy: arrayUnion(myId),
                },
                { merge: true }
            ).catch(() => undefined);
        } catch {
            // non-blocking
        }
    }, [requestId, myId]);

    useEffect(() => {
        if (requestId && myId && messages.length > 0) {
            markAsRead();
        }
    }, [requestId, myId, messages.length, markAsRead]);

    // 5. Send message
    const sendMessage = useCallback(
        async (text: string) => {
            const trimmed = text.trim();
            const uid = auth.currentUser?.uid;
            if (!trimmed || !requestId || !uid) return;

            setTyping(false);
            try {
                const messagesRef = collection(db, "conversations", requestId, "messages");
                await addDoc(messagesRef, {
                    senderId: uid,
                    senderRole: myRole,
                    text: trimmed,
                    createdAt: serverTimestamp(),
                });

                // Immediately update parent conversation doc so inbox & unread badge reflect in real time
                const convRef = doc(db, "conversations", requestId);
                await setDoc(
                    convRef,
                    {
                        lastMessage: trimmed.slice(0, 140),
                        lastMessageAt: serverTimestamp(),
                        lastSenderId: uid,
                        readBy: [uid],
                        updatedAt: serverTimestamp(),
                    },
                    { merge: true }
                ).catch(() => undefined);
            } catch (e) {
                console.error("❌ sendMessage error:", e);
                toast.error("Couldn't send your message. Please try again.");
                throw e;
            }
        },
        [requestId, myRole, setTyping]
    );

    return {
        messages,
        conversation,
        loading,
        peerTyping,
        sendMessage,
        setTyping,
        myId,
        otherId,
    };
};
