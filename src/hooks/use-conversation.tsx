import { useEffect, useRef, useState, useCallback } from "react";
import {
    addDoc,
    collection,
    doc,
    getDoc,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    setDoc,
    Timestamp,
} from "firebase/firestore";
import { auth, db } from "@/config/firebase";

/**
 * Everything needed to open (and, on first open, create) a consultation
 * conversation. The conversation id is the consultation `requestId`, so the
 * match-result screen and the order page resolve to the same thread.
 */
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

export interface ChatMessage {
    id: string;
    senderId: string;
    senderRole: "user" | "expert";
    text: string;
    createdAt: Timestamp | null;
}

const TYPING_STALE_MS = 8000; // clear the peer's "typing…" if no fresh write lands
const TYPING_WRITE_THROTTLE_MS = 2000; // don't spam a write on every keystroke
const TYPING_IDLE_MS = 3000; // stop advertising "typing" after this idle gap

/**
 * Realtime consultation chat: ensures the shared conversation doc exists,
 * streams its messages, and exposes send + a WhatsApp-style typing presence
 * (both directions). Pass `null` while the seed is still loading — the hook
 * no-ops until it has one.
 */
export function useConversation(seed: ConversationSeed | null) {
    const conversationId = seed?.requestId ?? null;
    const myId = auth.currentUser?.uid ?? null;
    // In this (user) app the sender is the client; compute defensively anyway.
    const myRole: "user" | "expert" = myId && seed && myId === seed.expertId ? "expert" : "user";
    const otherId = seed ? (myId === seed.userId ? seed.expertId : seed.userId) : null;

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [loading, setLoading] = useState(true);
    const [peerTyping, setPeerTyping] = useState(false);

    // 1. Ensure the conversation doc exists, then stream its messages.
    useEffect(() => {
        if (!conversationId || !seed || !myId) return;
        let cancelled = false;
        let unsub: (() => void) | undefined;

        const convRef = doc(db, "conversations", conversationId);
        (async () => {
            // Ensure the shared thread exists BEFORE streaming its messages.
            // The messages read rule get()s this doc, so a listener attached
            // before the seed lands would be denied and permanently killed.
            try {
                const snap = await getDoc(convRef);
                if (!snap.exists() && !cancelled) {
                    await setDoc(convRef, {
                        requestId: seed.requestId,
                        orderId: seed.orderId ?? null,
                        participants: [seed.userId, seed.expertId],
                        userId: seed.userId,
                        userName: seed.userName,
                        userProfileImage: seed.userProfileImage ?? "",
                        expertId: seed.expertId,
                        expertName: seed.expertName,
                        expertProfileImage: seed.expertProfileImage ?? "",
                        title: seed.title ?? "Consultation",
                        lastMessage: "",
                        lastMessageAt: null,
                        lastSenderId: "",
                        createdAt: serverTimestamp(),
                        updatedAt: serverTimestamp(),
                    });
                }
            } catch (err) {
                console.error("Failed to open conversation:", err);
                setLoading(false);
                return; // can't seed the thread → messages read would fail too
            }
            if (cancelled) return;

            const q = query(
                collection(db, "conversations", conversationId, "messages"),
                orderBy("createdAt", "asc"),
            );
            unsub = onSnapshot(
                q,
                (qs) => {
                    setMessages(
                        qs.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, "id">) })),
                    );
                    setLoading(false);
                },
                (err) => {
                    console.error("Conversation messages error:", err);
                    setLoading(false);
                },
            );
        })();

        return () => {
            cancelled = true;
            if (unsub) unsub();
        };
    }, [conversationId, myId, seed]);

    // 2. Watch the peer's typing presence. Auto-clears if writes go stale.
    useEffect(() => {
        if (!conversationId || !otherId) return;
        const ref = doc(db, "conversations", conversationId, "typing", otherId);
        let staleTimer: ReturnType<typeof setTimeout> | null = null;

        const unsub = onSnapshot(ref, (snap) => {
            const d = snap.data();
            const isTyping = !!d?.isTyping;
            setPeerTyping(isTyping);
            if (staleTimer) clearTimeout(staleTimer);
            if (isTyping) staleTimer = setTimeout(() => setPeerTyping(false), TYPING_STALE_MS);
        });

        return () => {
            if (staleTimer) clearTimeout(staleTimer);
            unsub();
        };
    }, [conversationId, otherId]);

    // 3. Advertise my own typing state (throttled writes + idle auto-off).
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
                    setDoc(ref, { isTyping: true, updatedAt: serverTimestamp() }, { merge: true }).catch(
                        () => undefined,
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
                setDoc(ref, { isTyping: false, updatedAt: serverTimestamp() }, { merge: true }).catch(
                    () => undefined,
                );
            }
        },
        [conversationId, myId],
    );

    // Stop advertising typing when the screen unmounts.
    useEffect(() => {
        return () => {
            if (idleTimer.current) clearTimeout(idleTimer.current);
            if (conversationId && myId) {
                const ref = doc(db, "conversations", conversationId, "typing", myId);
                setDoc(ref, { isTyping: false, updatedAt: serverTimestamp() }, { merge: true }).catch(
                    () => undefined,
                );
            }
        };
    }, [conversationId, myId]);

    const sendMessage = useCallback(
        async (text: string) => {
            const trimmed = text.trim();
            if (!trimmed || !conversationId || !myId) return;
            try {
                setTyping(false);
                await addDoc(collection(db, "conversations", conversationId, "messages"), {
                    senderId: myId,
                    senderRole: myRole,
                    text: trimmed,
                    createdAt: serverTimestamp(),
                });
            } catch (err) {
                console.error("Failed to send message:", err);
                throw err;
            }
        },
        [conversationId, myId, myRole, setTyping],
    );

    return { messages, loading, peerTyping, sendMessage, setTyping, myId };
}
