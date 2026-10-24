import { useEffect, useRef, useState, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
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
    ArrowLeft,
    Send,
    Phone,
    Video,
    ShieldCheck,
    CheckCheck,
    Calendar,
    Clock,
    Copy,
    Check,
    Sparkles,
    Lock,
    Info,
    ChevronDown,
    ChevronUp,
} from "lucide-react";
import { toast } from "sonner";
import { chatMessage } from "@/lib/validation";
import { auth, db } from "@/config/firebase";
import { useConversation, type ConversationSeed, type ChatMessage } from "@/hooks/use-conversation";
import { Button } from "@/components/ui/button.tsx";

const QUICK_REPLIES = [
    "Hi, are you available now? 👋",
    "I'm ready for our session! 💼",
    "Where are you currently located? 📍",
    "Can you share a quick update?",
    "Thank you so much! 🙏",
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
    return (name || "Expert")
        .split(" ")
        .map((n) => n[0])
        .filter(Boolean)
        .slice(0, 2)
        .join("")
        .toUpperCase();
}

function TypingIndicator({ expertName }: { expertName: string }) {
    return (
        <div className="flex items-center gap-2 max-w-[75%] my-2 animate-in fade-in duration-200">
            <div className="w-7 h-7 rounded-full bg-amber-100 text-amber-800 text-xs font-bold flex items-center justify-center shrink-0 border border-amber-200">
                {getInitials(expertName)}
            </div>
            <div className="bg-white border border-slate-200/80 rounded-2xl rounded-tl-xs px-4 py-2.5 shadow-2xs flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-bounce [animation-delay:-0.3s]" />
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-bounce [animation-delay:-0.15s]" />
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-bounce" />
            </div>
        </div>
    );
}

