import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { useServiceProvider, updateBookingStatus } from "@/hooks/use-service-provider.tsx";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";
import {
    PackageOpen,
    MapPin,
    Phone,
    Clock,
    Calendar,
    DollarSign,
    User,
    MessageSquare,
    Navigation,
    CalendarDays,
    BriefcaseBusiness,
    CheckCircle2,
    Plus
} from "lucide-react";
import type { Booking } from "../../../interfaces/interfaces.ts";
import type { Order } from "@/pages/bookings/bookings.tsx";
import { ServicesCalendar, type ScheduledService } from "@/components/services-calendar.tsx";

// Friendly labels for the calendar summary, mirroring the order detail page.
const ORDER_STATUS_LABEL: Record<string, string> = {
    confirmed: "Confirmed",
    provider_en_route: "En Route",
    service_started: "In Progress",
    completed: "Completed",
    approved: "Approved",
};

// Resolve the day an order is due: prefer the dueDate timestamp, fall back to the
// preferred-date string the client picked at booking time.
const resolveOrderDate = (order: Order): Date | null => {
    if (order.dueDate && typeof (order.dueDate as any).toDate === "function") {
        return (order.dueDate as any).toDate();
    }
    if (order.preferredDate) {
        const d = new Date(order.preferredDate);
        if (!isNaN(d.getTime())) return d;
    }
    return null;
};

// Millis of a Firestore Timestamp, tolerant of the plain { seconds } shape.
const timestampToMillis = (ts: any): number | null => {
    if (!ts) return null;
    if (typeof ts.toMillis === "function") return ts.toMillis();
    if (typeof ts.seconds === "number") return ts.seconds * 1000;
    return null;
};

