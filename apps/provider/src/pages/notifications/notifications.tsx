import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { Header } from "@/components/ui/header.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Bell, UserPlus, MessageSquare } from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { useAuth } from "@/context/auth-context.tsx";
import { useFieldExpert } from "@/hooks/use-field-expert.tsx";
import {
    subscribeToProviderConversations,
    type ProviderConversation,
} from "@/services/services.tsx";

type FeedKind = "request" | "message";

interface FeedItem {
    id: string;
    kind: FeedKind;
    title: string;
    body: string;
    time: Date | null;
    link: string;
}

// Derived, backend-free notifications feed. There is no persisted notifications store
// (pushes are transient FCM), so this aggregates the real actionable signals already
// in Firestore: new consultation requests and consultation threads awaiting a reply.
// A true per-event, read-tracked notification centre would need the backend (owned by
// the user repo) to write a notifications collection on each push.
function NotificationsPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const expertId = user?.uid || "";

    const { incomingConsultations, loading: consultLoading } = useFieldExpert(expertId);
    const [conversations, setConversations] = useState<ProviderConversation[]>([]);
    const [convLoading, setConvLoading] = useState(true);

    useEffect(() => {
        if (!expertId) return;
        const unsub = subscribeToProviderConversations(expertId, (rows) => {
            setConversations(rows);
            setConvLoading(false);
        });
        return () => unsub();
    }, [expertId]);

    const items = useMemo<FeedItem[]>(() => {
        const feed: FeedItem[] = [];

        for (const b of incomingConsultations) {
            if (b.status !== "pending") continue;
            feed.push({
                id: `req-${b.id}`,
                kind: "request",
                title: "New consultation request",
                body: `${b.userName || "A client"} · ${b.category || b.expertiseType || "Consultation"}`,
                time: b.createdAt?.toDate ? b.createdAt.toDate() : null,
                link: "/field-experts/consultations?tab=incoming",
            });
        }

        for (const c of conversations) {
            // Only surface threads where the client sent the last message.
            if (!c.lastSenderId || c.lastSenderId === expertId || !c.lastMessage) continue;
            const orderParam = c.orderId ? `&orderId=${c.orderId}` : "";
            feed.push({
                id: `msg-${c.id}`,
                kind: "message",
                title: `New message from ${c.userName || "a client"}`,
                body: c.lastMessage,
                time: c.lastMessageAt?.toDate ? c.lastMessageAt.toDate() : null,
                link: `/bookings/message-client?requestId=${c.requestId || c.id}${orderParam}`,
            });
        }

        feed.sort((a, b) => (b.time?.getTime() ?? 0) - (a.time?.getTime() ?? 0));
        return feed;
    }, [incomingConsultations, conversations, expertId]);

    const loading = consultLoading || convLoading;

    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12">
            <Header Title="Notifications" />

            {loading ? (
                <div className="w-full flex items-center justify-center py-20">
                    <BrandLoader size="md" message="Loading notifications..." />
                </div>
            ) : items.length === 0 ? (
                <Card className="mt-6">
                    <CardContent className="flex flex-col items-center justify-center py-14">
                        <Bell className="h-12 w-12 text-gray-400 mb-2" />
                        <p className="text-gray-600">You're all caught up</p>
                        <p className="text-sm text-gray-500 mt-1">
                            New requests and messages will show up here.
                        </p>
                    </CardContent>
                </Card>
            ) : (
                <div className="flex flex-col gap-2 mt-4">
                    {items.map((item) => {
                        const Icon = item.kind === "request" ? UserPlus : MessageSquare;
                        const iconWrap =
                            item.kind === "request" ? "bg-amber-100 text-amber-600" : "bg-blue-100 text-blue-600";
                        return (
                            <Card
                                key={item.id}
                                className="cursor-pointer hover:shadow-md transition-shadow"
                                onClick={() => navigate(item.link)}
                            >
                                <CardContent className="flex items-start gap-3 p-4">
                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconWrap}`}>
                                        <Icon className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="font-medium text-gray-900 truncate">{item.title}</p>
                                            {item.time && (
                                                <span className="text-xs text-gray-400 shrink-0">
                                                    {formatDistanceToNow(item.time, { addSuffix: true })}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-sm text-gray-600 truncate mt-0.5">{item.body}</p>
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

export default NotificationsPage;
