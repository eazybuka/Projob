import { Home, LogOut, BriefcaseBusiness, GraduationCap, CalendarDays, Wallet, Book, ReceiptText, Settings, Sparkles, ShoppingCart, MessageSquare, Bell, Store, Heart, Download, Lock, LogIn } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { installOrOpenGuide } from "@/hooks/use-install-prompt";
import { isStandalone } from "@/lib/install-platform";
import type { FeatureKey } from "@easybuka/shared";
import { featureEnabled } from "@/lib/features";
import { useCart } from "@/context/cart-context.tsx";
import { useNotifications } from "@/hooks/use-notifications";
import { useUserConversations } from "@/hooks/use-user-conversations";
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar
} from "./sidebar";

import { useAuth } from "@/context/auth-context.tsx";
import { useUserProfile } from "@/hooks/use-user-profile";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { returnStateFor, SIGN_IN_PATH, SIGN_UP_PATH } from "@/lib/return-to";
import { Button } from "./button.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip.tsx";

type NavItem = {
    title: string;
    url: string;
    icon: typeof Home;
    // Hidden while this launch feature is switched off.
    feature?: FeatureKey;
};

const allItems: NavItem[] = [
    {
        title: "Home",
        url: "/dashboard",
        icon: Home,
    },
    {
        title: "Marketplace",
        url: "/marketplace",
        icon: Store,
    },
    {
        title: "Saved Items",
        url: "/marketplace/wishlist",
        icon: Heart,
    },
    {
        title: "Events",
        url: "/events",
        icon: CalendarDays,
    },
    {
        title: "Courses",
        url: "/courses",
        icon: Book,
    },
    {
        title: "Field Experts",
        url: "/field-experts",
        icon: GraduationCap,
    },
    {
        title: "Services",
        url: "/services",
        icon: BriefcaseBusiness,
        feature: "services",
    },
    {
        title: "Orders",
        url: "/order",
        icon: ReceiptText,
    },
    {
        title: "Messages",
        url: "/messages",
        icon: MessageSquare,
    },
    {
        title: "Notifications",
        url: "/notifications",
        icon: Bell,
    },
    {
        title: "Cart",
        url: "/cart",
        icon: ShoppingCart,
    },
    {
        title: "Wallet",
        url: "/wallet",
        icon: Wallet,
    },
    {
        title: "Settings",
        url: "/settings",
        icon: Settings,
    },
];

/** Sections a guest can browse; every other link needs an account. */
const GUEST_URLS = new Set(["/dashboard", "/marketplace", "/events", "/courses", "/field-experts"]);

const items = allItems.filter((item) => !item.feature || featureEnabled(item.feature));