function ServiceProviderPage() {
    const navigate = useNavigate();
    const { user } = useAuth();

    const providerId = user?.uid || "";

    const {
        incomingBookings,
        awaitingPaymentBookings,
        upcomingOrders,
        loading,
        error,
        service
    } = useServiceProvider(providerId);

    const [processingBookings, setProcessingBookings] = useState<{ [key: string]: boolean }>({});
    const [userDoc, setUserDoc] = useState<any>(null);

    // Tick on a clock so an incoming card whose expiresAt has passed disappears the
    // instant it expires, not only when the next Firestore write re-runs the query.
    const [nowMs, setNowMs] = useState(Date.now());
    useEffect(() => {
        const id = setInterval(() => setNowMs(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);

    useEffect(() => {
        if (!providerId) return;

        const unsubscribe = onSnapshot(doc(db, 'users', providerId), (snap) => {
            if (snap.exists()) {
                setUserDoc(snap.data());
            }
        });

        return () => unsubscribe();
    }, [providerId]);

    const liveIncomingBookings = incomingBookings.filter((b) => {
        const expMs = timestampToMillis(b.expiresAt);
        return expMs === null || expMs > nowMs;
    });

    // Map paid, confirmed jobs into the generic shape the calendar consumes. Only
    // orders with a resolvable date land on the calendar.
    const scheduledServices: ScheduledService[] = upcomingOrders
        .map((order): ScheduledService | null => {
            const date = resolveOrderDate(order);
            if (!date) return null;
            return {
                id: order.id,
                date,
                title: order.service?.subServiceName || order.service?.serviceName || "Service",
                clientName: order.userName,
                time: order.preferredTime,
                amount: order.totalAmount,
                status: order.orderStatus,
                statusLabel: ORDER_STATUS_LABEL[order.orderStatus] || order.orderStatus,
            };
        })
        .filter((s): s is ScheduledService => s !== null);

    /**
     * Handle accepting a booking
     * Updates status in Firestore subcollection which triggers cloud function
     */
    const handleAcceptBooking = async (booking: Booking) => {
        if (!providerId) {
            toast.error("Provider ID not found");
            return;
        }

        try {
            setProcessingBookings(prev => ({ ...prev, [booking.id]: true }));

            // Update booking status to 'accepted'
            // This will trigger the notifyUserOnAcceptance cloud function
            await updateBookingStatus(providerId, booking.id, 'accepted');

            toast.success(
                `Booking accepted! ${booking.clientName} will be notified.`,
                {
                    description: `Service: ${booking.serviceRequired}`,
                }
            );
        } catch (error: any) {
            console.error('Error accepting booking:', error);
            toast.error(
                "Failed to accept booking",
                {
                    description: error?.message || "Please try again"
                }
            );
        } finally {
            setProcessingBookings(prev => ({ ...prev, [booking.id]: false }));
        }
    };

    /**
     * Handle declining a booking
     * Updates status in Firestore subcollection
     */
    const handleDeclineBooking = async (booking: Booking) => {
        if (!providerId) {
            toast.error("Provider ID not found");
            return;
        }

        try {
            setProcessingBookings(prev => ({ ...prev, [booking.id]: true }));

            // Update booking status to 'declined'
            await updateBookingStatus(providerId, booking.id, 'declined');

            toast.success(
                "Booking declined",
                {
                    description: `${booking.clientName}'s request has been declined`
                }
            );
        } catch (error: any) {
            console.error('Error declining booking:', error);
            toast.error(
                "Failed to decline booking",
                {
                    description: error?.message || "Please try again"
                }
            );
        } finally {
            setProcessingBookings(prev => ({ ...prev, [booking.id]: false }));
        }
    };

    /**
     * Render booking card with all details - ENHANCED MODERN DESIGN
     */
    const renderIncomingBookingCard = (booking: Booking) => {
        const isProcessing = processingBookings[booking.id];

        return (
            <Card
                key={booking.id}
                className="group relative overflow-hidden border-l-4 border-l-[#E6C34F] hover:shadow-2xl transition-all duration-300 hover:-translate-y-1 bg-gradient-to-br from-white via-amber-50/20 to-white"
            >
                {/* Animated gradient overlay */}
                <div className="absolute inset-0 bg-gradient-to-br from-[#E6C34F]/5 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

                <CardContent className="relative p-6">
                    {/* Header - Client Info */}
                    <div className="flex items-start justify-between mb-6">
                        <div className="flex items-center gap-4">
                            <div className="relative">
                                <div className="rounded-full overflow-hidden w-16 h-16 ring-4 ring-[#E6C34F]/20 group-hover:ring-[#E6C34F]/40 transition-all duration-300 shadow-lg">
                                    <img
                                        src={booking.clientImage || 'https://placehold.co/64x64'}
                                        alt={booking.clientName}
                                        className="object-cover w-full h-full"
                                    />
                                </div>
                                <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-gradient-to-br from-green-400 to-green-600 rounded-full border-3 border-white shadow-md flex items-center justify-center">
                                    <User className="w-3 h-3 text-white" />
                                </div>
                            </div>
                            <div>
                                <p className="font-bold text-xl text-gray-900 mb-1 group-hover:text-[#d4b047] transition-colors">
                                    {booking.clientName}
                                </p>
                                <div className="inline-flex items-center gap-2">
                                    <span className="text-sm font-semibold text-[#E6C34F] bg-[#E6C34F]/10 px-3 py-1 rounded-full border border-[#E6C34F]/20">
                                        {booking.serviceRequired}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <div className="inline-flex items-center gap-2 bg-gradient-to-br from-blue-50 to-blue-100 text-blue-700 px-4 py-2 rounded-xl text-sm font-bold shadow-sm border border-blue-200/50">
                            <Clock className="w-4 h-4" />
                            {booking.duration}
                        </div>
                    </div>

                    {/* Info Grid */}
                    <div className="grid grid-cols-2 gap-4 mb-6">
                        {/* Date & Time Card */}
                        <div className="bg-gradient-to-br from-purple-50 via-purple-50 to-purple-100/50 rounded-2xl p-4 border border-purple-200/50 shadow-sm hover:shadow-md transition-shadow">
                            <div className="flex items-center gap-2 text-purple-700 mb-2">
                                <div className="w-8 h-8 bg-purple-200/50 rounded-lg flex items-center justify-center">
                                    <Calendar className="w-4 h-4" />
                                </div>
                                <span className="text-xs font-bold uppercase tracking-wide">Date & Time</span>
                            </div>
                            <p className="font-bold text-gray-900 text-lg mb-1">{booking.date}</p>
                            <div className="flex items-center gap-2 text-purple-600">
                                <Clock className="w-3.5 h-3.5" />
                                <span className="text-sm font-semibold">{booking.time}</span>
                            </div>
                        </div>

                        {/* Amount Card */}
                        <div className="bg-gradient-to-br from-green-50 via-green-50 to-green-100/50 rounded-2xl p-4 border border-green-200/50 shadow-sm hover:shadow-md transition-shadow">
                            <div className="flex items-center gap-2 text-green-700 mb-2">
                                <div className="w-8 h-8 bg-green-200/50 rounded-lg flex items-center justify-center">
                                    <DollarSign className="w-4 h-4" />
                                </div>
                                <span className="text-xs font-bold uppercase tracking-wide">Total Amount</span>
                            </div>
                            <p className="font-bold text-2xl text-green-700 tracking-tight">
                                ₦{booking.totalAmount.toLocaleString()}
                            </p>
                        </div>
                    </div>

                    {/* Contact & Location Info */}
                    <div className="space-y-3 mb-6 bg-gradient-to-br from-gray-50 to-gray-100/30 rounded-2xl p-5 border border-gray-200/50">
                        {/* Address */}
                        <div className="flex items-start gap-3 group/item">
                            <div className="flex-shrink-0 w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center group-hover/item:bg-blue-200 transition-colors shadow-sm">
                                <MapPin className="w-4 h-4 text-blue-600" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <p className="text-xs text-gray-500 font-semibold uppercase tracking-wide mb-1">Location</p>
                                <p className="text-sm text-gray-900 leading-relaxed font-medium">
                                    {booking.userAddress || 'Address not provided'}
                                </p>
                            </div>
                        </div>

                        {/* Phone */}
                        <div className="flex items-center gap-3 group/item">
                            <div className="flex-shrink-0 w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center group-hover/item:bg-green-200 transition-colors shadow-sm">
                                <Phone className="w-4 h-4 text-green-600" />
                            </div>
                            <div className="flex-1">
                                <p className="text-xs text-gray-500 font-semibold uppercase tracking-wide mb-1">Contact</p>
                                <p className="text-sm font-bold text-gray-900">{booking.userPhone}</p>
                            </div>
                        </div>

                        {/* Distance */}
                        {booking.distance > 0 && (
                            <div className="flex items-center gap-3 group/item">
                                <div className="flex-shrink-0 w-10 h-10 bg-orange-100 rounded-xl flex items-center justify-center group-hover/item:bg-orange-200 transition-colors shadow-sm">
                                    <Navigation className="w-4 h-4 text-orange-600" />
                                </div>
                                <div className="flex-1">
                                    <p className="text-xs text-gray-500 font-semibold uppercase tracking-wide mb-1">Distance</p>
                                    <p className="text-sm font-bold text-gray-900">
                                        {booking.distance.toFixed(1)} km away
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Additional Notes */}
                    {booking.additionalNotes && (
                        <div className="mb-6 bg-gradient-to-r from-amber-50 to-yellow-50 border-l-4 border-amber-400 rounded-r-xl p-4 shadow-sm">
                            <div className="flex items-center gap-2 text-amber-800 mb-2">
                                <MessageSquare className="w-4 h-4" />
                                <span className="text-xs font-bold uppercase tracking-wide">Special Notes</span>
                            </div>
                            <p className="text-sm text-gray-700 leading-relaxed italic font-medium">
                                "{booking.additionalNotes}"
                            </p>
                        </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex gap-3">
                        <Button
                            variant="outline"
                            className="flex-1 border-2 border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 hover:text-red-700 font-bold transition-all duration-200 h-12 rounded-xl shadow-sm hover:shadow-md"
                            onClick={() => handleDeclineBooking(booking)}
                            disabled={isProcessing}
                        >
                            {isProcessing ? (
                                <MiniSpinner size="sm" />
                            ) : (
                                'Decline'
                            )}
                        </Button>
                        <Button
                            className="flex-1 bg-gradient-to-r from-[#E6C34F] via-[#E6C34F] to-[#d4b047] hover:from-[#d4b047] hover:via-[#d4b047] hover:to-[#c29f3a] text-gray-900 font-bold shadow-lg hover:shadow-xl transition-all duration-200 h-12 rounded-xl"
                            onClick={() => handleAcceptBooking(booking)}
                            disabled={isProcessing}
                        >
                            {isProcessing ? (
                                <MiniSpinner size="sm" />
                            ) : (
                                'Accept Booking'
                            )}
                        </Button>
                    </div>
                </CardContent>
            </Card>
        );
    };

    /**
     * Render upcoming (paid) order card. Sourced from the orders collection, so the
     * card navigates to the order's own id, which the details route loads.
     */
    const renderUpcomingOrderCard = (order: Order) => {
        return (
            <Card
                key={order.id}
                className="cursor-pointer hover:shadow-md transition-shadow"
                onClick={() => navigate(`/bookings/services/${order.id}`)}
            >
                <CardContent className="p-4">
                    <div className="flex items-center gap-3">
                        <div className="rounded-full overflow-hidden w-10 h-10">
                            <img
                                src={(order as any).userProfileImage || 'https://placehold.co/40x40'}
                                alt={order.userName}
                                className="object-cover w-full h-full"
                            />
                        </div>
                        <div className="flex-1">
                            <p className="font-medium">{order.userName}</p>
                            <p className="text-sm text-gray-600">{order.service?.subServiceName || 'Service'}</p>
                            <div className="flex justify-between items-center mt-2 text-xs text-gray-500">
                                <span>{order.preferredDate}</span>
                                <span className="font-medium">{order.preferredTime}</span>
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>
        );
    };

    /**
     * Render a read-only "Awaiting payment" card: this provider accepted, but the
     * user has not paid yet. No navigation and no actions — it just confirms the
     * acceptance took effect while it waits to become a paid order.
     */
    const renderAwaitingPaymentCard = (booking: Booking) => {
        return (
            <Card key={booking.id} className="border-l-4 border-l-amber-400">
                <CardContent className="p-4">
                    <div className="flex items-center gap-3">
                        <div className="rounded-full overflow-hidden w-10 h-10">
                            <img
                                src={booking.clientImage || 'https://placehold.co/40x40'}
                                alt={booking.clientName}
                                className="object-cover w-full h-full"
                            />
                        </div>
                        <div className="flex-1">
                            <p className="font-medium">{booking.clientName}</p>
                            <p className="text-sm text-gray-600">{booking.serviceRequired}</p>
                            <div className="flex justify-between items-center mt-2 text-xs text-gray-500">
                                <span>{booking.date}</span>
                                <span className="font-medium">{booking.time}</span>
                            </div>
                        </div>
                        <span className="text-xs font-semibold text-amber-700 bg-amber-100 px-2 py-1 rounded-full whitespace-nowrap">
                            Awaiting payment
                        </span>
                    </div>
                </CardContent>
            </Card>
        );
    };

    // Show error toast if there's an error
    if (error) {
        toast.error("Error loading data", {
            description: error
        });
    }

    // Loading state
    if (loading) {
        return (
            <div className="w-full flex items-center justify-center min-h-screen">
                <BrandLoader size="md" message="Loading bookings..." />
            </div>
        );
    }

    // Check verification status from both service and user documents
    const isVerified = Boolean(service?.verified || userDoc?.verified || userDoc?.isVerified) ?? false;
    const hasServices = service?.verifiedServices && service.verifiedServices.length > 0;
    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12">
            <Header
                Title="Services Management"
                Buttons={
                    !isVerified ? (
                        <Button
                            className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold px-5 py-2.5 rounded-xl shadow-xs text-xs sm:text-sm cursor-pointer"
                            onClick={() => navigate('/service-provider/service-verification/select-services')}
                        >
                            Verify Now
                        </Button>
                    ) : null
                }
            />

            {/* Show verification prompt if not verified */}
            {!isVerified ? (
                <div className="card-modern rounded-2xl my-6 p-8 sm:p-12 text-center border-dashed border-2 border-amber-300/80 bg-gradient-to-r from-amber-50/60 to-yellow-50/40">
                    <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-4 shadow-2xs">
                        <PackageOpen className="h-7 w-7 text-amber-600" />
                    </div>
                    <h2 className="text-xl font-extrabold text-gray-900">Verification Required</h2>
                    <p className="text-sm text-gray-600 text-center max-w-md mx-auto mt-2">
                        You need to verify your identity and service categories before clients can discover your profile and book appointments.
                    </p>
                    <Button
                        className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold mt-5 rounded-xl px-6 py-2.5 shadow-xs cursor-pointer"
                        onClick={() => navigate('/service-provider/service-verification/select-services')}
                    >
                        Start Verification
                    </Button>
                </div>
            ) : !hasServices ? (
                <div className="card-modern rounded-2xl my-6 p-8 sm:p-12 text-center border-dashed border-2 border-slate-200/80">
                    <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-4 shadow-2xs">
                        <PackageOpen className="h-7 w-7 text-amber-600" />
                    </div>
                    <h2 className="text-xl font-extrabold text-gray-900">No Services Added Yet</h2>
                    <p className="text-sm text-gray-600 text-center max-w-md mx-auto mt-2">
                        You haven't added any services yet. Set your categories, rates, and availability to start receiving job leads.
                    </p>
                    <Button
                        className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold mt-5 rounded-xl px-6 py-2.5 shadow-xs cursor-pointer"
                        onClick={() => navigate('/service-provider/service-verification/select-services')}
                    >
                        Add Services
                    </Button>
                </div>
            ) : (
                // Verified and has services - Show dashboard
                <>
                    {/* Modern Stats Cards */}
                    <div className="grid lg:grid-cols-4 md:grid-cols-2 grid-cols-1 gap-4 my-6">
                        <div className="card-modern rounded-2xl p-5 flex flex-col justify-between">
                            <div className="flex items-center justify-between">
                                <h3 className="text-xs font-semibold text-gray-500 text-start">Verified Services</h3>
                                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shadow-2xs">
                                    <BriefcaseBusiness className="w-4.5 h-4.5" />
                                </div>
                            </div>
                            <div className="mt-3 text-start">
                                <p className="text-2xl sm:text-3xl font-extrabold text-gray-900">{service?.verifiedServices?.length || 0}</p>
                                <span className="text-[11px] font-semibold text-amber-700 mt-1 block">Active catalog listings</span>
                            </div>
                        </div>

                        <div className="card-modern rounded-2xl p-5 flex flex-col justify-between">
                            <div className="flex items-center justify-between">
                                <h3 className="text-xs font-semibold text-gray-500 text-start">Amount Earned</h3>
                                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-2xs">
                                    <DollarSign className="w-4.5 h-4.5" />
                                </div>
                            </div>
                            <div className="mt-3 text-start">
                                <p className="text-2xl sm:text-3xl font-extrabold text-gray-900">₦{service?.amountEarned?.toLocaleString() || 0}</p>
                                <span className="text-[11px] font-semibold text-emerald-700 mt-1 block">Total payouts settled</span>
                            </div>
                        </div>

                        <div className="card-modern rounded-2xl p-5 flex flex-col justify-between">
                            <div className="flex items-center justify-between">
                                <h3 className="text-xs font-semibold text-gray-500 text-start">Upcoming Bookings</h3>
                                <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shadow-2xs">
                                    <Clock className="w-4.5 h-4.5" />
                                </div>
                            </div>
                            <div className="mt-3 text-start">
                                <p className="text-2xl sm:text-3xl font-extrabold text-gray-900">{upcomingOrders.length}</p>
                                <span className="text-[11px] font-semibold text-blue-700 mt-1 block">Confirmed client jobs</span>
                            </div>
                        </div>

                        <div className="card-modern rounded-2xl p-5 flex flex-col justify-between">
                            <div className="flex items-center justify-between">
                                <h3 className="text-xs font-semibold text-gray-500 text-start">Completed Bookings</h3>
                                <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shadow-2xs">
                                    <CheckCircle2 className="w-4.5 h-4.5" />
                                </div>
                            </div>
                            <div className="mt-3 text-start">
                                <p className="text-2xl sm:text-3xl font-extrabold text-gray-900">{service?.completedBookingsCount || 0}</p>
                                <span className="text-[11px] font-semibold text-violet-700 mt-1 block">Successfully delivered</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center justify-between my-6">
                        <Button
                            className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold px-5 py-2.5 rounded-xl shadow-xs text-xs sm:text-sm flex items-center gap-2 cursor-pointer"
                            onClick={() => navigate('/service-provider/service-verification/select-services')}
                        >
                            <Plus className="w-4 h-4" />
                            <span>Add New Service</span>
                        </Button>
                    </div>

                    {/* Service Schedule — calendar of upcoming, confirmed jobs */}
                    <div className="card-modern rounded-2xl my-6 w-fit max-w-full border border-slate-200/90 shadow-sm transition-all hover:shadow-md">
                        <div className="p-6">
                            <div className="flex items-start gap-3 mb-6 text-left">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-yellow-500 shadow-2xs">
                                    <CalendarDays className="h-5 w-5 text-gray-950" />
                                </div>
                                <div className="text-left">
                                    <h2 className="text-lg font-extrabold text-gray-900 text-left">Service Schedule</h2>
                                    <p className="text-xs text-gray-500 text-left max-w-xs">
                                        Days you have scheduled bookings. Click a date to jump to its jobs.
                                    </p>
                                </div>
                            </div>

                            {scheduledServices.length === 0 ? (
                                <div className="flex flex-col items-start justify-center py-8 text-left">
                                    <CalendarDays className="h-10 w-10 text-gray-300 mb-2" />
                                    <p className="text-sm font-semibold text-gray-700">No scheduled services yet</p>
                                    <p className="text-xs text-gray-500 mt-0.5">
                                        Confirmed bookings will show up on this calendar
                                    </p>
                                </div>
                            ) : (
                                <ServicesCalendar
                                    services={scheduledServices}
                                    onSelectService={(s) => navigate(`/bookings/services/${s.id}`)}
                                    onSelectDay={(date) => {
                                        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
                                        navigate(`/bookings?date=${key}`);
                                    }}
                                />
                            )}
                        </div>
                    </div>

                    {/* Bookings Section */}
                    <div className="w-full flex lg:flex-row flex-col gap-6 justify-between items-start py-8">
                        {/* Incoming Bookings */}
                        <div className="w-full lg:flex-[2]">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-lg font-extrabold text-gray-900">
                                    Incoming Bookings ({liveIncomingBookings.length})
                                </h3>
                            </div>

                            {liveIncomingBookings.length === 0 ? (
                                <div className="card-modern rounded-2xl p-8 text-center border-dashed border-2 border-slate-200/80">
                                    <PackageOpen className="h-10 w-10 text-gray-400 mx-auto mb-2" />
                                    <p className="text-sm font-bold text-gray-800">No incoming bookings</p>
                                    <p className="text-xs text-gray-500 mt-1">
                                        New booking requests from nearby clients will appear here
                                    </p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-4">
                                    {liveIncomingBookings.map(booking => renderIncomingBookingCard(booking))}
                                </div>
                            )}
                        </div>

                        {/* Awaiting payment + Upcoming (paid) */}
                        <div className="w-full lg:flex-1 flex flex-col gap-8">
                            {/* Awaiting payment */}
                            {awaitingPaymentBookings.length > 0 && (
                                <div>
                                    <div className="flex items-center justify-between mb-4">
                                        <h3 className="text-lg font-extrabold text-gray-900">
                                            Awaiting Payment ({awaitingPaymentBookings.length})
                                        </h3>
                                    </div>
                                    <div className="flex flex-col gap-3">
                                        {awaitingPaymentBookings.map(booking => renderAwaitingPaymentCard(booking))}
                                    </div>
                                </div>
                            )}

                            {/* Upcoming Bookings */}
                            <div>
                                <div className="flex items-center justify-between mb-4">
                                    <h3 className="text-lg font-extrabold text-gray-900">
                                        Upcoming Bookings ({upcomingOrders.length})
                                    </h3>
                                    {upcomingOrders.length > 0 && (
                                        <Button
                                            variant="link"
                                            className="text-amber-700 hover:text-amber-800 text-xs font-bold p-0 h-auto"
                                            onClick={() => navigate('/bookings')}
                                        >
                                            View all &rarr;
                                        </Button>
                                    )}
                                </div>

                                {upcomingOrders.length === 0 ? (
                                    <div className="card-modern rounded-2xl p-8 text-center border-dashed border-2 border-slate-200/80">
                                        <PackageOpen className="h-10 w-10 text-gray-400 mx-auto mb-2" />
                                        <p className="text-sm font-bold text-gray-800">No upcoming bookings</p>
                                        <p className="text-xs text-gray-500 mt-0.5">Paid orders will appear here</p>
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-3">
                                        {upcomingOrders.slice(0, 5).map(order => renderUpcomingOrderCard(order))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

export default ServiceProviderPage;