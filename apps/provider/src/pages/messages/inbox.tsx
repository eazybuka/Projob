import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Header } from "@/components/ui/header.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { PackageOpen, User, MessageSquare } from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { useAuth } from "@/context/auth-context.tsx";
import {
    subscribeToProviderConversations,
    type ProviderConversation,
} from "@/services/services.tsx";

type FilterKey = "all" | "needs_reply";

// Provider messages inbox: every consultation thread the expert is in, newest first.
// "Needs reply" surfaces threads where the client sent the last message (i.e. the
// provider hasn't responded yet) — the "messages he missed" view.
function MessagesInboxPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const expertId = user?.uid || "";

    const [conversations, setConversations] = useState<ProviderConversation[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState<FilterKey>("all");

    useEffect(() => {
        if (!expertId) return;
        const unsub = subscribeToProviderConversations(expertId, (rows) => {
            setConversations(rows);
            setLoading(false);
        });
        return () => unsub();
    }, [expertId]);

    // The client last spoke (and it wasn't us) → awaiting the provider's reply.
    const needsReply = (c: ProviderConversation) =>
        !!c.lastSenderId && c.lastSenderId !== expertId;

    const needsReplyCount = useMemo(
        () => conversations.filter(needsReply).length,
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [conversations, expertId]
    );

    const shown = filter === "needs_reply" ? conversations.filter(needsReply) : conversations;

    const openThread = (c: ProviderConversation) => {
        const orderParam = c.orderId ? `&orderId=${c.orderId}` : "";
        navigate(`/bookings/message-client?requestId=${c.requestId || c.id}${orderParam}`);
    };

    const timeLabel = (c: ProviderConversation) => {
        const d = c.lastMessageAt?.toDate ? c.lastMessageAt.toDate() : null;
        if (!d) return "";
        const sameDay = new Date().toDateString() === d.toDateString();
        return sameDay
            ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    };

    const tabs: { id: FilterKey; label: string }[] = [
        { id: "all", label: `All (${conversations.length})` },
        { id: "needs_reply", label: `Needs reply (${needsReplyCount})` },
    ];

    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12">
            <Header Title="Messages" />

            {/* Filter */}
            <div className="flex space-x-1 bg-gray-100 rounded-lg p-1 max-w-sm mt-2">
                {tabs.map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => setFilter(tab.id)}
                        className={`flex-1 px-3 py-2 rounded-md text-sm font-medium transition-all ${
                            filter === tab.id
                                ? "bg-white text-gray-900 shadow-sm"
                                : "text-gray-500 hover:text-gray-800"
                        }`}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            {loading ? (
                <div className="w-full flex items-center justify-center py-20">
                    <BrandLoader size="md" message="Loading messages..." />
                </div>
            ) : shown.length === 0 ? (
                <Card className="mt-6">
                    <CardContent className="flex flex-col items-center justify-center py-14">
                        <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                        <p className="text-gray-600">
                            {filter === "needs_reply" ? "You're all caught up" : "No messages yet"}
                        </p>
                        <p className="text-sm text-gray-500 mt-1">
                            {filter === "needs_reply"
                                ? "Threads awaiting your reply will appear here."
                                : "Chats with your consultation clients will appear here."}
                        </p>
                    </CardContent>
                </Card>
            ) : (
                <div className="flex flex-col gap-2 mt-4">
                    {shown.map((c) => {
                        const unreplied = needsReply(c);
                        return (
                            <Card
                                key={c.id}
                                className="cursor-pointer hover:shadow-md transition-shadow"
                                onClick={() => openThread(c)}
                            >
                                <CardContent className="flex items-center gap-3 p-4">
                                    <div className="relative shrink-0">
                                        <div className="rounded-full overflow-hidden w-11 h-11 bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center">
                                            {c.userProfileImage ? (
                                                <img
                                                    src={c.userProfileImage}
                                                    alt={c.userName}
                                                    className="object-cover w-full h-full"
                                                />
                                            ) : (
                                                <User className="w-5 h-5 text-amber-600" />
                                            )}
                                        </div>
                                        {unreplied && (
                                            <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#E6C34F] border-2 border-white" />
                                        )}
                                    </div>

                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className={`truncate ${unreplied ? "font-semibold text-gray-900" : "font-medium text-gray-800"}`}>
                                                {c.userName || "Client"}
                                            </p>
                                            <span className="text-xs text-gray-400 shrink-0">{timeLabel(c)}</span>
                                        </div>
                                        <p className="text-xs text-gray-500 truncate">{c.title || "Consultation"}</p>
                                        <p className={`text-sm truncate mt-0.5 ${unreplied ? "text-gray-800" : "text-gray-500"}`}>
                                            {c.lastMessage ? (
                                                <>
                                                    {c.lastSenderId === expertId && (
                                                        <span className="text-gray-400">You: </span>
                                                    )}
                                                    {c.lastMessage}
                                                </>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 text-gray-400">
                                                    <MessageSquare className="w-3 h-3" /> No messages yet
                                                </span>
                                            )}
                                        </p>
                                    </div>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default MessagesInboxPage;