function MessageExpertPage() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const requestId = params.get("requestId") || "";
    const orderIdParam = params.get("orderId");

    const [seed, setSeed] = useState<ConversationSeed | null>(null);
    const [orderInfo, setOrderInfo] = useState<any>(null);
    const [notFound, setNotFound] = useState(false);
    const [draft, setDraft] = useState("");
    const [sending, setSending] = useState(false);
    const [showDetailsBanner, setShowDetailsBanner] = useState(true);
    const [copiedOtp, setCopiedOtp] = useState(false);

    const bottomRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Resolve conversation & participants
    useEffect(() => {
        if (!requestId) {
            setNotFound(true);
            return;
        }

        const uid = auth.currentUser?.uid;
        if (!uid) return;

        let cancelled = false;

        (async () => {
            try {
                // 1. Direct check on conversations/{requestId}
                const convSnap = await getDoc(doc(db, "conversations", requestId));
                if (convSnap.exists() && !cancelled) {
                    const c = convSnap.data();
                    setSeed({
                        requestId,
                        orderId: c.orderId || orderIdParam || null,
                        userId: c.userId || uid,
                        userName: c.userName || auth.currentUser?.displayName || "You",
                        userProfileImage: c.userProfileImage || auth.currentUser?.photoURL || "",
                        expertId: c.expertId || "",
                        expertName: c.expertName || "Field Expert",
                        expertProfileImage: c.expertProfileImage || "",
                        title: c.title || "Consultation",
                    });

                    // If orderId exists, load order details for calls/OTP
                    const effOrderId = c.orderId || orderIdParam;
                    if (effOrderId) {
                        const oSnap = await getDoc(doc(db, "orders", effOrderId));
                        if (oSnap.exists() && !cancelled) {
                            setOrderInfo({ id: oSnap.id, ...oSnap.data() });
                        }
                    }
                    return;
                }

                // 2. Check orders by orderId or requestId
                if (orderIdParam) {
                    const oSnap = await getDoc(doc(db, "orders", orderIdParam));
                    if (oSnap.exists() && !cancelled) {
                        const o = oSnap.data();
                        setOrderInfo({ id: oSnap.id, ...o });
                        setSeed({
                            requestId,
                            orderId: orderIdParam,
                            userId: o.userId || uid,
                            userName: o.userName || auth.currentUser?.displayName || "You",
                            userProfileImage: o.userProfileImage || auth.currentUser?.photoURL || "",
                            expertId: o.expertId || o.providerId || o.acceptedBy || "",
                            expertName: o.expertName || o.providerName || "Field Expert",
                            expertProfileImage: o.expertProfileImage || o.providerProfileImage || "",
                            title: o.consultationName || o.expertiseType || "Consultation",
                        });
                        return;
                    }
                }

                // 3. Query orders where requestId == requestId
                const ordersQ = query(
                    collection(db, "orders"),
                    where("requestId", "==", requestId)
                );
                const ordersSnap = await getDocs(ordersQ);
                if (!ordersSnap.empty && !cancelled) {
                    const oDoc = ordersSnap.docs[0];
                    const o = oDoc.data();
                    setOrderInfo({ id: oDoc.id, ...o });
                    setSeed({
                        requestId,
                        orderId: oDoc.id,
                        userId: o.userId || uid,
                        userName: o.userName || auth.currentUser?.displayName || "You",
                        userProfileImage: o.userProfileImage || auth.currentUser?.photoURL || "",
                        expertId: o.expertId || o.providerId || o.acceptedBy || "",
                        expertName: o.expertName || o.providerName || "Field Expert",
                        expertProfileImage: o.expertProfileImage || o.providerProfileImage || "",
                        title: o.consultationName || o.expertiseType || "Consultation",
                    });
                    return;
                }

                // 4. Fall back to consultationRequests/{requestId}
                const reqSnap = await getDoc(doc(db, "consultationRequests", requestId));
                if (reqSnap.exists() && !cancelled) {
                    const r = reqSnap.data();
                    setSeed({
                        requestId,
                        orderId: r.bookingId || null,
                        userId: r.userId || uid,
                        userName: r.userName || auth.currentUser?.displayName || "You",
                        userProfileImage: r.userProfileImage || auth.currentUser?.photoURL || "",
                        expertId: r.acceptedBy || r.expertId || "",
                        expertName: r.acceptedByName || r.expertName || "Field Expert",
                        expertProfileImage: r.acceptedByProfileImage || r.expertProfileImage || "",
                        title: r.expertiseType || "Consultation",
                    });
                    return;
                }

                // 5. Fall back to marketplace seller/provider direct chat
                const providerIdParam = params.get("providerId") || params.get("sellerId") || params.get("recipientId");
                if (providerIdParam) {
                    let pSnap = await getDoc(doc(db, "users", providerIdParam));
                    if (!pSnap.exists()) {
                        pSnap = await getDoc(doc(db, "providers", providerIdParam));
                    }
                    const pData = pSnap.exists() ? pSnap.data() : null;
                    const storeNameParam = params.get("storeName") || params.get("name");
                    const productTitleParam = params.get("productTitle");
                    const effName =
                        pData?.businessName ||
                        pData?.fullName ||
                        pData?.name ||
                        storeNameParam ||
                        "Merchant Seller";
                    const effPhoto = pData?.profileImage || pData?.photoURL || "";
                    const effTitle = productTitleParam
                        ? `Inquiry: ${productTitleParam}`
                        : `Marketplace: ${effName}`;

                    if (!cancelled) {
                        setSeed({
                            requestId,
                            orderId: null,
                            userId: uid,
                            userName: auth.currentUser?.displayName || "You",
                            userProfileImage: auth.currentUser?.photoURL || "",
                            expertId: providerIdParam,
                            expertName: effName,
                            expertProfileImage: effPhoto,
                            title: effTitle,
                        });
                        return;
                    }
                }

                if (!cancelled) setNotFound(true);
            } catch (err) {
                console.error("Failed to load consultation context:", err);
                if (!cancelled) setNotFound(true);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [requestId, orderIdParam]);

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

        // Auto-expand textarea up to max-h-32
        e.target.style.height = "auto";
        e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
    };

    const expertName = conversation?.expertName || seed?.expertName || orderInfo?.expertName || "Field Expert";
    const expertPhoto = conversation?.expertProfileImage || seed?.expertProfileImage || orderInfo?.expertProfileImage || "";
    const consultationTitle = conversation?.title || seed?.title || orderInfo?.consultationName || "Consultation";
    const effectiveOrderId = conversation?.orderId || seed?.orderId || orderInfo?.id;
    const isPhysical = orderInfo?.sessionType === "physical" || orderInfo?.mode === "physical";
    const isOnline = orderInfo?.sessionType === "online" || orderInfo?.mode === "online";
    const expertPhone = orderInfo?.expertPhone || orderInfo?.providerPhone;
    // The doorstep code lives in orderSecrets (customer-only); older bookings kept it on the order.
    const [secretOtp, setSecretOtp] = useState<string | null>(null);
    useEffect(() => {
        if (!orderInfo?.id) return;
        getDoc(doc(db, "orderSecrets", orderInfo.id))
            .then((snap) => setSecretOtp(snap.exists() ? (snap.data().startOtp as string) || null : null))
            .catch((err) => console.warn("Could not load doorstep code:", err));
    }, [orderInfo?.id]);
    const doorstepOtp = secretOtp || orderInfo?.startOtp;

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

    const handleCopyOtp = () => {
        if (!doorstepOtp) return;
        navigator.clipboard.writeText(doorstepOtp);
        setCopiedOtp(true);
        toast.success("Doorstep code copied!");
        setTimeout(() => setCopiedOtp(false), 2000);
    };

    if (notFound) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
                <div className="max-w-md w-full bg-white rounded-3xl p-8 text-center shadow-lg border border-slate-100">
                    <div className="w-16 h-16 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl font-bold">
                        💬
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 mb-2">Conversation Unavailable</h2>
                    <p className="text-sm text-slate-500 mb-6">
                        We couldn't connect to this consultation thread. It may still be pairing with an expert or the link is expired.
                    </p>
                    <div className="flex gap-3">
                        <Button
                            variant="outline"
                            className="flex-1 rounded-xl h-11"
                            onClick={() => navigate("/messages")}
                        >
                            View Inbox
                        </Button>
                        <Button
                            className="flex-1 rounded-xl h-11 bg-[#FFDB58] hover:bg-amber-400 text-slate-900 font-bold"
                            onClick={() => navigate(-1)}
                        >
                            Go Back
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
                            {expertPhoto ? (
                                <img
                                    src={expertPhoto}
                                    alt={expertName}
                                    className="w-10 h-10 rounded-full object-cover ring-2 ring-amber-300"
                                />
                            ) : (
                                <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-amber-400 to-amber-200 text-slate-900 font-bold flex items-center justify-center text-sm shadow-2xs ring-2 ring-amber-300">
                                    {getInitials(expertName)}
                                </div>
                            )}
                            <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white" />
                        </div>

                        <div className="min-w-0 flex flex-col">
                            <div className="flex items-center gap-1.5">
                                <h1 className="text-sm font-bold text-slate-900 truncate">
                                    {expertName}
                                </h1>
                                <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" />
                            </div>
                            <p className="text-xs text-slate-500 truncate flex items-center gap-1">
                                {peerTyping ? (
                                    <span className="text-amber-600 font-semibold animate-pulse flex items-center gap-1">
                                        typing...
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
                                onClick={() => navigate(`/field-experts/consultation-call?orderId=${effectiveOrderId}&mode=video`)}
                                className="h-9 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white font-bold text-xs gap-1.5 shadow-2xs"
                            >
                                <Video className="w-4 h-4" />
                                <span className="hidden sm:inline">Join Call</span>
                            </Button>
                        )}

                        {isPhysical && expertPhone && (
                            <a href={`tel:${expertPhone}`}>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-9 px-3 rounded-xl border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs gap-1.5"
                                >
                                    <Phone className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="hidden sm:inline">Call</span>
                                </Button>
                            </a>
                        )}

                        {effectiveOrderId && (
                            <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => setShowDetailsBanner((prev) => !prev)}
                                className="rounded-xl w-9 h-9 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                                title="Toggle details"
                            >
                                <Info className="w-4 h-4" />
                            </Button>
                        )}
                    </div>
                </div>

                {/* Collapsible Session Context Banner */}
                {showDetailsBanner && (orderInfo || consultationTitle) && (
                    <div className="max-w-4xl mx-auto mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg">
                                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                                {consultationTitle}
                            </span>

                            {orderInfo?.preferredDate && (
                                <span className="inline-flex items-center gap-1 text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                                    <Calendar className="w-3 h-3 text-slate-400" />
                                    {orderInfo.preferredDate} {orderInfo.preferredTime && `• ${orderInfo.preferredTime}`}
                                </span>
                            )}
                        </div>

                        {doorstepOtp && isPhysical && (
                            <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 text-amber-900 px-2.5 py-1 rounded-lg">
                                <span className="text-[11px] font-medium text-amber-800">Doorstep Code:</span>
                                <span className="font-mono font-bold text-xs tracking-wider">{doorstepOtp}</span>
                                <button
                                    onClick={handleCopyOtp}
                                    className="p-1 hover:bg-amber-100 rounded text-amber-700"
                                    title="Copy code"
                                >
                                    {copiedOtp ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </header>

            {/* Messages Timeline */}
            <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
                <div className="max-w-3xl mx-auto space-y-6">
                    {/* Security Notice */}
                    <div className="flex items-center justify-center">
                        <div className="inline-flex items-center gap-1.5 bg-amber-50/80 border border-amber-200/80 text-amber-900/80 text-[11px] px-3.5 py-1 rounded-full shadow-2xs font-medium">
                            <Lock className="w-3 h-3 text-amber-600" />
                            <span>Messages are direct & secured by EazyBuka. Never share passwords or payment PINs.</span>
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
                                Say hello to {expertName}
                            </h3>
                            <p className="text-xs text-slate-500 max-w-sm mb-4">
                                Discuss session details, location directions, or questions before your consultation starts.
                            </p>
                            <div className="flex flex-wrap gap-2 justify-center max-w-md">
                                {QUICK_REPLIES.slice(0, 3).map((reply, i) => (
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

                    {peerTyping && <TypingIndicator expertName={expertName} />}
                    <div ref={bottomRef} />
                </div>
            </main>

            {/* Quick Suggestion Chips */}
            {messages.length > 0 && (
                <div className="bg-white/80 backdrop-blur-xs border-t border-slate-100 px-4 py-2">
                    <div className="max-w-3xl mx-auto flex items-center gap-2 overflow-x-auto no-scrollbar">
                        {QUICK_REPLIES.map((reply, i) => (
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
                            placeholder={`Message ${expertName}…`}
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

export default MessageExpertPage;
