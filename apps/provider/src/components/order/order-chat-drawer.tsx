import { useEffect, useState, useRef } from "react";
import { toast } from "sonner";
import { chatMessage } from "@/lib/validation";
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import {
    Send,
    Phone,
    Lock,
    Sparkles,
    CheckCheck,
} from "lucide-react";
import {
    collection,
    doc,
    addDoc,
    setDoc,
    query,
    orderBy,
    onSnapshot,
    serverTimestamp,
    type Timestamp,
} from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import type { CallPeer } from "@/components/call/service-call-screen";

export interface OrderChatMessage {
    id: string;
    senderId: string;
    senderName?: string;
    text: string;
    createdAt: Timestamp | null;
}

interface OrderChatDrawerProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    orderId: string;
    currentUser: {
        uid: string;
        displayName?: string;
        photoURL?: string;
    };
    peer: CallPeer;
    onStartCall?: () => void;
    /** When true, the order is closed (approved/refunded) — no more messaging or calling. */
    locked?: boolean;
}

// Quick reply chips tailored for provider specialists
const PROVIDER_QUICK_REPLIES = [
    "I'm on my way now",
    "I've arrived at your doorstep",
    "I'm looking for your building/gate",
    "Please check your doorstep code",
    "Service completed, thank you!",
];

function TypingDots() {
    return (
        <div className="flex w-fit items-center gap-1.5 rounded-2xl rounded-bl-xs bg-slate-100 px-3.5 py-2.5 shadow-2xs">
            <span className="text-[11px] text-slate-500 font-medium mr-1">Customer typing</span>
            {[0, 180, 360].map((delay) => (
                <span
                    key={delay}
                    className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-600"
                    style={{ animationDelay: `${delay}ms` }}
                />
            ))}
        </div>
    );
}

