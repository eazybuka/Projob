import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { useServiceProvider, updateBookingStatus } from "@/hooks/use-service-provider.tsx";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-context.tsx";
import { Loader2, PackageOpen, MapPin, Phone, Clock, Calendar, DollarSign, User, MessageSquare, Navigation } from "lucide-react";
import type { Booking } from "../../../interfaces/interfaces.ts";

function ServiceProviderPage() {
    const navigate = useNavigate();
    const { user } = useAuth();

    const providerId = user?.uid || "";

    const {
        incomingBookings,
        upcomingBookings,
        loading,
        error,
        service
    } = useServiceProvider(providerId);

    const [processingBookings, setProcessingBookings] = useState<{ [key: string]: boolean }>({});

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
                                <Loader2 className="h-5 w-5 animate-spin" />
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
                                <Loader2 className="h-5 w-5 animate-spin" />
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
     * Render upcoming booking card
     */
    const renderUpcomingBookingCard = (booking: Booking) => {
        return (
            <Card
                key={booking.id}
                className="cursor-pointer hover:shadow-md transition-shadow"
                onClick={() => navigate(`/bookings/services/${booking.requestId || booking.id}`)}
            >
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
                <Loader2 className="h-8 w-8 animate-spin text-[#E6C34F]" />
            </div>
        );
    }

    // Check verification status
    const isVerified = service?.verified ?? false;
    const hasServices = service?.verifiedServices && service.verifiedServices.length > 0;

    return (
        <div className="w-full">
            <Header
                Title="Services"
                Buttons={
                    !isVerified ? (
                        <Button
                            className="bg-[#E6C34F] px-6 py-5"
                            onClick={() => navigate('/service-provider/service-verification/select-services')}
                        >
                            Verify Now
                        </Button>
                    ) : null
                }
            />

            {/* Show verification prompt if not verified */}
            {!isVerified ? (
                <Card className="my-6">
                    <CardContent className="flex flex-col items-center justify-center py-12 gap-4">
                        <PackageOpen className="h-16 w-16 text-gray-400" />
                        <h2 className="text-xl font-semibold">Verification Required</h2>
                        <p className="text-gray-600 text-center max-w-md">
                            You need to verify your services before you can start receiving bookings.
                            Click the "Verify Now" button above to get started.
                        </p>
                        <Button
                            className="bg-[#E6C34F] mt-4"
                            onClick={() => navigate('/service-provider/service-verification/select-services')}
                        >
                            Start Verification
                        </Button>
                    </CardContent>
                </Card>
            ) : !hasServices ? (
                <Card className="my-6">
                    <CardContent className="flex flex-col items-center justify-center py-12 gap-4">
                        <PackageOpen className="h-16 w-16 text-gray-400" />
                        <h2 className="text-xl font-semibold">No Services Added</h2>
                        <p className="text-gray-600 text-center max-w-md">
                            You haven't added any services yet. Add services to start receiving bookings.
                        </p>
                        <Button
                            className="bg-[#E6C34F] mt-4"
                            onClick={() => navigate('/service-provider/service-verification/select-services')}
                        >
                            Add Services
                        </Button>
                    </CardContent>
                </Card>
            ) : (
                // Verified and has services - Show dashboard
                <>
                    {/* Stats Cards */}
                    <div className="grid lg:grid-cols-4 md:grid-cols-3 grid-cols-1 gap-3">
                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Verified Services</h1>
                                <p className="text-2xl text-start">{service?.verifiedServices?.length || 0}</p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Amount Earned</h1>
                                <p className="text-2xl text-start">₦{service?.amountEarned?.toLocaleString() || 0}</p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Upcoming Bookings</h1>
                                <p className="text-2xl text-start">{upcomingBookings.length}</p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Completed Bookings</h1>
                                <p className="text-2xl text-start">{service?.completedBookingsCount || 0}</p>
                            </CardContent>
                        </Card>
                    </div>

                    <Button
                        className="bg-[#E6C34F] px-6 py-5 flex my-6"
                        onClick={() => navigate('/service-provider/service-verification/select-services')}
                    >
                        Add service
                    </Button>

                    {/* Bookings Section */}
                    <div className="w-full flex lg:flex-row flex-col gap-6 justify-between items-start py-10">
                        {/* Incoming Bookings */}
                        <div className="w-full lg:flex-[2]">
                            <div className="flex items-center justify-between mb-4">
                                <h1 className="text-lg font-semibold">
                                    Incoming Bookings ({incomingBookings.length})
                                </h1>
                            </div>

                            {incomingBookings.length === 0 ? (
                                <Card>
                                    <CardContent className="flex flex-col items-center justify-center py-12">
                                        <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                                        <p className="text-gray-600">No incoming bookings</p>
                                        <p className="text-sm text-gray-500 mt-1">
                                            New booking requests will appear here
                                        </p>
                                    </CardContent>
                                </Card>
                            ) : (
                                <div className="flex flex-col gap-4">
                                    {incomingBookings.map(booking => renderIncomingBookingCard(booking))}
                                </div>
                            )}
                        </div>

                        {/* Upcoming Bookings */}
                        <div className="w-full lg:flex-1">
                            <div className="flex items-center justify-between mb-4">
                                <h1 className="text-lg font-semibold">
                                    Upcoming Bookings ({upcomingBookings.length})
                                </h1>
                                {upcomingBookings.length > 0 && (
                                    <Button
                                        variant="link"
                                        className="text-[#E6C34F]"
                                        onClick={() => navigate('/bookings')}
                                    >
                                        View all
                                    </Button>
                                )}
                            </div>

                            {upcomingBookings.length === 0 ? (
                                <Card>
                                    <CardContent className="flex flex-col items-center justify-center py-12">
                                        <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                                        <p className="text-gray-600 text-sm">No upcoming bookings</p>
                                    </CardContent>
                                </Card>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {upcomingBookings.slice(0, 5).map(booking => renderUpcomingBookingCard(booking))}
                                </div>
                            )}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

export default ServiceProviderPage;