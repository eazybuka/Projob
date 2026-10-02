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
    ExternalLink,
    UserPlus,
} from "lucide-react";
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import { useNotifications, type InAppNotification, type NotificationCategory } from "@/hooks/use-notifications";
import { useProviderBadges } from "@/hooks/use-provider-badges";
import { Button } from "@/components/ui/button";
import { isServiceResolved } from "@/lib/messaging-utils";

export function NotificationDrawer() {
    const navigate = useNavigate();
    const {
        notifications,
        unreadCount,
        loading,
        markAsRead,
        markAllAsRead,
        deleteNotification,
    } = useNotifications();
    const { notificationsCount } = useProviderBadges();

    const [open, setOpen] = useState(false);
    const [selectedTab, setSelectedTab] = useState<NotificationCategory>("all");

    const filteredNotifications = useMemo(() => {
        if (selectedTab === "all") return notifications;
        if (selectedTab === "order") {
            return notifications.filter((n) => n.category === "order" || n.category === "consultation");
        }
        return notifications.filter((n) => n.category === selectedTab);
    }, [notifications, selectedTab]);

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
        if (!notif.read) {
            await markAsRead(notif.id);
        }
        setOpen(false);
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

    const badgeDisplay = Math.max(unreadCount, notificationsCount);

    return (
        <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
                <button
                    className="relative flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-amber-50/90 hover:bg-amber-100 border border-amber-200/90 text-gray-900 transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95 shrink-0"
                    title="View Notifications"
                    aria-label="Open Notifications"
                >
                    <Bell className="w-4 h-4 text-gray-800" />
                    {badgeDisplay > 0 && (
                        <span className="absolute -top-1 -right-1 flex items-center justify-center min-w-[16px] sm:min-w-[18px] h-[16px] sm:h-[18px] px-1 text-[9px] sm:text-[10px] font-black rounded-full bg-red-500 text-white shadow-xs animate-pulse">
                            {badgeDisplay > 9 ? "9+" : badgeDisplay}
                        </span>
                    )}
                </button>
            </SheetTrigger>

            <SheetContent side="right" className="w-full sm:max-w-md p-0 flex flex-col bg-white">
                {/* Header */}
                <SheetHeader className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/50">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center">
                                <Bell className="w-4 h-4 text-amber-700" />
                            </div>
                            <div>
                                <SheetTitle className="text-base font-bold text-gray-900 flex items-center gap-2">
                                    Notifications
                                    {badgeDisplay > 0 && (
                                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                                            {badgeDisplay} new
                                        </span>
                                    )}
                                </SheetTitle>
                                <p className="text-xs text-gray-500">Live service orders, requests & payouts</p>
                            </div>
                        </div>

                        {unreadCount > 0 && (
                            <button
                                onClick={markAllAsRead}
                                className="flex items-center gap-1 text-xs font-semibold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100/80 px-2.5 py-1 rounded-lg border border-amber-200/80 transition-colors cursor-pointer"
                            >
                                <CheckCheck className="w-3.5 h-3.5" />
                                <span>Mark read</span>
                            </button>
                        )}
                    </div>

                    {/* Filter Tabs */}
                    <div className="flex items-center gap-1 mt-3 overflow-x-auto no-scrollbar pt-1">
                        {(
                            [
                                { id: "all", label: `All (${notifications.length})` },
                                { id: "order", label: "Bookings" },
                                { id: "message", label: "Messages" },
                                { id: "wallet", label: "Payouts" },
                            ] as const
                        ).map((tab) => {
                            const isSelected = selectedTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    onClick={() => setSelectedTab(tab.id)}
                                    className={`px-3 py-1 rounded-full text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                                        isSelected
                                            ? "bg-gray-900 text-white shadow-xs"
                                            : "bg-white text-gray-600 hover:bg-gray-100 border border-gray-200/80"
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>
                </SheetHeader>

                {/* Body List */}
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-20 text-gray-400 gap-2">
                            <div className="w-6 h-6 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                            <p className="text-xs">Loading notifications...</p>
                        </div>
                    ) : filteredNotifications.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
                            <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200/60 flex items-center justify-center text-amber-500 mb-3 shadow-2xs">
                                <Bell className="w-6 h-6 opacity-60" />
                            </div>
                            <p className="font-bold text-gray-800 text-sm">You're all caught up</p>
                            <p className="text-xs text-gray-500 mt-1 max-w-xs">
                                New booking requests, client chats, and payout alerts will appear here in real-time.
                            </p>
                        </div>
                    ) : (
                        filteredNotifications.map((notif) => {
                            const isUnread = !notif.read;
                            const isResolved = notif.data?.orderStatus ? isServiceResolved(notif.data.orderStatus) : false;
                            return (
                                <div
                                    key={notif.id}
                                    onClick={() => !isResolved && handleItemClick(notif)}
                                    className={`group relative flex items-start gap-3 p-4 transition-all ${
                                        isResolved
                                            ? "opacity-60 pointer-events-none bg-gray-50"
                                            : `cursor-pointer ${
                                                isUnread
                                                    ? "bg-amber-50/40 hover:bg-amber-50/70"
                                                    : "hover:bg-slate-50/80 bg-white"
                                            }`
                                    }`}
                                >
                                    {/* Icon */}
                                    <div
                                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${getIconWrap(
                                            notif.category
                                        )}`}
                                    >
                                        {getIcon(notif.category, notif.type)}
                                    </div>

                                    {/* Content */}
                                    <div className="flex-1 min-w-0 pr-4">
                                        <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                                            <p
                                                className={`text-xs font-bold truncate ${
                                                    isUnread ? "text-gray-950 font-extrabold" : "text-gray-800"
                                                }`}
                                            >
                                                {notif.title}
                                            </p>
                                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${getCategoryBadge(notif.category).bg} ${getCategoryBadge(notif.category).text}`}>
                                                {getCategoryBadge(notif.category).label}
                                            </span>
                                            {isUnread && (
                                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                                            )}
                                        </div>
                                        <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                                            {notif.body}
                                        </p>
                                        <span className="text-[10px] text-gray-400 font-medium mt-1 inline-block">
                                            {formatTimestamp(notif.createdAt)}
                                        </span>
                                        {isResolved && (
                                            <span className="text-[10px] text-gray-500 font-medium ml-2 inline-block">
                                                • Conversation ended
                                            </span>
                                        )}
                                    </div>

                                    {/* Right actions: Delete & Arrow */}
                                    <div className="flex items-center gap-1 self-center">
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                deleteNotification(notif.id);
                                            }}
                                            className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-all"
                                            title="Delete notification"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                        <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-gray-600 transition-colors" />
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>

                {/* Footer link */}
                <div className="p-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                            setOpen(false);
                            navigate("/notifications");
                        }}
                        className="w-full text-xs font-bold text-gray-700 hover:text-amber-800 hover:bg-amber-100/50 flex items-center justify-center gap-1.5 py-2"
                    >
                        <span>Open Full Notification Center</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                    </Button>
                </div>
            </SheetContent>
        </Sheet>
    );
}
