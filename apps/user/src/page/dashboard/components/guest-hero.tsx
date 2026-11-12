import { useLocation, useNavigate } from "react-router-dom";
import { GraduationCap, Search, ShieldCheck, ShoppingBag, Ticket, Users } from "lucide-react";
import { openGlobalSearch } from "@/hooks/use-global-search";
import { returnStateFor, SIGN_IN_PATH, SIGN_UP_PATH } from "@/lib/return-to";

const PERKS = [
    { icon: ShoppingBag, text: "Shop from verified sellers" },
    { icon: Ticket, text: "Get tickets to events near you" },
    { icon: GraduationCap, text: "Learn with courses and certificates" },
    { icon: Users, text: "Book consultations with field experts" },
];

/**
 * Dashboard hero for visitors without an account: the same search as the
 * signed-in hero, with a join card in place of the wallet and shortcuts.
 */
export function GuestHero() {
    const navigate = useNavigate();
    const location = useLocation();
    const state = returnStateFor(location);

    return (
        <section
            aria-labelledby="guest-hero-title"
            className="rounded-3xl bg-gradient-to-br from-[#FFF7D6] via-[#FFFBEC] to-[#FFFDF5] p-4 sm:p-8"
        >
            <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
                <div className="min-w-0">
                    <p className="text-sm text-gray-600">Welcome to EazyBuka</p>
                    <h1
                        id="guest-hero-title"
                        className="mt-1.5 text-[22px] font-bold leading-tight tracking-tight text-gray-950 sm:mt-2 sm:text-[2rem]"
                    >
                        What are you looking for today?
                    </h1>

                    <button
                        type="button"
                        onClick={() => openGlobalSearch()}
                        className="mt-5 flex w-full items-center gap-2 rounded-2xl bg-white p-1.5 text-left shadow-sm ring-1 ring-black/5 transition hover:ring-[#FFDB58] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFDB58] cursor-pointer"
                        aria-label="Search EazyBuka"
                    >
                        <Search className="ml-2.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
                        <span className="min-w-0 flex-1 truncate px-1 py-2 text-sm text-gray-400">
                            <span className="sm:hidden">Search EazyBuka</span>
                            <span className="hidden sm:inline">Search products, events, courses and experts</span>
                        </span>
                        <span className="flex h-10 shrink-0 items-center rounded-xl bg-[#FFDB58] px-5 text-sm font-semibold text-gray-900">
                            Search
                        </span>
                    </button>

                    <p className="mt-3 flex items-start gap-1.5 text-xs text-gray-500">
                        <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden />
                        Your payment is held in escrow until your order arrives.
                    </p>
                </div>

                <div className="min-w-0 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5 sm:p-5">
                    <p className="text-base font-bold text-gray-950">Join EazyBuka for free</p>
                    <ul className="mt-3 space-y-2">
                        {PERKS.map(({ icon: Icon, text }) => (
                            <li key={text} className="flex items-center gap-2.5 text-sm text-gray-700">
                                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FFF7D6] text-amber-700">
                                    <Icon className="h-3.5 w-3.5" aria-hidden />
                                </span>
                                {text}
                            </li>
                        ))}
                    </ul>
                    <div className="mt-4 flex flex-col gap-2 border-t border-gray-100 pt-4">
                        <button
                            type="button"
                            onClick={() => navigate(SIGN_UP_PATH, { state })}
                            className="h-10 w-full rounded-xl bg-[#FFDB58] text-sm font-bold text-gray-950 hover:bg-[#f5cf3f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer"
                        >
                            Create free account
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate(SIGN_IN_PATH, { state })}
                            className="h-10 w-full rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer"
                        >
                            I already have an account
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
}
