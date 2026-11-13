import { useEffect, useState } from "react";
import { Header } from "@/components/ui/header.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Calendar, Clock, MapPin, Search, X, Ticket } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { getPublishedEvents, hasEventEnded } from "@/services/eventService";
import type { EventDocument } from "@easybuka/shared";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { ProviderByline } from "@/components/provider/provider-byline";

const CATEGORIES: { label: string; value: string }[] = [
    { label: "All Events", value: "all" },
    { label: "Business & Networking", value: "Business & Networking" },
    { label: "Technology & Startups", value: "Technology" },
    { label: "Education & Workshop", value: "Education & Workshop" },
    { label: "Music & Concerts", value: "Music & Concerts" },
    { label: "Arts & Culture", value: "Arts & Culture" },
    { label: "Food & Drink", value: "Food & Drink" },
    { label: "Sports & Fitness", value: "Sports" },
];

function EventPage() {
    const navigate = useNavigate();
    const [events, setEvents] = useState<EventDocument[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedCategory, setSelectedCategory] = useState("all");
    const [formatFilter, setFormatFilter] = useState<"all" | "physical" | "virtual">("all");
    const [freeOnly, setFreeOnly] = useState(false);

    useEffect(() => {
        const load = async () => {
            setIsLoading(true);
            try {
                const data = await getPublishedEvents();
                setEvents(data);
            } catch (err) {
                console.error("Failed to load events:", err);
            } finally {
                setIsLoading(false);
            }
        };
        load();
    }, []);

    const filteredEvents = events.filter((evt) => {
        // Search query
        const query = searchQuery.toLowerCase();
        const matchesQuery =
            !query ||
            evt.title?.toLowerCase().includes(query) ||
            evt.category?.toLowerCase().includes(query) ||
            evt.venueName?.toLowerCase().includes(query) ||
            evt.providerName?.toLowerCase().includes(query);

        // Category
        const matchesCategory =
            selectedCategory === "all" || evt.category === selectedCategory;

        // Format
        const matchesFormat =
            formatFilter === "all" || evt.eventType === formatFilter;

        // Free only
        const isFree =
            (evt.ticketTiers || []).some((t) => t.type === "free" || Number(t.price) === 0);
        const matchesFree = !freeOnly || isFree;

        return matchesQuery && matchesCategory && matchesFormat && matchesFree;
    });

    const getPriceDisplay = (evt: EventDocument) => {
        const tiers = evt.ticketTiers || [];
        if (tiers.length === 0) return "Free";

        const hasFree = tiers.some((t) => t.type === "free" || Number(t.price) === 0);
        const paidPrices = tiers
            .filter((t) => t.type === "paid" && Number(t.price) > 0)
            .map((t) => Number(t.price));

        if (paidPrices.length === 0) return "Free";
        const minPrice = Math.min(...paidPrices);

        if (hasFree) {
            return `Free - ₦${minPrice.toLocaleString()}`;
        }
        return `From ₦${minPrice.toLocaleString()}`;
    };

    const formatEventDate = (dateStr?: string) => {
        if (!dateStr) return "Date TBA";
        try {
            const d = new Date(dateStr);
            return d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
        } catch {
            return dateStr;
        }
    };

    const formatEventTime = (startStr?: string, endStr?: string) => {
        if (!startStr) return "Time TBA";
        try {
            const s = new Date(startStr);
            const startFmt = s.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
            if (!endStr) return startFmt;
            const e = new Date(endStr);
            const endFmt = e.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
            return `${startFmt} - ${endFmt}`;
        } catch {
            return "Time TBA";
        }
    };

    return (
        <div className="w-full pb-16 px-2.5 sm:px-4 md:px-6">
            <Header
                leftSide={
                    <div className="relative w-full max-w-sm">
                        <Input
                            placeholder="Search events, organizers, venues..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            leftIcon={<Search size={15} className="text-gray-400" />}
                            rightIcon={
                                searchQuery ? (
                                    <button onClick={() => setSearchQuery("")} className="cursor-pointer">
                                        <X size={14} className="text-gray-400 hover:text-gray-600" />
                                    </button>
                                ) : undefined
                            }
                            className="bg-white"
                        />
                    </div>
                }
            />

            {/* Category Pills Slider */}
            <div className="flex items-center gap-2 overflow-x-auto py-4 scrollbar-none text-start">
                {CATEGORIES.map((cat) => (
                    <button
                        key={cat.value}
                        onClick={() => setSelectedCategory(cat.value)}
                        className={`whitespace-nowrap px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                            selectedCategory === cat.value
                                ? "bg-gray-900 text-white shadow-sm"
                                : "bg-white text-gray-700 border border-gray-200 hover:bg-gray-50"
                        }`}
                    >
                        {cat.label}
                    </button>
                ))}
            </div>

            {/* Sub-filters (Format, Free Only) */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-gray-200 mb-6 text-xs">
                <div className="flex items-center gap-2">
                    <span className="text-gray-500 font-medium">Format:</span>
                    <button
                        onClick={() => setFormatFilter("all")}
                        className={`px-3 py-1 rounded-md cursor-pointer ${
                            formatFilter === "all" ? "bg-gray-200 font-semibold text-gray-900" : "text-gray-600 hover:bg-gray-100"
                        }`}
                    >
                        All
                    </button>
                    <button
                        onClick={() => setFormatFilter("physical")}
                        className={`px-3 py-1 rounded-md cursor-pointer ${
                            formatFilter === "physical" ? "bg-gray-200 font-semibold text-gray-900" : "text-gray-600 hover:bg-gray-100"
                        }`}
                    >
                        In-Person
                    </button>
                    <button
                        onClick={() => setFormatFilter("virtual")}
                        className={`px-3 py-1 rounded-md cursor-pointer ${
                            formatFilter === "virtual" ? "bg-gray-200 font-semibold text-gray-900" : "text-gray-600 hover:bg-gray-100"
                        }`}
                    >
                        Virtual
                    </button>
                </div>

                <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 cursor-pointer text-gray-700 font-medium">
                        <input
                            type="checkbox"
                            checked={freeOnly}
                            onChange={(e) => setFreeOnly(e.target.checked)}
                            className="rounded text-[#FFDB58] focus:ring-[#FFDB58]"
                        />
                        <span>Free Events Only</span>
                    </label>
                </div>
            </div>

            {/* Events Grid */}
            {isLoading ? (
                <div className="py-24 flex justify-center items-center">
                    <BrandLoader size="md" message="Loading events..." />
                </div>
            ) : filteredEvents.length === 0 ? (
                <div className="border border-dashed border-gray-300 rounded-2xl p-12 text-center bg-gray-50/50">
                    <div className="w-12 h-12 rounded-full bg-yellow-100 text-[#CCAB46] flex items-center justify-center mx-auto mb-3">
                        <Ticket size={24} />
                    </div>
                    <h3 className="font-bold text-gray-900 text-base mb-1">No events found</h3>
                    <p className="text-xs text-gray-500 max-w-sm mx-auto mb-4">
                        We couldn't find any events matching your selected filters. Try searching for a different keyword or reset filters.
                    </p>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            setSearchQuery("");
                            setSelectedCategory("all");
                            setFormatFilter("all");
                            setFreeOnly(false);
                        }}
                    >
                        Reset All Filters
                    </Button>
                </div>
            ) : (
                <div className="grid lg:grid-cols-3 md:grid-cols-2 grid-cols-1 gap-6 text-start">
                    {filteredEvents.map((evt) => (
                        <Card
                            key={evt.id}
                            className="card-modern rounded-2xl overflow-hidden bg-white transition-all duration-300 group flex flex-col justify-between"
                        >
                            <div>
                                {/* Banner Header */}
                                <div className="relative w-full h-48 bg-gray-100 overflow-hidden">
                                    <img
                                        src={evt.bannerUrl}
                                        alt={evt.title}
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                    />
                                    <div className="absolute top-3 left-3 bg-white/90 backdrop-blur-sm px-2.5 py-0.5 rounded-full text-xs font-semibold text-gray-800 shadow-sm">
                                        {evt.category}
                                    </div>
                                    <div className="absolute top-3 right-3 bg-gray-900/80 backdrop-blur-sm text-white px-2.5 py-0.5 rounded-full text-xs font-medium">
                                        {hasEventEnded(evt) ? "Ended" : evt.eventType === "virtual" ? "Virtual" : "In-Person"}
                                    </div>
                                </div>

                                <CardContent className="p-5 space-y-3">
                                    <h3 className="text-lg font-bold text-gray-900 group-hover:text-[#CCAB46] transition-colors line-clamp-1">
                                        {evt.title}
                                    </h3>

                                    <p className="text-xs text-gray-500 flex items-center gap-1.5">
                                        <MapPin size={13} className="text-[#CCAB46] flex-shrink-0" />
                                        <span className="truncate">
                                            {evt.eventType === "virtual"
                                                ? "Online Access"
                                                : evt.venueName || evt.venueAddress || "Venue TBA"}
                                        </span>
                                    </p>

                                    {evt.providerId && (
                                        <ProviderByline
                                            providerId={evt.providerId}
                                            name={evt.providerName}
                                            avatar={evt.providerAvatar}
                                            tab="events"
                                            size="sm"
                                            className="w-fit max-w-full"
                                        />
                                    )}

                                    {/* Date & Time */}
                                    <div className="space-y-1.5 text-xs text-gray-600 pt-1">
                                        <div className="flex items-center gap-2">
                                            <Calendar size={13} className="text-[#CCAB46]" />
                                            <span>{formatEventDate(evt.startDateTime)}</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <Clock size={13} className="text-gray-400" />
                                            <span>{formatEventTime(evt.startDateTime, evt.endDateTime)}</span>
                                        </div>
                                    </div>
                                </CardContent>
                            </div>

                            <div className="p-5 pt-0 border-t border-gray-100 mt-2 flex items-center justify-between">
                                <div>
                                    <span className="text-[11px] text-gray-400 uppercase tracking-wider block">Admission</span>
                                    <span className="font-bold text-gray-900 text-sm">{getPriceDisplay(evt)}</span>
                                </div>

                                <Button
                                    className="bg-[#FFDB58] hover:bg-[#ecd04f] text-gray-950 font-bold text-xs px-5 shadow-sm"
                                    onClick={() => navigate(`/events/${evt.id}`)}
                                >
                                    View Details
                                </Button>
                            </div>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}

export default EventPage;