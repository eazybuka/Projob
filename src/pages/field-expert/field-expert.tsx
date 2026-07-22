// src/pages/field-expert/FieldExpertPage.tsx

import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Calendar } from "@/components/ui/calendar.tsx";
import { useAuth } from "@/context/auth-context.tsx";
import {useFieldExpert ,  updateConsultationStatus } from "@/hooks/use-field-expert.tsx"
import { toast } from "sonner";
import {
    Loader2,
    PackageOpen,
    User,
    Mail,
    MessageSquare,
    Target,
    BookOpen,
    Clock,
    Sparkles,
    ChevronRight,
} from "lucide-react";
import type { ConsultationBooking } from "../../../interfaces/interfaces.ts";

function FieldExpertPage() {
    const navigate = useNavigate();
    const { user } = useAuth();

    const expertId = user?.uid || "";

    const {
        fieldExpert,
        incomingConsultations,
        upcomingConsultations,
        loading,
        error,
    } = useFieldExpert(expertId);

    const [processingConsultations, setProcessingConsultations] = useState<{
        [key: string]: boolean;
    }>({});

    const [date, setDate] = useState<Date | undefined>(new Date());

    // ─── Accept ────────────────────────────────────────────────────────────────
    const handleAcceptConsultation = async (booking: ConsultationBooking) => {
        if (!expertId) {
            toast.error("Expert ID not found");
            return;
        }

        try {
            setProcessingConsultations((prev) => ({ ...prev, [booking.id]: true }));

            // Updates users/{expertId}/incomingConsultations/{requestId} → "accepted"
            // This triggers the notifyUserOnExpertAcceptance cloud function
            await updateConsultationStatus(expertId, booking.id, "accepted");

            toast.success(`Request accepted! ${booking.userName} will be notified.`, {
                description: `Category: ${booking.category}`,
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

    // ─── Decline ───────────────────────────────────────────────────────────────
    const handleDeclineConsultation = async (booking: ConsultationBooking) => {
        if (!expertId) {
            toast.error("Expert ID not found");
            return;
        }

        try {
            setProcessingConsultations((prev) => ({ ...prev, [booking.id]: true }));

            await updateConsultationStatus(expertId, booking.id, "declined");

            toast.success("Request declined", {
                description: `${booking.userName}'s request has been declined`,
            });
        } catch (err: any) {
            console.error("Error declining consultation:", err);
            toast.error("Failed to decline request", {
                description: err?.message || "Please try again",
            });
        } finally {
            setProcessingConsultations((prev) => ({ ...prev, [booking.id]: false }));
        }
    };

    // ─── Incoming consultation card ────────────────────────────────────────────
    const renderIncomingConsultationCard = (booking: ConsultationBooking) => {
        const isProcessing = processingConsultations[booking.id];
        const prefs = booking.preferences || {};



        return (
            <Card
                key={booking.id}
                className="group relative overflow-hidden border-l-4 border-l-[#E6C34F] hover:shadow-2xl transition-all duration-300 hover:-translate-y-1 bg-gradient-to-br from-white via-amber-50/20 to-white"
            >
                {/* Hover overlay */}
                <div className="absolute inset-0 bg-gradient-to-br from-[#E6C34F]/5 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

                <CardContent className="relative p-6">
                    {/* Header — client info */}
                    <div className="flex items-start justify-between mb-5">
                        <div className="flex items-center gap-4">
                            <div className="relative">
                                <div className="rounded-full overflow-hidden w-16 h-16 ring-4 ring-[#E6C34F]/20 group-hover:ring-[#E6C34F]/40 transition-all duration-300 shadow-lg bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center">
                                    {booking.userProfileImage ? (
                                        <img
                                            src={booking.userProfileImage}
                                            alt={booking.userName}
                                            className="object-cover w-full h-full"
                                        />
                                    ) : (
                                        <User className="w-7 h-7 text-amber-600" />
                                    )}
                                </div>
                                <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-gradient-to-br from-green-400 to-green-600 rounded-full border-2 border-white shadow-md flex items-center justify-center">
                                    <Sparkles className="w-3 h-3 text-white" />
                                </div>
                            </div>

                            <div>
                                <p className="font-bold text-xl text-gray-900 mb-1 group-hover:text-[#d4b047] transition-colors">
                                    {booking.userName || "Unknown User"}
                                </p>
                                <span className="text-sm font-semibold text-[#E6C34F] bg-[#E6C34F]/10 px-3 py-1 rounded-full border border-[#E6C34F]/20">
                                    {booking.category || booking.expertiseType}
                                </span>
                            </div>
                        </div>

                        {/* New badge */}
                        <div className="inline-flex items-center gap-1.5 bg-gradient-to-br from-blue-50 to-blue-100 text-blue-700 px-3 py-1.5 rounded-xl text-xs font-bold shadow-sm border border-blue-200/50">
                            <Clock className="w-3.5 h-3.5" />
                            New Request
                        </div>
                    </div>

                    {/* Contact row */}
                    <div className="space-y-2.5 mb-5 bg-gradient-to-br from-gray-50 to-gray-100/30 rounded-2xl p-4 border border-gray-200/50">
                        {booking.userEmail && (
                            <div className="flex items-center gap-3">
                                <div className="flex-shrink-0 w-9 h-9 bg-blue-100 rounded-xl flex items-center justify-center shadow-sm">
                                    <Mail className="w-4 h-4 text-blue-600" />
                                </div>
                                <div>
                                    <p className="text-xs text-gray-500 font-semibold uppercase tracking-wide">
                                        Email
                                    </p>
                                    <p className="text-sm font-medium text-gray-900">
                                        {booking.userEmail}
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* Expertise type */}
                        <div className="flex items-center gap-3">
                            <div className="flex-shrink-0 w-9 h-9 bg-amber-100 rounded-xl flex items-center justify-center shadow-sm">
                                <BookOpen className="w-4 h-4 text-amber-600" />
                            </div>
                            <div>
                                <p className="text-xs text-gray-500 font-semibold uppercase tracking-wide">
                                    Looking For
                                </p>
                                <p className="text-sm font-medium text-gray-900">
                                    {booking.expertiseType} Expert
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Preferences grid */}
                    {Object.keys(prefs).length > 0 && (
                        <div className="mb-5">
                            <div className="flex items-center gap-2 mb-3">
                                <Target className="w-4 h-4 text-[#E6C34F]" />
                                <p className="text-xs font-bold uppercase tracking-wide text-gray-700">
                                    Client Preferences
                                </p>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                {prefs.goal && (
                                    <div className="bg-purple-50 border border-purple-100 rounded-xl p-3">
                                        <p className="text-xs text-purple-500 font-semibold uppercase tracking-wide mb-0.5">
                                            Goal
                                        </p>
                                        <p className="text-sm font-semibold text-gray-800 leading-tight">
                                            {prefs.goal}
                                        </p>
                                    </div>
                                )}
                                {prefs.experience && (
                                    <div className="bg-green-50 border border-green-100 rounded-xl p-3">
                                        <p className="text-xs text-green-500 font-semibold uppercase tracking-wide mb-0.5">
                                            Experience
                                        </p>
                                        <p className="text-sm font-semibold text-gray-800 leading-tight">
                                            {prefs.experience}
                                        </p>
                                    </div>
                                )}
                                {prefs.budget && (
                                    <div className="bg-blue-50 border border-blue-100 rounded-xl p-3">
                                        <p className="text-xs text-blue-500 font-semibold uppercase tracking-wide mb-0.5">
                                            Budget
                                        </p>
                                        <p className="text-sm font-semibold text-gray-800 leading-tight">
                                            {prefs.budget}
                                        </p>
                                    </div>
                                )}
                                {prefs.availability && (
                                    <div className="bg-orange-50 border border-orange-100 rounded-xl p-3">
                                        <p className="text-xs text-orange-500 font-semibold uppercase tracking-wide mb-0.5">
                                            Availability
                                        </p>
                                        <p className="text-sm font-semibold text-gray-800 leading-tight">
                                            {prefs.availability}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Additional notes */}
                    {booking.additionalNotes && (
                        <div className="mb-5 bg-gradient-to-r from-amber-50 to-yellow-50 border-l-4 border-amber-400 rounded-r-xl p-4 shadow-sm">
                            <div className="flex items-center gap-2 text-amber-800 mb-1.5">
                                <MessageSquare className="w-4 h-4" />
                                <span className="text-xs font-bold uppercase tracking-wide">
                                    Additional Notes
                                </span>
                            </div>
                            <p className="text-sm text-gray-700 leading-relaxed italic font-medium">
                                "{booking.additionalNotes}"
                            </p>
                        </div>
                    )}

                    {/* Action buttons */}
                    <div className="flex gap-3">
                        <Button
                            variant="outline"
                            className="flex-1 border-2 border-red-200 text-red-600 hover:bg-red-50 hover:border-red-300 hover:text-red-700 font-bold transition-all duration-200 h-12 rounded-xl shadow-sm hover:shadow-md"
                            onClick={() => handleDeclineConsultation(booking)}
                            disabled={isProcessing}
                        >
                            {isProcessing ? (
                                <Loader2 className="h-5 w-5 animate-spin" />
                            ) : (
                                "Decline"
                            )}
                        </Button>
                        <Button
                            className="flex-1 bg-gradient-to-r from-[#E6C34F] via-[#E6C34F] to-[#d4b047] hover:from-[#d4b047] hover:via-[#d4b047] hover:to-[#c29f3a] text-gray-900 font-bold shadow-lg hover:shadow-xl transition-all duration-200 h-12 rounded-xl"
                            onClick={() => handleAcceptConsultation(booking)}
                            disabled={isProcessing}
                        >
                            {isProcessing ? (
                                <Loader2 className="h-5 w-5 animate-spin" />
                            ) : (
                                "Accept Request"
                            )}
                        </Button>
                    </div>
                </CardContent>
            </Card>
        );
    };

    // ─── Upcoming consultation card ────────────────────────────────────────────
    const renderUpcomingConsultationCard = (booking: ConsultationBooking) => {
        return (
            <Card
                key={booking.id}
                className="cursor-pointer hover:shadow-md transition-shadow"
                onClick={() =>
                    navigate(`/bookings/consultations/${booking.requestId || booking.id}`)
                }
            >
                <CardContent className="p-4">
                    <div className="flex items-center gap-3">
                        <div className="rounded-full overflow-hidden w-10 h-10 bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center flex-shrink-0">
                            {booking.userProfileImage ? (
                                <img
                                    src={booking.userProfileImage}
                                    alt={booking.userName}
                                    className="object-cover w-full h-full"
                                />
                            ) : (
                                <User className="w-5 h-5 text-amber-600" />
                            )}
                        </div>
                        <div className="flex-1">
                            <p className="font-medium">{booking.userName}</p>
                            <p className="text-sm text-gray-600">{booking.category}</p>
                            <div className="flex justify-between items-center mt-1">
                                <span className="text-xs text-gray-400">
                                    {booking.preferences?.availability || "Flexible"}
                                </span>
                                <ChevronRight className="w-4 h-4 text-gray-400" />
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>
        );
    };

    // ─── Guards ────────────────────────────────────────────────────────────────
    if (error) {
        toast.error(error);
    }

    if (loading) {
        return (
            <div className="w-full flex items-center justify-center min-h-screen">
                <Loader2 className="h-8 w-8 animate-spin text-[#E6C34F]" />
            </div>
        );
    }

    const isVerified = fieldExpert?.verified ?? false;
    const hasServices = fieldExpert?.expertise && fieldExpert.expertise.length > 0;

    // Only show requests still awaiting a decision — hide accepted/declined ones
    const pendingConsultations = incomingConsultations.filter(
        (booking) => booking.status === "pending"
    );

    // ─── Render ────────────────────────────────────────────────────────────────
    return (
        <div className="w-full">
            <Header
                Title="Field Experts"
                Buttons={
                    !isVerified ? (
                        <Button
                            className="bg-[#E6C34F] px-6 py-5"
                            onClick={() => navigate("/field-experts/service-verification")}
                        >
                            Verify Now
                        </Button>
                    ) : null
                }
            />

            {/* Verification required */}
            {!isVerified ? (
                <Card className="my-6">
                    <CardContent className="flex flex-col items-center justify-center py-12 gap-4">
                        <PackageOpen className="h-16 w-16 text-gray-400" />
                        <h2 className="text-xl font-semibold">Verification Required</h2>
                        <p className="text-gray-600 text-center max-w-md">
                            You need to verify your expertise before you can start receiving
                            bookings. Click the "Verify Now" button above to get started.
                        </p>
                        <Button
                            className="bg-[#E6C34F] mt-4"
                            onClick={() => navigate("/field-experts/service-verification")}
                        >
                            Start Verification
                        </Button>
                    </CardContent>
                </Card>
            ) : !hasServices ? (
                <Card className="my-6">
                    <CardContent className="flex flex-col items-center justify-center py-12 gap-4">
                        <PackageOpen className="h-16 w-16 text-gray-400" />
                        <h2 className="text-xl font-semibold">No Expertise Added</h2>
                        <p className="text-gray-600 text-center max-w-md">
                            You haven't added any expertise yet. Add expertise to start
                            receiving bookings.
                        </p>
                        <Button
                            className="bg-[#E6C34F] mt-4"
                            onClick={() => navigate("/field-experts/service-verification")}
                        >
                            Add Expertise
                        </Button>
                    </CardContent>
                </Card>
            ) : (
                <>
                    {/* Stats cards */}
                    <div className="grid lg:grid-cols-5 md:grid-cols-3 grid-cols-1 gap-3">
                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Consultation Services</h1>
                                <p className="text-2xl text-start">
                                    {fieldExpert?.consultations?.length || 0}
                                </p>
                            </CardContent>
                        </Card>

                        <Link to="/field-experts/service-course">
                            <Card className="h-full">
                                <CardContent className="flex flex-col gap-2">
                                    <h1 className="text-xs text-start">Courses</h1>
                                    <p className="text-2xl text-start">
                                        {fieldExpert?.courses?.length || 0}
                                    </p>
                                </CardContent>
                            </Card>
                        </Link>

                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Amount Earned</h1>
                                <p className="text-2xl text-start">
                                    ₦{fieldExpert?.amountEarned || 0}
                                </p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Upcoming Consultations</h1>
                                <p className="text-2xl text-start">
                                    {upcomingConsultations?.length}
                                </p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Upcoming Exams</h1>
                                <p className="text-2xl text-start">
                                    {fieldExpert?.upcomingExams?.length || 0}
                                </p>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Main content */}
                    <div className="w-full flex lg:flex-row flex-col gap-2 justify-between items-start py-10">

                        <div className="flex flex-col gap-6 w-full flex-[2]">

                            {/* ── Incoming consultation requests ──────────────── */}
                            <div>
                                <div className="flex items-center justify-between pb-3">
                                    <h1 className="text-lg text-start">
                                        Incoming Requests ({pendingConsultations.length})
                                    </h1>
                                </div>

                                {pendingConsultations.length === 0 ? (
                                    <Card>
                                        <CardContent className="flex flex-col items-center justify-center py-8">
                                            <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                                            <p className="text-gray-600">No incoming requests</p>
                                            <p className="text-sm text-gray-500 mt-1">
                                                New consultation requests will appear here
                                            </p>
                                        </CardContent>
                                    </Card>
                                ) : (
                                    <div className="flex flex-col gap-4">
                                        {pendingConsultations.map((booking) =>
                                            renderIncomingConsultationCard(booking)
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* ── Consultations (existing) ────────────────────── */}
                            <div>
                                <div className="flex items-center justify-between pb-3">
                                    <h1 className="text-lg text-start">Consultation</h1>
                                    <Button
                                        className="bg-[#E6C34F] lg:px-6 lg:py-5"
                                        onClick={() => navigate("/field-experts/create-consultation")}
                                    >
                                        Add New Consult
                                    </Button>
                                </div>

                                {fieldExpert?.upcomingConsultations?.length === 0 ? (
                                    <Card>
                                        <CardContent className="flex flex-col items-center justify-center py-8">
                                            <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                                            <p className="text-gray-600">No upcoming consultation</p>
                                        </CardContent>
                                    </Card>
                                ) : (
                                    <div className="grid lg:grid-cols-2 grid-cols-1 gap-3">
                                        {fieldExpert?.upcomingConsultations?.map((item) => (
                                            <Link
                                                to={`/field-experts/consultation-details/${expertId}`}
                                                key={item?.id}
                                            >
                                                <Card className="text-md">
                                                    <CardContent>
                                                        <div className="flex flex-col gap-2 justify-start">
                                                            <div className="overflow-hidden">
                                                                <img
                                                                    src={item.url || "https://placehold.co/534x200"}
                                                                    alt="img"
                                                                    className="object-cover w-full h-full"
                                                                />
                                                            </div>
                                                            <div className="flex flex-col gap-6 pt-5 justify-start">
                                                                <h2 className="text-lg text-start">
                                                                    {item?.name}
                                                                </h2>
                                                                <p className="text-start text-sm">
                                                                    {item?.price}
                                                                </p>
                                                                <p className="text-start text-sm">
                                                                    {item?.mode}
                                                                </p>
                                                                <p className="text-start text-sm">
                                                                    {item?.duration}
                                                                </p>
                                                            </div>
                                                            <div className="flex flex-row justify-between items-center gap-2 mt-2">
                                                                <Button
                                                                    variant="outline"
                                                                    className="border-[#E6C34F] border-1 text-[#E6C34F] flex-1"
                                                                >
                                                                    Join Now
                                                                </Button>
                                                                <Button
                                                                    variant="default"
                                                                    className="bg-[#E6C34F] text-white flex-1"
                                                                    onClick={() =>
                                                                        navigate(
                                                                            "/bookings/consultations/83021"
                                                                        )
                                                                    }
                                                                >
                                                                    View Details
                                                                </Button>
                                                            </div>
                                                        </div>
                                                    </CardContent>
                                                </Card>
                                            </Link>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* ── Courses (existing) ──────────────────────────── */}
                            <div>
                                <div className="flex flex-row items-center justify-between py-2">
                                    <h1 className="pb-3 text-lg text-start">Courses</h1>
                                    <Button
                                        className="bg-[#E6C34F] px-6 py-5"
                                        onClick={() =>
                                            navigate(
                                                "/field-experts/service-verification/upload-course"
                                            )
                                        }
                                    >
                                        Add New Course
                                    </Button>
                                </div>

                                {/* Calendar */}
                                <div className="p-4 shadow-lg rounded-lg lg:w-[50%] md:self-end">
                                    <Calendar
                                        mode="single"
                                        selected={date}
                                        onSelect={setDate}
                                        className="rounded-md [&_.rdp-day_selected]:bg-[#FFDB58] [&_.rdp-day_selected]:text-white [&_.rdp-day]:hover:bg-[#FFF4D6] w-full"
                                        captionLayout="dropdown"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* ── Upcoming bookings sidebar (existing) ─────────────── */}
                        <div className="flex-1 w-full">
                            <div className="flex items-center justify-between pb-4 pt-6 lg:pt-0">
                                <h1 className="text-md">Upcoming Bookings</h1>
                                <Link to="/" className="text-sm text-[#CCAB46]">
                                    View All
                                </Link>
                            </div>

                            {upcomingConsultations.length === 0 ? (
                                <Card>
                                    <CardContent className="flex flex-col items-center justify-center py-8">
                                        <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                                        <p className="text-gray-600">No upcoming bookings</p>
                                    </CardContent>
                                </Card>
                            ) : (
                                <div className="flex flex-col gap-3 w-full">
                                    {upcomingConsultations.slice(0, 5).map((booking) =>
                                        renderUpcomingConsultationCard(booking)
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

export default FieldExpertPage;