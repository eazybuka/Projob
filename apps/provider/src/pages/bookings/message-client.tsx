import { useState, useRef, useEffect, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
    doc,
    getDoc,
    collection,
    query,
    where,
    getDocs,
    Timestamp,
} from "firebase/firestore";
import {
    Send,
    ArrowLeft,
    Phone,
    Video,
    ShieldCheck,
    CheckCheck,
    Calendar,
    Clock,
    MapPin,
    Lock,
    Sparkles,
    Info,
    UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { chatMessage } from "@/lib/validation";
import { auth, db } from "@/config/firebase";
import { useConversation, type ConversationSeed, type ChatMessage } from "@/hooks/use-conversation.tsx";
import { Button } from "@/components/ui/button";

const PROVIDER_QUICK_REPLIES = [
    "I'm on my way to your location 🚗",
    "I have arrived at your address 📍",
    "Ready to begin our consultation! 💼",
    "Please have your 6-digit Doorstep Code ready 🔐",
    "Service completed! Thank you so much 🙏",
];

function formatMessageTime(ts: Timestamp | null) {
    if (!ts) return "";
    const d = ts.toDate ? ts.toDate() : new Date();
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateHeader(ts: Timestamp | null) {
    if (!ts) return "Today";
    const d = ts.toDate ? ts.toDate() : new Date();
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function getInitials(name: string) {
    return (name || "Client")
        .split(" ")
        .map((n) => n[0])
        .filter(Boolean)
        .slice(0, 2)
        .join("")
        .toUpperCase();
}

function TypingIndicator({ clientName }: { clientName: string }) {
    return (
        <div className="flex items-center gap-2 max-w-[75%] my-2 animate-in fade-in duration-200">
            <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center shrink-0 border border-slate-300">
                {getInitials(clientName)}
            </div>
            <div className="bg-white border border-slate-200/80 rounded-2xl rounded-tl-xs px-4 py-2.5 shadow-2xs flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-bounce [animation-delay:-0.3s]" />
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-bounce [animation-delay:-0.15s]" />
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-bounce" />
            </div>
        </div>
    );
}

function MessageClientPage() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const requestIdParam = searchParams.get("requestId");
    const orderIdParam = searchParams.get("orderId");

    const [order, setOrder] = useState<any>(null);
    const [seed, setSeed] = useState<ConversationSeed | null>(null);
    const [notFound, setNotFound] = useState(false);
    const [draft, setDraft] = useState("");
    const [sending, setSending] = useState(false);
    const [showDetailsBanner, setShowDetailsBanner] = useState(true);

    const bottomRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const me = auth.currentUser;

    // Resolve order and conversation metadata
    useEffect(() => {
        if (!requestIdParam && !orderIdParam) {
            setNotFound(true);
            return;
        }

        const myUid = auth.currentUser?.uid;
        if (!myUid) return;

        let cancelled = false;

        (async () => {
            try {
                const targetRequestId = requestIdParam || "";

                // 1. Direct check on conversations/{targetRequestId}
                if (targetRequestId) {
                    const convSnap = await getDoc(doc(db, "conversations", targetRequestId));
                    if (convSnap.exists() && !cancelled) {
                        const c = convSnap.data();
                        setSeed({
                            requestId: targetRequestId,
                            orderId: c.orderId || orderIdParam || null,
                            userId: c.userId || "",
                            userName: c.userName || "Client",
                            userProfileImage: c.userProfileImage || "",
                            expertId: c.expertId || myUid,
                            expertName: c.expertName || auth.currentUser?.displayName || "Specialist",
                            expertProfileImage: c.expertProfileImage || auth.currentUser?.photoURL || "",
                            title: c.title || "Consultation",
                        });

                        const effOrderId = c.orderId || orderIdParam;
                        if (effOrderId) {
                            const oSnap = await getDoc(doc(db, "orders", effOrderId));
                            if (oSnap.exists() && !cancelled) {
                                setOrder({ id: oSnap.id, ...oSnap.data() });
                            }
                        }
                        return;
                    }
                }

                // 2. Fetch order by orderId
                if (orderIdParam) {
                    const oSnap = await getDoc(doc(db, "orders", orderIdParam));
                    if (oSnap.exists() && !cancelled) {
                        const o = oSnap.data();
                        setOrder({ id: oSnap.id, ...o });
                        const reqId = targetRequestId || o.requestId || orderIdParam;
                        setSeed({
                            requestId: reqId,
                            orderId: orderIdParam,
                            userId: o.userId || "",
                            userName: o.userName || "Client",
                            userProfileImage: o.userProfileImage || "",
                            expertId: o.expertId || o.providerId || myUid,
                            expertName: o.expertName || o.providerName || auth.currentUser?.displayName || "Specialist",
                            expertProfileImage: o.expertProfileImage || o.providerProfileImage || auth.currentUser?.photoURL || "",
                            title: o.consultationName || o.service?.serviceName || "Consultation",
                        });
                        return;
                    }
                }

                // 3. Query orders by requestId
                if (targetRequestId) {
                    const ordersQ = query(
                        collection(db, "orders"),
                        where("requestId", "==", targetRequestId)
                    );
                    const ordersSnap = await getDocs(ordersQ);
                    if (!ordersSnap.empty && !cancelled) {
                        const oDoc = ordersSnap.docs[0];
                        const o = oDoc.data();
                        setOrder({ id: oDoc.id, ...o });
                        setSeed({
                            requestId: targetRequestId,
                            orderId: oDoc.id,
                            userId: o.userId || "",
                            userName: o.userName || "Client",
                            userProfileImage: o.userProfileImage || "",
                            expertId: o.expertId || o.providerId || myUid,
                            expertName: o.expertName || o.providerName || auth.currentUser?.displayName || "Specialist",
                            expertProfileImage: o.expertProfileImage || o.providerProfileImage || auth.currentUser?.photoURL || "",
                            title: o.consultationName || o.service?.serviceName || "Consultation",
                        });
                        return;
                    }

                    // 4. Consultation request check
                    const reqSnap = await getDoc(doc(db, "consultationRequests", targetRequestId));
                    if (reqSnap.exists() && !cancelled) {
                        const r = reqSnap.data();
                        setSeed({
                            requestId: targetRequestId,
                            orderId: r.bookingId || null,
                            userId: r.userId || "",
                            userName: r.userName || "Client",
                            userProfileImage: r.userProfileImage || "",
                            expertId: r.acceptedBy || myUid,
                            expertName: r.acceptedByName || auth.currentUser?.displayName || "Specialist",
                            expertProfileImage: r.acceptedByProfileImage || auth.currentUser?.photoURL || "",
                            title: r.expertiseType || "Consultation",
                        });
                        return;
                    }
                }

                if (!cancelled) setNotFound(true);
            } catch (err) {
                console.error("Failed to load conversation for provider:", err);
                if (!cancelled) setNotFound(true);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [requestIdParam, orderIdParam]);

    const requestId = requestIdParam || seed?.requestId || order?.requestId || null;

    const {
        messages,
        conversation,
        loading,
        peerTyping,
        sendMessage,
        setTyping,
        myId,
    } = useConversation(requestId, seed);

    // Auto-scroll on new message or typing
    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages.length, peerTyping]);

    const handleSend = async (textToSend?: string) => {
        const parsedText = chatMessage.safeParse(textToSend || draft);
        if (!parsedText.success) {
            // Blank is just ignored; anything else (too long) is explained.
            if ((textToSend || draft).trim()) toast.error(parsedText.error.issues[0].message);
            return;
        }
        const text = parsedText.data;
        if (sending) return;

        setSending(true);
        if (!textToSend) setDraft("");

        try {
            await sendMessage(text);
            if (textareaRef.current) {
                textareaRef.current.style.height = "auto";
            }
        } catch (err) {
            toast.error("Couldn't send your message. Please try again.");
            if (!textToSend) setDraft(text);
        } finally {
            setSending(false);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    };

    const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        setDraft(e.target.value);
        if (e.target.value.trim()) {
            setTyping(true);
        } else {
            setTyping(false);
        }

        e.target.style.height = "auto";
        e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
    };

    const clientName = conversation?.userName || seed?.userName || order?.userName || "Client";
    const clientPhoto = conversation?.userProfileImage || seed?.userProfileImage || order?.userProfileImage || "";
    const consultationTitle = conversation?.title || seed?.title || order?.consultationName || "Consultation";
    const effectiveOrderId = conversation?.orderId || seed?.orderId || order?.id;
    const isPhysical = order?.sessionType === "physical" || order?.mode === "physical";
    const isOnline = order?.sessionType === "online" || order?.mode === "online";
    const clientPhone = order?.userPhone || order?.contactNumber;
    const address = order?.address;

    // Group messages by date
    const groupedMessages = useMemo(() => {
        const groups: { date: string; items: ChatMessage[] }[] = [];
        messages.forEach((msg) => {
            const dateStr = formatDateHeader(msg.createdAt);
            const lastGroup = groups[groups.length - 1];
            if (lastGroup && lastGroup.date === dateStr) {
                lastGroup.items.push(msg);
            } else {
                groups.push({ date: dateStr, items: [msg] });
            }
        });
        return groups;
    }, [messages]);

    if (notFound) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
                <div className="max-w-md w-full bg-white rounded-3xl p-8 text-center shadow-lg border border-slate-100">
                    <div className="w-16 h-16 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl font-bold">
                        💬
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 mb-2">Conversation Unavailable</h2>
                    <p className="text-sm text-slate-500 mb-6">
                        We couldn't connect to this consultation booking. Please open it from your Bookings list.
                    </p>
                    <div className="flex gap-3">
                        <Button
                            variant="outline"
                            className="flex-1 rounded-xl h-11"
                            onClick={() => navigate("/messages")}
                        >
                            Messages
                        </Button>
                        <Button
                            className="flex-1 rounded-xl h-11 bg-[#FFDB58] hover:bg-amber-400 text-slate-900 font-bold"
                            onClick={() => navigate("/bookings")}
                        >
                            Bookings
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col h-[100dvh] bg-[#F8FAFC]">
            {/* Top Navigation Bar */}
            <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 py-2.5 sm:px-6 shadow-2xs">
                <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
                    {/* Left: Back + Avatar + Status */}
                    <div className="flex items-center gap-3 min-w-0">
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => navigate(-1)}
                            className="rounded-full w-9 h-9 text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
                            aria-label="Back"
                        >
                            <ArrowLeft className="w-5 h-5" />
                        </Button>

                        <div className="relative shrink-0">
                            {clientPhoto ? (
                                <img
                                    src={clientPhoto}
                                    alt={clientName}
                                    className="w-10 h-10 rounded-full object-cover ring-2 ring-slate-200"
                                />
                            ) : (
                                <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 font-bold flex items-center justify-center text-sm shadow-2xs ring-2 ring-slate-200">
                                    {getInitials(clientName)}
                                </div>
                            )}
                            <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white" />
                        </div>

                        <div className="min-w-0 flex flex-col">
                            <div className="flex items-center gap-1.5">
                                <h1 className="text-sm font-bold text-slate-900 truncate">
                                    {clientName}
                                </h1>
                                <span className="bg-slate-100 text-slate-600 text-[10px] font-bold px-1.5 py-0.5 rounded-sm">
                                    Client
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 truncate flex items-center gap-1">
                                {peerTyping ? (
                                    <span className="text-amber-600 font-semibold animate-pulse flex items-center gap-1">
                                        Client is typing...
                                    </span>
                                ) : (
                                    <span>{consultationTitle}</span>
                                )}
                            </p>
                        </div>
                    </div>

                    {/* Right: Call & Info Actions */}
                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        {isOnline && effectiveOrderId && (
                            <Button
                                size="sm"
                                onClick={() => navigate(`/bookings/consultation-call?orderId=${effectiveOrderId}&mode=video`)}
                                className="h-9 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white font-bold text-xs gap-1.5 shadow-2xs"
                            >
                                <Video className="w-4 h-4" />
                                <span className="hidden sm:inline">Start Call</span>
                            </Button>
                        )}

                        {clientPhone && (
                            <a href={`tel:${clientPhone}`}>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-9 px-3 rounded-xl border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs gap-1.5"
                                >
                                    <Phone className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="hidden sm:inline">Call Client</span>
                                </Button>
                            </a>
                        )}

                        {effectiveOrderId && (
                            <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => setShowDetailsBanner((prev) => !prev)}
                                className="rounded-xl w-9 h-9 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                                title="Toggle booking info"
                            >
                                <Info className="w-4 h-4" />
                            </Button>
                        )}
                    </div>
                </div>

                {/* Collapsible Session Context Banner */}
                {showDetailsBanner && (order || consultationTitle) && (
                    <div className="max-w-4xl mx-auto mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg">
                                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                                {consultationTitle}
                            </span>

                            {order?.preferredDate && (
                                <span className="inline-flex items-center gap-1 text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                                    <Calendar className="w-3 h-3 text-slate-400" />
                                    {order.preferredDate} {order.preferredTime && `• ${order.preferredTime}`}
                                </span>
                            )}

                            {address && isPhysical && (
                                <span className="inline-flex items-center gap-1 text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md max-w-xs truncate">
                                    <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                                    <span className="truncate">{address}</span>
                                </span>
                            )}
                        </div>

                        {effectiveOrderId && (
                            <button
                                onClick={() => navigate(`/bookings/consultation-details?orderId=${effectiveOrderId}`)}
                                className="text-amber-700 hover:text-amber-800 font-semibold underline text-xs"
                            >
                                View Order #{effectiveOrderId.slice(-6).toUpperCase()}
                            </button>
                        )}
                    </div>
                )}
            </header>

            {/* Messages Timeline */}
            <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
                <div className="max-w-3xl mx-auto space-y-6">
                    {/* Security Notice */}
                    <div className="flex items-center justify-center">
                        <div className="inline-flex items-center gap-1.5 bg-slate-100 border border-slate-200 text-slate-600 text-[11px] px-3.5 py-1 rounded-full shadow-2xs font-medium">
                            <Lock className="w-3 h-3 text-slate-500" />
                            <span>Client chat thread. Keep communications professional and on-platform.</span>
                        </div>
                    </div>

                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-20 text-slate-400 text-xs">
                            <div className="w-8 h-8 rounded-full border-2 border-amber-400 border-t-transparent animate-spin mb-3" />
                            <span>Loading conversation…</span>
                        </div>
                    ) : messages.length === 0 && !peerTyping ? (
                        <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
                            <div className="w-16 h-16 rounded-3xl bg-amber-100/70 border border-amber-200 text-2xl flex items-center justify-center mb-3 shadow-xs">
                                👋
                            </div>
                            <h3 className="text-base font-bold text-slate-900 mb-1">
                                Introduce yourself to {clientName}
                            </h3>
                            <p className="text-xs text-slate-500 max-w-sm mb-4">
                                Confirm arrival time, location landmarks, or answer any initial client inquiries.
                            </p>
                            <div className="flex flex-wrap gap-2 justify-center max-w-md">
                                {PROVIDER_QUICK_REPLIES.slice(0, 3).map((reply, i) => (
                                    <button
                                        key={i}
                                        onClick={() => handleSend(reply)}
                                        className="text-xs bg-white hover:bg-amber-50 text-slate-700 hover:text-amber-900 border border-slate-200 hover:border-amber-300 rounded-full px-3.5 py-1.5 shadow-2xs transition-colors"
                                    >
                                        {reply}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        groupedMessages.map((group, groupIdx) => (
                            <div key={groupIdx} className="space-y-3">
                                {/* Date Divider */}
                                <div className="flex items-center justify-center my-4">
                                    <span className="text-[11px] font-semibold text-slate-400 bg-slate-200/60 backdrop-blur-xs px-3 py-0.5 rounded-full">
                                        {group.date}
                                    </span>
                                </div>

                                {group.items.map((msg) => {
                                    const isMine = msg.senderId === myId;
                                    return (
                                        <div
                                            key={msg.id}
                                            className={`flex ${isMine ? "justify-end" : "justify-start"} group`}
                                        >
                                            <div
                                                className={`max-w-[82%] sm:max-w-[70%] px-4 py-2.5 shadow-2xs text-start transition-all ${
                                                    isMine
                                                        ? "bg-gradient-to-r from-amber-400 to-[#FFDB58] text-slate-900 rounded-2xl rounded-tr-xs font-normal"
                                                        : "bg-white border border-slate-200/80 text-slate-800 rounded-2xl rounded-tl-xs shadow-xs"
                                                }`}
                                            >
                                                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                                                    {msg.text}
                                                </p>
                                                <div
                                                    className={`flex items-center justify-end gap-1 mt-1 text-[10px] ${
                                                        isMine ? "text-amber-900/70" : "text-slate-400"
                                                    }`}
                                                >
                                                    <span>{formatMessageTime(msg.createdAt)}</span>
                                                    {isMine && (
                                                        <CheckCheck className="w-3.5 h-3.5 text-amber-900/80 stroke-[2.5]" />
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ))
                    )}

                    {peerTyping && <TypingIndicator clientName={clientName} />}
                    <div ref={bottomRef} />
                </div>
            </main>

            {/* Quick Provider Suggestion Chips */}
            {messages.length > 0 && (
                <div className="bg-white/80 backdrop-blur-xs border-t border-slate-100 px-4 py-2">
                    <div className="max-w-3xl mx-auto flex items-center gap-2 overflow-x-auto no-scrollbar">
                        {PROVIDER_QUICK_REPLIES.map((reply, i) => (
                            <button
                                key={i}
                                onClick={() => handleSend(reply)}
                                className="whitespace-nowrap text-xs bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-900 border border-slate-200/80 hover:border-amber-300 rounded-full px-3 py-1 transition-colors shrink-0 shadow-2xs"
                            >
                                {reply}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Composer Footer */}
            <footer className="sticky bottom-0 z-30 bg-white border-t border-slate-200/80 p-3 sm:p-4">
                <div className="max-w-3xl mx-auto flex items-end gap-2.5">
                    <div className="flex-1 bg-slate-50 border border-slate-200 focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-200/50 rounded-2xl p-1.5 transition-all">
                        <textarea
                            ref={textareaRef}
                            value={draft}
                            onChange={handleTextChange}
                            onKeyDown={handleKeyDown}
                            onBlur={() => setTyping(false)}
                            placeholder={`Message ${clientName}…`}
                            rows={1}
                            className="w-full resize-none bg-transparent px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-hidden leading-relaxed"
                        />
                    </div>

                    <Button
                        onClick={() => handleSend()}
                        disabled={!draft.trim() || sending}
                        className="rounded-2xl w-11 h-11 bg-gradient-to-r from-amber-400 to-[#FFDB58] hover:from-amber-500 hover:to-amber-400 text-slate-900 font-bold shadow-xs hover:shadow-sm shrink-0 disabled:opacity-40 transition-all cursor-pointer"
                        aria-label="Send message"
                    >
                        <Send className="w-5 h-5" />
                    </Button>
                </div>
            </footer>
        </div>
    );
}

export default MessageClientPage;
