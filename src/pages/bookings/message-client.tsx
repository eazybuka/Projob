import { useState, useRef, useEffect, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Send, ArrowLeft } from "lucide-react";
import { auth } from "@/config/firebase";
import { subscribeToOrder } from "@/services/services.tsx";
import { useConversation, type ConversationSeed } from "@/hooks/use-conversation.tsx";
import type { Order } from "@/pages/bookings/bookings.tsx";

// Provider-side consultation chat. The provider is the "expert" participant; the
// client is the "user". Thread is shared with the user app via conversations/{requestId}.
function MessageClientPage() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const requestIdParam = searchParams.get("requestId");
    const orderId = searchParams.get("orderId");

    const [order, setOrder] = useState<Order | null>(null);
    const [newMessage, setNewMessage] = useState("");
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const me = auth.currentUser;

    // Load the order to resolve the client's identity, the consultation title, and
    // the phone number for the Call button.
    useEffect(() => {
        if (!orderId) return;
        const unsub = subscribeToOrder(orderId, (o) => setOrder(o));
        return () => unsub();
    }, [orderId]);

    const requestId = requestIdParam || order?.requestId || null;

    // Build the conversation seed once we know both participants. Until then the hook
    // stays idle (seed = null).
    const seed: ConversationSeed | null = useMemo(() => {
        if (!requestId || !me) return null;
        const clientId = order?.userId;
        if (!clientId) return null;
        return {
            requestId,
            orderId: orderId ?? null,
            userId: clientId,
            userName: order?.userName || "Client",
            userProfileImage: order?.userProfileImage || "",
            expertId: me.uid,
            expertName: me.displayName || "Expert",
            expertProfileImage: me.photoURL || "",
            title: order?.consultationName || order?.service?.serviceName || "Consultation",
        };
    }, [requestId, me, order, orderId]);

    const { messages, conversation, loading, sendMessage } = useConversation(requestId, seed);

    // Auto-scroll to the newest message.
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    const handleSend = async () => {
        const text = newMessage;
        if (!text.trim()) return;
        setNewMessage("");
        await sendMessage(text);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    };

    // Prefer the live order (has phone/extra), fall back to the conversation doc so
    // threads opened from the inbox (no orderId) still render a proper header.
    const clientName = order?.userName || conversation?.userName || "Client";
    const clientImage =
        order?.userProfileImage || conversation?.userProfileImage || "https://placehold.co/40x40";
    const title =
        order?.consultationName || order?.service?.serviceName || conversation?.title || "Consultation";

    // Chatting only needs the thread key. Calls live on the consultation's order page
    // (they need the paid order + booked hours), so this screen is chat-only.
    const notReady = !requestId;

    return (
        <div className="h-[calc(100vh-2rem)] flex flex-col bg-gray-50">
            {/* Header */}
            <div className="bg-white p-4 border-b border-gray-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => navigate(-1)}
                        className="text-gray-500 shrink-0"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </Button>
                    <img
                        src={clientImage}
                        alt={clientName}
                        className="w-10 h-10 rounded-full object-cover shrink-0"
                    />
                    <div className="flex flex-col items-start min-w-0">
                        <h1 className="text-base font-semibold text-gray-900 truncate">{clientName}</h1>
                        <p className="text-xs text-gray-500 truncate">{title}</p>
                    </div>
                </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {notReady ? (
                    <div className="h-full flex items-center justify-center text-center text-sm text-gray-500 px-6">
                        Open this chat from a consultation booking to start messaging the client.
                    </div>
                ) : loading ? (
                    <div className="h-full flex items-center justify-center text-sm text-gray-400">
                        Loading conversation…
                    </div>
                ) : messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-gray-400">
                        Say hello 👋
                    </div>
                ) : (
                    messages.map((message) => {
                        const mine = message.senderId === me?.uid;
                        return (
                            <div
                                key={message.id}
                                className={`flex ${mine ? "justify-end" : "justify-start"}`}
                            >
                                <div
                                    className={`max-w-[75%] rounded-2xl px-4 py-2 text-sm text-start ${
                                        mine
                                            ? "bg-[#FFDB58] text-gray-900 rounded-br-sm"
                                            : "bg-white border border-gray-200 text-gray-800 rounded-bl-sm"
                                    }`}
                                >
                                    <p className="whitespace-pre-wrap break-words leading-relaxed">
                                        {message.text}
                                    </p>
                                    <p
                                        className={`text-[10px] mt-1 ${
                                            mine ? "text-gray-700/70 text-right" : "text-gray-400 text-left"
                                        }`}
                                    >
                                        {message.createdAt?.toDate
                                            ? message.createdAt.toDate().toLocaleTimeString([], {
                                                  hour: "2-digit",
                                                  minute: "2-digit",
                                              })
                                            : ""}
                                    </p>
                                </div>
                            </div>
                        );
                    })
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <div className="p-3 border-t border-gray-200 bg-white">
                <div className="flex items-center gap-2">
                    <Input
                        value={newMessage}
                        onChange={(e) => setNewMessage(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Type your message…"
                        disabled={notReady}
                        className="flex-1"
                    />
                    <Button
                        onClick={handleSend}
                        disabled={notReady || !newMessage.trim()}
                        className="bg-[#FFDB58] text-white hover:bg-[#E6C34F]"
                        size="icon"
                    >
                        <Send className="w-4 h-4" />
                    </Button>
                </div>
            </div>
        </div>
    );
}

export default MessageClientPage;
