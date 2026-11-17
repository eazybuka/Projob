import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Clock, MapPin } from "lucide-react";
import type { EventDocument } from "@easybuka/shared";
import { getPublishedEvents, hasEventEnded } from "@/services/eventService";
import { ScrollGrid, ScrollGridItem, SectionHeader } from "./dashboard-section";

const FALLBACK_BANNER = "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=600&q=60";

const minTicketPrice = (ev: EventDocument): number | null => {
    const prices = (ev.ticketTiers || []).map((t) => Number(t.price) || 0);
    return prices.length ? Math.min(...prices) : null;
};

const dateParts = (iso?: string) => {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return null;
    return {
        day: d.getDate(),
        month: d.toLocaleString("en-US", { month: "short" }).toUpperCase(),
        time: d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" }),
        weekday: d.toLocaleString("en-US", { weekday: "long" }),
    };
};

export function EventsSection() {
    const [events, setEvents] = useState<EventDocument[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        getPublishedEvents()
            .then((list) => {
                if (cancelled) return;
                setEvents(
                    list
                        .filter((ev) => !hasEventEnded(ev))
                        .sort((a, b) => Date.parse(a.startDateTime) - Date.parse(b.startDateTime))
                        .slice(0, 3)
                );
            })
            .catch((err) => console.error("Dashboard: could not load events:", err))
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    // Nothing to show yet: leave the space to the rest of the dashboard.
    if (!loading && events.length === 0) return null;

    return (
        <section aria-labelledby="events-title">
            <SectionHeader id="events-title" title="Upcoming events" actionHref="/events" />

            {loading ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
                    {[0, 1, 2].map((n) => (
                        <div key={n} className="h-72 animate-pulse rounded-2xl bg-muted" />
                    ))}
                </div>
            ) : (
                <ScrollGrid label="Upcoming events" className="sm:grid-cols-2 lg:grid-cols-3">
                    {events.map((ev) => {
                        const when = dateParts(ev.startDateTime);
                        const price = minTicketPrice(ev);
                        return (
                            <ScrollGridItem key={ev.id}>
                            <Link
                                to={`/events/${ev.id}`}
                                className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition hover:-translate-y-1 hover:border-amber-300 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                            >
                                <div className="relative aspect-[16/9] overflow-hidden">
                                    <img
                                        src={ev.bannerUrl || FALLBACK_BANNER}
                                        alt=""
                                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                                    {when && (
                                        <div className="absolute left-3 top-3 rounded-xl bg-white/95 px-2.5 py-1.5 text-center shadow-sm">
                                            <p className="text-lg font-black leading-none text-gray-900">{when.day}</p>
                                            <p className="text-[10px] font-bold tracking-wide text-amber-700">{when.month}</p>
                                        </div>
                                    )}
                                    {ev.category && (
                                        <span className="absolute bottom-3 left-3 rounded-full bg-black/55 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-white backdrop-blur-sm">
                                            {ev.category}
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-1 flex-col gap-2 p-4">
                                    <h3 className="line-clamp-1 font-bold text-foreground group-hover:text-amber-700">{ev.title}</h3>
                                    <div className="space-y-1 text-xs text-muted-foreground">
                                        {when && (
                                            <p className="flex items-center gap-1.5">
                                                <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden />
                                                {when.weekday}, {when.time}
                                            </p>
                                        )}
                                        <p className="flex items-center gap-1.5">
                                            <MapPin className="h-3.5 w-3.5 text-amber-600" aria-hidden />
                                            <span className="truncate">{ev.venueName || ev.venueCity || ev.venueAddress || "Venue to be announced"}</span>
                                        </p>
                                    </div>
                                    <div className="mt-auto flex items-center justify-between border-t border-border pt-3">
                                        <span className="text-sm font-bold text-foreground">
                                            {price === null ? "Tickets soon" : price === 0 ? "Free" : `From ₦${price.toLocaleString("en-NG")}`}
                                        </span>
                                        <span className="text-xs font-semibold text-amber-700">Get tickets →</span>
                                    </div>
                                </div>
                            </Link>
                            </ScrollGridItem>
                        );
                    })}
                </ScrollGrid>
            )}
        </section>
    );
}
