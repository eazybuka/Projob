import React, { useState } from "react"
import { useNavigate, useLocation, Link } from "react-router-dom"
import { RiShoppingBag3Fill } from "react-icons/ri"
import {
    ArrowLeft,
    Home,
    Briefcase,
    GraduationCap,
    BookOpen,
    ReceiptText,
    Search,
    LifeBuoy,
    Compass,
    ArrowUpRight,
    Store,
} from "lucide-react"
import { SERVICES_ENABLED } from "@/lib/features"

export default function NotFoundPage() {
    const navigate = useNavigate()
    const location = useLocation()
    const [searchQuery, setSearchQuery] = useState("")

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault()
        if (searchQuery.trim()) {
            navigate(SERVICES_ENABLED
                ? `/services?q=${encodeURIComponent(searchQuery.trim())}`
                : `/marketplace/search?q=${encodeURIComponent(searchQuery.trim())}`)
        }
    }

    const quickLinks = [
        SERVICES_ENABLED
            ? {
                title: "Explore Services",
                desc: "Discover verified artisans, plumbers, mechanics & cleaners",
                icon: Briefcase,
                href: "/services",
                color: "from-amber-500/10 to-amber-500/5 text-amber-600 dark:text-amber-400 border-amber-200/80 dark:border-amber-900/50",
            }
            : {
                title: "Shop the Marketplace",
                desc: "Browse products from verified sellers, delivered to you",
                icon: Store,
                href: "/marketplace",
                color: "from-amber-500/10 to-amber-500/5 text-amber-600 dark:text-amber-400 border-amber-200/80 dark:border-amber-900/50",
            },
        {
            title: "Field Experts",
            desc: "Book live 1-on-1 video & audio consultations with specialists",
            icon: GraduationCap,
            href: "/field-experts",
            color: "from-blue-500/10 to-blue-500/5 text-blue-600 dark:text-blue-400 border-blue-200/80 dark:border-blue-900/50",
        },
        {
            title: "Track My Orders",
            desc: "View status of ongoing service bookings and tickets",
            icon: ReceiptText,
            href: "/order",
            color: "from-emerald-500/10 to-emerald-500/5 text-emerald-600 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-900/50",
        },
        {
            title: "Learn with Courses",
            desc: "Upskill with verified masterclasses and certifications",
            icon: BookOpen,
            href: "/courses",
            color: "from-purple-500/10 to-purple-500/5 text-purple-600 dark:text-purple-400 border-purple-200/80 dark:border-purple-900/50",
        },
    ]

    return (
        <div className="min-h-screen w-full bg-[#FAFAFA] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-between selection:bg-amber-400 selection:text-black">
            {/* Header Navigation */}
            <header className="w-full border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md px-4 sm:px-8 py-3.5 flex items-center justify-between sticky top-0 z-20">
                <Link to="/dashboard" className="flex items-center gap-2 group select-none">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform shrink-0">
                        <RiShoppingBag3Fill className="w-4 h-4 text-gray-950" />
                    </div>
                    <div className="flex items-center gap-1.5">
                        <span className="font-extrabold text-base tracking-tight text-slate-900 dark:text-white">
                            EazyBuka
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            Portal
                        </span>
                    </div>
                </Link>

                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate(-1)}
                        className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white px-3 py-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Go Back</span>
                    </button>
                    <a
                        href="mailto:eazybuka@gmail.com"
                        className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:text-amber-700 transition-colors"
                    >
                        <LifeBuoy className="w-3.5 h-3.5" />
                        <span>Need Help?</span>
                    </a>
                </div>
            </header>

            {/* Main Stage */}
            <main className="flex-1 flex flex-col items-center justify-center px-4 py-12 relative overflow-hidden">
                {/* Ambient dynamic backdrops */}
                <div className="absolute top-1/3 -left-32 w-96 h-96 rounded-full bg-amber-400/15 blur-3xl pointer-events-none" />
                <div className="absolute bottom-1/3 -right-32 w-96 h-96 rounded-full bg-yellow-400/15 blur-3xl pointer-events-none" />

                <div className="w-full max-w-2xl mx-auto flex flex-col items-center text-center relative z-10">
                    {/* Status Pill */}
                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200/90 dark:border-amber-800/80 text-amber-900 dark:text-amber-300 text-xs font-bold uppercase tracking-wider mb-2 shadow-2xs">
                        <Compass className="w-3.5 h-3.5 text-amber-600 animate-spin" style={{ animationDuration: "12s" }} />
                        <span>Lost in the workspace &bull; 404</span>
                    </div>

                    {/* Massive 3D 404 Display */}
                    <div className="relative my-2 select-none">
                        <span className="font-black text-8xl sm:text-[11rem] leading-none tracking-tighter bg-clip-text text-transparent bg-gradient-to-b from-slate-900 via-slate-700 to-slate-400 dark:from-white dark:via-slate-200 dark:to-slate-600 opacity-90 drop-shadow-sm">
                            404
                        </span>
                        <div className="absolute -top-2 right-4 sm:right-8 w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 shadow-lg shadow-amber-500/25 flex items-center justify-center transform rotate-12 animate-bounce" style={{ animationDuration: "2.8s" }}>
                            <RiShoppingBag3Fill className="w-5 h-5 sm:w-6 sm:h-6 text-gray-950" />
                        </div>
                    </div>

                    {/* Headings */}
                    <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight -mt-4">
                        This destination is unmapped
                    </h1>
                    <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-lg leading-relaxed">
                        The URL you navigated to{" "}
                        <code className="px-2 py-0.5 rounded-md bg-amber-100/70 dark:bg-amber-950/80 text-amber-950 dark:text-amber-200 font-mono text-xs border border-amber-200/80 dark:border-amber-800/60 break-all">
                            {location.pathname}
                        </code>{" "}
                        doesn't exist, has been archived, or was moved.
                    </p>

                    {/* Primary Actions */}
                    <div className="mt-7 flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
                        <button
                            onClick={() => navigate("/dashboard")}
                            className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:from-amber-400 hover:to-yellow-500 text-slate-950 font-bold text-sm shadow-lg shadow-amber-500/20 active:scale-95 transition-all cursor-pointer"
                        >
                            <Home className="w-4 h-4" />
                            <span>Return to Dashboard</span>
                        </button>
                        <button
                            onClick={() => navigate(-1)}
                            className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200/90 dark:border-slate-800 text-slate-800 dark:text-slate-200 font-semibold text-sm shadow-xs active:scale-95 transition-all cursor-pointer"
                        >
                            <ArrowLeft className="w-4 h-4" />
                            <span>Go Back Previous Page</span>
                        </button>
                    </div>

                    {/* Fast Search Bar */}
                    <div className="mt-8 w-full max-w-md">
                        <form onSubmit={handleSearch} className="relative">
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search services, experts, or courses..."
                                className="w-full pl-10 pr-20 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400 shadow-xs transition-all"
                            />
                            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <button
                                type="submit"
                                className="absolute right-2 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                            >
                                Search
                            </button>
                        </form>
                    </div>

                    {/* Quick Shortcuts Cards (Uber / Airbnb style) */}
                    <div className="mt-10 w-full">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-3 text-left">
                            Suggested Destinations
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
                            {quickLinks.map((item) => {
                                const Icon = item.icon
                                return (
                                    <Link
                                        key={item.title}
                                        to={item.href}
                                        className="group p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 hover:border-amber-400 dark:hover:border-amber-500 hover:shadow-md transition-all duration-200 flex items-start gap-3 relative overflow-hidden"
                                    >
                                        <div
                                            className={`p-2.5 rounded-xl bg-gradient-to-br ${item.color} border shrink-0`}
                                        >
                                            <Icon className="w-5 h-5" />
                                        </div>
                                        <div className="flex-1 min-w-0 pr-4">
                                            <div className="flex items-center gap-1">
                                                <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 group-hover:text-amber-600 transition-colors">
                                                    {item.title}
                                                </h3>
                                            </div>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                                                {item.desc}
                                            </p>
                                        </div>
                                        <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-amber-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0 absolute top-3.5 right-3.5" />
                                    </Link>
                                )
                            })}
                        </div>
                    </div>
                </div>
            </main>

            {/* Footer */}
            <footer className="w-full text-center py-4 text-xs text-slate-500 border-t border-slate-200/60 dark:border-slate-800/60 bg-white/50 dark:bg-slate-950/50">
                EazyBuka Portal &bull; If you believe this is an error, please let our team know at eazybuka@gmail.com
            </footer>
        </div>
    )
}
