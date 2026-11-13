import { useEffect, useRef, useState, useCallback } from "react";
import {
    addDoc,
    collection,
    doc,
    getDoc,
    onSnapshot,
    orderBy,
    query,
    arrayUnion,
    serverTimestamp,
    setDoc,
    Timestamp,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { auth, db, functions } from "@/config/firebase";

export interface ConversationSeed {
    requestId: string;
    orderId?: string | null;
    userId: string;
    userName: string;
    userProfileImage?: string;
    expertId: string;
    expertName: string;
    expertProfileImage?: string;
    title?: string;
}

export interface ConversationDoc {
    requestId: string;
    orderId?: string | null;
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

export interface ChatMessage {
    id: string;
    senderId: string;
    senderRole?: "user" | "expert";
    text: string;
    createdAt: Timestamp | null;
}

const TYPING_STALE_MS = 8000;
const TYPING_WRITE_THROTTLE_MS = 2000;
const TYPING_IDLE_MS = 3500;

/**
 * Realtime consultation chat hook for the User app.
 * Accepts either (seed) or (conversationId, seed).
 * Connects to conversations/{id}, streams messages, auto-heals participant
 * membership if missing, and syncs live WhatsApp-style typing presence.
 */
export function useConversation(
    conversationIdOrSeed: string | ConversationSeed | null,
    optionalSeed?: ConversationSeed | null
) {
    const seed: ConversationSeed | null =
        typeof conversationIdOrSeed === "object"
            ? conversationIdOrSeed
            : optionalSeed ?? null;

    const conversationId: string | null =
        typeof conversationIdOrSeed === "string"
            ? conversationIdOrSeed
            : seed?.requestId ?? null;

    const myId = auth.currentUser?.uid ?? null;

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [conversation, setConversation] = useState<ConversationDoc | null>(null);
    const [loading, setLoading] = useState(true);
    const [peerTyping, setPeerTyping] = useState(false);

    // Compute other participant ID (from conversation doc or seed)
    const otherId =
        conversation?.participants?.find((p) => p && p !== myId) ||
        (seed
            ? myId === seed.userId
                ? seed.expertId
                : seed.userId
            : conversation?.expertId || null);

    const myRole: "user" | "expert" =
        myId && (conversation?.expertId === myId || seed?.expertId === myId)
            ? "expert"
            : "user";

    // 1. Ensure conversation exists / heal participants, load metadata, stream messages
    useEffect(() => {
        if (!conversationId || !myId) {
            setLoading(false);
            return;
        }

        let cancelled = false;
        let unsubMessages: (() => void) | undefined;
        let unsubConv: (() => void) | undefined;

        const convRef = doc(db, "conversations", conversationId);

        (async () => {
            try {
                // Threads are created and joined only on the server (openConversation):
                // it works out who the two parties are and refuses anyone else.
                const snap = await getDoc(convRef).catch(() => null);
                const data = snap?.exists() ? (snap.data() as ConversationDoc) : null;
                if (data && !cancelled) setConversation(data);
                const parts: string[] = Array.isArray(data?.participants) ? data.participants : [];
                if ((!data || !parts.includes(myId)) && !cancelled) {
                    const other = [seed?.userId, seed?.expertId].find((uid) => uid && uid !== myId) || "";
                    await httpsCallable(functions, "openConversation")({
                        conversationId,
                        recipientId: other,
                        title: seed?.title || "",
                    });
                }
            } catch (err) {
                console.warn("Conversation bootstrap note:", err);
            }

            if (cancelled) return;

            // Real-time listener for conversation metadata changes (e.g. title, last message)
            unsubConv = onSnapshot(convRef, (docSnap) => {
                if (docSnap.exists() && !cancelled) {
                    setConversation(docSnap.data() as ConversationDoc);
                }
            });

            // Real-time listener for messages
            const q = query(
                collection(db, "conversations", conversationId, "messages"),
                orderBy("createdAt", "asc")
            );

            unsubMessages = onSnapshot(
                q,
                (qs) => {
                    if (cancelled) return;
                    setMessages(
                        qs.docs.map((d) => ({
                            id: d.id,
                            ...(d.data() as Omit<ChatMessage, "id">),
                        }))
                    );
                    setLoading(false);
                },
                (err) => {
                    console.error("Conversation messages listener error:", err);
                    setLoading(false);
                }
            );
        })();

        return () => {
            cancelled = true;
            if (unsubMessages) unsubMessages();
            if (unsubConv) unsubConv();
        };
    }, [conversationId, myId, seed?.requestId, seed?.userId, seed?.expertId]);

    // 2. Watch peer's typing presence
    useEffect(() => {
        if (!conversationId || !otherId) return;

        const typingRef = doc(db, "conversations", conversationId, "typing", otherId);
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
    }, [conversationId, otherId]);

    // 3. Broadcast typing state
    const lastTypingWrite = useRef(0);
    const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const setTyping = useCallback(
        (isTyping: boolean) => {
            if (!conversationId || !myId) return;
            const ref = doc(db, "conversations", conversationId, "typing", myId);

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
        [conversationId, myId]
    );

    // Stop advertising typing on unmount
    useEffect(() => {
        return () => {
            if (idleTimer.current) clearTimeout(idleTimer.current);
            if (conversationId && myId) {
                const ref = doc(db, "conversations", conversationId, "typing", myId);
                setDoc(ref, { isTyping: false, typing: false, updatedAt: serverTimestamp() }, { merge: true }).catch(
                    () => undefined
                );
            }
        };
    }, [conversationId, myId]);

    // 4. Mark as read when conversation is open
    const markAsRead = useCallback(async () => {
        if (!conversationId || !myId) return;
        try {
            const convRef = doc(db, "conversations", conversationId);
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
    }, [conversationId, myId]);

    useEffect(() => {
        if (conversationId && myId && messages.length > 0) {
            markAsRead();
        }
    }, [conversationId, myId, messages.length, markAsRead]);

    // 5. Send message
    const sendMessage = useCallback(
        async (text: string) => {
            const trimmed = text.trim();
            if (!trimmed || !conversationId || !myId) return;

            setTyping(false);
            try {
                await addDoc(collection(db, "conversations", conversationId, "messages"), {
                    senderId: myId,
                    senderRole: myRole,
                    text: trimmed,
                    createdAt: serverTimestamp(),
                });

                // Immediately update parent conversation doc so inbox & unread badge reflect in real time
                const convRef = doc(db, "conversations", conversationId);
                await setDoc(
                    convRef,
                    {
                        lastMessage: trimmed.slice(0, 140),
                        lastMessageAt: serverTimestamp(),
                        lastSenderId: myId,
                        readBy: [myId],
                        updatedAt: serverTimestamp(),
                    },
                    { merge: true }
                ).catch(() => undefined);
            } catch (err) {
                console.error("Failed to send message:", err);
                throw err;
            }
        },
        [conversationId, myId, myRole, setTyping]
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
}
