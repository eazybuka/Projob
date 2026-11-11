import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { DataTable } from "@/components/ui/table.tsx";
import { createColumnHelper } from "@tanstack/react-table";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { Calendar, Clock, MapPin, QrCode, Download, Ticket, AlertCircle } from "lucide-react";
import { getEventById, getEventAttendees } from "@/services/eventService";
import type { EventDocument } from "@easybuka/shared";
import { toast } from "sonner";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase";

// Set by the cancelEvent callable (functions/src/payments/event-refunds.ts).
type CancellableEvent = EventDocument & { cancellationReason?: string; ticketPayoutsSettledAt?: unknown };

interface AttendeeRow {
    id: string;
    buyerName: string;
    attendeeName?: string;
    email?: string;
    tierName?: string;
    amount: number;
    quantity: number;
    status: string;
    checkedIn?: boolean;
    createdAt?: any;
}

function EventDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [event, setEvent] = useState<CancellableEvent | null>(null);
    const [attendees, setAttendees] = useState<AttendeeRow[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isCancelling, setIsCancelling] = useState(false);

    const handleCancelEvent = async () => {
        if (!event) return;
        const reason = window.prompt(
            `Cancel "${event.title}"?\n\nEvery buyer is refunded in full to the card they paid with, and you won't be paid for this event. This can't be undone.\n\nReason (shown to buyers):`
        );
        if (reason === null) return;
        if (reason.trim().length < 5) {
            toast.error("Please give buyers a reason (at least 5 characters)");
            return;
        }
        setIsCancelling(true);
        try {
            const cancel = httpsCallable<{ eventId: string; reason: string }, { ordersToRefund: number }>(functions, "cancelEvent");
            const { data } = await cancel({ eventId: event.id, reason: reason.trim() });
            setEvent({ ...event, status: "cancelled", cancellationReason: reason.trim() } as CancellableEvent);
            toast.success(data.ordersToRefund > 0
                ? `Event cancelled. Refunding ${data.ordersToRefund} order(s) to buyers' cards.`
                : "Event cancelled.");
        } catch (error) {
            console.error("Failed to cancel event:", error);
            toast.error((error as Error)?.message || "Could not cancel the event. Please try again.");
        } finally {
            setIsCancelling(false);
        }
    };

    useEffect(() => {
        if (!id) return;
        const loadData = async () => {
            setIsLoading(true);
            try {
                const [eventData, attendeesData] = await Promise.all([
                    getEventById(id),
                    getEventAttendees(id),
                ]);
                setEvent(eventData);
                setAttendees(attendeesData);
            } catch (error) {
                console.error("Failed to load event details:", error);
                toast.error("Failed to load event details");
            } finally {
                setIsLoading(false);
            }
        };
        loadData();
    }, [id]);

    const columnHelper = createColumnHelper<AttendeeRow>();

    const buyerColumns = useMemo(
        () => [
            columnHelper.accessor("buyerName", {
                header: "Guest Name",
                cell: (info) => (
                    <div>
                        <div className="font-semibold text-gray-900">{info.getValue() || "Guest"}</div>
                        <div className="text-xs text-gray-500">{info.row.original.email || "No email"}</div>
                    </div>
                ),
            }),
            columnHelper.accessor("tierName", {
                header: "Ticket Tier",
                cell: (info) => (
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-yellow-50 text-yellow-800 border border-yellow-200">
                        {info.getValue() || "General"}
                    </span>
                ),
            }),
            columnHelper.accessor("amount", {
                header: "Amount Paid",
                cell: (info) => (
                    <div className="font-semibold text-gray-900">
                        {Number(info.getValue()) > 0
                            ? `₦${Number(info.getValue()).toLocaleString()}`
                            : "FREE"}
                    </div>
                ),
            }),
            columnHelper.accessor("checkedIn", {
                header: "Check-in Status",
                cell: (info) => (
                    <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            info.getValue()
                                ? "bg-green-100 text-green-800"
                                : "bg-gray-100 text-gray-600"
                        }`}
                    >
                        {info.getValue() ? "Checked In ✓" : "Not Checked In"}
                    </span>
                ),
            }),
        ],
        [columnHelper]
    );

    const checkedInCount = attendees.filter((a) => a.checkedIn).length;
    const checkInRate = attendees.length > 0 ? Math.round((checkedInCount / attendees.length) * 100) : 0;

    const exportToCSV = () => {
        if (attendees.length === 0) {
            toast.info("No attendee records to export");
            return;
        }

        const headers = ["Guest Name", "Email", "Ticket Tier", "Amount", "Check-in Status"];
        const rows = attendees.map((a) => [
            `"${a.buyerName || a.attendeeName || "Guest"}"`,
            `"${a.email || ""}"`,
            `"${a.tierName || "General"}"`,
            a.amount || 0,
            a.checkedIn ? "Checked In" : "Pending",
        ]);

        const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `${event?.title || "event"}_attendees.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast.success("Attendee list exported to CSV");
    };

    if (isLoading) {
        return (
            <div className="py-24 flex justify-center items-center">
                <BrandLoader size="md" message="Loading event details..." />
            </div>
        );
    }

    if (!event) {
        return (
            <div className="py-12 text-center">
                <p className="text-gray-500 mb-4">Event not found.</p>
                <Button onClick={() => navigate("/events")} variant="outline">
                    Back to Events
                </Button>
            </div>
        );
    }

    return (
        <div className="w-full pb-12 px-2.5 sm:px-4 md:px-6">
            <div className="pt-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Events</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>{event.title}</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header
                Title={event.title}
                Buttons={
                    <div className="flex items-center gap-2">
                        <Button
                            className="bg-[#E6C34F] hover:bg-[#d4b03e] text-gray-950 font-semibold px-5 py-5 flex items-center gap-2 shadow-sm"
                            onClick={() => navigate(`/events/check-in-guest/${event.id}`)}
                        >
                            <QrCode size={18} /> Launch Gate Scanner
                        </Button>
                        {event.status !== "cancelled" && !event.ticketPayoutsSettledAt && (
                            <Button
                                variant="outline"
                                className="border-red-200 text-red-700 hover:bg-red-50 px-5 py-5"
                                onClick={handleCancelEvent}
                                disabled={isCancelling}
                            >
                                {isCancelling ? "Cancelling…" : "Cancel Event"}
                            </Button>
                        )}
                    </div>
                }
            />

            {event.status === "cancelled" && (
                <div className="mt-4 p-4 rounded-xl border border-red-200 bg-red-50/80 flex items-start gap-3 text-start shadow-sm">
                    <AlertCircle className="text-red-600 flex-shrink-0 mt-0.5" size={20} />
                    <div>
                        <h4 className="text-sm font-bold text-red-900">Event cancelled</h4>
                        <p className="text-xs text-red-700 mt-0.5">
                            {event.cancellationReason ? `Reason: ${event.cancellationReason}. ` : ""}
                            Every paid ticket is being refunded to the buyer's card. Tickets no longer scan at the gate, and this event won't be paid out.
                        </p>
                    </div>
                </div>
            )}

            {event.status === "pending_approval" && (
                <div className="mt-4 p-4 rounded-xl border border-amber-200 bg-amber-50/80 flex items-start gap-3 text-start shadow-sm">
                    <AlertCircle className="text-amber-600 flex-shrink-0 mt-0.5" size={20} />
                    <div>
                        <h4 className="text-sm font-bold text-amber-900">Event Pending Admin Review</h4>
                        <p className="text-xs text-amber-700 mt-0.5">
                            This event has been submitted and is awaiting approval by the EazyBuka moderation team. It will appear in the public catalog and can accept ticket bookings once approved.
                        </p>
                    </div>
                </div>
            )}

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 py-4 text-start">
                <Card className="border-gray-200">
                    <CardContent className="p-4 flex flex-col gap-1">
                        <span className="text-xs text-gray-500 font-medium">Tickets Sold</span>
                        <p className="text-2xl font-bold text-gray-900">
                            {event.totalTicketsSold || attendees.length} / {event.totalCapacity || 100}
                        </p>
                    </CardContent>
                </Card>

                <Card className="border-gray-200">
                    <CardContent className="p-4 flex flex-col gap-1">
                        <span className="text-xs text-gray-500 font-medium">Gross Revenue</span>
                        <p className="text-2xl font-bold text-gray-900">
                            ₦{(event.grossRevenue || 0).toLocaleString()}
                        </p>
                    </CardContent>
                </Card>

                <Card className="border-gray-200">
                    <CardContent className="p-4 flex flex-col gap-1">
                        <span className="text-xs text-gray-500 font-medium">Guests Checked In</span>
                        <p className="text-2xl font-bold text-green-600">
                            {checkedInCount} ({checkInRate}%)
                        </p>
                    </CardContent>
                </Card>

                <Card className="border-gray-200">
                    <CardContent className="p-4 flex flex-col gap-1">
                        <span className="text-xs text-gray-500 font-medium">Status</span>
                        <p className="text-lg font-bold text-[#CCAB46] uppercase">
                            {event.status}
                        </p>
                    </CardContent>
                </Card>
            </div>

            {/* Event Summary & Banner Banner */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 py-4 text-start">
                <div className="lg:col-span-2 space-y-4">
                    <div className="relative rounded-2xl overflow-hidden h-64 border border-gray-200 shadow-sm">
                        <img
                            src={event.bannerUrl}
                            alt={event.title}
                            className="w-full h-full object-cover"
                        />
                        <div className="absolute top-4 left-4 bg-white/95 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold text-gray-800 shadow">
                            {event.category}
                        </div>
                        <div className="absolute top-4 right-4 bg-green-600 text-white px-3 py-1 rounded-full text-xs font-semibold shadow">
                            {event.eventType === "virtual" ? "Virtual Online" : "In-Person Venue"}
                        </div>
                    </div>

                    <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
                        <h3 className="font-bold text-gray-900 text-base">About This Event</h3>
                        <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line">
                            {event.description || "No description provided."}
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t text-xs text-gray-600">
                            <div className="flex items-center gap-2">
                                <Calendar size={15} className="text-[#CCAB46]" />
                                <span>
                                    {event.startDateTime
                                        ? new Date(event.startDateTime).toLocaleDateString("en-US", {
                                              dateStyle: "full",
                                          })
                                        : "Date TBA"}
                                </span>
                            </div>
                            <div className="flex items-center gap-2">
                                <Clock size={15} className="text-[#CCAB46]" />
                                <span>
                                    {event.startDateTime
                                        ? new Date(event.startDateTime).toLocaleTimeString("en-US", {
                                              hour: "numeric",
                                              minute: "2-digit",
                                          })
                                        : "Time TBA"}
                                </span>
                            </div>
                            <div className="flex items-center gap-2 sm:col-span-2">
                                <MapPin size={15} className="text-[#CCAB46]" />
                                <span>
                                    {event.eventType === "virtual"
                                        ? `Online Event (${event.virtualPlatform || "Zoom"})`
                                        : `${event.venueName || ""} - ${event.venueAddress || ""}`}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Ticket Tiers Breakdown */}
                <div className="space-y-4">
                    <Card className="border-gray-200 shadow-sm">
                        <CardContent className="p-5 space-y-4">
                            <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                                <Ticket size={18} className="text-[#CCAB46]" /> Active Ticket Tiers
                            </h3>

                            <div className="space-y-3">
                                {(event.ticketTiers || []).map((tier) => {
                                    const soldCount = Math.max(0, (tier.totalStock || 0) - (tier.remainingStock || 0));
                                    const percent = tier.totalStock > 0 ? Math.round((soldCount / tier.totalStock) * 100) : 0;
                                    return (
                                        <div key={tier.id} className="p-3 bg-gray-50 rounded-lg border border-gray-100 space-y-1.5">
                                            <div className="flex items-center justify-between text-xs">
                                                <span className="font-semibold text-gray-800">{tier.name}</span>
                                                <span className="font-bold text-gray-900">
                                                    {tier.type === "free" ? "FREE" : `₦${Number(tier.price).toLocaleString()}`}
                                                </span>
                                            </div>
                                            <div className="w-full bg-gray-200 h-1.5 rounded-full overflow-hidden">
                                                <div
                                                    className="bg-[#E6C34F] h-full rounded-full transition-all duration-300"
                                                    style={{ width: `${percent}%` }}
                                                />
                                            </div>
                                            <div className="flex justify-between text-[11px] text-gray-500">
                                                <span>{soldCount} sold</span>
                                                <span>{tier.remainingStock || 0} remaining</span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Attendees Data Table */}
            <div className="pt-6 text-start">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between pb-3 gap-2">
                    <div>
                        <h3 className="text-lg font-bold text-gray-900">Registered Guests & Attendees</h3>
                        <p className="text-xs text-gray-500">
                            Real-time list of all guests who claimed or purchased tickets for this event.
                        </p>
                    </div>

                    <Button
                        variant="outline"
                        size="sm"
                        className="flex items-center gap-1.5 text-xs text-gray-700"
                        onClick={exportToCSV}
                    >
                        <Download size={14} /> Export CSV
                    </Button>
                </div>

                <DataTable
                    data={attendees}
                    columns={buyerColumns}
                    searchPlaceholder="Search guests by name or email..."
                    getRowId={(row) => row.id}
                    filters={[
                        {
                            id: "checkin",
                            title: "Check-in",
                            options: [
                                { value: "in", label: "Checked in" },
                                { value: "pending", label: "Not yet" },
                            ],
                            getValue: (row) => (row.checkedIn ? "in" : "pending"),
                        },
                        { id: "tier", title: "Ticket", getValue: (row) => row.tierName },
                    ]}
                    emptyState={{ title: "No guests yet", description: "People who get tickets will show up here." }}
                    className="mb-8"
                />
            </div>
        </div>
    );
}

export default EventDetailsPage;