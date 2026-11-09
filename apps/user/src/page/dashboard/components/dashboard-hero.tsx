import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff, GraduationCap, Heart, MapPin, Package, Plus, Search, ShieldCheck, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWishlist } from "@/context/wishlist-context.tsx";
import { useBalanceVisibility } from "@/hooks/use-balance-visibility";
import type { DashboardSummary } from "@/hooks/use-dashboard-summary";

const greeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
};

/** Greeting, marketplace search and one account card (wallet + shortcuts). */
export function DashboardHero({ summary }: { summary: DashboardSummary }) {
    const navigate = useNavigate();
    const { wishlistCount } = useWishlist();
    const { hidden: balanceHidden, toggle: toggleBalance } = useBalanceVisibility();
    const [searchQuery, setSearchQuery] = useState("");

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        const term = searchQuery.trim();
        navigate(term ? `/marketplace/search?q=${encodeURIComponent(term)}` : "/marketplace");
    };

    const shortcuts = [
        { label: "Orders", href: "/order", icon: Package, count: summary.activeProductOrders },
        { label: "Saved", href: "/marketplace/wishlist", icon: Heart, count: wishlistCount },
        { label: "Tickets", href: "/order", icon: Ticket, count: summary.upcomingTickets },
        { label: "Courses", href: "/courses", icon: GraduationCap, count: summary.enrolledCourses },
    ];

    return (
        <section
            aria-labelledby="dashboard-hero-title"
            className="rounded-3xl bg-gradient-to-br from-[#FFF7D6] via-[#FFFBEC] to-[#FFFDF5] p-4 sm:p-8"
        >
            <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
                <div>
                    <p className="flex flex-wrap items-center gap-x-2 text-sm text-gray-600">
                        <span>{greeting()}, <span className="font-semibold text-gray-900">{summary.displayName}</span></span>
                        {summary.location && (
                            <span className="inline-flex items-center gap-1 text-gray-500">
                                <MapPin className="h-3.5 w-3.5" aria-hidden />
                                {summary.location}
                            </span>
                        )}
                    </p>
                    <h1
                        id="dashboard-hero-title"
                        className="mt-1.5 text-[22px] font-bold leading-tight tracking-tight text-gray-950 sm:mt-2 sm:text-[2rem]"
                    >
                        What are you looking for today?
                    </h1>

                    <form
                        role="search"
                        onSubmit={handleSearch}
                        className="mt-5 flex items-center gap-2 rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-black/5 transition focus-within:ring-2 focus-within:ring-[#FFDB58]"
                    >
                        <Search className="ml-2.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
                        <label htmlFor="dashboard-search" className="sr-only">Search the marketplace</label>
                        <input
                            id="dashboard-search"
                            type="search"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search products, brands and sellers"
                            className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
                        />
                        <Button
                            type="submit"
                            className="h-10 shrink-0 rounded-xl bg-[#FFDB58] px-5 font-semibold text-gray-900 hover:bg-[#E6C34F]"
                        >
                            Search
                        </Button>
                    </form>

                    <p className="mt-3 flex items-center gap-1.5 text-xs text-gray-500">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
                        Your payment is held in escrow until your order arrives.
                    </p>
                </div>

                <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5 sm:p-5">
                    <div className="flex items-end justify-between gap-3">
                        <div>
                            <p className="flex items-center gap-1.5 text-xs text-gray-500">
                                Wallet balance
                                {/* Same setting as the header's eye toggle, so a hidden balance stays hidden here too. */}
                                <button
                                    type="button"
                                    onClick={toggleBalance}
                                    className="rounded-full p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                                    aria-label={balanceHidden ? "Show balance" : "Hide balance"}
                                    aria-pressed={balanceHidden}
                                    title={balanceHidden ? "Show balance" : "Hide balance"}
                                >
                                    {balanceHidden ? <EyeOff className="h-3.5 w-3.5" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />}
                                </button>
                            </p>
                            <p className="mt-0.5 text-2xl font-bold tracking-tight text-gray-950 tabular-nums">
                                {summary.walletBalance === null ? (
                                    <span className="inline-block h-7 w-24 animate-pulse rounded-md bg-gray-100 align-middle" />
                                ) : balanceHidden ? (
                                    "₦••••"
                                ) : (
                                    `₦${summary.walletBalance.toLocaleString("en-NG")}`
                                )}
                            </p>
                        </div>
                        <Link
                            to="/wallet"
                            className="inline-flex items-center gap-1 rounded-full bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                        >
                            <Plus className="h-3.5 w-3.5" aria-hidden />
                            Top up
                        </Link>
                    </div>

                    <nav aria-label="Your account" className="mt-5 grid grid-cols-4 gap-1 border-t border-gray-100 pt-4">
                        {shortcuts.map((s) => (
                            <Link
                                key={s.label}
                                to={s.href}
                                className="group flex flex-col items-center gap-1.5 rounded-xl py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                            >
                                <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-gray-50 text-gray-700 transition group-hover:bg-[#FFF7D6] group-hover:text-amber-700">
                                    <s.icon className="h-[18px] w-[18px]" aria-hidden />
                                    {s.count > 0 && (
                                        <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-[#FFDB58] px-1 text-center text-[10px] font-bold leading-[18px] text-gray-900">
                                            {s.count > 9 ? "9+" : s.count}
                                        </span>
                                    )}
                                </span>
                                <span className="text-[11px] font-medium text-gray-600">{s.label}</span>
                            </Link>
                        ))}
                    </nav>
                </div>
            </div>
        </section>
    );
}