export function AppSidebar() {
    const location = useLocation();
    const navigate = useNavigate();
    const { user, signOut } = useAuth();
    const { totalActiveCount, hasAcceptedUnpaid } = useCart();
    const { unreadCount: unreadNotificationsCount } = useNotifications();
    const { unreadCount: unreadMessagesCount } = useUserConversations();
    const { isMobile, state, setOpenMobile } = useSidebar();
    const [signingOut, setSigningOut] = useState(false);
    const [showInstall] = useState(() => !isStandalone());
    const requireAuth = useRequireAuth();
    const isGuest = !user;

    // On phones the sidebar is a slide-over sheet: close it once the user picks
    // a page (menu item, account card, anything that navigates).
    useEffect(() => {
        setOpenMobile(false);
    }, [location.pathname, location.search, setOpenMobile]);

    // Where the browser allows it, one tap opens its own install dialog; otherwise the guide.
    const handleInstallApp = async () => {
        setOpenMobile(false);
        const outcome = await installOrOpenGuide("sidebar");
        if (outcome === "accepted") toast.success("Installing. Open it from your home screen or app list.");
    };

    const isActive = (url: string) => {
        if (url === "/dashboard") {
            return location.pathname === "/dashboard";
        }
        return location.pathname.startsWith(url);
    };

    const handleSignOut = async () => {
        try {
            setSigningOut(true);
            await signOut();
            toast.success("Signed out");
            navigate("/sign-in", { replace: true });
        } catch (e: any) {
            console.error("Error signing out:", e);
            toast.error(e?.message || "Failed to sign out. Please try again.");
        } finally {
            setSigningOut(false);
        }
    };

    const { displayName: userName, photo: userPhoto } = useUserProfile("My Account");

    return (
        <Sidebar collapsible="icon" className="pt-16 sm:pt-18 border-r border-slate-200/80 bg-white/95 backdrop-blur-sm">
            <SidebarContent className="px-2 py-3 group-data-[collapsible=icon]:px-1.5">
                <SidebarGroup>
                    {isMobile && (
                        <div className="px-3 pb-3 mb-2 border-b border-slate-100 flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-amber-400 to-yellow-500 flex items-center justify-center text-gray-950 font-black text-xs shadow-2xs">
                                <Sparkles className="w-3.5 h-3.5" />
                            </div>
                            <span className="font-extrabold text-sm text-gray-900 tracking-tight">EazyBuka User</span>
                        </div>
                    )}
                    <SidebarGroupLabel className="text-[11px] font-bold uppercase tracking-wider text-gray-400 px-3 pb-1 group-data-[collapsible=icon]:hidden">
                        Navigation
                    </SidebarGroupLabel>
                    <SidebarGroupContent>
                        <SidebarMenu className="gap-1">
                            {items.map((item) => {
                                const active = isActive(item.url);
                                const locked = isGuest && !GUEST_URLS.has(item.url);
                                return (
                                    <SidebarMenuItem key={item.title}>
                                        <SidebarMenuButton
                                            asChild
                                            isActive={active}
                                            tooltip={item.title}
                                            className={`
                                                px-3 py-2 rounded-xl transition-all duration-200 text-sm font-medium
                                                group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:p-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:mx-auto
                                                ${active
                                                    ? 'bg-amber-500/15 text-amber-950 font-bold border-l-3 border-amber-500 group-data-[collapsible=icon]:border-l-0 group-data-[collapsible=icon]:bg-amber-500/20 shadow-2xs'
                                                    : 'text-gray-600 hover:text-gray-950 hover:bg-slate-100/80'
                                                }
                                            `}
                                        >
                                            <Link
                                                to={item.url}
                                                onClick={(e) => {
                                                    setOpenMobile(false);
                                                    if (locked) {
                                                        e.preventDefault();
                                                        requireAuth(`open ${item.title}`);
                                                    }
                                                }}
                                                className="flex items-center gap-3 w-full group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0">
                                                <item.icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-600' : 'text-gray-500'}`} />
                                                <span className="flex-1 text-left truncate group-data-[collapsible=icon]:hidden">{item.title}</span>
                                                {locked && (
                                                    <Lock className="w-3 h-3 shrink-0 text-gray-300 group-data-[collapsible=icon]:hidden" aria-label="Sign in required" />
                                                )}
                                                {item.title === "Cart" && totalActiveCount > 0 && (
                                                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black text-white group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:top-1 group-data-[collapsible=icon]:right-1 group-data-[collapsible=icon]:w-2 group-data-[collapsible=icon]:h-2 group-data-[collapsible=icon]:p-0 ${hasAcceptedUnpaid ? "bg-red-500 animate-pulse" : "bg-amber-600"}`}>
                                                        <span className="group-data-[collapsible=icon]:hidden">{totalActiveCount}</span>
                                                    </span>
                                                )}
                                                {item.title === "Notifications" && unreadNotificationsCount > 0 && (
                                                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black text-white bg-red-500 group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:top-1 group-data-[collapsible=icon]:right-1 group-data-[collapsible=icon]:w-2 group-data-[collapsible=icon]:h-2 group-data-[collapsible=icon]:p-0">
                                                        <span className="group-data-[collapsible=icon]:hidden">{unreadNotificationsCount > 9 ? "9+" : unreadNotificationsCount}</span>
                                                    </span>
                                                )}
                                                {item.title === "Messages" && unreadMessagesCount > 0 && (
                                                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black text-white bg-red-500 animate-pulse group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:top-1 group-data-[collapsible=icon]:right-1 group-data-[collapsible=icon]:w-2 group-data-[collapsible=icon]:h-2 group-data-[collapsible=icon]:p-0">
                                                        <span className="group-data-[collapsible=icon]:hidden">{unreadMessagesCount > 9 ? "9+" : unreadMessagesCount}</span>
                                                    </span>
                                                )}
                                            </Link>
                                        </SidebarMenuButton>
                                    </SidebarMenuItem>
                                );
                            })}
                        </SidebarMenu>
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>

            <SidebarFooter className="p-2.5 sm:p-3 border-t border-slate-200/80 bg-white/60 group-data-[collapsible=icon]:p-1.5">
                <div className="space-y-2">
                    {isGuest ? (
                        <div className="space-y-2">
                            <Button
                                onClick={() => navigate(SIGN_UP_PATH, { state: returnStateFor(location) })}
                                className="w-full h-9 rounded-xl bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 text-xs font-bold cursor-pointer group-data-[collapsible=icon]:hidden"
                            >
                                Create free account
                            </Button>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <Button
                                        variant="outline"
                                        onClick={() => navigate(SIGN_IN_PATH, { state: returnStateFor(location) })}
                                        className="w-full justify-start gap-2 h-9 rounded-xl text-xs font-semibold text-gray-700 cursor-pointer group-data-[collapsible=icon]:w-9 group-data-[collapsible=icon]:h-9 group-data-[collapsible=icon]:p-0 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:justify-center"
                                    >
                                        <LogIn className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                        <span className="group-data-[collapsible=icon]:hidden truncate">Sign in</span>
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent side="right" align="center" hidden={state !== "collapsed" || isMobile}>
                                    Sign in
                                </TooltipContent>
                            </Tooltip>
                        </div>
                    ) : (
                    /* User summary card */
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <div
                                onClick={() => navigate("/settings?tab=profile")}
                                className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-amber-50/70 border border-transparent hover:border-amber-200/60 transition-all cursor-pointer group group-data-[collapsible=icon]:p-1 group-data-[collapsible=icon]:justify-center"
                            >
                                <img
                                    src={userPhoto}
                                    alt={userName}
                                    className="w-8 h-8 rounded-full object-cover ring-1.5 ring-amber-300 shrink-0"
                                />
                                <div className="flex-1 min-w-0 text-start group-data-[collapsible=icon]:hidden">
                                    <p className="text-xs font-bold text-gray-900 truncate group-hover:text-amber-800 transition-colors">
                                        {userName}
                                    </p>
                                    <p className="text-[10px] text-gray-400 truncate">
                                        {user?.email}
                                    </p>
                                </div>
                            </div>
                        </TooltipTrigger>
                        <TooltipContent side="right" align="center" hidden={state !== "collapsed" || isMobile}>
                            {userName}
                        </TooltipContent>
                    </Tooltip>
                    )}

                    {/* Install app: hidden once running as the installed app */}
                    {showInstall && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    className="w-full justify-start gap-2 h-9 rounded-xl border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-amber-900 transition-all text-xs font-semibold cursor-pointer group-data-[collapsible=icon]:w-9 group-data-[collapsible=icon]:h-9 group-data-[collapsible=icon]:p-0 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:justify-center"
                                    variant="outline"
                                    onClick={handleInstallApp}
                                >
                                    <Download className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                    <span className="group-data-[collapsible=icon]:hidden truncate">Install app</span>
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent side="right" align="center" hidden={state !== "collapsed" || isMobile}>
                                Install app
                            </TooltipContent>
                        </Tooltip>
                    )}

                    {/* Sign out button */}
                    {!isGuest && (
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                className="w-full justify-start gap-2 h-9 rounded-xl border-slate-200 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-all text-xs font-semibold text-gray-600 cursor-pointer group-data-[collapsible=icon]:w-9 group-data-[collapsible=icon]:h-9 group-data-[collapsible=icon]:p-0 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:justify-center"
                                variant="outline"
                                onClick={handleSignOut}
                                disabled={signingOut}
                            >
                                <LogOut className="w-3.5 h-3.5 text-red-500 shrink-0" />
                                <span className="group-data-[collapsible=icon]:hidden truncate">{signingOut ? "Signing out..." : "Sign Out"}</span>
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent side="right" align="center" hidden={state !== "collapsed" || isMobile}>
                            Sign Out
                        </TooltipContent>
                    </Tooltip>
                    )}
                </div>
            </SidebarFooter>
        </Sidebar>
    );
}