import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import {
    MessageSquare,
    Search,
    ChevronRight,
    ArrowLeft,
    Sparkles,
    User,
    CheckCheck,
    Clock,
} from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { useAuth } from "@/context/auth-context.tsx";
import {
    subscribeToProviderConversations,
    type ProviderConversation,
} from "@/services/services.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";

type FilterKey = "all" | "needs_reply";

export default function MessagesInboxPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const expertId = user?.uid || "";

    const [conversations, setConversations] = useState<ProviderConversation[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState<FilterKey>("all");
    const [searchQuery, setSearchQuery] = useState("");

    useEffect(() => {
        if (!expertId) return;
        const unsub = subscribeToProviderConversations(expertId, (rows) => {
            setConversations(rows);
            setLoading(false);
        });
        return () => unsub();
    }, [expertId]);

    // The client last spoke (and it wasn't us) → awaiting the provider's reply.
    const isNeedsReply = (c: ProviderConversation) =>
        !!c.lastMessage && !!c.lastSenderId && c.lastSenderId !== expertId;

    const needsReplyCount = useMemo(
        () => conversations.filter(isNeedsReply).length,
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [conversations, expertId]
    );

    const filteredConversations = useMemo(() => {
        let result = filter === "needs_reply" ? conversations.filter(isNeedsReply) : conversations;
        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            result = result.filter(
                (c) =>
                    (c.userName && c.userName.toLowerCase().includes(q)) ||
                    (c.title && c.title.toLowerCase().includes(q)) ||
                    (c.lastMessage && c.lastMessage.toLowerCase().includes(q))
            );
        }
        return result;
    }, [conversations, filter, searchQuery, expertId]);

    const openThread = (c: ProviderConversation) => {
        const orderParam = c.orderId ? `&orderId=${c.orderId}` : "";
        navigate(`/bookings/message-client?requestId=${c.requestId || c.id}${orderParam}`);
    };

    const formatTimestamp = (createdAt: any) => {
        try {
            if (!createdAt) return "";
            const date = createdAt.toDate ? createdAt.toDate() : new Date(createdAt);
            return formatDistanceToNow(date, { addSuffix: true });
        } catch {
            return "";
        }
    };

    return (
        <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 pb-20 space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate(-1)}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-gray-700 transition-colors cursor-pointer"
                        title="Go back"
                    >
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight flex items-center gap-2">
                            Client Messages
                            {needsReplyCount > 0 && (
                                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-700 border border-blue-200">
                                    {needsReplyCount} awaiting reply
                                </span>
                            )}
                        </h1>
                        <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                            Direct communication channels with your clients and booked customers.
                        </p>
                    </div>
                </div>

                <Button
                    onClick={() => navigate("/field-experts/consultations")}
                    className="self-start sm:self-center bg-amber-500 hover:bg-amber-600 text-gray-950 font-bold text-xs rounded-xl shadow-xs"
                >
                    <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                    Active Consultations
                </Button>
            </div>

            {/* Filter and Search Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs">
                {/* Tabs */}
                <div className="flex items-center gap-1.5">
                    <button
                        onClick={() => setFilter("all")}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                            filter === "all"
                                ? "bg-gray-950 text-white shadow-xs"
                                : "bg-slate-100 text-gray-600 hover:bg-slate-200"
                        }`}
                    >
                        All ({conversations.length})
                    </button>
                    <button
                        onClick={() => setFilter("needs_reply")}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                            filter === "needs_reply"
                                ? "bg-gray-950 text-white shadow-xs"
                                : "bg-slate-100 text-gray-600 hover:bg-slate-200"
                        }`}
                    >
                        Needs Reply ({needsReplyCount})
                    </button>
                </div>

                {/* Search */}
                <div className="relative min-w-[220px]">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                        type="text"
                        placeholder="Search by client or keyword..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-3 py-1.5 rounded-xl text-xs bg-slate-50 border border-slate-200 text-gray-900 placeholder-gray-400 focus:outline-hidden focus:ring-1 focus:ring-amber-500 focus:bg-white transition-all"
                    />
                </div>
            </div>

            {/* Conversation Feed */}
            {loading ? (
                <div className="flex flex-col items-center justify-center py-24 text-gray-400 gap-2">
                    <BrandLoader size="md" message="Loading conversations..." />
                </div>
            ) : filteredConversations.length === 0 ? (
                <Card className="rounded-2xl border-dashed border-2 border-slate-200 bg-white">
                    <CardContent className="flex flex-col items-center justify-center py-20 px-6 text-center">
                        <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 mb-4 shadow-2xs">
                            <MessageSquare className="w-8 h-8 opacity-70" />
                        </div>
                        <h3 className="font-bold text-gray-900 text-base">
                            {filter === "needs_reply" ? "You're all caught up!" : "No messages yet"}
                        </h3>
                        <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-sm">
                            {filter === "needs_reply"
                                ? "Every client message has been answered. Great job keeping your response rate fast!"
                                : "When clients book a consultation or request your service, messages will show up here."}
                        </p>
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-2.5">
                    {filteredConversations.map((c) => {
                        const needs = isNeedsReply(c);
                        const avatarSrc =
                            c.userProfileImage ||
                            `https://ui-avatars.com/api/?name=${encodeURIComponent(
                                c.userName || "Client"
                            )}&background=FFDB58&color=000&bold=true`;

                        return (
                            <div
                                key={c.id}
                                onClick={() => openThread(c)}
                                className={`group relative flex items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl border transition-all cursor-pointer ${
                                    needs
                                        ? "bg-amber-50/50 hover:bg-amber-50/80 border-amber-200 shadow-2xs"
                                        : "bg-white hover:bg-slate-50/90 border-slate-200/80"
                                }`}
                            >
                                <div className="flex items-center gap-3.5 min-w-0">
                                    <div className="relative shrink-0">
                                        <img
                                            src={avatarSrc}
                                            alt={c.userName}
                                            className="w-11 h-11 sm:w-12 sm:h-12 rounded-full object-cover ring-2 ring-amber-300"
                                        />
                                        {needs && (
                                            <span className="absolute top-0 right-0 w-3 h-3 bg-blue-600 rounded-full border-2 border-white animate-pulse" />
                                        )}
                                    </div>

                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 mb-0.5">
                                            <h4
                                                className={`text-sm truncate ${
                                                    needs ? "font-black text-gray-950" : "font-bold text-gray-800"
                                                }`}
                                            >
                                                {c.userName || "Client"}
                                            </h4>
                                            {c.title && (
                                                <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                                                    {c.title}
                                                </span>
                                            )}
                                        </div>
                                        <p
                                            className={`text-xs truncate max-w-md ${
                                                needs
                                                    ? "font-bold text-gray-900"
                                                    : "text-gray-500 font-normal"
                                            }`}
                                        >
                                            {c.lastMessage || "No messages yet. Tap to reply."}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                    {c.lastMessageAt && (
                                        <span className="text-[11px] text-gray-400 font-medium whitespace-nowrap">
                                            {formatTimestamp(c.lastMessageAt)}
                                        </span>
                                    )}
                                    <div className="w-8 h-8 rounded-full bg-slate-100 group-hover:bg-amber-100 flex items-center justify-center transition-colors">
                                        <ChevronRight className="w-4 h-4 text-gray-500 group-hover:text-amber-900" />
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
