import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Calendar } from "@/components/ui/calendar";
import { Badge } from "@/components/ui/badge.tsx";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { useNavigate } from "react-router-dom";
import {
    BriefcaseBusiness,
    GraduationCap,
    CalendarDays,
    Wallet,
    Clock,
    ShieldAlert,
    CheckCircle2,
    XCircle,
    MapPin,
    Sparkles,
    ArrowUpRight,
    Plus,
    Store
} from "lucide-react";
import { useAuth } from "@/context/auth-context.tsx";
import { SERVICES_ENABLED } from "@/lib/features";
import { useKycStatus } from "@/hooks/use-kyc-status";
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
    const [activeTab, setActiveTab] = useState<"services" | "events" | "experts">(SERVICES_ENABLED ? "services" : "experts");

    const tabs = [
        { id: "services", label: "Services", icon: BriefcaseBusiness },
        { id: "events", label: "Events", icon: CalendarDays },
        { id: "experts", label: "Experts", icon: GraduationCap },
    ].filter((tab) => SERVICES_ENABLED || tab.id !== "services");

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

    // Identity (KYC) drives the "verify" prompt; it's what makes a seller Verified.
    const kyc = useKycStatus();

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
        <div className={`card-modern rounded-2xl overflow-hidden border border-slate-200/90 shadow-sm ${className}`}>
            {/* Tab Header */}
            <div className="p-4 border-b border-amber-100/60 bg-gradient-to-r from-amber-50/80 via-yellow-50/60 to-amber-50/80">
                <div className="flex space-x-1 bg-white/80 backdrop-blur-xs rounded-xl p-1 border border-amber-200/60 shadow-2xs">
                    {tabs.map((tab) => {
                        const Icon = tab.icon;
                        const isCurrent = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id as any)}
                                className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer ${
                                    isCurrent
                                        ? "bg-[#FFDB58] text-gray-950 shadow-xs"
                                        : "text-gray-600 hover:text-gray-950 hover:bg-white/60"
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
            <div className="p-3.5 flex justify-center bg-white">
                <Calendar
                    mode="single"
                    selected={date}
                    onSelect={setDate}
                    className="rounded-xl w-full [&_.rdp-day_selected]:bg-[#FFDB58] [&_.rdp-day_selected]:text-gray-950 [&_.rdp-day_selected]:font-bold [&_.rdp-day]:hover:bg-[#FFF4D6] [&_.rdp-day]:rounded-lg"
                    captionLayout="dropdown"
                />
            </div>

            {/* Agenda details for active date */}
            <div className="px-4 pb-4">
                <div className="bg-gradient-to-br from-amber-50/70 to-yellow-50/40 rounded-xl p-3.5 border border-amber-200/60 shadow-2xs">
                    <div className="flex items-center justify-between mb-2.5">
                        <h4 className="text-xs sm:text-sm font-extrabold text-gray-900">
                            {activeTab === "services" && "Upcoming Services on"}
                            {activeTab === "events" && "Hosted Events on"}
                            {activeTab === "experts" && "Consultations on"}
                            {" "}
                            {selectedCalendarDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                        </h4>
                        <span className="text-[11px] font-bold text-amber-900 bg-amber-200/80 px-2.5 py-0.5 rounded-full border border-amber-300/60">
                            {agendaItems.length} {agendaItems.length === 1 ? "item" : "items"}
                        </span>
                    </div>

                    <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                        {agendaItems.length > 0 ? (
                            agendaItems.map((item: any) => (
                                <div
                                    key={item.id}
                                    onClick={() => {
                                        if (activeTab === "services") navigate(`/bookings/services/${item.id}`);
                                        if (activeTab === "events") navigate(`/events/event-details/${item.id}`);
                                        if (activeTab === "experts") navigate(`/bookings/consultations/${item.id}`);
                                    }}
                                    className="p-3 bg-white rounded-xl border border-amber-200/60 shadow-2xs hover:border-amber-400 hover:shadow-xs transition-all cursor-pointer text-start group"
                                >
                                    <div className="flex items-center justify-between gap-1">
                                        <p className="text-xs font-bold text-gray-900 truncate group-hover:text-amber-800 transition-colors">
                                            {activeTab === "services" && (item.service?.subServiceName || item.service?.serviceName || "Service Job")}
                                            {activeTab === "events" && (item.title || "Event")}
                                            {activeTab === "experts" && (item.category || item.expertiseType || "Consultation")}
                                        </p>
                                        <ArrowUpRight className="w-3.5 h-3.5 text-gray-400 group-hover:text-amber-600 transition-colors shrink-0" />
                                    </div>
                                    <p className="text-[11px] text-gray-500 truncate mt-0.5">
                                        {activeTab === "services" && `Client: ${item.userName || "Client"}`}
                                        {activeTab === "events" && `Venue: ${item.venueName || "Physical / Online"}`}
                                        {activeTab === "experts" && `With: ${item.userName || "Client"}`}
                                    </p>
                                </div>
                            ))
                        ) : (
                            <div className="py-4 text-center">
                                <CalendarDays className="w-6 h-6 text-amber-400/80 mx-auto mb-1" />
                                <p className="text-xs text-gray-500">
                                    No appointments scheduled for this date.
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );

    const displayName = userDoc?.fullName || userDoc?.displayName || user?.displayName || user?.email?.split("@")[0] || "Partner";

    const getGreeting = () => {
        const hr = new Date().getHours();
        if (hr < 12) return "Good morning";
        if (hr < 17) return "Good afternoon";
        return "Good evening";
    };

    return (
        <div className="px-2.5 sm:px-4 md:px-6 pb-12">
            {/* Dynamic Time-Aware Partner Hero Banner */}
            <div className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-gradient-to-br from-amber-500/15 via-yellow-500/10 to-transparent border border-amber-300/60 p-3.5 sm:p-6 md:p-8 mb-6 sm:mb-8 shadow-xs">
                <div className="ambient-glow-amber pointer-events-none absolute -right-20 -top-20 h-64 w-64 opacity-60 rounded-full blur-3xl" />

                <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="space-y-2 text-start">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-200/60 border border-amber-300/80 text-amber-950 text-xs font-bold shadow-2xs">
                            <Sparkles className="w-3.5 h-3.5 text-amber-800" />
                            <span>EazyBuka Verified Partner Network</span>
                        </div>
                        <h1 className="text-2xl sm:text-4xl font-extrabold text-gray-950 tracking-tight flex flex-wrap items-center gap-2.5">
                            {getGreeting()}, {displayName}!
                            {isVerified ? (
                                <span title="Verified Partner" className="inline-flex items-center text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 rounded-full shadow-2xs">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 mr-1" />
                                    Verified
                                </span>
                            ) : (
                                <span
                                    onClick={() => navigate("/dashboard/verify")}
                                    title="Pending KYC"
                                    className="inline-flex items-center text-xs font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded-full cursor-pointer hover:bg-amber-200 transition-colors shadow-2xs"
                                >
                                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600 mr-1" />
                                    KYC Required &bull; Verify Now
                                </span>
                            )}
                        </h1>
                        <p className="text-sm text-gray-600 max-w-xl">
                            {SERVICES_ENABLED
                                ? "Manage your active service listings, advisory consultations, ticketed events, and client earnings in one unified workspace."
                                : "Manage your marketplace store, advisory consultations, ticketed events, and client earnings in one unified workspace."}
                        </p>
                    </div>

                    {/* Quick Action Capsules */}
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <Button
                            onClick={() => navigate(SERVICES_ENABLED ? "/service-provider/service-verification/select-services" : "/marketplace/products/new")}
                            className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold px-4 py-2.5 rounded-xl shadow-xs text-xs sm:text-sm flex items-center gap-2 cursor-pointer"
                        >
                            <Plus className="w-4 h-4" />
                            <span>{SERVICES_ENABLED ? "Add Service" : "Add Product"}</span>
                        </Button>
                        <Button
                            onClick={() => navigate("/events/add-event")}
                            variant="outline"
                            className="bg-white hover:bg-amber-50/50 text-gray-800 border-amber-300/80 font-bold px-4 py-2.5 rounded-xl shadow-2xs text-xs sm:text-sm flex items-center gap-2 cursor-pointer"
                        >
                            <CalendarDays className="w-4 h-4 text-amber-700" />
                            <span>Host Event</span>
                        </Button>
                        <Button
                            onClick={() => navigate("/wallet")}
                            variant="outline"
                            className="bg-white hover:bg-amber-50/50 text-gray-800 border-amber-300/80 font-bold px-4 py-2.5 rounded-xl shadow-2xs text-xs sm:text-sm flex items-center gap-2 cursor-pointer"
                        >
                            <Wallet className="w-4 h-4 text-emerald-700" />
                            <span>Wallet</span>
                        </Button>
                    </div>
                </div>
            </div>

            <div className="flex flex-col lg:flex-row justify-between gap-6 w-full">
                {/* Main Left Content Area */}
                <div className="flex-1 flex flex-col space-y-8 min-w-0">
                    {/* 4 Elevated Stat Cards */}
                    <div className={`grid grid-cols-2 gap-3.5 sm:gap-4 ${SERVICES_ENABLED ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
                        {/* 1. Upcoming Consultations */}
                        <div
                            className="card-modern rounded-2xl p-5 cursor-pointer flex flex-col justify-between group"
                            onClick={() => navigate("/bookings")}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-gray-500 text-start">Upcoming Consultation</span>
                                <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shadow-2xs group-hover:scale-110 transition-transform">
                                    <GraduationCap className="w-4.5 h-4.5" />
                                </div>
                            </div>
                            <div className="mt-3 text-start">
                                <p className="text-2xl sm:text-3xl font-extrabold text-gray-900">
                                    {loadingExpert ? "..." : (incomingConsultations.length + upcomingConsultations.length)}
                                </p>
                                <span className="text-[11px] font-semibold text-violet-700 flex items-center gap-1 mt-1">
                                    Expert advisory <ArrowUpRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                                </span>
                            </div>
                        </div>

                        {/* 2. Upcoming Events */}
                        <div
                            className="card-modern rounded-2xl p-5 cursor-pointer flex flex-col justify-between group"
                            onClick={() => navigate("/events")}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-gray-500 text-start">Hosted Events</span>
                                <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shadow-2xs group-hover:scale-110 transition-transform">
                                    <CalendarDays className="w-4.5 h-4.5" />
                                </div>
                            </div>
                            <div className="mt-3 text-start">
                                <p className="text-2xl sm:text-3xl font-extrabold text-gray-900">
                                    {loadingEvents ? "..." : providerEvents.length}
                                </p>
                                <span className="text-[11px] font-semibold text-blue-700 flex items-center gap-1 mt-1">
                                    Active & hosted <ArrowUpRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                                </span>
                            </div>
                        </div>

                        {/* 3. Upcoming Services (paused for launch) */}
                        {SERVICES_ENABLED && (
                        <div
                            className="card-modern rounded-2xl p-5 cursor-pointer flex flex-col justify-between group"
                            onClick={() => navigate("/bookings")}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-gray-500 text-start">Upcoming Services</span>
                                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shadow-2xs group-hover:scale-110 transition-transform">
                                    <BriefcaseBusiness className="w-4.5 h-4.5" />
                                </div>
                            </div>
                            <div className="mt-3 text-start">
                                <p className="text-2xl sm:text-3xl font-extrabold text-gray-900">
                                    {loadingServices ? "..." : upcomingOrders.length}
                                </p>
                                <span className="text-[11px] font-semibold text-amber-800 flex items-center gap-1 mt-1">
                                    Confirmed jobs <ArrowUpRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                                </span>
                            </div>
                        </div>
                        )}

                        {/* 4. Wallet Balance */}
                        <div
                            className={`card-modern rounded-2xl p-5 cursor-pointer flex flex-col justify-between group ${SERVICES_ENABLED ? "" : "col-span-2 lg:col-span-1"}`}
                            onClick={() => navigate("/wallet")}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-gray-500 text-start">Wallet Balance</span>
                                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-2xs group-hover:scale-110 transition-transform">
                                    <Wallet className="w-4.5 h-4.5" />
                                </div>
                            </div>
                            <div className="mt-3 text-start">
                                <p className="text-2xl sm:text-3xl font-extrabold text-gray-900 truncate">
                                    {walletBalance === null ? "..." : `₦${walletBalance.toLocaleString("en-NG")}`}
                                </p>
                                <span className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1 mt-1">
                                    Ready to withdraw <ArrowUpRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Identity check under review */}
                    {kyc.kyc === "pending" && (
                        <div className="p-4 border border-amber-200 rounded-2xl bg-amber-50/70 text-start flex items-start gap-3 text-xs text-amber-900">
                            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                            <p>Your identity documents are under review. Your store gets the Verified badge once they're approved.</p>
                        </div>
                    )}

                    {/* Verification Prompt Card: no KYC yet, or it was rejected */}
                    {!kyc.loading && (kyc.kyc === "none" || kyc.kyc === "rejected") && (
                        <div
                            className="p-6 border border-amber-300/80 rounded-2xl bg-gradient-to-r from-amber-50 via-yellow-50 to-amber-50/50 hover:border-amber-400 transition-all cursor-pointer text-start flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs"
                            onClick={() => navigate("/dashboard/verify")}
                        >
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                                        <ShieldAlert className="w-4.5 h-4.5" />
                                    </div>
                                    <h4 className="font-extrabold text-gray-900">
                                        {kyc.kyc === "rejected" ? "Identity check needs attention" : "Verify your identity"}
                                    </h4>
                                </div>
                                <p className="text-xs text-gray-600 max-w-xl">
                                    {kyc.kyc === "rejected"
                                        ? kyc.rejectionNotes || "Your last identity check wasn't approved. Please resubmit your documents."
                                        : "Verify once to get the Verified seller badge on your products, unlock payouts, and apply as a field expert."}
                                </p>
                            </div>
                            <Button className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-xs sm:text-sm shrink-0 rounded-xl px-5 py-2.5 shadow-2xs">
                                Verify Profile
                            </Button>
                        </div>
                    )}

                    {/* Section 1: Incoming Consultations */}
                    <div>
                        <div className="flex items-center justify-between pb-3">
                            <div>
                                <h3 className="text-lg font-extrabold text-gray-900 text-start">Incoming Consultations</h3>
                                <p className="text-xs text-gray-500 text-start">Direct expert advisory requests awaiting your acceptance</p>
                            </div>
                            <div className="flex items-center gap-2">
                                {incomingConsultations.length > 0 && (
                                    <span className="text-xs font-bold bg-amber-100 text-amber-900 px-3 py-1 rounded-full border border-amber-300/60 shadow-2xs">
                                        {incomingConsultations.length} Pending
                                    </span>
                                )}
                                {incomingConsultations.length > 4 && (
                                    <Button
                                        variant="link"
                                        className="text-amber-700 hover:text-amber-800 text-xs font-bold p-0 h-auto"
                                        onClick={() => navigate("/field-experts/consultations?tab=incoming")}
                                    >
                                        View all &rarr;
                                    </Button>
                                )}
                            </div>
                        </div>

                        {incomingConsultations.length > 0 ? (
                            <div className="space-y-3">
                                <div className="grid lg:grid-cols-2 gap-3.5 grid-cols-1">
                                    {(showAllConsultations ? incomingConsultations : incomingConsultations.slice(0, 4)).map((consultation) => {
                                        const isProcessing = Boolean(processingConsultations[consultation.id]);
                                        return (
                                            <div key={consultation.id} className="card-modern rounded-2xl p-5 flex flex-col justify-between h-full space-y-4 text-start">
                                                <div>
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="flex items-center gap-3">
                                                            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center text-amber-800 font-extrabold text-sm shadow-2xs">
                                                                {consultation.userName ? consultation.userName.charAt(0).toUpperCase() : "C"}
                                                            </div>
                                                            <div>
                                                                <h4 className="font-extrabold text-gray-900 text-sm">{consultation.userName || "Client"}</h4>
                                                                <p className="text-xs text-gray-500 font-medium">{consultation.category || consultation.expertiseType || "General Consultation"}</p>
                                                            </div>
                                                        </div>
                                                        <Badge variant="outline" className="text-amber-800 border-amber-300 bg-amber-50 text-[11px] font-bold rounded-lg px-2 py-0.5">
                                                            {consultation.preferences?.sessionType === "physical" ? "In-Person" : "Online Video"}
                                                        </Badge>
                                                    </div>

                                                    {consultation.additionalNotes && (
                                                        <p className="mt-3 text-xs text-gray-600 bg-slate-50 border border-slate-200/60 p-3 rounded-xl line-clamp-2 italic">
                                                            "{consultation.additionalNotes}"
                                                        </p>
                                                    )}
                                                </div>

                                                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                                                    <Button
                                                        variant="outline"
                                                        disabled={isProcessing}
                                                        className="flex-1 border-slate-200 text-gray-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-xs font-semibold rounded-xl h-10"
                                                        onClick={() => handleDeclineConsultation(consultation)}
                                                    >
                                                        {isProcessing ? <MiniSpinner size="xs" className="mr-1" /> : <XCircle className="w-3.5 h-3.5 mr-1 text-red-500" />}
                                                        Decline
                                                    </Button>
                                                    <Button
                                                        disabled={isProcessing}
                                                        className="flex-1 bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-xs rounded-xl h-10 shadow-xs"
                                                        onClick={() => handleAcceptConsultation(consultation)}
                                                    >
                                                        {isProcessing ? <MiniSpinner size="xs" className="mr-1" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1" />}
                                                        Accept
                                                    </Button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {incomingConsultations.length > 4 && (
                                    <div className="pt-2 flex items-center justify-center gap-3">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="text-xs font-semibold border-amber-300 text-amber-900 hover:bg-amber-50 rounded-xl px-4"
                                            onClick={() => setShowAllConsultations((prev) => !prev)}
                                        >
                                            {showAllConsultations
                                                ? "Show fewer requests"
                                                : `Show ${incomingConsultations.length - 4} more requests`}
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="text-xs font-semibold text-amber-700 hover:text-amber-800 hover:bg-amber-50 rounded-xl px-3"
                                            onClick={() => navigate("/field-experts/consultations?tab=incoming")}
                                        >
                                            Manage all consultations &rarr;
                                        </Button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="card-modern rounded-2xl p-8 text-center border-dashed border-2 border-slate-200/80">
                                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-3 shadow-2xs">
                                    <GraduationCap className="w-6 h-6" />
                                </div>
                                <h4 className="text-sm font-bold text-gray-800">No pending consultation requests</h4>
                                <p className="text-xs text-gray-500 max-w-sm mx-auto mt-1">
                                    Client booking requests for 1-on-1 expert advisory will appear here in real time.
                                </p>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => navigate("/field-experts/consultations")}
                                    className="mt-4 text-xs font-semibold rounded-xl border-amber-300 text-amber-900 hover:bg-amber-50 cursor-pointer"
                                >
                                    Manage Consultations
                                </Button>
                            </div>
                        )}
                    </div>

                    {/* Sections 2 & 3: service bookings (paused for launch) */}
                    {SERVICES_ENABLED && (<>
                    {/* Section 2: Incoming Service Bookings */}
                    <div>
                        <div className="flex items-center justify-between pb-3">
                            <div>
                                <h3 className="text-lg font-extrabold text-gray-900 text-start">Incoming Service Bookings</h3>
                                <p className="text-xs text-gray-500 text-start">On-demand job orders from clients in your area</p>
                            </div>
                            <div className="flex items-center gap-2">
                                {liveIncomingBookings.length > 0 && (
                                    <span className="text-xs font-bold bg-amber-100 text-amber-900 px-3 py-1 rounded-full border border-amber-300/60 shadow-2xs">
                                        {liveIncomingBookings.length} Active
                                    </span>
                                )}
                                {liveIncomingBookings.length > 4 && (
                                    <Button
                                        variant="link"
                                        className="text-amber-700 hover:text-amber-800 text-xs font-bold p-0 h-auto"
                                        onClick={() => navigate("/service-provider")}
                                    >
                                        View all &rarr;
                                    </Button>
                                )}
                            </div>
                        </div>

                        {liveIncomingBookings.length > 0 ? (
                            <div className="space-y-3">
                                <div className="grid lg:grid-cols-2 gap-3.5 grid-cols-1">
                                    {(showAllBookings ? liveIncomingBookings : liveIncomingBookings.slice(0, 4)).map((booking) => {
                                        const isProcessing = Boolean(processingBookings[booking.id]);
                                        return (
                                            <div key={booking.id} className="card-modern rounded-2xl p-5 flex flex-col justify-between h-full space-y-4 text-start">
                                                <div className="flex items-start gap-3.5">
                                                    <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-100 to-yellow-200 overflow-hidden flex items-center justify-center shrink-0 shadow-2xs">
                                                        {booking.clientImage ? (
                                                            <img src={booking.clientImage} alt={booking.clientName} className="w-full h-full object-cover" />
                                                        ) : (
                                                            <span className="font-extrabold text-amber-800 text-sm">
                                                                {booking.clientName ? booking.clientName.charAt(0).toUpperCase() : "U"}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <div className="flex-1 min-w-0">
                                                        <h4 className="font-extrabold text-gray-900 text-sm truncate">{booking.clientName}</h4>
                                                        <p className="text-xs font-bold text-amber-700 truncate">{booking.serviceRequired}</p>
                                                        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-gray-500 mt-1.5">
                                                            {(booking.date || booking.time) && (
                                                                <span className="inline-flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded-md">
                                                                    <Clock className="w-3 h-3 text-amber-600" />
                                                                    {booking.date} {booking.time}
                                                                </span>
                                                            )}
                                                            {booking.duration && (
                                                                <span className="bg-slate-100 px-2 py-0.5 rounded-md font-medium">
                                                                    {booking.duration}
                                                                </span>
                                                            )}
                                                            {booking.userAddress && (
                                                                <span className="inline-flex items-center gap-1 truncate max-w-[180px] bg-slate-100 px-2 py-0.5 rounded-md">
                                                                    <MapPin className="w-3 h-3 text-amber-600 shrink-0" />
                                                                    {booking.userAddress}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                                                    <Button
                                                        variant="outline"
                                                        disabled={isProcessing}
                                                        className="flex-1 border-slate-200 text-gray-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-xs font-semibold rounded-xl h-10"
                                                        onClick={() => handleDeclineBooking(booking)}
                                                    >
                                                        {isProcessing ? <MiniSpinner size="xs" className="mr-1" /> : <XCircle className="w-3.5 h-3.5 mr-1 text-red-500" />}
                                                        Decline
                                                    </Button>
                                                    <Button
                                                        disabled={isProcessing}
                                                        className="flex-1 bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-xs rounded-xl h-10 shadow-xs"
                                                        onClick={() => handleAcceptBooking(booking)}
                                                    >
                                                        {isProcessing ? <MiniSpinner size="xs" className="mr-1" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1" />}
                                                        Accept
                                                    </Button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {liveIncomingBookings.length > 4 && (
                                    <div className="pt-2 flex items-center justify-center gap-3">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="text-xs font-semibold border-amber-300 text-amber-900 hover:bg-amber-50 rounded-xl px-4"
                                            onClick={() => setShowAllBookings((prev) => !prev)}
                                        >
                                            {showAllBookings
                                                ? "Show fewer bookings"
                                                : `Show ${liveIncomingBookings.length - 4} more bookings`}
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="text-xs font-semibold text-amber-700 hover:text-amber-800 hover:bg-amber-50 rounded-xl px-3"
                                            onClick={() => navigate("/service-provider")}
                                        >
                                            Manage all bookings &rarr;
                                        </Button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="card-modern rounded-2xl p-8 text-center border-dashed border-2 border-slate-200/80">
                                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-3 shadow-2xs">
                                    <BriefcaseBusiness className="w-6 h-6" />
                                </div>
                                <h4 className="text-sm font-bold text-gray-800">No incoming service bookings right now</h4>
                                <p className="text-xs text-gray-500 max-w-sm mx-auto mt-1">
                                    When clients request your services, new job leads will show up here instantly with full specifications.
                                </p>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => navigate("/service-provider/service-verification/select-services")}
                                    className="mt-4 text-xs font-semibold rounded-xl border-amber-300 text-amber-900 hover:bg-amber-50 cursor-pointer"
                                >
                                    Add More Services
                                </Button>
                            </div>
                        )}
                    </div>

                    {/* Section 3: Upcoming Confirmed Bookings */}
                    <div>
                        <div className="flex items-center justify-between pb-3">
                            <div>
                                <h3 className="text-lg font-extrabold text-gray-900 text-start">Upcoming Bookings</h3>
                                <p className="text-xs text-gray-500 text-start">Paid and scheduled client appointments</p>
                            </div>
                            <Button
                                variant="link"
                                className="text-amber-700 hover:text-amber-800 text-xs font-bold p-0 h-auto"
                                onClick={() => navigate("/bookings")}
                            >
                                View all &rarr;
                            </Button>
                        </div>

                        {upcomingOrders.length > 0 ? (
                            <div className="space-y-3">
                                {upcomingOrders.slice(0, 5).map((order) => (
                                    <div
                                        key={order.id}
                                        onClick={() => navigate(`/bookings/services/${order.id}`)}
                                        className="card-modern rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer group"
                                    >
                                        <div className="flex items-center gap-3.5">
                                            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center font-extrabold text-amber-800 text-sm shrink-0 shadow-2xs">
                                                {order.userName ? order.userName.charAt(0).toUpperCase() : "C"}
                                            </div>
                                            <div className="text-start">
                                                <p className="font-extrabold text-sm text-gray-900 group-hover:text-amber-800 transition-colors">{order.userName}</p>
                                                <p className="text-xs text-gray-500 font-medium">
                                                    {order.service?.subServiceName || order.service?.serviceName || "Scheduled Service"}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between sm:justify-end gap-4 text-xs text-gray-600">
                                            <div className="text-start sm:text-right">
                                                <p className="font-bold text-gray-800">{order.preferredDate || "Scheduled"}</p>
                                                <p className="text-gray-500 text-[11px]">{order.preferredTime || "Flexible"}</p>
                                            </div>
                                            <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 font-bold capitalize rounded-lg px-2.5 py-1 text-[11px]">
                                                {order.orderStatus.replace(/_/g, " ")}
                                            </Badge>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="card-modern rounded-2xl p-8 text-center border-dashed border-2 border-slate-200/80">
                                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-3 shadow-2xs">
                                    <CalendarDays className="w-6 h-6" />
                                </div>
                                <h4 className="text-sm font-bold text-gray-800">No confirmed upcoming bookings yet</h4>
                                <p className="text-xs text-gray-500 max-w-sm mx-auto mt-1">
                                    Accepted and paid jobs will appear here in chronological order.
                                </p>
                            </div>
                        )}
                    </div>
                    </>)}

                    {/* Mobile Calendar Widget */}
                    <div className="lg:hidden mt-4 w-full">
                        <CalendarWidget />
                    </div>

                    {/* Bottom Quick Action Tiles */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
                        {SERVICES_ENABLED ? (
                            <div
                                className="card-modern rounded-2xl p-6 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer group"
                                onClick={() => navigate("/service-provider/service-verification/select-services")}
                            >
                                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center text-amber-800 group-hover:scale-110 transition-transform shadow-2xs">
                                    <BriefcaseBusiness size={22} />
                                </div>
                                <div>
                                    <span className="font-extrabold text-sm text-gray-900 block group-hover:text-amber-800 transition-colors">Add Service</span>
                                    <span className="text-xs text-gray-500">Offer new job categories</span>
                                </div>
                            </div>
                        ) : (
                            <div
                                className="card-modern rounded-2xl p-6 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer group"
                                onClick={() => navigate("/marketplace/products/new")}
                            >
                                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center text-amber-800 group-hover:scale-110 transition-transform shadow-2xs">
                                    <Store size={22} />
                                </div>
                                <div>
                                    <span className="font-extrabold text-sm text-gray-900 block group-hover:text-amber-800 transition-colors">Add a Product</span>
                                    <span className="text-xs text-gray-500">List an item in your marketplace store</span>
                                </div>
                            </div>
                        )}

                        <div
                            className="card-modern rounded-2xl p-6 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer group"
                            onClick={() => navigate("/field-experts/service-verification")}
                        >
                            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center text-amber-800 group-hover:scale-110 transition-transform shadow-2xs">
                                <GraduationCap size={22} />
                            </div>
                            <div>
                                <span className="font-extrabold text-sm text-gray-900 block group-hover:text-amber-800 transition-colors">Be a Field Expert</span>
                                <span className="text-xs text-gray-500">Provide 1-on-1 advisory calls</span>
                            </div>
                        </div>

                        <div
                            className="card-modern rounded-2xl p-6 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer group"
                            onClick={() => navigate("/events/add-event")}
                        >
                            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center text-amber-800 group-hover:scale-110 transition-transform shadow-2xs">
                                <CalendarDays size={22} />
                            </div>
                            <div>
                                <span className="font-extrabold text-sm text-gray-900 block group-hover:text-amber-800 transition-colors">Host an Event</span>
                                <span className="text-xs text-gray-500">Create and sell event tickets</span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right Desktop Calendar Column */}
                <div className="hidden lg:block w-80 xl:w-96 shrink-0">
                    <CalendarWidget className="sticky top-24" />
                </div>
            </div>
        </div>
    );
}

export default HomePage;