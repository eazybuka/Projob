import { Link } from "react-router-dom";
import { ArrowRight, BadgeCheck, CalendarClock, MapPin, Video } from "lucide-react";

const FEATURES = [
    { icon: Video, label: "Video & audio calls" },
    { icon: MapPin, label: "In-person sessions" },
    { icon: BadgeCheck, label: "Verified experts" },
    { icon: CalendarClock, label: "Book a time that suits you" },
];

/** Consultations: field experts, the last of the launch pillars. */
export function ExpertBanner() {
    return (
        <section
            aria-labelledby="expert-banner-title"
            className="relative overflow-hidden rounded-3xl bg-gray-950 text-white"
        >
            <div aria-hidden className="pointer-events-none absolute -left-16 -top-24 h-72 w-72 rounded-full bg-[#FFDB58]/20 blur-3xl" />
            <div aria-hidden className="pointer-events-none absolute -bottom-24 right-10 h-64 w-64 rounded-full bg-amber-500/20 blur-3xl" />

            <div className="relative grid items-end md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <div className="space-y-5 p-6 sm:p-8 lg:p-10">
                    <span className="inline-flex items-center rounded-full bg-[#FFDB58]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFDB58]">
                        Consultations
                    </span>
                    <div>
                        <h2 id="expert-banner-title" className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">
                            Talk to a verified field expert
                        </h2>
                        <p className="mt-2 max-w-lg text-sm leading-relaxed text-gray-300 sm:text-base">
                            Not sure which course, career path or business move is right for you? Get tailored 1-on-1
                            guidance from people who do it for a living.
                        </p>
                    </div>
                    <ul className="grid max-w-lg grid-cols-2 gap-x-4 gap-y-2.5">
                        {FEATURES.map((f) => (
                            <li key={f.label} className="flex items-center gap-2 text-xs text-gray-200 sm:text-sm">
                                <f.icon className="h-4 w-4 shrink-0 text-[#FFDB58]" aria-hidden />
                                {f.label}
                            </li>
                        ))}
                    </ul>
                    <Link
                        to="/field-experts"
                        className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#FFDB58] px-6 text-sm font-bold text-gray-900 transition hover:bg-[#E6C34F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFDB58] focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950"
                    >
                        Find an expert
                        <ArrowRight className="h-4 w-4" aria-hidden />
                    </Link>
                </div>
                <div className="hidden h-full items-end justify-center md:flex">
                    <img
                        src="/lady.png"
                        alt=""
                        className="max-h-[360px] w-auto object-contain object-bottom drop-shadow-2xl"
                    />
                </div>
            </div>
        </section>
    );
}
