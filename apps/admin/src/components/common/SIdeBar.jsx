import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Header } from "./Header";
import { useAuthContext } from "../../context/ContextExport";
import {
    LayoutDashboard,
    Users,
    ShieldCheck,
    Briefcase,
    Wallet,
    Calendar,
    Package,
    GraduationCap,
    UserCheck,
    Store,
    LogOut,
    X,
    Landmark, UserX } from "lucide-react";

import { BrandLogo } from "./BrandLogo";

export default function Sidebar() {
    const { logOut } = useAuthContext();
    const [isOpen, setIsOpen] = useState(false);
    const { pathname } = useLocation();

    const toggleSidebar = () => {
        setIsOpen(!isOpen);
    };

    const sideBarData = [
        {
            id: 1,
            label: "Dashboard",
            url: "",
            icon: LayoutDashboard,
        },
        {
            id: 2,
            label: "Users",
            url: "users",
            icon: Users,
        },
        {
            id: 3,
            label: "Verification",
            url: "verify",
            icon: ShieldCheck,
        },
        {
            id: 4,
            label: "Services",
            url: "services",
            icon: Briefcase,
        },
        {
            id: 51,
            label: "Account Deletions",
            url: "account-deletions",
            icon: UserX,
        },
        {
            id: 50,
            label: "Treasury",
            url: "treasury",
            icon: Landmark,
        },
        {
            id: 5,
            label: "Provider Wallets",
            url: "wallets",
            icon: Wallet,
        },
        {
            id: 6,
            label: "Events",
            url: "events",
            icon: Calendar,
        },
        {
            id: 7,
            label: "Orders",
            url: "orders",
            icon: Package,
        },
        {
            id: 8,
            label: "Courses",
            url: "courses",
            icon: GraduationCap,
        },
        {
            id: 9,
            label: "Field Experts",
            url: "field-experts",
            icon: UserCheck,
        },
        {
            id: 10,
            label: "Marketplace",
            url: "marketplace",
            icon: Store,
        },
    ];

    return (
        <div className="flex min-h-screen bg-slate-50">
            {/* Desktop Sidebar (Fixed & Scrollable) */}
            <aside className="hidden lg:flex flex-col w-64 bg-primary_b text-white fixed top-0 left-0 bottom-0 h-screen z-30 shadow-2xl border-r border-gray-800">
                {/* Brand Header */}
                <div className="shrink-0 h-[64px] px-5 border-b border-gray-800/80 flex items-center justify-between">
                    <BrandLogo variant="admin" size="sm" light={true} />
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-400/10 text-amber-400 border border-amber-400/20">
                        v2.0
                    </span>
                </div>

                {/* Scrollable Nav Items */}
                <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-1 scrollbar-thin scrollbar-thumb-gray-700 hover:scrollbar-thumb-gray-600">
                    <div className="px-3 pb-1 pt-1 text-[10px] font-bold tracking-wider uppercase text-gray-500">
                        Management
                    </div>
                    {sideBarData.map(({ id, url, label, icon: Icon }) => {
                        const isActive =
                            url === ""
                                ? pathname === "/" || pathname === ""
                                : pathname === `/${url}` || pathname.startsWith(`/${url}/`);
                        return (
                            <Link
                                key={id}
                                to={`/${url}`}
                                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-bold transition-all ${
                                    isActive
                                        ? "bg-amber-400 text-gray-950 shadow-sm font-black"
                                        : "text-gray-300 hover:bg-white/10 hover:text-white"
                                }`}
                            >
                                <Icon className={`w-4 h-4 shrink-0 ${isActive ? "text-gray-950" : "text-gray-400"}`} />
                                <span className="truncate">{label}</span>
                            </Link>
                        );
                    })}
                </nav>

                {/* Pinned Bottom Footer */}
                <div className="shrink-0 p-3 border-t border-gray-800/80 bg-primary_b">
                    <button
                        onClick={logOut}
                        className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-xs font-bold text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 transition-colors cursor-pointer"
                    >
                        <LogOut className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>Sign Out</span>
                    </button>
                </div>
            </aside>

            {/* Mobile Drawer */}
            <div className="lg:hidden">
                {/* Overlay */}
                <div
                    className={`fixed inset-0 bg-black/60 backdrop-blur-xs z-50 transition-opacity ${
                        isOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                    }`}
                    onClick={toggleSidebar}
                />

                {/* Drawer */}
                <div
                    className={`fixed left-0 top-0 w-64 h-full bg-primary_b text-white z-50 transform transition-transform duration-200 flex flex-col ${
                        isOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
                    }`}
                >
                    <div className="shrink-0 h-[64px] px-5 border-b border-gray-800 flex items-center justify-between">
                        <BrandLogo variant="admin" size="sm" light={true} />
                        <button onClick={toggleSidebar} className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer">
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-1">
                        {sideBarData.map(({ id, url, label, icon: Icon }) => {
                            const isActive =
                                url === ""
                                    ? pathname === "/" || pathname === ""
                                    : pathname === `/${url}` || pathname.startsWith(`/${url}/`);
                            return (
                                <Link
                                    key={id}
                                    to={`/${url}`}
                                    onClick={toggleSidebar}
                                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-bold transition-all ${
                                        isActive
                                            ? "bg-amber-400 text-gray-950 font-black shadow-sm"
                                            : "text-gray-300 hover:bg-white/10 hover:text-white"
                                    }`}
                                >
                                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? "text-gray-950" : "text-gray-400"}`} />
                                    <span>{label}</span>
                                </Link>
                            );
                        })}
                    </nav>

                    <div className="shrink-0 p-3 border-t border-gray-800 bg-primary_b">
                        <button
                            onClick={logOut}
                            className="flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-xs font-bold text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 transition-colors cursor-pointer"
                        >
                            <LogOut className="w-4 h-4 text-rose-400 shrink-0" />
                            <span>Sign Out</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Main Content Area */}
            <div className="flex-1 w-full lg:ml-64 flex flex-col min-h-screen">
                {/* Header */}
                <Header isOpen={isOpen} toggleSidebar={toggleSidebar} />
                {/* Page Content */}
                <main className="flex-1 mt-[60px] p-4 sm:p-6 pb-20">
                    <Outlet />
                </main>
            </div>
        </div>
    );
}
