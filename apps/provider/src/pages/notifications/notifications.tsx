import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import {
    Bell,
    CheckCheck,
    Trash2,
    Truck,
    Video,
    MessageSquare,
    Wallet,
    Sparkles,
    AlertCircle,
    ChevronRight,
    Search,
    ArrowLeft,
    Check,
    UserPlus,
} from "lucide-react";
import { Header } from "@/components/ui/header.tsx";
import { useNotifications, type InAppNotification, type NotificationCategory } from "@/hooks/use-notifications";
import { useAuth } from "@/context/auth-context.tsx";
import { useFieldExpert } from "@/hooks/use-field-expert.tsx";
import { useServiceProvider } from "@/hooks/use-service-provider.tsx";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isServiceResolved } from "@/lib/messaging-utils";

export default function NotificationsPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const expertId = user?.uid || "";
    const { incomingConsultations } = useFieldExpert(expertId);
    const { incomingBookings } = useServiceProvider(expertId);

    const {
        notifications,
        unreadCount,
        loading,
        markAsRead,
        markAllAsRead,
        deleteNotification,
        clearAll,
    } = useNotifications();

    const [selectedTab, setSelectedTab] = useState<NotificationCategory>("all");
    const [searchQuery, setSearchQuery] = useState("");

    // Merge persistent notifications with any pending incoming requests (consultations & services)
    const combinedNotifications = useMemo(() => {
        const list: InAppNotification[] = [...notifications];

        // Add pending incoming consultation requests if not already covered
        for (const req of incomingConsultations) {
            if (req.status !== "pending") continue;
            const alreadyExists = list.some((n) => n.data?.requestId === req.id || n.id === req.id);
            if (!alreadyExists) {
                list.unshift({
                    id: `req-cns-${req.id}`,
                    userId: expertId,
                    title: "New Consultation Request!",
                    body: `${req.userName || "A client"} requested a consultation in ${req.category || req.expertiseType || "Field Expertise"}.`,
                    category: "consultation",
                    type: "consultation_request_incoming",
                    link: "/field-experts/consultations?tab=incoming",
                    data: { requestId: req.id },
                    read: false,
                    createdAt: req.createdAt || null,
                });
            }
        }

        // Add pending incoming service bookings if not already covered
        for (const req of incomingBookings) {
            if (req.status !== "pending") continue;
            const alreadyExists = list.some((n) => n.data?.requestId === req.id || n.id === req.id);
            if (!alreadyExists) {
                list.unshift({
                    id: `req-svc-${req.id}`,
                    userId: expertId,
                    title: "New Service Request!",
                    body: `${req.clientName || "A client"} requested ${req.serviceRequired || "a service"}${req.date ? ` on ${req.date}` : ""}.`,
                    category: "order",
                    type: "service_request_incoming",
                    link: "/dashboard",
                    data: { requestId: req.id },
                    read: false,
                    createdAt: (req as any).createdAt || null,
                });
            }
        }

        return list;
    }, [notifications, incomingConsultations, incomingBookings, expertId]);

    const filteredNotifications = useMemo(() => {
        let result = combinedNotifications;

        if (selectedTab === "order") {
            result = result.filter((n) => n.category === "order" || n.category === "consultation");
        } else if (selectedTab !== "all") {
            result = result.filter((n) => n.category === selectedTab);
        }

        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            result = result.filter(
                (n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)
            );
        }

        return result;
    }, [combinedNotifications, selectedTab, searchQuery]);

    const resolveNotificationRoute = (notif: InAppNotification): string => {
        const link = notif.link;
        const orderId = notif.data?.orderId;

        if (link) {
            if (link.startsWith('/order/') || link.startsWith('/orders/')) {
                const idFromLink = link.split('/')[2];
                return idFromLink ? `/bookings/services/${idFromLink}` : '/bookings';
            }
            if (link === '/order' || link === '/orders') {
                return '/bookings';
            }
            return link;
        }

        if (orderId) {
            return `/bookings/services/${orderId}`;
        }

        if (notif.data?.requestId) {
            return '/bookings';
        }

        return '/dashboard';
    };

    const handleItemClick = async (notif: InAppNotification) => {
        if (!notif.read && !notif.id.startsWith("req-")) {
            await markAsRead(notif.id);
        }
        navigate(resolveNotificationRoute(notif));
    };

    const getIcon = (category: string, type: string) => {
        if (category === "order") {
            return <Truck className="w-4 h-4 text-amber-600" />;
        }
        if (category === "consultation") {
            return <Video className="w-4 h-4 text-purple-600" />;
        }
        if (category === "message") {
            return <MessageSquare className="w-4 h-4 text-blue-600" />;
        }
        if (category === "wallet") {
            return <Wallet className="w-4 h-4 text-emerald-600" />;
        }
        if (type.includes("request") || type.includes("lead")) {
            return <UserPlus className="w-4 h-4 text-amber-600" />;
        }
        if (type.includes("dispute") || type.includes("alert") || type.includes("cancel")) {
            return <AlertCircle className="w-4 h-4 text-red-500" />;
        }
        return <Sparkles className="w-4 h-4 text-amber-500" />;
    };

    const getCategoryBadge = (category: string) => {
        const badges: Record<string, { bg: string; text: string; label: string }> = {
            order: { bg: "bg-amber-100", text: "text-amber-700", label: "Booking" },
            consultation: { bg: "bg-purple-100", text: "text-purple-700", label: "Consultation" },
            message: { bg: "bg-blue-100", text: "text-blue-700", label: "Message" },
            wallet: { bg: "bg-emerald-100", text: "text-emerald-700", label: "Wallet" },
            system: { bg: "bg-slate-100", text: "text-slate-700", label: "Update" },
        };
        return badges[category] || badges.system;
    };

    const getIconWrap = (category: string) => {
        if (category === "order") return "bg-amber-100 border-amber-200";
        if (category === "consultation") return "bg-purple-100 border-purple-200";
        if (category === "message") return "bg-blue-100 border-blue-200";
        if (category === "wallet") return "bg-emerald-100 border-emerald-200";
        return "bg-slate-100 border-slate-200";
    };

    const formatTimestamp = (createdAt: any) => {
        try {
            if (!createdAt) return "Just now";
            const date = createdAt.toDate ? createdAt.toDate() : new Date(createdAt);
            return formatDistanceToNow(date, { addSuffix: true });
        } catch {
            return "Just now";
        }
    };

    return (
        <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-20 space-y-6">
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
                            Provider Notifications
                            {unreadCount > 0 && (
                                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                                    {unreadCount} unread
                                </span>
                            )}
                        </h1>
                        <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                            Real-time bookings, consultation match requests, client messages, and payouts.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-center">
                    {unreadCount > 0 && (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={markAllAsRead}
                            className="text-xs font-bold text-gray-800 hover:text-amber-800 hover:bg-amber-50 border-gray-200"
                        >
                            <CheckCheck className="w-3.5 h-3.5 mr-1 text-amber-600" />
                            Mark all read
                        </Button>
                    )}
                    {notifications.length > 0 && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                if (window.confirm("Are you sure you want to clear all notifications?")) {
                                    clearAll();
                                }
                            }}
                            className="text-xs font-medium text-gray-500 hover:text-red-600 hover:bg-red-50"
                        >
                            <Trash2 className="w-3.5 h-3.5 mr-1" />
                            Clear all
                        </Button>
                    )}
                </div>
            </div>

            {/* Filter & Search */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs">
                {/* Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {(
                        [
                            { id: "all", label: `All (${combinedNotifications.length})` },
                            { id: "order", label: "Bookings & Requests" },
                            { id: "message", label: "Messages" },
                            { id: "wallet", label: "Payouts" },
                        ] as const
                    ).map((tab) => {
                        const isSelected = selectedTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setSelectedTab(tab.id)}
                                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                                    isSelected
                                        ? "bg-gray-950 text-white shadow-xs"
                                        : "bg-slate-100 text-gray-600 hover:bg-slate-200/80 hover:text-gray-900"
                                }`}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                </div>

                {/* Search */}
                <div className="relative min-w-[220px]">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                        type="text"
                        placeholder="Search notifications..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-3 py-1.5 rounded-xl text-xs bg-slate-50 border border-slate-200 text-gray-900 placeholder-gray-400 focus:outline-hidden focus:ring-1 focus:ring-amber-500 focus:bg-white transition-all"
                    />
                </div>
            </div>

            {/* Notifications Feed */}
            {loading ? (
                <div className="flex flex-col items-center justify-center py-24 text-gray-400 gap-2">
                    <div className="w-7 h-7 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                    <p className="text-xs font-medium">Loading notifications...</p>
                </div>
            ) : filteredNotifications.length === 0 ? (
                <Card className="rounded-2xl border-dashed border-2 border-slate-200 bg-white">
                    <CardContent className="flex flex-col items-center justify-center py-20 px-6 text-center">
                        <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-4 shadow-2xs">
                            <Bell className="w-8 h-8 opacity-70" />
                        </div>
                        <h3 className="font-bold text-gray-900 text-base">You're All Caught Up!</h3>
                        <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-sm">
                            {searchQuery
                                ? "No notifications match your current search query."
                                : "You have no unread notifications right now. When clients request services, send messages, or payouts land, you'll see them here."}
                        </p>
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-2.5">
                    {filteredNotifications.map((notif) => {
                        const isUnread = !notif.read;
                        const isResolved = notif.data?.orderStatus ? isServiceResolved(notif.data.orderStatus) : false;
                        return (
                            <div
                                key={notif.id}
                                onClick={() => !isResolved && handleItemClick(notif)}
                                className={`group relative flex items-start sm:items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl border transition-all ${
                                    isResolved
                                        ? "opacity-60 bg-gray-50 border-gray-200 pointer-events-none"
                                        : `cursor-pointer ${
                                            isUnread
                                                ? "bg-amber-50/50 hover:bg-amber-50/80 border-amber-200 shadow-2xs"
                                                : "bg-white hover:bg-slate-50/90 border-slate-200/80"
                                        }`
                                }`}
                            >
                                <div className="flex items-start gap-3.5 min-w-0">
                                    <div
                                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${getIconWrap(
                                            notif.category
                                        )}`}
                                    >
                                        {getIcon(notif.category, notif.type)}
                                    </div>

                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                                            <h4
                                                className={`text-sm truncate ${
                                                    isUnread ? "font-black text-gray-950" : "font-bold text-gray-800"
                                                }`}
                                            >
                                                {notif.title}
                                            </h4>
                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${getCategoryBadge(notif.category).bg} ${getCategoryBadge(notif.category).text}`}>
                                                {getCategoryBadge(notif.category).label}
                                            </span>
                                            {isUnread && (
                                                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                            )}
                                            <span className="text-[10px] text-gray-400 font-medium whitespace-nowrap ml-auto">
                                                {formatTimestamp(notif.createdAt)}
                                            </span>
                                        </div>
                                        <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                                            {notif.body}
                                        </p>
                                        {isResolved && (
                                            <p className="text-xs text-gray-500 font-medium mt-1">
                                                Conversation ended
                                            </p>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0 self-center">
                                    {isUnread && !notif.id.startsWith("req-") && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                markAsRead(notif.id);
                                            }}
                                            className="hidden sm:flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:text-amber-800 bg-white hover:bg-amber-100/60 border border-amber-200 px-2 py-1 rounded-lg transition-colors"
                                            title="Mark as read"
                                        >
                                            <Check className="w-3 h-3" />
                                            <span>Read</span>
                                        </button>
                                    )}

                                    {!notif.id.startsWith("req-") && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                deleteNotification(notif.id);
                                            }}
                                            className="opacity-0 group-hover:opacity-100 p-2 rounded-xl text-gray-400 hover:text-red-500 hover:bg-red-50 transition-all"
                                            title="Delete"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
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
