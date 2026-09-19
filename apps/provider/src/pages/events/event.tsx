import { useEffect, useState } from "react";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Calendar, Clock, MapPin, Users, Ticket, Plus } from "lucide-react";
import { useAuth } from "@/context/auth-context";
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
        <div className="w-full pb-12">
            <Header
                Title={"Events & Ticketing"}
                Buttons={
                    <Button
                        className="bg-[#E6C34F] hover:bg-[#d4b03e] text-gray-950 font-semibold px-6 py-5 flex items-center gap-2 shadow-sm"
                        onClick={() => navigate("/events/add-event")}
                    >
                        <Plus size={18} /> Add Event
                    </Button>
                }
            />

            {/* KPI Stat Cards */}
            <div className="grid lg:grid-cols-5 md:grid-cols-3 grid-cols-2 gap-3 pt-2">
                <Card className="shadow-sm border-gray-200">
                    <CardContent className="flex flex-col gap-1 p-4">
                        <span className="text-xs text-gray-500 font-medium text-start">Total Events</span>
                        <p className="text-2xl font-bold text-gray-900 text-start">{events.length}</p>
                    </CardContent>
                </Card>

                <Card className="shadow-sm border-gray-200">
                    <CardContent className="flex flex-col gap-1 p-4">
                        <span className="text-xs text-gray-500 font-medium text-start">Gross Ticket Sales</span>
                        <p className="text-2xl font-bold text-gray-900 text-start">
                            ₦{totalRevenue.toLocaleString()}
                        </p>
                    </CardContent>
                </Card>

                <Card className="shadow-sm border-gray-200">
                    <CardContent className="flex flex-col gap-1 p-4">
                        <span className="text-xs text-gray-500 font-medium text-start">Upcoming Events</span>
                        <p className="text-2xl font-bold text-blue-600 text-start">{upcomingEvents.length}</p>
                    </CardContent>
                </Card>

                <Card className="shadow-sm border-gray-200">
                    <CardContent className="flex flex-col gap-1 p-4">
                        <span className="text-xs text-gray-500 font-medium text-start">Completed Events</span>
                        <p className="text-2xl font-bold text-green-600 text-start">{pastEvents.length}</p>
                    </CardContent>
                </Card>

                <Card className="shadow-sm border-gray-200 col-span-2 md:col-span-1">
                    <CardContent className="flex flex-col gap-1 p-4">
                        <span className="text-xs text-gray-500 font-medium text-start">Tickets Sold</span>
                        <p className="text-2xl font-bold text-[#CCAB46] text-start">{totalTicketsSold}</p>
                    </CardContent>
                </Card>
            </div>

            {/* Upcoming Events Section */}
            <div className="w-full py-6">
                <div className="flex items-center justify-between pb-4">
                    <h2 className="text-xl font-bold text-gray-900 text-start">Upcoming Events</h2>
                    <span className="text-xs text-gray-500">{upcomingEvents.length} event(s)</span>
                </div>

                {isLoading ? (
                    <div className="py-16 flex justify-center items-center">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#E6C34F]"></div>
                    </div>
                ) : upcomingEvents.length === 0 ? (
                    <div className="border border-dashed border-gray-300 rounded-xl p-10 text-center bg-gray-50/50">
                        <div className="w-12 h-12 rounded-full bg-yellow-100 text-[#CCAB46] flex items-center justify-center mx-auto mb-3">
                            <Ticket size={24} />
                        </div>
                        <h3 className="font-semibold text-gray-800 text-base mb-1">No upcoming events scheduled</h3>
                        <p className="text-xs text-gray-500 max-w-sm mx-auto mb-4">
                            You haven't created any upcoming events yet. Create your first event to start selling tickets and welcoming guests.
                        </p>
                        <Button
                            className="bg-[#E6C34F] hover:bg-[#d4b03e] text-gray-950 font-semibold"
                            onClick={() => navigate("/events/add-event")}
                        >
                            Create Event Now
                        </Button>
                    </div>
                ) : (
                    <div className="grid lg:grid-cols-3 md:grid-cols-2 grid-cols-1 gap-4">
                        {upcomingEvents.map((evt) => (
                            <Link key={evt.id} to={`/events/event-details/${evt.id}`}>
                                <Card className="overflow-hidden hover:shadow-md transition-all duration-200 border-gray-200 group text-start">
                                    <div className="relative w-full h-44 bg-gray-100 overflow-hidden">
                                        <img
                                            src={evt.bannerUrl}
                                            alt={evt.title}
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                        />
                                        <div className="absolute top-3 left-3 bg-white/90 backdrop-blur-sm px-2.5 py-0.5 rounded-full text-xs font-semibold text-gray-800">
                                            {evt.category}
                                        </div>
                                        <div className="absolute top-3 right-3 flex items-center gap-1.5">
                                            {evt.status === "pending_approval" ? (
                                                <span className="bg-amber-500 text-white px-2.5 py-0.5 rounded-full text-xs font-semibold shadow">
                                                    Pending Review
                                                </span>
                                            ) : evt.status === "published" || (evt.status as any) === "Active" ? (
                                                <span className="bg-green-600 text-white px-2.5 py-0.5 rounded-full text-xs font-medium shadow">
                                                    Published
                                                </span>
                                            ) : (
                                                <span className="bg-gray-600 text-white px-2.5 py-0.5 rounded-full text-xs font-medium shadow">
                                                    {evt.status || "Draft"}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <CardContent className="p-4 space-y-3">
                                        <div>
                                            <h3 className="font-bold text-gray-900 text-lg line-clamp-1 group-hover:text-[#CCAB46] transition-colors">
                                                {evt.title}
                                            </h3>
                                            <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                                                <MapPin size={12} />
                                                {evt.eventType === "virtual"
                                                    ? "Online Event"
                                                    : evt.venueName || evt.venueAddress || "Venue TBA"}
                                            </p>
                                        </div>

                                        <div className="flex items-center justify-between text-xs text-gray-600 border-t pt-2.5">
                                            <div className="flex items-center gap-1">
                                                <Calendar size={13} className="text-[#CCAB46]" />
                                                <span>{formatEventDate(evt.startDateTime)}</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <Clock size={13} className="text-gray-400" />
                                                <span>{formatEventTime(evt.startDateTime, evt.endDateTime)}</span>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between pt-1 text-xs">
                                            <span className="text-gray-500">
                                                {evt.totalTicketsSold || 0} / {evt.totalCapacity || 100} tickets sold
                                            </span>
                                            <span className="font-bold text-gray-900">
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
                <div className="pt-6">
                    <h2 className="text-xl font-bold text-gray-900 text-start pb-4">Past Events</h2>
                    <div className="flex flex-col gap-3 w-full">
                        {pastEvents.map((evt) => (
                            <Link key={evt.id} to={`/events/event-details/${evt.id}`}>
                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center text-sm p-4 bg-gray-50 text-gray-700 shadow-sm rounded-xl border border-gray-200 hover:border-gray-300 transition-all gap-3">
                                    <div className="flex items-center gap-3">
                                        <img
                                            src={evt.bannerUrl}
                                            alt={evt.title}
                                            className="w-12 h-12 rounded-lg object-cover flex-shrink-0"
                                        />
                                        <div className="text-start">
                                            <h4 className="font-semibold text-gray-900">{evt.title}</h4>
                                            <p className="text-xs text-gray-500">{evt.category} • {formatEventDate(evt.startDateTime)}</p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-4 text-xs">
                                        <span className="flex items-center gap-1 text-gray-600">
                                            <Users size={14} />
                                            {evt.totalTicketsSold || 0} attendees
                                        </span>
                                        <span className="font-bold text-gray-900">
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