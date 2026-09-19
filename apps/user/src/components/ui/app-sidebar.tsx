import { Home, LogOut, BriefcaseBusiness, GraduationCap, CalendarDays, Wallet, Book, ReceiptText, Settings, Sparkles, ShoppingCart } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useState } from "react";
import { toast } from "sonner";
import { useCart } from "@/context/cart-context.tsx";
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
import { Button } from "./button.tsx";

const items = [
    {
        title: "Home",
        url: "/dashboard",
        icon: Home,
    },
    {
        title: "Services",
        url: "/services",
        icon: BriefcaseBusiness,
    },
    {
        title: "Field Experts",
        url: "/field-experts",
        icon: GraduationCap,
    },
    {
        title: "Courses",
        url: "/courses",
        icon: Book,
    },
    {
        title: "Events",
        url: "/events",
        icon: CalendarDays,
    },
    {
        title: "Orders",
        url: "/order",
        icon: ReceiptText,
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

export function AppSidebar() {
    const location = useLocation();
    const navigate = useNavigate();
    const { user, signOut } = useAuth();
    const { totalActiveCount, hasAcceptedUnpaid } = useCart();
    const { isMobile } = useSidebar();
    const [signingOut, setSigningOut] = useState(false);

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
            navigate("/", { replace: true });
        } catch (e: any) {
            console.error("Error signing out:", e);
            toast.error(e?.message || "Failed to sign out. Please try again.");
        } finally {
            setSigningOut(false);
        }
    };

    const userName = user?.displayName || user?.email?.split("@")[0] || "My Account";
    const userPhoto = user?.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(userName)}&background=FFDB58&color=000&bold=true`;

    return (
        <Sidebar collapsible="icon" className="pt-16 sm:pt-18 border-r border-slate-200/80 bg-white/95 backdrop-blur-sm">
            <SidebarContent className="px-2 py-3">
                <SidebarGroup>
                    {isMobile && (
                        <div className="px-3 pb-3 mb-2 border-b border-slate-100 flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-amber-400 to-yellow-500 flex items-center justify-center text-gray-950 font-black text-xs shadow-2xs">
                                <Sparkles className="w-3.5 h-3.5" />
                            </div>
                            <span className="font-extrabold text-sm text-gray-900 tracking-tight">EasyBuka User</span>
                        </div>
                    )}
                    <SidebarGroupLabel className="text-[11px] font-bold uppercase tracking-wider text-gray-400 px-3 pb-1">
                        Navigation
                    </SidebarGroupLabel>
                    <SidebarGroupContent>
                        <SidebarMenu className="gap-1">
                            {items.map((item) => {
                                const active = isActive(item.url);
                                return (
                                    <SidebarMenuItem key={item.title}>
                                        <SidebarMenuButton
                                            asChild
                                            isActive={active}
                                            className={`
                                                px-3 py-2 rounded-xl transition-all duration-200 text-sm font-medium
                                                ${active
                                                    ? 'bg-amber-500/15 text-amber-950 font-bold border-l-3 border-amber-500 shadow-2xs'
                                                    : 'text-gray-600 hover:text-gray-950 hover:bg-slate-100/80'
                                                }
                                            `}
                                        >
                                            <Link to={item.url} className="flex items-center gap-3 w-full">
                                                <item.icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-600' : 'text-gray-500'}`} />
                                                <span className="flex-1 text-left">{item.title}</span>
                                                {item.title === "Cart" && totalActiveCount > 0 && (
                                                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black text-white ${hasAcceptedUnpaid ? "bg-red-500 animate-pulse" : "bg-amber-600"}`}>
                                                        {totalActiveCount}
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

            <SidebarFooter className="p-3 border-t border-slate-200/80 bg-white/60">
                <div className="space-y-2">
                    {/* User summary card */}
                    <div
                        onClick={() => navigate("/settings?tab=profile")}
                        className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-amber-50/70 border border-transparent hover:border-amber-200/60 transition-all cursor-pointer group"
                    >
                        <img
                            src={userPhoto}
                            alt={userName}
                            className="w-8 h-8 rounded-full object-cover ring-1.5 ring-amber-300"
                        />
                        <div className="flex-1 min-w-0 text-start">
                            <p className="text-xs font-bold text-gray-900 truncate group-hover:text-amber-800 transition-colors">
                                {userName}
                            </p>
                            <p className="text-[10px] text-gray-400 truncate">
                                {user?.email}
                            </p>
                        </div>
                    </div>

                    {/* Sign out button */}
                    <Button
                        className="w-full justify-start gap-2 h-9 rounded-xl border-slate-200 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-all text-xs font-semibold text-gray-600"
                        variant="outline"
                        onClick={handleSignOut}
                        disabled={signingOut}
                    >
                        <LogOut className="w-3.5 h-3.5 text-red-500" />
                        <span>{signingOut ? "Signing out..." : "Sign Out"}</span>
                    </Button>
                </div>
            </SidebarFooter>
        </Sidebar>
    );
}