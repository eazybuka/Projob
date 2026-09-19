// src/pages/field-expert/FieldExpertPage.tsx

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { FieldExpertCalendar } from "@/components/field-expert-calendar.tsx";
import { useAuth } from "@/context/auth-context.tsx";
import {useFieldExpert ,  updateConsultationStatus } from "@/hooks/use-field-expert.tsx"
import { toast } from "sonner";
import { collection, getDocs, limit, orderBy, query, where, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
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
    Star,
} from "lucide-react";
import type { ConsultationBooking } from "../../../interfaces/interfaces.ts";

interface ConsultationReview {
    id: string;
    userName: string;
    rating: number;
    comment: string;
}

function ReviewStars({ rating }: { rating: number }) {
    return (
        <div className="flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((s) => (
                <Star
                    key={s}
                    className={`w-3.5 h-3.5 ${s <= Math.round(rating) ? "fill-[#E6C34F] text-[#E6C34F]" : "text-gray-300"}`}
                />
            ))}
        </div>
    );
}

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

    const [reviews, setReviews] = useState<ConsultationReview[]>([]);
    const [reviewsLoading, setReviewsLoading] = useState(true);

    const [liveCourseCount, setLiveCourseCount] = useState<number>(0);
    const [liveExamsCount, setLiveExamsCount] = useState<number>(0);
    const [recentCourses, setRecentCourses] = useState<any[]>([]);

    // ─── Live Courses & Exams listener ─────────────────────────────────────────
    useEffect(() => {
        if (!expertId) return;

        // 1. Listen to provider's courses
        const qCourses = query(
            collection(db, "courses"),
            where("providerId", "==", expertId)
        );
        const unsubCourses = onSnapshot(
            qCourses,
            (snap) => {
                const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
                if (list.length > 0) {
                    setLiveCourseCount(list.length);
                    setRecentCourses(list);
                } else {
                    const fallback = fieldExpert?.courses || [];
                    setLiveCourseCount(fallback.length);
                    setRecentCourses(fallback);
                }
            },
            (err) => {
                console.error("Error listening to courses:", err);
                const fallback = fieldExpert?.courses || [];
                setLiveCourseCount(fallback.length);
                setRecentCourses(fallback);
            }
        );

        // 2. Listen to provider's examinee enrollments (upcoming / needs grading)
        const qEnrollments = query(
            collection(db, "courseEnrollments"),
            where("providerId", "==", expertId)
        );
        const unsubEnrollments = onSnapshot(
            qEnrollments,
            (snap) => {
                let upcoming = 0;
                snap.forEach((d) => {
                    const data = d.data() as any;
                    if (
                        data.examSchedule?.status === "scheduled" ||
                        data.examSchedule?.scheduledDate ||
                        data.status === "exam_submitted" ||
                        data.status === "needs_grading"
                    ) {
                        upcoming++;
                    }
                });
                setLiveExamsCount(upcoming);
            },
            (err) => {
                console.error("Error listening to course enrollments:", err);
            }
        );

        return () => {
            unsubCourses();
            unsubEnrollments();
        };
    }, [expertId, fieldExpert?.courses]);

    // ─── Client reviews ───────────────────────────────────────────────────────
    useEffect(() => {
        if (!expertId) return;
        (async () => {
            setReviewsLoading(true);
            try {
                const snap = await getDocs(
                    query(
                        collection(db, "consultationReviews"),
                        where("expertId", "==", expertId),
                        orderBy("createdAt", "desc"),
                        limit(10),
                    ),
                );
                setReviews(
                    snap.docs.map((d) => {
                        const data = d.data() as any;
                        return {
                            id: d.id,
                            userName: data.userName || "Anonymous",
                            rating: data.rating || 0,
                            comment: data.comment || "",
                        };
                    }),
                );
            } catch (e) {
                console.error("Failed to load consultation reviews:", e);
            } finally {
                setReviewsLoading(false);
            }
        })();
    }, [expertId]);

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
        } catch (err: unknown) {
            console.error("Error accepting consultation:", err);
            toast.error("Failed to accept consultation", {
                description: err instanceof Error ? err.message : "Please try again",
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
        } catch (err: unknown) {
            console.error("Error declining consultation:", err);
            toast.error("Failed to decline request", {
                description: err instanceof Error ? err.message : "Please try again",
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
                                {prefs.reason && (
                                    <div className="bg-purple-50 border border-purple-100 rounded-xl p-3 col-span-2">
                                        <p className="text-xs text-purple-500 font-semibold uppercase tracking-wide mb-0.5">
                                            Reason
                                        </p>
                                        <p className="text-sm font-semibold text-gray-800 leading-tight">
                                            {prefs.reason}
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
                                {typeof prefs.hours === "number" && (
                                    <div className="bg-blue-50 border border-blue-100 rounded-xl p-3">
                                        <p className="text-xs text-blue-500 font-semibold uppercase tracking-wide mb-0.5">
                                            Duration
                                        </p>
                                        <p className="text-sm font-semibold text-gray-800 leading-tight">
                                            {prefs.hours} {prefs.hours === 1 ? "hour" : "hours"}
                                        </p>
                                    </div>
                                )}
                                {prefs.sessionType && (
                                    <div className="bg-orange-50 border border-orange-100 rounded-xl p-3 col-span-2">
                                        <p className="text-xs text-orange-500 font-semibold uppercase tracking-wide mb-0.5">
                                            Session Type
                                        </p>
                                        <p className="text-sm font-semibold text-gray-800 leading-tight capitalize">
                                            {prefs.sessionType}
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

    // ─── Booked consultation actions ───────────────────────────────────────────
    // The in-app call is launched from the consultation's order page (it needs the
    // paid order + booked hours to mint a Stream token and cap the duration), so both
    // actions funnel through the details page rather than opening a call directly.
    const openConsultationDetails = (booking: ConsultationBooking) => {
        const key = booking.requestId || booking.id;
        navigate(`/bookings/consultations/${key}`);
    };

    // ─── Booked consultation card (accepted client session) ────────────────────
    const renderBookedConsultationCard = (booking: ConsultationBooking) => {
        return (
            <Card key={booking.id} className="text-md">
                <CardContent>
                    <div className="flex flex-col gap-4 justify-start">
                        <div className="flex items-center gap-3">
                            <div className="rounded-full overflow-hidden w-12 h-12 bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center flex-shrink-0">
                                {booking.userProfileImage ? (
                                    <img
                                        src={booking.userProfileImage}
                                        alt={booking.userName}
                                        className="object-cover w-full h-full"
                                    />
                                ) : (
                                    <User className="w-6 h-6 text-amber-600" />
                                )}
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-lg text-start truncate">{booking.userName}</h2>
                                <p className="text-start text-sm text-gray-600 truncate">
                                    {booking.category || booking.expertiseType}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 text-sm text-gray-500 capitalize">
                            <Clock className="w-4 h-4" />
                            <span>
                                {[
                                    booking.preferences?.sessionType,
                                    typeof booking.preferences?.hours === "number"
                                        ? `${booking.preferences.hours}${booking.preferences.hours === 1 ? " hour" : " hours"}`
                                        : null,
                                ]
                                    .filter(Boolean)
                                    .join(" · ") || "Details pending"}
                            </span>
                        </div>

                        <div className="flex flex-row justify-between items-center gap-2 mt-2">
                            <Button
                                variant="outline"
                                className="border-[#E6C34F] border-1 text-[#E6C34F] flex-1"
                                onClick={() => openConsultationDetails(booking)}
                            >
                                Join Now
                            </Button>
                            <Button
                                variant="default"
                                className="bg-[#E6C34F] text-white flex-1"
                                onClick={() => openConsultationDetails(booking)}
                            >
                                View Details
                            </Button>
                        </div>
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
                                <span className="text-xs text-gray-400 capitalize">
                                    {[
                                        booking.preferences?.sessionType,
                                        typeof booking.preferences?.hours === "number"
                                            ? `${booking.preferences.hours}${booking.preferences.hours === 1 ? " hour" : " hours"}`
                                            : null,
                                    ]
                                        .filter(Boolean)
                                        .join(" · ") || "Details pending"}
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
                    <div className="grid lg:grid-cols-6 md:grid-cols-3 grid-cols-1 gap-3">
                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Consultation Services</h1>
                                <p className="text-2xl text-start">
                                    {fieldExpert?.consultations?.length || 0}
                                </p>
                            </CardContent>
                        </Card>

                        <Link to="/field-experts/courses">
                            <Card className="h-full hover:border-[#E6C34F] transition-all cursor-pointer">
                                <CardContent className="flex flex-col gap-2">
                                    <h1 className="text-xs text-start">Courses</h1>
                                    <p className="text-2xl text-start font-bold text-gray-900">
                                        {liveCourseCount}
                                    </p>
                                    <span className="text-[10px] text-amber-700 font-semibold">Manage &rarr;</span>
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

                        <Link to="/bookings/grade-candidate">
                            <Card className="h-full hover:border-[#E6C34F] transition-all cursor-pointer">
                                <CardContent className="flex flex-col gap-2">
                                    <h1 className="text-xs text-start">Upcoming Exams</h1>
                                    <p className="text-2xl text-start font-bold text-gray-900">
                                        {liveExamsCount}
                                    </p>
                                    <span className="text-[10px] text-amber-700 font-semibold">Gradebook &rarr;</span>
                                </CardContent>
                            </Card>
                        </Link>

                        <Card>
                            <CardContent className="flex flex-col gap-2">
                                <h1 className="text-xs text-start">Rating</h1>
                                <p className="text-2xl text-start">
                                    {fieldExpert?.rating ? fieldExpert.rating.toFixed(1) : "New"}
                                </p>
                                <p className="text-xs text-gray-500">
                                    {fieldExpert?.ratingCount || 0} review{fieldExpert?.ratingCount === 1 ? "" : "s"}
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
                                    {pendingConsultations.length > 0 && (
                                        <Link
                                            to="/field-experts/consultations?tab=incoming"
                                            className="text-sm text-[#CCAB46]"
                                        >
                                            View All
                                        </Link>
                                    )}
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
                                        {pendingConsultations.slice(0, 3).map((booking) =>
                                            renderIncomingConsultationCard(booking)
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* ── Consultations (existing) ────────────────────── */}
                            <div>
                                <div className="flex items-center justify-between pb-3 gap-3">
                                    <div className="flex items-center gap-3">
                                        <h1 className="text-lg text-start">Consultation</h1>
                                        {upcomingConsultations.length > 4 && (
                                            <Link
                                                to="/field-experts/consultations?tab=upcoming"
                                                className="text-sm text-[#CCAB46]"
                                            >
                                                View All
                                            </Link>
                                        )}
                                    </div>
                                    <Button
                                        className="bg-[#E6C34F] lg:px-6 lg:py-5"
                                        onClick={() => navigate("/field-experts/create-consultation")}
                                    >
                                        Add New Consult
                                    </Button>
                                </div>

                                {upcomingConsultations.length === 0 ? (
                                    <Card>
                                        <CardContent className="flex flex-col items-center justify-center py-8">
                                            <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                                            <p className="text-gray-600">No upcoming consultation</p>
                                        </CardContent>
                                    </Card>
                                ) : (
                                    <div className="grid lg:grid-cols-2 grid-cols-1 gap-3">
                                        {upcomingConsultations.slice(0, 4).map((booking) =>
                                            renderBookedConsultationCard(booking)
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* ── Courses Section ──────────────────────────────── */}
                            <div>
                                <div className="flex flex-row items-center justify-between py-2">
                                    <div>
                                        <h1 className="text-lg font-bold text-start text-gray-900">
                                            My Courses ({liveCourseCount})
                                        </h1>
                                        <p className="text-xs text-gray-500">
                                            Manage modules, video lessons, and student exams.
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            variant="outline"
                                            className="text-xs font-semibold border-slate-300"
                                            onClick={() => navigate("/bookings/grade-candidate")}
                                        >
                                            Gradebook
                                        </Button>
                                        <Button
                                            className="bg-[#E6C34F] text-gray-950 font-bold px-4 py-2 hover:bg-yellow-400 shadow-sm"
                                            onClick={() =>
                                                navigate(
                                                    "/field-experts/service-verification/upload-course"
                                                )
                                            }
                                        >
                                            Add New Course
                                        </Button>
                                    </div>
                                </div>

                                {recentCourses.length === 0 ? (
                                    <Card className="mt-3 border-dashed border-2 bg-slate-50/50">
                                        <CardContent className="flex flex-col items-center justify-center py-8">
                                            <PackageOpen className="h-10 w-10 text-gray-400 mb-2" />
                                            <p className="text-gray-700 font-medium">No courses published yet</p>
                                            <p className="text-xs text-gray-500 mt-1 max-w-sm text-center">
                                                Create your first course to start teaching learners, issuing certifications, and scheduling exams.
                                            </p>
                                        </CardContent>
                                    </Card>
                                ) : (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
                                        {recentCourses.slice(0, 4).map((c: any) => (
                                            <Card
                                                key={c.id}
                                                className="hover:border-amber-400 hover:shadow-sm transition-all cursor-pointer overflow-hidden border"
                                                onClick={() => navigate(`/field-experts/course-details/${c.id}`)}
                                            >
                                                <CardContent className="p-4 flex flex-col justify-between h-full">
                                                    <div>
                                                        <div className="flex items-center justify-between mb-1.5">
                                                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                                                                {c.category || "Course"}
                                                            </span>
                                                            <span className="text-xs font-bold text-gray-900">
                                                                ₦{Number(c.price || 0).toLocaleString()}
                                                            </span>
                                                        </div>
                                                        <h3 className="font-bold text-sm text-gray-900 line-clamp-1">
                                                            {c.title}
                                                        </h3>
                                                        <p className="text-xs text-gray-500 line-clamp-2 mt-1">
                                                            {c.description || "Comprehensive masterclass curriculum"}
                                                        </p>
                                                    </div>
                                                    <div className="flex items-center justify-between pt-3 mt-3 border-t text-xs text-gray-600">
                                                        <span>{c.enrolledCount || 0} enrolled</span>
                                                        <span className="text-amber-600 font-medium">Manage Course &rarr;</span>
                                                    </div>
                                                </CardContent>
                                            </Card>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Scheduling calendar */}
                            <div className="lg:w-[60%] w-full self-start pt-4">
                                <FieldExpertCalendar expertId={expertId} />
                            </div>
                        </div>

                        {/* ── Upcoming bookings sidebar (existing) ─────────────── */}
                        <div className="flex-1 w-full">
                            <div className="flex items-center justify-between pb-4 pt-6 lg:pt-0">
                                <h1 className="text-md">Upcoming Bookings</h1>
                                <Link to="/field-experts/consultations?tab=upcoming" className="text-sm text-[#CCAB46]">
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

                            {/* ── Client reviews ───────────────────────────────── */}
                            <div className="flex items-center justify-between pb-4 pt-6">
                                <h1 className="text-md">Client Reviews</h1>
                            </div>

                            {reviewsLoading ? (
                                <div className="flex items-center justify-center py-8">
                                    <Loader2 className="h-6 w-6 animate-spin text-[#E6C34F]" />
                                </div>
                            ) : reviews.length === 0 ? (
                                <Card>
                                    <CardContent className="flex flex-col items-center justify-center py-8">
                                        <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                                        <p className="text-gray-600">No reviews yet</p>
                                        <p className="text-sm text-gray-500 mt-1 text-center">
                                            Client ratings from completed consultations will appear here
                                        </p>
                                    </CardContent>
                                </Card>
                            ) : (
                                <div className="flex flex-col gap-3 w-full">
                                    {reviews.map((r) => (
                                        <Card key={r.id}>
                                            <CardContent className="p-4">
                                                <div className="flex items-center justify-between mb-1.5">
                                                    <p className="font-medium text-sm">{r.userName}</p>
                                                    <ReviewStars rating={r.rating} />
                                                </div>
                                                {r.comment && (
                                                    <p className="text-sm text-gray-600">{r.comment}</p>
                                                )}
                                            </CardContent>
                                        </Card>
                                    ))}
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