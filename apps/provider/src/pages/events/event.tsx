import { useEffect, useState } from "react";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Calendar, Clock, MapPin, Users, Ticket, Plus, TrendingUp, CheckCircle2, Sparkles } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { getProviderEvents } from "@/services/eventService";
import type { EventDocument } from "@easybuka/shared";

function EventPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const [events, setEvents] = useState<EventDocument[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        const fetchEvents = async () => {
            if (!user?.uid) return;
            setIsLoading(true);
            try {
                const data = await getProviderEvents(user.uid);
                setEvents(data);
            } catch (error) {
                console.error("Error loading events:", error);
            } finally {
                setIsLoading(false);
            }
        };

        fetchEvents();
    }, [user]);

    const now = new Date();
    const upcomingEvents = events.filter((e) => !e.startDateTime || new Date(e.startDateTime) >= now);
    const pastEvents = events.filter((e) => e.startDateTime && new Date(e.startDateTime) < now);

    const totalTicketsSold = events.reduce((sum, e) => sum + (e.totalTicketsSold || 0), 0);
    const totalRevenue = events.reduce((sum, e) => sum + (e.grossRevenue || 0), 0);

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
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12">
            <Header
                Title={"Events & Ticketing"}
                Buttons={
                    <Button
                        className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold px-5 py-2.5 rounded-xl flex items-center gap-2 shadow-xs transition-all"
                        onClick={() => navigate("/events/add-event")}
                    >
                        <Plus size={18} /> Add Event
                    </Button>
                }
            />

            {/* KPI Stat Cards */}
            <div className="grid lg:grid-cols-5 md:grid-cols-3 grid-cols-2 gap-3.5 pt-2">
                <Card className="card-modern">
                    <CardContent className="flex flex-col gap-2 p-4">
                        <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-500 font-medium">Total Events</span>
                            <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                                <Calendar className="w-4 h-4" />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-slate-900 tracking-tight">{events.length}</p>
                        <span className="text-[11px] text-slate-400 font-medium">All registered</span>
                    </CardContent>
                </Card>

                <Card className="card-modern">
                    <CardContent className="flex flex-col gap-2 p-4">
                        <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-500 font-medium">Gross Ticket Sales</span>
                            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                                <TrendingUp className="w-4 h-4" />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-emerald-600 tracking-tight">
                            ₦{totalRevenue.toLocaleString()}
                        </p>
                        <span className="text-[11px] text-emerald-600/80 font-medium">Revenue earned</span>
                    </CardContent>
                </Card>

                <Card className="card-modern">
                    <CardContent className="flex flex-col gap-2 p-4">
                        <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-500 font-medium">Upcoming Events</span>
                            <div className="w-8 h-8 rounded-xl bg-violet-500/10 text-violet-600 flex items-center justify-center">
                                <Sparkles className="w-4 h-4" />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-violet-600 tracking-tight">{upcomingEvents.length}</p>
                        <span className="text-[11px] text-slate-400 font-medium">Active & scheduled</span>
                    </CardContent>
                </Card>

                <Card className="card-modern">
                    <CardContent className="flex flex-col gap-2 p-4">
                        <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-500 font-medium">Completed</span>
                            <div className="w-8 h-8 rounded-xl bg-slate-500/10 text-slate-600 flex items-center justify-center">
                                <CheckCircle2 className="w-4 h-4" />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-slate-700 tracking-tight">{pastEvents.length}</p>
                        <span className="text-[11px] text-slate-400 font-medium">Past editions</span>
                    </CardContent>
                </Card>

                <Card className="card-modern col-span-2 md:col-span-1">
                    <CardContent className="flex flex-col gap-2 p-4">
                        <div className="flex items-center justify-between">
                            <span className="text-xs text-slate-500 font-medium">Tickets Sold</span>
                            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                                <Ticket className="w-4 h-4" />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-amber-600 tracking-tight">{totalTicketsSold}</p>
                        <span className="text-[11px] text-slate-400 font-medium">Total attendees</span>
                    </CardContent>
                </Card>
            </div>

            {/* Upcoming Events Section */}
            <div className="w-full py-8">
                <div className="flex items-center justify-between pb-4">
                    <div>
                        <h2 className="text-base font-bold text-slate-900">Upcoming Events</h2>
                        <p className="text-xs text-slate-500">Live and scheduled events accepting ticket sales</p>
                    </div>
                    <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
                        {upcomingEvents.length} event(s)
                    </span>
                </div>

                {isLoading ? (
                    <div className="py-16 flex justify-center items-center">
                        <BrandLoader size="md" message="Loading events..." />
                    </div>
                ) : upcomingEvents.length === 0 ? (
                    <Card className="card-modern border-dashed border-2 border-slate-200/80 bg-white/60">
                        <CardContent className="p-10 flex flex-col items-center justify-center text-center">
                            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-3">
                                <Ticket size={24} />
                            </div>
                            <h3 className="font-bold text-slate-900 text-base mb-1">No upcoming events scheduled</h3>
                            <p className="text-xs text-slate-500 max-w-sm mb-5">
                                You haven't created any upcoming events yet. Create your first event to start selling tickets and welcoming guests.
                            </p>
                            <Button
                                className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold px-5 py-2.5 rounded-xl shadow-xs"
                                onClick={() => navigate("/events/add-event")}
                            >
                                Create Event Now
                            </Button>
                        </CardContent>
                    </Card>
                ) : (
                    <div className="grid lg:grid-cols-3 md:grid-cols-2 grid-cols-1 gap-4">
                        {upcomingEvents.map((evt) => (
                            <Link key={evt.id} to={`/events/event-details/${evt.id}`}>
                                <Card className="card-modern overflow-hidden hover:shadow-lg transition-all duration-200 group text-start">
                                    <div className="relative w-full h-44 bg-slate-100 overflow-hidden">
                                        <img
                                            src={evt.bannerUrl}
                                            alt={evt.title}
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                        />
                                        <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-md px-2.5 py-1 rounded-full text-[11px] font-bold text-slate-800 shadow-xs border border-white/60">
                                            {evt.category}
                                        </div>
                                        <div className="absolute top-3 right-3 flex items-center gap-1.5">
                                            {evt.status === "pending_approval" ? (
                                                <span className="bg-amber-500 text-white px-2.5 py-0.5 rounded-full text-[11px] font-bold shadow-xs">
                                                    Pending Review
                                                </span>
                                            ) : evt.status === "published" || (evt.status as any) === "Active" ? (
                                                <span className="bg-emerald-600 text-white px-2.5 py-0.5 rounded-full text-[11px] font-bold shadow-xs">
                                                    Published
                                                </span>
                                            ) : (
                                                <span className="bg-slate-700 text-white px-2.5 py-0.5 rounded-full text-[11px] font-bold shadow-xs">
                                                    {evt.status || "Draft"}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <CardContent className="p-4 space-y-3">
                                        <div>
                                            <h3 className="font-bold text-slate-900 text-base line-clamp-1 group-hover:text-amber-700 transition-colors">
                                                {evt.title}
                                            </h3>
                                            <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-1">
                                                <MapPin size={12} className="text-slate-400 flex-shrink-0" />
                                                <span className="truncate">
                                                    {evt.eventType === "virtual"
                                                        ? "Online Event"
                                                        : evt.venueName || evt.venueAddress || "Venue TBA"}
                                                </span>
                                            </p>
                                        </div>

                                        <div className="flex items-center justify-between text-xs text-slate-600 border-t border-slate-100 pt-2.5">
                                            <div className="flex items-center gap-1.5">
                                                <Calendar size={13} className="text-amber-600" />
                                                <span className="font-medium">{formatEventDate(evt.startDateTime)}</span>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <Clock size={13} className="text-slate-400" />
                                                <span>{formatEventTime(evt.startDateTime, evt.endDateTime)}</span>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between pt-1 text-xs">
                                            <span className="text-slate-500 font-medium">
                                                {evt.totalTicketsSold || 0} / {evt.totalCapacity || 100} sold
                                            </span>
                                            <span className="font-bold text-emerald-600">
                                                ₦{(evt.grossRevenue || 0).toLocaleString()}
                                            </span>
                                        </div>
                                    </CardContent>
                                </Card>
                            </Link>
                        ))}
                    </div>
                )}
            </div>

            {/* Past Events Section */}
            {pastEvents.length > 0 && (
                <div className="pt-4">
                    <div className="pb-4">
                        <h2 className="text-base font-bold text-slate-900">Past Events</h2>
                        <p className="text-xs text-slate-500">Concluded events and archive performance</p>
                    </div>
                    <div className="flex flex-col gap-3 w-full">
                        {pastEvents.map((evt) => (
                            <Link key={evt.id} to={`/events/event-details/${evt.id}`}>
                                <div className="card-modern flex flex-col sm:flex-row justify-between items-start sm:items-center text-sm p-4 text-slate-700 hover:border-amber-300 transition-all gap-3">
                                    <div className="flex items-center gap-3.5">
                                        <img
                                            src={evt.bannerUrl}
                                            alt={evt.title}
                                            className="w-12 h-12 rounded-xl object-cover flex-shrink-0"
                                        />
                                        <div className="text-start">
                                            <h4 className="font-bold text-slate-900">{evt.title}</h4>
                                            <p className="text-xs text-slate-500 mt-0.5">{evt.category} • {formatEventDate(evt.startDateTime)}</p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-5 text-xs">
                                        <span className="flex items-center gap-1.5 text-slate-600 font-medium bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-100">
                                            <Users size={14} className="text-slate-400" />
                                            {evt.totalTicketsSold || 0} attendees
                                        </span>
                                        <span className="font-bold text-emerald-600">
                                            ₦{(evt.grossRevenue || 0).toLocaleString()}
                                        </span>
                                    </div>
                                </div>
                            </Link>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

export default EventPage;