import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, Megaphone, Wallet } from "lucide-react";

const PROMOS = [
    {
        title: "Earn as a promoter",
        body: "Share products with your own promo code and earn a commission on every delivered order.",
        cta: "Start earning",
        href: "/promote",
        icon: Megaphone,
        tone: "from-amber-100 to-[#FFF7D6] text-amber-800",
    },
    {
        title: "Events near you",
        body: "Conferences, workshops and meetups. Buy tickets and check in with your QR pass.",
        cta: "Browse events",
        href: "/events",
        icon: CalendarDays,
        tone: "from-violet-100 to-violet-50 text-violet-800",
    },
    {
        title: "Pay in one tap",
        body: "Top up your EazyBuka wallet once and check out faster on products, tickets and courses.",
        cta: "Top up wallet",
        href: "/wallet",
        icon: Wallet,
        tone: "from-emerald-100 to-emerald-50 text-emerald-800",
    },
];

/** Three ways to get more out of EazyBuka, each one tap away. */
export function PromoCards() {
    return (
        // Slim tappable rows on phones and tablets; three full cards side by side on desktop.
        <section aria-label="Get more from EazyBuka" className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-4">
            {PROMOS.map((promo) => (
                <Link
                    key={promo.title}
                    to={promo.href}
                    className={`group flex items-center gap-3 rounded-2xl bg-gradient-to-br p-3.5 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 sm:p-4 lg:flex-col lg:items-stretch lg:justify-between lg:gap-4 lg:p-5 ${promo.tone}`}
                >
                    <div className="flex min-w-0 flex-1 items-center gap-3 lg:items-start">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/80">
                            <promo.icon className="h-5 w-5" aria-hidden />
                        </span>
                        <div className="min-w-0">
                            <h2 className="text-sm font-semibold text-gray-900 sm:text-base">{promo.title}</h2>
                            <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-gray-600 sm:text-sm lg:line-clamp-none">{promo.body}</p>
                        </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 transition group-hover:translate-x-0.5 lg:hidden" aria-hidden />
                    <span className="hidden items-center gap-1 text-sm font-semibold lg:inline-flex">
                        {promo.cta}
                        <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" aria-hidden />
                    </span>
                </Link>
            ))}
        </section>
    );
}
