import { useState, useEffect } from "react";
import {
    Card,
    CardContent,
} from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Calendar } from "@/components/ui/calendar";
import { Badge } from "@/components/ui/badge.tsx";
import { useNavigate } from "react-router-dom";
import {
    BriefcaseBusiness,
    GraduationCap,
    CalendarDays,
    Wallet,
    Clock,
    Loader2,
    ShieldAlert,
    CheckCircle2,
    XCircle,
    MapPin,
} from "lucide-react";
import { useAuth } from "@/context/auth-context.tsx";
import { useServiceProvider } from "@/hooks/use-service-provider.tsx";
import { useFieldExpert } from "@/hooks/use-field-expert.tsx";
import { updateBookingStatus, updateConsultationStatus } from "@/services/services.tsx";
import { getProviderEvents } from "@/services/eventService";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import { toast } from "sonner";
import type { Booking, ConsultationBooking } from "../../../interfaces/interfaces.ts";
import type { EventDocument } from "@easybuka/shared";

// Millis helper for timestamp tolerance
const timestampToMillis = (ts: any): number | null => {
    if (!ts) return null;
    if (typeof ts.toMillis === "function") return ts.toMillis();
    if (typeof ts.seconds === "number") return ts.seconds * 1000;
    return null;
};

function HomePage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const providerId = user?.uid || "";

    // Service Provider Hook (services, incoming bookings, upcoming orders)
    const {
        service,
        incomingBookings,
        upcomingOrders,
        loading: loadingServices,
    } = useServiceProvider(providerId);

    // Field Expert Hook (consultations)
    const {
        fieldExpert,
        incomingConsultations,
        upcomingConsultations,
        loading: loadingExpert,
    } = useFieldExpert(providerId);

    // User profile state
    const [userDoc, setUserDoc] = useState<any>(null);
    const [walletBalance, setWalletBalance] = useState<number | null>(null);
    const [providerEvents, setProviderEvents] = useState<EventDocument[]>([]);
    const [loadingEvents, setLoadingEvents] = useState(true);

    // Live countdown clock for incoming bookings expiry
    const [nowMs, setNowMs] = useState(Date.now());
    useEffect(() => {
        const id = setInterval(() => setNowMs(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);

    // Action loading states
    const [processingBookings, setProcessingBookings] = useState<{ [key: string]: boolean }>({});
    const [processingConsultations, setProcessingConsultations] = useState<{ [key: string]: boolean }>({});

    // View all toggles for dashboard compact display
    const [showAllConsultations, setShowAllConsultations] = useState(false);
    const [showAllBookings, setShowAllBookings] = useState(false);

    // Calendar & active agenda tab
    const [date, setDate] = useState<Date | undefined>(new Date());
    const [activeTab, setActiveTab] = useState<"services" | "events" | "experts">("services");

    const tabs = [
        { id: "services", label: "Services", icon: BriefcaseBusiness },
        { id: "events", label: "Events", icon: CalendarDays },
        { id: "experts", label: "Experts", icon: GraduationCap },
    ];

    // 1. Subscribe to User Profile & Wallet
    useEffect(() => {
        if (!providerId) return;

        const unsubUser = onSnapshot(doc(db, "users", providerId), (snap) => {
            if (snap.exists()) {
                setUserDoc(snap.data());
            }
        });

        const unsubWallet = onSnapshot(doc(db, "wallets", providerId), (snap) => {
            if (snap.exists()) {
                setWalletBalance(Number(snap.data()?.balance) || 0);
            } else {
                setWalletBalance(0);
            }
        });

        return () => {
            unsubUser();
            unsubWallet();
        };
    }, [providerId]);

    // 2. Fetch Provider Hosted Events
    useEffect(() => {
        const fetchEvents = async () => {
            if (!providerId) {
                setLoadingEvents(false);
                return;
            }
            try {
                const events = await getProviderEvents(providerId);
                setProviderEvents(events);
            } catch (error) {
                console.error("Error fetching provider events:", error);
            } finally {
                setLoadingEvents(false);
            }
        };

        fetchEvents();
    }, [providerId]);

    // Verification check: verify if service, fieldExpert, or userDoc is verified
    const isVerified = Boolean(
        service?.verified ||
        fieldExpert?.verified ||
        userDoc?.isVerified ||
        userDoc?.verified
    );

    // Live unexpired incoming bookings
    const liveIncomingBookings = incomingBookings.filter((b) => {
        const expMs = timestampToMillis(b.expiresAt);
        return expMs === null || expMs > nowMs;
    });

    // Accept / Decline Handlers for Services
    const handleAcceptBooking = async (booking: Booking) => {
        if (!providerId) return;
        try {
            setProcessingBookings((prev) => ({ ...prev, [booking.id]: true }));
            await updateBookingStatus(providerId, booking.id, "accepted");
            toast.success(`Booking accepted! ${booking.clientName} has been notified.`, {
                description: `Service: ${booking.serviceRequired}`,
            });
        } catch (error: any) {
            console.error("Error accepting booking:", error);
            toast.error("Failed to accept booking", {
                description: error?.message || "Please try again",
            });
        } finally {
            setProcessingBookings((prev) => ({ ...prev, [booking.id]: false }));
        }
    };

    const handleDeclineBooking = async (booking: Booking) => {
        if (!providerId) return;
        try {
            setProcessingBookings((prev) => ({ ...prev, [booking.id]: true }));
            await updateBookingStatus(providerId, booking.id, "declined");
            toast.success("Booking declined");
        } catch (error: any) {
            console.error("Error declining booking:", error);
            toast.error("Failed to decline booking");
        } finally {
            setProcessingBookings((prev) => ({ ...prev, [booking.id]: false }));
        }
    };

    // Accept / Decline Handlers for Consultations
    const handleAcceptConsultation = async (booking: ConsultationBooking) => {
        if (!providerId) return;
        try {
            setProcessingConsultations((prev) => ({ ...prev, [booking.id]: true }));
            await updateConsultationStatus(providerId, booking.id, "accepted");
            toast.success(`Consultation accepted! ${booking.userName} has been notified.`, {
                description: `Topic: ${booking.category || booking.expertiseType}`,
            });
        } catch (err: any) {
            console.error("Error accepting consultation:", err);
            toast.error("Failed to accept consultation", {
                description: err?.message || "Please try again",
            });
        } finally {
            setProcessingConsultations((prev) => ({ ...prev, [booking.id]: false }));
        }
    };

    const handleDeclineConsultation = async (booking: ConsultationBooking) => {
        if (!providerId) return;
        try {
            setProcessingConsultations((prev) => ({ ...prev, [booking.id]: true }));
            await updateConsultationStatus(providerId, booking.id, "declined");
            toast.success("Consultation declined");
        } catch (err: any) {
            console.error("Error declining consultation:", err);
            toast.error("Failed to decline consultation");
        } finally {
            setProcessingConsultations((prev) => ({ ...prev, [booking.id]: false }));
        }
    };

    // Date matching helper for Agenda/Calendar
    const isSameDay = (d1?: Date | null, d2?: Date | null) => {
        if (!d1 || !d2) return false;
        return (
            d1.getFullYear() === d2.getFullYear() &&
            d1.getMonth() === d2.getMonth() &&
            d1.getDate() === d2.getDate()
        );
    };

    const selectedCalendarDate = date || new Date();

    // Agenda items for the selected day
    const getCalendarAgendaItems = () => {
        if (activeTab === "services") {
            return upcomingOrders.filter((order) => {
                if (!order.preferredDate) return false;
                const orderDate = new Date(order.preferredDate);
                return !isNaN(orderDate.getTime()) && isSameDay(orderDate, selectedCalendarDate);
            });
        }
        if (activeTab === "events") {
            return providerEvents.filter((ev) => {
                if (!ev.startDateTime) return false;
                const evDate = new Date(ev.startDateTime);
                return !isNaN(evDate.getTime()) && isSameDay(evDate, selectedCalendarDate);
            });
        }
        if (activeTab === "experts") {
            return upcomingConsultations.filter((c) => {
                const millis = timestampToMillis(c.createdAt);
                if (!millis) return false;
                const cDate = new Date(millis);
                return isSameDay(cDate, selectedCalendarDate);
            });
        }
        return [];
    };

    const agendaItems = getCalendarAgendaItems();

    const CalendarWidget = ({ className = "" }: { className?: string }) => (
        <div className={`bg-white rounded-xl border shadow-md ${className}`}>
            {/* Tab Header */}
            <div className="p-4 border-b bg-gradient-to-r from-yellow-50 to-amber-50 rounded-t-xl">
                <div className="flex space-x-1 bg-white/70 backdrop-blur-sm rounded-lg p-1 border border-yellow-100">
                    {tabs.map((tab) => {
                        const Icon = tab.icon;
                        const isCurrent = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id as any)}
                                className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs sm:text-sm font-semibold transition-all duration-200 ${
                                    isCurrent
                                        ? "bg-[#FFDB58] text-gray-950 shadow-sm"
                                        : "text-gray-600 hover:text-gray-900 hover:bg-white/80"
                                }`}
                            >
                                <Icon size={14} />
                                <span>{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Calendar Picker */}
            <div className="p-3">
                <Calendar
                    mode="single"
                    selected={date}
                    onSelect={setDate}
                    className="rounded-md w-full [&_.rdp-day_selected]:bg-[#FFDB58] [&_.rdp-day_selected]:text-gray-950 [&_.rdp-day_selected]:font-bold [&_.rdp-day]:hover:bg-[#FFF4D6]"
                    captionLayout="dropdown"
                />
            </div>

            {/* Agenda details for active date */}
            <div className="px-4 pb-4">
                <div className="bg-gradient-to-br from-yellow-50/60 to-amber-50/60 rounded-lg p-3.5 border border-yellow-100">
                    <div className="flex items-center justify-between mb-2.5">
                        <h4 className="text-xs sm:text-sm font-bold text-gray-900">
                            {activeTab === "services" && "Upcoming Services on"}
                            {activeTab === "events" && "Hosted Events on"}
                            {activeTab === "experts" && "Consultations on"}
                            {" "}
                            {selectedCalendarDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                        </h4>
                        <span className="text-[11px] font-semibold text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-full">
                            {agendaItems.length} {agendaItems.length === 1 ? "item" : "items"}
                        </span>
                    </div>

                    <div className="space-y-2 max-h-52 overflow-y-auto">
                        {agendaItems.length > 0 ? (
                            agendaItems.map((item: any) => (
                                <div
                                    key={item.id}
                                    onClick={() => {
                                        if (activeTab === "services") navigate(`/bookings/services/${item.id}`);
                                        if (activeTab === "events") navigate(`/events/event-details/${item.id}`);
                                        if (activeTab === "experts") navigate(`/bookings/consultations/${item.id}`);
                                    }}
                                    className="p-2.5 bg-white rounded-lg border border-yellow-100/80 shadow-xs hover:border-amber-300 transition-colors cursor-pointer text-start"
                                >
                                    <p className="text-xs font-bold text-gray-900 truncate">
                                        {activeTab === "services" && (item.service?.subServiceName || item.service?.serviceName || "Service Job")}
                                        {activeTab === "events" && (item.title || "Event")}
                                        {activeTab === "experts" && (item.category || item.expertiseType || "Consultation")}
                                    </p>
                                    <p className="text-[11px] text-gray-500 truncate">
                                        {activeTab === "services" && `Client: ${item.userName || "Client"}`}
                                        {activeTab === "events" && `Venue: ${item.venueName || "Physical / Online"}`}
                                        {activeTab === "experts" && `With: ${item.userName || "Client"}`}
                                    </p>
                                </div>
                            ))
                        ) : (
                            <p className="text-xs text-gray-500 py-3 text-center">
                                No appointments scheduled for this date.
                            </p>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );

    const displayName = userDoc?.fullName || userDoc?.displayName || user?.displayName || user?.email?.split("@")[0] || "Partner";

    return (
        <div className="px-4 lg:px-6 pb-12">
            {/* Header Greeting */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
                <div>
                    <h1 className="text-sm font-medium text-gray-500 text-start">Welcome back,</h1>
                    <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 text-start flex items-center gap-2">
                        {displayName}
                        {isVerified && (
                            <span title="Verified Provider">
                                <CheckCircle2 className="w-5 h-5 text-amber-500" />
                            </span>
                        )}
                    </h2>
                </div>

                {/* Verification indicator */}
                {!isVerified && (
                    <div
                        onClick={() => navigate("/dashboard/verify")}
                        className="flex items-center gap-2 px-3 py-1.5 bg-amber-50 border border-amber-300 rounded-lg cursor-pointer hover:bg-amber-100 transition-colors"
                    >
                        <ShieldAlert className="w-4 h-4 text-amber-600" />
                        <span className="text-xs font-semibold text-amber-900">Verification Pending &bull; Complete Now</span>
                    </div>
                )}
            </div>

            <div className="flex flex-col lg:flex-row justify-between gap-6 w-full">
                {/* Main Left Content Area */}
                <div className="flex-1 flex flex-col space-y-8 min-w-0">
                    {/* 4 Stat Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                        {/* 1. Upcoming Consultations */}
                        <Card
                            className="cursor-pointer hover:shadow-md hover:border-amber-400 transition-all group"
                            onClick={() => navigate("/bookings")}
                        >
                            <CardContent className="p-4 sm:p-5 flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs text-start text-gray-500 font-medium">Upcoming Consultation</h3>
                                    <GraduationCap className="text-amber-500 w-4 h-4 group-hover:scale-110 transition-transform" />
                                </div>
                                <p className="text-2xl text-start font-bold text-gray-900">
                                    {loadingExpert ? "..." : (incomingConsultations.length + upcomingConsultations.length)}
                                </p>
                            </CardContent>
                        </Card>

                        {/* 2. Upcoming Events */}
                        <Card
                            className="cursor-pointer hover:shadow-md hover:border-amber-400 transition-all group"
                            onClick={() => navigate("/events")}
                        >
                            <CardContent className="p-4 sm:p-5 flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs text-start text-gray-500 font-medium">Upcoming Events</h3>
                                    <CalendarDays className="text-amber-500 w-4 h-4 group-hover:scale-110 transition-transform" />
                                </div>
                                <p className="text-2xl text-start font-bold text-gray-900">
                                    {loadingEvents ? "..." : providerEvents.length}
                                </p>
                            </CardContent>
                        </Card>

                        {/* 3. Upcoming Services */}
                        <Card
                            className="cursor-pointer hover:shadow-md hover:border-amber-400 transition-all group"
                            onClick={() => navigate("/bookings")}
                        >
                            <CardContent className="p-4 sm:p-5 flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs text-start text-gray-500 font-medium">Upcoming Services</h3>
                                    <BriefcaseBusiness className="text-amber-500 w-4 h-4 group-hover:scale-110 transition-transform" />
                                </div>
                                <p className="text-2xl text-start font-bold text-gray-900">
                                    {loadingServices ? "..." : upcomingOrders.length}
                                </p>
                            </CardContent>
                        </Card>

                        {/* 4. Wallet Balance */}
                        <Card
                            className="cursor-pointer hover:shadow-md hover:border-amber-400 transition-all group"
                            onClick={() => navigate("/wallet")}
                        >
                            <CardContent className="p-4 sm:p-5 flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs text-start text-gray-500 font-medium">Wallet Balance</h3>
                                    <Wallet className="text-amber-500 w-4 h-4 group-hover:scale-110 transition-transform" />
                                </div>
                                <p className="text-2xl text-start font-bold text-gray-900">
                                    {walletBalance === null ? "..." : `₦${walletBalance.toLocaleString("en-NG")}`}
                                </p>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Verification Prompt Card (if not verified) */}
                    {!isVerified && (
                        <div
                            className="p-6 border-2 border-dashed border-amber-300 rounded-xl bg-amber-50/50 hover:bg-amber-50 transition-colors cursor-pointer text-start flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                            onClick={() => navigate("/dashboard/verify")}
                        >
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <ShieldAlert className="text-amber-600 w-5 h-5" />
                                    <h4 className="font-bold text-gray-900">Identity & Credentials Verification Required</h4>
                                </div>
                                <p className="text-sm text-gray-600">
                                    Complete your KYC profile and upload service credentials to unlock full booking discovery and client payouts.
                                </p>
                            </div>
                            <Button className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-semibold text-sm shrink-0">
                                Verify Profile
                            </Button>
                        </div>
                    )}

                    {/* Section 1: Incoming Consultations */}
                    <div>
                        <div className="flex items-center justify-between pb-3">
                            <div>
                                <h3 className="text-lg font-bold text-gray-900 text-start">Incoming Consultations</h3>
                                <p className="text-xs text-gray-500 text-start">Direct expert advisory requests awaiting your acceptance</p>
                            </div>
                            <div className="flex items-center gap-2">
                                {incomingConsultations.length > 0 && (
                                    <span className="text-xs font-semibold bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">
                                        {incomingConsultations.length} Pending
                                    </span>
                                )}
                                {incomingConsultations.length > 4 && (
                                    <Button
                                        variant="link"
                                        className="text-amber-600 hover:text-amber-700 text-sm font-semibold p-0 h-auto"
                                        onClick={() => navigate("/field-experts/consultations?tab=incoming")}
                                    >
                                        View all
                                    </Button>
                                )}
                            </div>
                        </div>

                        {incomingConsultations.length > 0 ? (
                            <div className="space-y-3">
                                <div className="grid lg:grid-cols-2 gap-3 grid-cols-1">
                                    {(showAllConsultations ? incomingConsultations : incomingConsultations.slice(0, 4)).map((consultation) => {
                                        const isProcessing = Boolean(processingConsultations[consultation.id]);
                                        return (
                                            <Card key={consultation.id} className="border border-amber-100 shadow-sm hover:shadow-md transition-shadow">
                                                <CardContent className="p-4 sm:p-5 flex flex-col justify-between h-full space-y-4 text-start">
                                                    <div>
                                                        <div className="flex items-start justify-between gap-2">
                                                            <div className="flex items-center gap-3">
                                                                <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 font-bold text-sm">
                                                                    {consultation.userName ? consultation.userName.charAt(0).toUpperCase() : "C"}
                                                                </div>
                                                                <div>
                                                                    <h4 className="font-bold text-gray-900">{consultation.userName || "Client"}</h4>
                                                                    <p className="text-xs text-gray-500">{consultation.category || consultation.expertiseType || "General Consultation"}</p>
                                                                </div>
                                                            </div>
                                                            <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50">
                                                                {consultation.preferences?.sessionType === "physical" ? "In-Person" : "Online Video"}
                                                            </Badge>
                                                        </div>

                                                        {consultation.additionalNotes && (
                                                            <p className="mt-3 text-xs text-gray-600 bg-gray-50 p-2.5 rounded-lg line-clamp-2">
                                                                "{consultation.additionalNotes}"
                                                            </p>
                                                        )}
                                                    </div>

                                                    <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-3">
                                                        <Button
                                                            variant="outline"
                                                            disabled={isProcessing}
                                                            className="flex-1 border-gray-300 text-gray-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-xs sm:text-sm"
                                                            onClick={() => handleDeclineConsultation(consultation)}
                                                        >
                                                            {isProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <XCircle className="w-3.5 h-3.5 mr-1" />}
                                                            Decline
                                                        </Button>
                                                        <Button
                                                            disabled={isProcessing}
                                                            className="flex-1 bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-semibold text-xs sm:text-sm"
                                                            onClick={() => handleAcceptConsultation(consultation)}
                                                        >
                                                            {isProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1" />}
                                                            Accept
                                                        </Button>
                                                    </div>
                                                </CardContent>
                                            </Card>
                                        );
                                    })}
                                </div>

                                {incomingConsultations.length > 4 && (
                                    <div className="pt-2 flex items-center justify-center gap-3">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="text-xs font-semibold border-amber-300 text-amber-900 hover:bg-amber-50 rounded-lg px-4"
                                            onClick={() => setShowAllConsultations((prev) => !prev)}
                                        >
                                            {showAllConsultations
                                                ? "Show fewer requests"
                                                : `Show ${incomingConsultations.length - 4} more requests`}
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="text-xs font-semibold text-amber-700 hover:text-amber-800 hover:bg-amber-50 rounded-lg px-3"
                                            onClick={() => navigate("/field-experts/consultations?tab=incoming")}
                                        >
                                            Manage all consultations &rarr;
                                        </Button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <Card className="p-6 border border-dashed border-gray-200 text-center">
                                <p className="text-sm text-gray-500">No pending consultation requests right now.</p>
                                <p className="text-xs text-gray-400 mt-1">Client booking requests will appear here in real time.</p>
                            </Card>
                        )}
                    </div>

                    {/* Section 2: Incoming Service Bookings */}
                    <div>
                        <div className="flex items-center justify-between pb-3">
                            <div>
                                <h3 className="text-lg font-bold text-gray-900 text-start">Incoming Service Bookings</h3>
                                <p className="text-xs text-gray-500 text-start">On-demand job orders from clients in your area</p>
                            </div>
                            <div className="flex items-center gap-2">
                                {liveIncomingBookings.length > 0 && (
                                    <span className="text-xs font-semibold bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">
                                        {liveIncomingBookings.length} Active
                                    </span>
                                )}
                                {liveIncomingBookings.length > 4 && (
                                    <Button
                                        variant="link"
                                        className="text-amber-600 hover:text-amber-700 text-sm font-semibold p-0 h-auto"
                                        onClick={() => navigate("/service-provider")}
                                    >
                                        View all
                                    </Button>
                                )}
                            </div>
                        </div>

                        {liveIncomingBookings.length > 0 ? (
                            <div className="space-y-3">
                                <div className="grid lg:grid-cols-2 gap-3 grid-cols-1">
                                    {(showAllBookings ? liveIncomingBookings : liveIncomingBookings.slice(0, 4)).map((booking) => {
                                        const isProcessing = Boolean(processingBookings[booking.id]);
                                        return (
                                            <Card key={booking.id} className="border border-amber-100 shadow-sm hover:shadow-md transition-shadow">
                                                <CardContent className="p-4 sm:p-5 flex flex-col justify-between h-full space-y-4 text-start">
                                                    <div className="flex items-start gap-3">
                                                        <div className="w-11 h-11 rounded-full bg-amber-100 overflow-hidden flex items-center justify-center shrink-0">
                                                            {booking.clientImage ? (
                                                                <img src={booking.clientImage} alt={booking.clientName} className="w-full h-full object-cover" />
                                                            ) : (
                                                                <span className="font-bold text-amber-700 text-sm">
                                                                    {booking.clientName ? booking.clientName.charAt(0).toUpperCase() : "U"}
                                                                </span>
                                                            )}
                                                        </div>

                                                        <div className="flex-1 min-w-0">
                                                            <h4 className="font-bold text-gray-900 truncate">{booking.clientName}</h4>
                                                            <p className="text-sm font-semibold text-amber-600 truncate">{booking.serviceRequired}</p>
                                                            <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 mt-1">
                                                                {(booking.date || booking.time) && (
                                                                    <span className="flex items-center gap-1">
                                                                        <Clock className="w-3.5 h-3.5 text-amber-500" />
                                                                        {booking.date} {booking.time}
                                                                    </span>
                                                                )}
                                                                {booking.duration && <span>{booking.duration}</span>}
                                                                {booking.userAddress && (
                                                                    <span className="flex items-center gap-1 truncate max-w-[200px]">
                                                                        <MapPin className="w-3.5 h-3.5 text-amber-500" />
                                                                        {booking.userAddress}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-3">
                                                        <Button
                                                            variant="outline"
                                                            disabled={isProcessing}
                                                            className="flex-1 border-gray-300 text-gray-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-xs sm:text-sm"
                                                            onClick={() => handleDeclineBooking(booking)}
                                                        >
                                                            {isProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <XCircle className="w-3.5 h-3.5 mr-1" />}
                                                            Decline
                                                        </Button>
                                                        <Button
                                                            disabled={isProcessing}
                                                            className="flex-1 bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-semibold text-xs sm:text-sm"
                                                            onClick={() => handleAcceptBooking(booking)}
                                                        >
                                                            {isProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1" />}
                                                            Accept
                                                        </Button>
                                                    </div>
                                                </CardContent>
                                            </Card>
                                        );
                                    })}
                                </div>

                                {liveIncomingBookings.length > 4 && (
                                    <div className="pt-2 flex items-center justify-center gap-3">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="text-xs font-semibold border-amber-300 text-amber-900 hover:bg-amber-50 rounded-lg px-4"
                                            onClick={() => setShowAllBookings((prev) => !prev)}
                                        >
                                            {showAllBookings
                                                ? "Show fewer bookings"
                                                : `Show ${liveIncomingBookings.length - 4} more bookings`}
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="text-xs font-semibold text-amber-700 hover:text-amber-800 hover:bg-amber-50 rounded-lg px-3"
                                            onClick={() => navigate("/service-provider")}
                                        >
                                            Manage all bookings &rarr;
                                        </Button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <Card className="p-6 border border-dashed border-gray-200 text-center">
                                <p className="text-sm text-gray-500">No incoming service bookings right now.</p>
                                <p className="text-xs text-gray-400 mt-1">When clients request your services, new leads will show up here instantly.</p>
                            </Card>
                        )}
                    </div>

                    {/* Section 3: Upcoming Confirmed Bookings */}
                    <div>
                        <div className="flex items-center justify-between pb-3">
                            <div>
                                <h3 className="text-lg font-bold text-gray-900 text-start">Upcoming Bookings</h3>
                                <p className="text-xs text-gray-500 text-start">Paid and scheduled client appointments</p>
                            </div>
                            <Button
                                variant="link"
                                className="text-amber-600 hover:text-amber-700 text-sm font-semibold p-0 h-auto"
                                onClick={() => navigate("/bookings")}
                            >
                                View all
                            </Button>
                        </div>

                        {upcomingOrders.length > 0 ? (
                            <div className="space-y-2.5">
                                {upcomingOrders.slice(0, 5).map((order) => (
                                    <div
                                        key={order.id}
                                        onClick={() => navigate(`/bookings/services/${order.id}`)}
                                        className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 bg-white rounded-xl border border-gray-200/80 hover:border-amber-300 hover:shadow-xs transition-all cursor-pointer gap-3"
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center font-bold text-amber-700 text-sm shrink-0">
                                                {order.userName ? order.userName.charAt(0).toUpperCase() : "C"}
                                            </div>
                                            <div className="text-start">
                                                <p className="font-bold text-sm text-gray-900">{order.userName}</p>
                                                <p className="text-xs text-gray-500">
                                                    {order.service?.subServiceName || order.service?.serviceName || "Scheduled Service"}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between sm:justify-end gap-4 text-xs text-gray-600">
                                            <div className="text-start sm:text-right">
                                                <p className="font-medium text-gray-800">{order.preferredDate || "Scheduled"}</p>
                                                <p className="text-gray-500">{order.preferredTime || "Flexible"}</p>
                                            </div>
                                            <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 font-semibold capitalize">
                                                {order.orderStatus.replace(/_/g, " ")}
                                            </Badge>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <Card className="p-6 border border-dashed border-gray-200 text-center">
                                <p className="text-sm text-gray-500">No confirmed upcoming bookings yet.</p>
                                <p className="text-xs text-gray-400 mt-1">Accepted and paid jobs will appear here in chronological order.</p>
                            </Card>
                        )}
                    </div>

                    {/* Mobile Calendar Widget */}
                    <div className="lg:hidden mt-4 w-full">
                        <CalendarWidget />
                    </div>

                    {/* Bottom Quick Action Tiles */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
                        <Button
                            variant="outline"
                            className="h-auto py-5 px-4 flex flex-col items-center justify-center gap-2 border-amber-300 hover:bg-amber-50 text-gray-900 rounded-xl transition-all shadow-xs group"
                            onClick={() => navigate("/service-provider/service-verification/select-services")}
                        >
                            <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 group-hover:scale-110 transition-transform">
                                <BriefcaseBusiness size={20} />
                            </div>
                            <span className="font-bold text-sm">Add Service</span>
                            <span className="text-xs text-gray-500 font-normal">Offer new categories</span>
                        </Button>

                        <Button
                            variant="outline"
                            className="h-auto py-5 px-4 flex flex-col items-center justify-center gap-2 border-amber-300 hover:bg-amber-50 text-gray-900 rounded-xl transition-all shadow-xs group"
                            onClick={() => navigate("/field-experts/service-verification")}
                        >
                            <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 group-hover:scale-110 transition-transform">
                                <GraduationCap size={20} />
                            </div>
                            <span className="font-bold text-sm">Be a Field Expert</span>
                            <span className="text-xs text-gray-500 font-normal">Provide 1-on-1 calls</span>
                        </Button>

                        <Button
                            variant="outline"
                            className="h-auto py-5 px-4 flex flex-col items-center justify-center gap-2 border-amber-300 hover:bg-amber-50 text-gray-900 rounded-xl transition-all shadow-xs group"
                            onClick={() => navigate("/events/add-event")}
                        >
                            <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 group-hover:scale-110 transition-transform">
                                <CalendarDays size={20} />
                            </div>
                            <span className="font-bold text-sm">Host an Event</span>
                            <span className="text-xs text-gray-500 font-normal">Create and sell tickets</span>
                        </Button>
                    </div>
                </div>

                {/* Right Desktop Calendar Column */}
                <div className="hidden lg:block w-80 xl:w-96 shrink-0">
                    <CalendarWidget className="sticky top-20" />
                </div>
            </div>
        </div>
    );
}

export default HomePage;