export function OrderChatDrawer({
    open,
    onOpenChange,
    orderId,
    currentUser,
    peer,
    onStartCall,
    locked = false,
}: OrderChatDrawerProps) {
    const [messages, setMessages] = useState<OrderChatMessage[]>([]);
    const [draft, setDraft] = useState("");
    const [peerTyping, setPeerTyping] = useState(false);
    const [sending, setSending] = useState(false);

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    // 1. Stream realtime messages from Firestore
    useEffect(() => {
        if (!orderId || !open || locked) return;

        // Ensure parent conversation container exists
        const convRef = doc(db, "conversations", orderId);
        const validParticipants = Array.from(
            new Set(
                [currentUser.uid, peer.id].filter(
                    (id): id is string =>
                        Boolean(id && typeof id === "string" && !["expert", "provider", "customer", "unknown_provider"].includes(id))
                )
            )
        );
        const payload: Record<string, any> = {
            orderId,
            expertId: currentUser.uid,
            expertName: currentUser.displayName || "Specialist",
            userName: peer.name,
            title: `Service Order #${orderId.slice(-6).toUpperCase()}`,
            updatedAt: serverTimestamp(),
        };
        if (peer.id && !["expert", "provider", "customer", "unknown_provider"].includes(peer.id)) {
            payload.userId = peer.id;
        }
        if (validParticipants.length > 0) {
            payload.participants = validParticipants;
        }
        setDoc(convRef, payload, { merge: true }).catch(() => {});

        // Messages listener
        const msgsRef = collection(db, "conversations", orderId, "messages");
        const q = query(msgsRef, orderBy("createdAt", "asc"));

        const unsub = onSnapshot(
            q,
            (snapshot) => {
                const loaded = snapshot.docs.map((d) => ({
                    id: d.id,
                    ...d.data(),
                })) as OrderChatMessage[];
                setMessages(loaded);
                setTimeout(scrollToBottom, 100);
            },
            (err) => {
                console.warn("Provider messages listener error:", err);
            }
        );

        // Peer typing presence listener
        const peerTypingRef = doc(db, "conversations", orderId, "typing", peer.id);
        const unsubTyping = onSnapshot(
            peerTypingRef,
            (snap) => {
                if (snap.exists()) {
                    const data = snap.data();
                    const typing = Boolean(data.typing);
                    const stamp = data.updatedAt?.toMillis?.() || Date.now();
                    setPeerTyping(typing && Date.now() - stamp < 6000);
                } else {
                    setPeerTyping(false);
                }
            },
            (err) => {
                console.warn("Provider typing listener error:", err);
            }
        );

        return () => {
            unsub();
            unsubTyping();
        };
    }, [orderId, open, currentUser, peer, locked]);

    // 2. Broadcast user typing
    const broadcastTyping = () => {
        if (!orderId || !currentUser.uid) return;
        const myTypingRef = doc(db, "conversations", orderId, "typing", currentUser.uid);
        setDoc(myTypingRef, { typing: true, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});

        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => {
            setDoc(myTypingRef, { typing: false, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
        }, 2500);
    };

    // 3. Send message
    const handleSendMessage = async (textToSend?: string) => {
        const parsedContent = chatMessage.safeParse(textToSend || draft);
        if (!parsedContent.success) {
            if ((textToSend || draft).trim()) toast.error(parsedContent.error.issues[0].message);
            return;
        }
        const content = parsedContent.data;
        if (!orderId || sending || locked) return;

        setSending(true);
        try {
            const msgsRef = collection(db, "conversations", orderId, "messages");
            await addDoc(msgsRef, {
                senderId: currentUser.uid,
                senderName: currentUser.displayName || "Specialist",
                senderRole: "provider",
                text: content,
                createdAt: serverTimestamp(),
            });

            // Update conversation doc summary
            const convRef = doc(db, "conversations", orderId);
            await setDoc(
                convRef,
                {
                    lastMessage: content,
                    lastMessageAt: serverTimestamp(),
                    lastSenderId: currentUser.uid,
                    updatedAt: serverTimestamp(),
                },
                { merge: true }
            );

            // Clear typing
            const myTypingRef = doc(db, "conversations", orderId, "typing", currentUser.uid);
            await setDoc(myTypingRef, { typing: false }, { merge: true });

            setDraft("");
            setTimeout(scrollToBottom, 50);
        } catch (err) {
            console.error("Failed to send message:", err);
        } finally {
            setSending(false);
        }
    };

    const formatMsgTime = (ts: Timestamp | null) => {
        if (!ts?.toDate) return "";
        return ts.toDate().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    };

    const peerInitial = (peer.name || "C").charAt(0).toUpperCase();

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                side="right"
                className="w-full sm:max-w-md p-0 flex flex-col h-full bg-slate-50 border-l border-slate-200"
            >
                {/* Header with Customer Info */}
                <SheetHeader className="p-4 border-b border-slate-200/90 bg-white shadow-2xs shrink-0">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="relative">
                                {peer.photo ? (
                                    <img
                                        src={peer.photo}
                                        alt={peer.name}
                                        className="w-10 h-10 rounded-full object-cover ring-2 ring-emerald-300 shadow-2xs shrink-0"
                                    />
                                ) : (
                                    <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-400 text-slate-950 font-black text-sm flex items-center justify-center ring-2 ring-emerald-300 shadow-2xs shrink-0">
                                        {peerInitial}
                                    </div>
                                )}
                                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                            </div>

                            <div className="min-w-0">
                                <SheetTitle className="text-base font-black text-slate-900 truncate">
                                    {peer.name}
                                </SheetTitle>
                                <div className="flex items-center gap-1.5">
                                    <Badge variant="outline" className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border-emerald-200 px-1.5 py-0 h-4">
                                        Client
                                    </Badge>
                                    <span className="text-[11px] text-slate-400">· Booking Customer</span>
                                </div>
                            </div>
                        </div>

                        {/* Call Button in Chat Header */}
                        {onStartCall && !locked && (
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                    onStartCall();
                                }}
                                className="h-9 px-3 rounded-xl border-emerald-300 text-emerald-900 bg-emerald-50 hover:bg-emerald-100 font-bold text-xs gap-1.5 shadow-2xs cursor-pointer shrink-0"
                            >
                                <Phone className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Call</span>
                            </Button>
                        )}
                    </div>
                </SheetHeader>

                {/* Privacy and Escrow Security Notice */}
                <div className={`px-4 py-2 border-b flex items-center gap-2 text-[11px] shrink-0 ${
                    locked
                        ? "bg-gray-50 border-gray-200 text-gray-600"
                        : "bg-emerald-50/70 border-emerald-100 text-emerald-900"
                }`}>
                    <Lock className={`w-3.5 h-3.5 shrink-0 ${locked ? "text-gray-500" : "text-emerald-700"}`} />
                    {locked ? (
                        <span>This service is resolved. Calling and messaging are no longer available.</span>
                    ) : (
                        <span>In-app chat is monitored for safety. Never request direct cash outside escrow.</span>
                    )}
                </div>

                {/* Messages Feed */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {messages.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-center p-6 text-slate-400 space-y-2">
                            <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center">
                                <Sparkles className="w-6 h-6" />
                            </div>
                            <p className="text-sm font-bold text-slate-800">Direct Chat with {peer.name}</p>
                            <p className="text-xs text-slate-500 max-w-xs">
                                Inform the client of your arrival, get building gate directions, or verify job scope.
                            </p>
                        </div>
                    ) : (
                        messages.map((msg) => {
                            const isMe = msg.senderId === currentUser.uid;
                            return (
                                <div
                                    key={msg.id}
                                    className={`flex flex-col ${isMe ? "items-end" : "items-start"}`}
                                >
                                    <div
                                        className={`max-w-[82%] px-4 py-2.5 rounded-2xl text-xs sm:text-sm shadow-2xs leading-relaxed ${
                                            isMe
                                                ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-br-xs font-medium"
                                                : "bg-white text-slate-900 border border-slate-200/80 rounded-bl-xs"
                                        }`}
                                    >
                                        <p className="break-words">{msg.text}</p>
                                    </div>
                                    <span className="text-[10px] text-slate-400 mt-1 flex items-center gap-1 px-1">
                                        {formatMsgTime(msg.createdAt)}
                                        {isMe && <CheckCheck className="w-3 h-3 text-emerald-500" />}
                                    </span>
                                </div>
                            );
                        })
                    )}

                    {/* Peer typing indicator */}
                    {peerTyping && <TypingDots />}

                    <div ref={messagesEndRef} />
                </div>

                {/* Quick Reply Suggestion Chips */}
                {!locked && (
                    <div className="px-3 pt-2 pb-1 bg-white border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0">
                        {PROVIDER_QUICK_REPLIES.map((suggestion, idx) => (
                            <button
                                key={idx}
                                type="button"
                                onClick={() => handleSendMessage(suggestion)}
                                className="whitespace-nowrap px-3 py-1 rounded-full bg-slate-100 hover:bg-emerald-100 text-slate-700 hover:text-emerald-950 text-[11px] font-medium border border-slate-200/80 transition-colors cursor-pointer shrink-0"
                            >
                                {suggestion}
                            </button>
                        ))}
                    </div>
                )}

                {/* Input Bar */}
                <div className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0">
                    <Input
                        value={draft}
                        onChange={(e) => {
                            setDraft(e.target.value);
                            broadcastTyping();
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                                e.preventDefault();
                                handleSendMessage();
                            }
                        }}
                        placeholder={locked ? "This order is closed" : `Message ${peer.name}...`}
                        disabled={locked}
                        className="h-10 text-xs sm:text-sm rounded-xl border-slate-200 focus-visible:ring-emerald-500 bg-slate-50 disabled:opacity-60"
                    />
                    <Button
                        size="icon"
                        aria-label="Send message"
                        onClick={() => handleSendMessage()}
                        disabled={!draft.trim() || sending || locked}
                        className="h-10 w-10 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shrink-0 shadow-xs cursor-pointer disabled:opacity-50"
                    >
                        <Send className="w-4 h-4" />
                    </Button>
                </div>
            </SheetContent>
        </Sheet>
    );
}
