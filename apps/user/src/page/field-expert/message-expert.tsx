import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { doc, getDoc, Timestamp } from "firebase/firestore";
import { ArrowLeft, Send } from "lucide-react";
import { toast } from "sonner";
import { auth, db } from "@/config/firebase";
import { useConversation, type ConversationSeed } from "@/hooks/use-conversation";
import { Button } from "@/components/ui/button.tsx";

/* WhatsApp-style three-dot "typing…" bubble. */
function TypingDots() {
    return (
        <div className="flex w-fit items-center gap-1 rounded-2xl rounded-bl-md bg-gray-100 px-3 py-3">
            {[0, 200, 400].map((delay) => (
                <span
                    key={delay}
                    className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
                    style={{ animationDelay: `${delay}ms` }}
                />
            ))}
        </div>
    );
}

function fmtTime(ts: Timestamp | null) {
    const d = ts?.toDate?.();
    if (!d) return "";
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function initials(name: string) {
    return name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
}

function MessageExpertPage() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const requestId = params.get("requestId") || "";
    const orderId = params.get("orderId");

    const [seed, setSeed] = useState<ConversationSeed | null>(null);
    const [notFound, setNotFound] = useState(false);
    const [draft, setDraft] = useState("");

    const { messages, loading, peerTyping, sendMessage, setTyping, myId } = useConversation(seed);

    const bottomRef = useRef<HTMLDivElement>(null);

    // Resolve the thread's participants from the order (preferred) or the request.
    useEffect(() => {
        if (!requestId) {
            setNotFound(true);
            return;
        }
        const uid = auth.currentUser?.uid;
        if (!uid) return;

        (async () => {
            try {
                if (orderId) {
                    const snap = await getDoc(doc(db, "orders", orderId));
                    if (snap.exists()) {
                        const o = snap.data();
                        setSeed({
                            requestId,
                            orderId,
                            userId: o.userId || uid,
                            userName: o.userName || auth.currentUser?.displayName || "You",
                            userProfileImage: o.userProfileImage || auth.currentUser?.photoURL || "",
                            expertId: o.expertId || o.providerId,
                            expertName: o.expertName || o.providerName || "Expert",
                            expertProfileImage: o.expertProfileImage || o.providerProfileImage || "",
                            title: o.consultationName || o.expertiseType || "Consultation",
                        });
                        return;
                    }
                }
                // Fall back to the (owner-readable) consultation request.
                const snap = await getDoc(doc(db, "consultationRequests", requestId));
                if (!snap.exists() || !snap.data().acceptedBy) {
                    setNotFound(true);
                    return;
                }
                const r = snap.data();
                setSeed({
                    requestId,
                    orderId: null,
                    userId: r.userId || uid,
                    userName: r.userName || auth.currentUser?.displayName || "You",
                    userProfileImage: r.userProfileImage || auth.currentUser?.photoURL || "",
                    expertId: r.acceptedBy,
                    expertName: r.acceptedByName || "Expert",
                    expertProfileImage: r.acceptedByProfileImage || "",
                    title: r.expertiseType || "Consultation",
                });
            } catch (err) {
                console.error("Failed to load conversation source:", err);
                setNotFound(true);
            }
        })();
    }, [requestId, orderId]);

    // Keep the newest message (and the typing bubble) in view.
    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, peerTyping]);

    const handleSend = async () => {
        const text = draft.trim();
        if (!text) return;
        setDraft("");
        try {
            await sendMessage(text);
        } catch {
            toast.error("Couldn't send your message. Please try again.");
            setDraft(text); // let them retry without retyping
        }
    };

    if (notFound) {
        return (
            <div className="flex h-[70vh] flex-col items-center justify-center gap-3 text-center">
                <p className="text-lg font-semibold">Conversation unavailable</p>
                <p className="max-w-sm text-sm text-gray-500">
                    We couldn't find this consultation, or an expert hasn't been matched yet.
                </p>
                <Button className="bg-[#FFDB58] text-[#1F2937]" onClick={() => navigate(-1)}>
                    Go back
                </Button>
            </div>
        );
    }

    const expertName = seed?.expertName || "Expert";

    return (
        <div className="mx-auto flex h-[100dvh] max-w-2xl flex-col">
            {/* Chat header */}
            <div className="flex items-center gap-3 border-b border-[#F3F4F6] bg-white px-3 py-3">
                <button onClick={() => navigate(-1)} aria-label="Back" className="p-1 text-gray-600">
                    <ArrowLeft className="h-5 w-5" />
                </button>

                <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-[#FFF7D6] text-sm font-bold text-[#D4A900]">
                    {seed?.expertProfileImage ? (
                        <img src={seed.expertProfileImage} alt={expertName} className="h-full w-full object-cover" />
                    ) : (
                        initials(expertName)
                    )}
                </div>

                <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-gray-900">{expertName}</p>
                    <p className="truncate text-xs text-gray-500">
                        {peerTyping ? <span className="text-[#D4A900]">typing…</span> : seed?.title || "Consultation"}
                    </p>
                </div>
            </div>

            {/* Messages */}
            <div className="flex-1 space-y-2 overflow-y-auto bg-[#FAFAF7] px-3 py-4">
                {loading ? (
                    <p className="pt-10 text-center text-sm text-gray-400">Loading conversation…</p>
                ) : messages.length === 0 && !peerTyping ? (
                    <div className="pt-16 text-center text-sm text-gray-400">
                        <p className="text-2xl">👋</p>
                        <p>Say hello to {expertName}</p>
                    </div>
                ) : null}

                {messages.map((m) => {
                    const mine = m.senderId === myId;
                    return (
                        <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                            <div
                                className={`max-w-[78%] rounded-2xl px-3 py-2 text-sm ${
                                    mine
                                        ? "rounded-br-md bg-[#FFDB58] text-[#1F2937]"
                                        : "rounded-bl-md bg-gray-100 text-gray-900"
                                }`}
                            >
                                <p className="whitespace-pre-wrap break-words">{m.text}</p>
                                <p className={`mt-1 text-right text-[10px] ${mine ? "text-[#7c6a1f]" : "text-gray-400"}`}>
                                    {fmtTime(m.createdAt)}
                                </p>
                            </div>
                        </div>
                    );
                })}

                {peerTyping && <TypingDots />}
                <div ref={bottomRef} />
            </div>

            {/* Composer */}
            <div className="flex items-end gap-2 border-t border-[#F3F4F6] bg-white px-3 py-3">
                <textarea
                    value={draft}
                    onChange={(e) => {
                        setDraft(e.target.value);
                        if (e.target.value.trim()) setTyping(true);
                        else setTyping(false);
                    }}
                    onBlur={() => setTyping(false)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleSend();
                        }
                    }}
                    placeholder={`Message ${expertName}…`}
                    rows={1}
                    className="max-h-32 flex-1 resize-none rounded-2xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:border-[#FFDB58]"
                />
                <button
                    onClick={handleSend}
                    disabled={!draft.trim() || !seed}
                    aria-label="Send"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FFDB58] text-[#1F2937] disabled:opacity-40"
                >
                    <Send className="h-5 w-5" />
                </button>
            </div>
        </div>
    );
}

export default MessageExpertPage;
