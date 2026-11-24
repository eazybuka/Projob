import { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { BrandLoader } from "@/components/auth/BrandLoader";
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
import { QRCodeSVG } from "qrcode.react";
import {
    Calendar,
    Clock,
    MapPin,
    Download,
    CalendarPlus,
    ExternalLink,
    CheckCircle2,
    Ticket,
    ChevronLeft,
    ChevronRight,
    RefreshCw,
} from "lucide-react";
import { getTicketPassById, getTicketsByOrderId, getEventById, getEventAccess, type EventAccess } from "@/services/eventService";
import { useAuth } from "@/context/auth-context";
import type { EventTicketPass, EventDocument } from "@easybuka/shared";
import { toast } from "sonner";

function EventDetailPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { loading: authLoading } = useAuth();
    const [tickets, setTickets] = useState<EventTicketPass[]>([]);
    const [currentIndex, setCurrentIndex] = useState(0);
    const [event, setEvent] = useState<EventDocument | null>(null);
    // Online events: the meeting link comes from getEventAccess, not the public event doc.
    const [access, setAccess] = useState<EventAccess | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [retryAttempt, setRetryAttempt] = useState(0);
    const ticketRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!id || authLoading) return;
        let isMounted = true;

        const load = async () => {
            setIsLoading(true);
            try {
                // First try getting all tickets for this orderId
                let foundTickets = await getTicketsByOrderId(id);

                // If not found, try getting by direct ticket ID
                if (foundTickets.length === 0) {
                    const single = await getTicketPassById(id);
                    if (single) {
                        foundTickets = [single];
                    }
                }

                if (isMounted) {
                    setTickets(foundTickets);
                    if (foundTickets.length > 0 && foundTickets[0].eventId) {
                        const evt = await getEventById(foundTickets[0].eventId);
                        if (isMounted) setEvent(evt);
                        if (evt?.eventType === "virtual") {
                            getEventAccess(evt.id)
                                .then((a) => { if (isMounted) setAccess(a); })
                                .catch((err) => console.error("Failed to load event access:", err));
                        }
                    }
                }
            } catch (err) {
                console.error("Failed to load ticket pass:", err);
                toast.error("Failed to load ticket pass");
            } finally {
                if (isMounted) setIsLoading(false);
            }
        };

        load();

        return () => {
            isMounted = false;
        };
    }, [id, authLoading, retryAttempt]);

    const handleDownload = () => {
        window.print();
    };

    const handleAddToCalendar = () => {
        if (!event) return;
        const title = encodeURIComponent(event.title);
        const details = encodeURIComponent(event.description || `Ticket for ${event.title}`);
        const location = encodeURIComponent(
            event.eventType === "virtual"
                ? access?.joinUrl || "Online Event"
                : `${event.venueName || ""} ${event.venueAddress || ""}`
        );

        // Google Calendar direct link
        const start = event.startDateTime
            ? new Date(event.startDateTime).toISOString().replace(/-|:|\.\d\d\d/g, "")
            : "";
        const end = event.endDateTime
            ? new Date(event.endDateTime).toISOString().replace(/-|:|\.\d\d\d/g, "")
            : start;

        const gCalUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&details=${details}&location=${location}&dates=${start}/${end}`;
        window.open(gCalUrl, "_blank");
    };

    if (isLoading || authLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <BrandLoader size="md" message="Loading your digital pass..." />
            </div>
        );
    }

    if (tickets.length === 0) {
        return (
            <div className="py-16 text-center max-w-sm mx-auto px-4">
                <div className="w-12 h-12 bg-yellow-50 text-yellow-600 rounded-full flex items-center justify-center mx-auto mb-4 border border-yellow-200">
                    <Ticket size={24} />
                </div>
                <h3 className="font-bold text-gray-900 text-lg mb-1">Ticket Pass Not Found</h3>
                <p className="text-gray-500 text-sm mb-6">
                    We couldn't retrieve the ticket pass for this reference. If you just completed payment, it may take a few moments to sync.
                </p>
                <div className="flex items-center justify-center gap-2">
                    <Button onClick={() => setRetryAttempt((c) => c + 1)} className="bg-[#FFDB58] text-gray-900 hover:bg-yellow-400 gap-1.5 text-xs font-semibold">
                        <RefreshCw size={14} /> Refresh Pass
                    </Button>
                    <Button onClick={() => navigate("/order")} variant="outline" className="text-xs">
                        Back to Orders
                    </Button>
                </div>
            </div>
        );
    }

    const ticket = tickets[currentIndex] || tickets[0];
    const isCheckedIn = ticket.status === "checked_in";

    return (
        <div className="w-full pb-20 px-2.5 sm:px-4 md:px-6">
            {/* Scoped CSS for print & save as PDF */}
            <style>{`
                @media print {
                    /* Hide all UI layout chrome */
                    header,
                    nav,
                    aside,
                    footer,
                    [data-sidebar],
                    .no-print {
                        display: none !important;
                    }

                    /* Reset all layout wrappers to normal document flow */
                    html,
                    body,
                    #root,
                    .sidebar-provider,
                    .relative,
                    main,
                    .w-full {
                        background: #ffffff !important;
                        color: #111827 !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        border: none !important;
                        width: 100% !important;
                        height: auto !important;
                        min-height: 0 !important;
                        position: static !important;
                        overflow: visible !important;
                    }

                    /* Display and center the ticket card neatly */
                    #printable-ticket-card {
                        display: block !important;
                        position: relative !important;
                        margin: 15px auto !important;
                        max-width: 440px !important;
                        width: 100% !important;
                        box-shadow: none !important;
                        border: 1px solid #e5e7eb !important;
                        border-radius: 24px !important;
                        overflow: hidden !important;
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }

                    @page {
                        size: auto;
                        margin: 10mm;
                    }
                }
            `}</style>

            <div className="py-3 no-print">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/order">My Orders</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Event Ticket Pass</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <div className="no-print">
                <Header
                    leftSide={<h1 className="text-xl font-bold text-gray-900 whitespace-nowrap">Digital Ticket Pass</h1>}
                    rightSide={
                        <div className="flex items-center gap-2">
                            <Button
                                variant="outline"
                                className="border-[#FFDB58] text-gray-900 hover:bg-yellow-50 flex items-center gap-1.5 text-xs font-semibold"
                                onClick={handleDownload}
                            >
                                <Download size={14} /> Download / Print
                            </Button>
                            <Button
                                variant="outline"
                                className="text-xs text-gray-700 flex items-center gap-1.5"
                                onClick={handleAddToCalendar}
                            >
                                <CalendarPlus size={14} /> Add to Calendar
                            </Button>
                        </div>
                    }
                />
            </div>

            {/* Digital Ticket Pass Container */}
            <div className="max-w-md mx-auto mt-6 text-start">
                {/* Multi-Ticket Switcher (if user bought multiple tickets in this order) */}
                {tickets.length > 1 && (
                    <div className="no-print mb-4 flex items-center justify-between bg-gray-50 border border-gray-200 p-2 rounded-2xl">
                        <Button
                            size="sm"
                            variant="ghost"
                            disabled={currentIndex === 0}
                            onClick={() => setCurrentIndex((c) => Math.max(0, c - 1))}
                            className="h-8 w-8 p-0"
                        >
                            <ChevronLeft size={16} />
                        </Button>
                        <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-gray-800">
                                Ticket {currentIndex + 1} of {tickets.length}
                            </span>
                            <span className="text-[10px] text-gray-400 font-medium">
                                ({ticket.tierName || "Pass"})
                            </span>
                        </div>
                        <Button
                            size="sm"
                            variant="ghost"
                            disabled={currentIndex === tickets.length - 1}
                            onClick={() => setCurrentIndex((c) => Math.min(tickets.length - 1, c + 1))}
                            className="h-8 w-8 p-0"
                        >
                            <ChevronRight size={16} />
                        </Button>
                    </div>
                )}

                <Card
                    id="printable-ticket-card"
                    ref={ticketRef}
                    className="border border-gray-200 shadow-xl overflow-hidden rounded-3xl bg-white"
                >
                    {/* Event Banner Header */}
                    <div className="relative h-44 bg-gray-950">
                        {ticket.eventBannerUrl ? (
                            <img
                                src={ticket.eventBannerUrl}
                                alt={ticket.eventTitle}
                                className="w-full h-full object-cover opacity-85"
                            />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-gray-600">
                                <Ticket size={40} />
                            </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

                        <div className="absolute bottom-3 left-4 right-4">
                            <span className="text-[10px] uppercase tracking-wider font-bold text-[#FFDB58] block">
                                {ticket.tierName || "General Admission"}
                            </span>
                            <h2 className="text-lg font-bold text-white leading-tight line-clamp-1">
                                {ticket.eventTitle}
                            </h2>
                        </div>
                    </div>

                    <CardContent className="p-6 space-y-5">
                        {/* Attendee Info & Status Badge */}
                        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                            <div>
                                <span className="text-[11px] text-gray-400 font-medium block">Guest Name</span>
                                <p className="font-bold text-gray-900 text-base">{ticket.attendeeName}</p>
                            </div>

                            <span
                                className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 ${
                                    isCheckedIn
                                        ? "bg-blue-100 text-blue-800"
                                        : "bg-green-100 text-green-800"
                                }`}
                            >
                                <CheckCircle2 size={13} />
                                {isCheckedIn ? "Checked In" : "Valid Ticket"}
                            </span>
                        </div>

                        {/* Date, Time & Venue */}
                        <div className="grid grid-cols-2 gap-3 text-xs">
                            <div>
                                <span className="text-gray-400 font-medium block flex items-center gap-1">
                                    <Calendar size={12} /> Date
                                </span>
                                <p className="font-semibold text-gray-800 mt-0.5">
                                    {ticket.eventStartDateTime
                                        ? new Date(ticket.eventStartDateTime).toLocaleDateString("en-US", {
                                              day: "numeric",
                                              month: "short",
                                              year: "numeric",
                                          })
                                        : "Date TBA"}
                                </p>
                            </div>

                            <div>
                                <span className="text-gray-400 font-medium block flex items-center gap-1">
                                    <Clock size={12} /> Time
                                </span>
                                <p className="font-semibold text-gray-800 mt-0.5">
                                    {ticket.eventStartDateTime
                                        ? new Date(ticket.eventStartDateTime).toLocaleTimeString("en-US", {
                                              hour: "numeric",
                                              minute: "2-digit",
                                          })
                                        : "Time TBA"}
                                </p>
                            </div>

                            <div className="col-span-2 pt-1">
                                <span className="text-gray-400 font-medium block flex items-center gap-1">
                                    <MapPin size={12} /> Location / Access
                                </span>
                                <p className="font-semibold text-gray-800 mt-0.5">
                                    {ticket.venueDisplay || "Venue TBA"}
                                </p>
                            </div>
                        </div>

                        {/* Virtual Stream Link (if applicable) */}
                        {event?.eventType === "virtual" && (access?.joinUrl || access?.instructions) && (
                            <div className="bg-yellow-50 p-3 rounded-xl border border-yellow-200 text-xs">
                                <span className="font-bold text-gray-800 block">
                                    Virtual Stream Access{access.platform ? ` (${access.platform})` : ""}
                                </span>
                                {access.joinUrl && (
                                    <a
                                        href={access.joinUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-blue-600 hover:underline flex items-center gap-1 mt-1 font-medium truncate"
                                    >
                                        {access.joinUrl} <ExternalLink size={12} />
                                    </a>
                                )}
                                {access.instructions && (
                                    <p className="text-gray-700 mt-1 whitespace-pre-line">{access.instructions}</p>
                                )}
                            </div>
                        )}

                        {/* Perforation Divider */}
                        <div className="relative flex items-center justify-center my-2">
                            <div className="w-full border-t-2 border-dashed border-gray-200" />
                            <div className="absolute -left-9 w-6 h-6 rounded-full bg-gray-100" />
                            <div className="absolute -right-9 w-6 h-6 rounded-full bg-gray-100" />
                        </div>

                        {/* QR Code Section */}
                        <div className="flex flex-col items-center justify-center p-3 bg-gray-50 rounded-2xl border border-gray-100">
                            <div className="bg-white p-3 rounded-xl shadow-sm">
                                <QRCodeSVG
                                    value={ticket.qrPayload || ticket.ticketCode || ticket.id}
                                    size={170}
                                    level="H"
                                    includeMargin
                                />
                            </div>

                            <div className="text-center mt-3">
                                <span className="text-[10px] text-gray-400 uppercase tracking-widest block">
                                    Gate Ticket Code
                                </span>
                                <p className="font-mono font-bold text-gray-900 text-sm tracking-wider mt-0.5">
                                    {ticket.ticketCode || ticket.id}
                                </p>
                                <p className="text-[11px] text-gray-400 mt-1">
                                    Present this QR code at the entrance for verification.
                                </p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}

export default EventDetailPage;