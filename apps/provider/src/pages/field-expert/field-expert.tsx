// src/pages/field-expert/FieldExpertPage.tsx

import { useEffect, useState } from "react";
import { subscribeToProviderConsultationOrders } from "@/services/services.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { FieldExpertCalendar } from "@/components/field-expert-calendar.tsx";
import { useAuth } from "@/context/auth-context.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import {useFieldExpert ,  updateConsultationStatus, acceptConsultationAndConfirm, setConsultationAvailability } from "@/hooks/use-field-expert.tsx"
import { toast } from "sonner";
import { collection, getDocs, limit, orderBy, query, where, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import {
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
    GraduationCap,
    TrendingUp,
    Calendar,
    Award,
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
    // Real earnings: the payout settled on each consultation order (the old
    // field-experts.amountEarned was never updated and is no longer public).
    const [amountEarned, setAmountEarned] = useState(0);
    useEffect(() => {
        if (!expertId) return;
        return subscribeToProviderConsultationOrders(expertId, (orders) => {
            setAmountEarned(orders.reduce((sum, o) => sum + (Number((o as { payoutAmount?: number }).payoutAmount) || 0), 0));
        });
    }, [expertId]);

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
    const [togglingAvailability, setTogglingAvailability] = useState(false);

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

            // Updates users/{expertId}/incomingConsultations/{requestId} → "accepted",
            // then waits briefly for the backend's claim transaction
            // (notifyUserOnExpertAcceptance) to settle — another expert may have
            // already claimed this same request within the match window.
            const outcome = await acceptConsultationAndConfirm(expertId, booking.id);

            if (outcome === "expired") {
                toast.error("Too late — already claimed", {
                    description: `${booking.userName}'s request was accepted by another expert first.`,
                });
            } else {
                toast.success(`Request accepted! ${booking.userName} will be notified.`, {
                    description: `Category: ${booking.category}`,
                });
            }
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

    // ─── Availability toggle ───────────────────────────────────────────────────
    const handleToggleAvailability = async (checked: boolean) => {
        if (!expertId) return;
        setTogglingAvailability(true);
        try {
            await setConsultationAvailability(expertId, checked);
            toast.success(
                checked ? "You're now accepting consultations" : "You're now offline for consultations"
            );
        } catch (err: unknown) {
            console.error("Error updating availability:", err);
            toast.error("Failed to update availability", {
                description: err instanceof Error ? err.message : "Please try again",
            });
        } finally {
            setTogglingAvailability(false);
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
                                <MiniSpinner size="sm" />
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
                                <MiniSpinner size="sm" />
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
            <Card key={booking.id} className="card-modern hover:shadow-md transition-all">
                <CardContent className="p-5">
                    <div className="flex flex-col gap-3 justify-start">
                        <div className="flex items-center gap-3">
                            <div className="rounded-full overflow-hidden w-12 h-12 bg-gradient-to-br from-amber-100 to-yellow-200 ring-2 ring-amber-500/20 flex items-center justify-center flex-shrink-0">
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
                                <h2 className="text-base font-bold text-slate-900 truncate">{booking.userName}</h2>
                                <p className="text-xs font-medium text-slate-500 truncate">
                                    {booking.category || booking.expertiseType}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 text-xs font-medium text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-100 capitalize">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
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

                        <div className="flex flex-row justify-between items-center gap-2 mt-1">
                            <Button
                                variant="outline"
                                className="border-amber-400 text-amber-800 hover:bg-amber-50 flex-1 text-xs font-bold rounded-xl h-9"
                                onClick={() => openConsultationDetails(booking)}
                            >
                                Join Now
                            </Button>
                            <Button
                                variant="default"
                                className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold flex-1 text-xs rounded-xl h-9 shadow-xs"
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
                className="card-modern cursor-pointer hover:border-amber-300/80 hover:shadow-sm transition-all"
                onClick={() =>
                    navigate(`/bookings/consultations/${booking.requestId || booking.id}`)
                }
            >
                <CardContent className="p-3.5">
                    <div className="flex items-center gap-3">
                        <div className="rounded-full overflow-hidden w-10 h-10 bg-gradient-to-br from-amber-100 to-yellow-200 ring-1 ring-amber-500/20 flex items-center justify-center flex-shrink-0">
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
                        <div className="flex-1 min-w-0">
                            <p className="font-semibold text-sm text-slate-900 truncate">{booking.userName}</p>
                            <p className="text-xs text-slate-500 truncate">{booking.category}</p>
                            <div className="flex justify-between items-center mt-1">
                                <span className="text-[11px] font-medium text-slate-400 capitalize truncate">
                                    {[
                                        booking.preferences?.sessionType,
                                        typeof booking.preferences?.hours === "number"
                                            ? `${booking.preferences.hours}${booking.preferences.hours === 1 ? " hour" : " hours"}`
                                            : null,
                                    ]
                                        .filter(Boolean)
                                        .join(" · ") || "Details pending"}
                                </span>
                                <ChevronRight className="w-4 h-4 text-slate-400 flex-shrink-0" />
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
                <BrandLoader size="md" />
            </div>
        );
    }

    const isVerified = fieldExpert?.verified ?? false;
    const hasServices = fieldExpert?.expertise && fieldExpert.expertise.length > 0;
    const pendingFields = fieldExpert?.pendingExpertise || [];
    const awaitingKyc = fieldExpert?.awaitingKyc === true;
    const pendingNames = pendingFields.map((f) => f.name).filter(Boolean).join(", ");

    // Only show requests still awaiting a decision — hide accepted/declined ones
    const pendingConsultations = incomingConsultations.filter(
        (booking) => booking.status === "pending"
    );

    // ─── Render ────────────────────────────────────────────────────────────────
    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12">
            <Header
                Title="Field Experts"
                Buttons={
                    !isVerified && pendingFields.length === 0 && !awaitingKyc ? (
                        <Button
                            className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold px-6 py-2 rounded-xl shadow-xs"
                            onClick={() => navigate("/field-experts/service-verification")}
                        >
                            Verify Now
                        </Button>
                    ) : hasServices ? (
                        <div className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-xl px-3.5 py-2 shadow-2xs">
                            <span className="text-xs font-bold text-slate-700">
                                {fieldExpert?.isAvailableForConsultations === false
                                    ? "Offline"
                                    : "Accepting Consultations"}
                            </span>
                            <Switch
                                checked={fieldExpert?.isAvailableForConsultations !== false}
                                onCheckedChange={handleToggleAvailability}
                                disabled={togglingAvailability}
                            />
                        </div>
                    ) : null
                }
            />

            {/* A new field applied for while already live */}
            {isVerified && (pendingFields.length > 0 || awaitingKyc) && (
                <div className="my-4 flex items-start gap-3 p-4 rounded-2xl border border-amber-200 bg-amber-50 text-amber-900 text-xs">
                    <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <p>
                        {awaitingKyc
                            ? "A new field was approved and goes live once your identity check is approved."
                            : `${pendingNames || "Your new field"} is under review. Your current fields stay live meanwhile.`}
                    </p>
                </div>
            )}

            {/* Application under review */}
            {!isVerified && (pendingFields.length > 0 || awaitingKyc) ? (
                <Card className="card-modern my-6 border-dashed border-2 border-amber-300/80 bg-amber-50/30">
                    <CardContent className="flex flex-col items-center justify-center py-12 gap-4 text-center">
                        <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                            <Clock className="h-7 w-7" />
                        </div>
                        <h2 className="text-xl font-bold text-slate-900">
                            {awaitingKyc ? "Approved: waiting on your identity check" : "Application under review"}
                        </h2>
                        <p className="text-slate-600 text-sm max-w-md">
                            {awaitingKyc
                                ? "Your expert application is approved. It goes live as soon as your identity (KYC) is approved."
                                : `We're reviewing your ${pendingNames || "expert"} application. We'll notify you when it's done, usually within 24 hours.`}
                        </p>
                        {awaitingKyc && (
                            <Button
                                variant="outline"
                                className="font-bold px-6 py-2.5 rounded-xl mt-2"
                                onClick={() => navigate("/dashboard/verify")}
                            >
                                Check identity status
                            </Button>
                        )}
                    </CardContent>
                </Card>
            ) : !isVerified ? (
                <Card className="card-modern my-6 border-dashed border-2 border-amber-300/80 bg-amber-50/30">
                    <CardContent className="flex flex-col items-center justify-center py-12 gap-4 text-center">
                        <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                            <Award className="h-7 w-7" />
                        </div>
                        <h2 className="text-xl font-bold text-slate-900">Verification Required</h2>
                        <p className="text-slate-600 text-sm max-w-md">
                            You need to verify your expertise before you can start receiving
                            client bookings and consultation requests.
                        </p>
                        <Button
                            className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold px-6 py-2.5 rounded-xl shadow-xs mt-2"
                            onClick={() => navigate("/field-experts/service-verification")}
                        >
                            Start Verification
                        </Button>
                    </CardContent>
                </Card>
            ) : !hasServices ? (
                <Card className="card-modern my-6 border-dashed border-2 border-slate-200/80 bg-white/60">
                    <CardContent className="flex flex-col items-center justify-center py-12 gap-4 text-center">
                        <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                            <PackageOpen className="h-7 w-7" />
                        </div>
                        <h2 className="text-xl font-bold text-slate-900">No Expertise Added</h2>
                        <p className="text-slate-600 text-sm max-w-md">
                            You haven't added any expertise services yet. Add your consulting domains to start receiving client bookings.
                        </p>
                        <Button
                            className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold px-6 py-2.5 rounded-xl shadow-xs mt-2"
                            onClick={() => navigate("/field-experts/service-verification")}
                        >
                            Add Expertise
                        </Button>
                    </CardContent>
                </Card>
            ) : (
                <>
                    {/* Stats cards */}
                    <div className="grid lg:grid-cols-6 md:grid-cols-3 grid-cols-2 gap-3.5">
                        <Card className="card-modern">
                            <CardContent className="p-4 flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-medium text-slate-500">Consultations</span>
                                    <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                                        <Sparkles className="w-4 h-4" />
                                    </div>
                                </div>
                                <p className="text-2xl font-bold text-slate-900 tracking-tight">
                                    {fieldExpert?.consultations?.length || 0}
                                </p>
                                <span className="text-[11px] text-slate-400 font-medium">Offered services</span>
                            </CardContent>
                        </Card>

                        <Link to="/field-experts/courses" className="block group">
                            <Card className="card-modern h-full group-hover:border-amber-400/80 transition-all">
                                <CardContent className="p-4 flex flex-col gap-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-medium text-slate-500">Courses</span>
                                        <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                                            <BookOpen className="w-4 h-4" />
                                        </div>
                                    </div>
                                    <p className="text-2xl font-bold text-slate-900 tracking-tight">
                                        {liveCourseCount}
                                    </p>
                                    <span className="text-[11px] text-amber-600 font-semibold group-hover:translate-x-0.5 transition-transform inline-flex items-center gap-0.5">
                                        Manage &rarr;
                                    </span>
                                </CardContent>
                            </Card>
                        </Link>

                        <Card className="card-modern">
                            <CardContent className="p-4 flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-medium text-slate-500">Amount Earned</span>
                                    <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                                        <TrendingUp className="w-4 h-4" />
                                    </div>
                                </div>
                                <p className="text-2xl font-bold text-emerald-600 tracking-tight">
                                    ₦{amountEarned.toLocaleString()}
                                </p>
                                <span className="text-[11px] text-emerald-600/80 font-medium">Consultation rev</span>
                            </CardContent>
                        </Card>

                        <Card className="card-modern">
                            <CardContent className="p-4 flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-medium text-slate-500">Upcoming</span>
                                    <div className="w-8 h-8 rounded-xl bg-violet-500/10 text-violet-600 flex items-center justify-center">
                                        <Calendar className="w-4 h-4" />
                                    </div>
                                </div>
                                <p className="text-2xl font-bold text-slate-900 tracking-tight">
                                    {upcomingConsultations?.length || 0}
                                </p>
                                <span className="text-[11px] text-slate-400 font-medium">Scheduled sessions</span>
                            </CardContent>
                        </Card>

                        <Link to="/bookings/grade-candidate" className="block group">
                            <Card className="card-modern h-full group-hover:border-amber-400/80 transition-all">
                                <CardContent className="p-4 flex flex-col gap-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-medium text-slate-500">Upcoming Exams</span>
                                        <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
                                            <GraduationCap className="w-4 h-4" />
                                        </div>
                                    </div>
                                    <p className="text-2xl font-bold text-slate-900 tracking-tight">
                                        {liveExamsCount}
                                    </p>
                                    <span className="text-[11px] text-amber-600 font-semibold group-hover:translate-x-0.5 transition-transform inline-flex items-center gap-0.5">
                                        Gradebook &rarr;
                                    </span>
                                </CardContent>
                            </Card>
                        </Link>

                        <Card className="card-modern">
                            <CardContent className="p-4 flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-medium text-slate-500">Rating</span>
                                    <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center">
                                        <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                                    </div>
                                </div>
                                <p className="text-2xl font-bold text-slate-900 tracking-tight flex items-baseline gap-1">
                                    {fieldExpert?.rating ? fieldExpert.rating.toFixed(1) : "New"}
                                    {fieldExpert?.rating && <span className="text-xs font-normal text-slate-400">/ 5.0</span>}
                                </p>
                                <span className="text-[11px] text-slate-400 font-medium">
                                    {fieldExpert?.ratingCount || 0} review{fieldExpert?.ratingCount === 1 ? "" : "s"}
                                </span>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Main content */}
                    <div className="w-full flex lg:flex-row flex-col gap-6 justify-between items-start pt-8">

                        <div className="flex flex-col gap-8 w-full flex-[2]">

                            {/* ── Incoming consultation requests ──────────────── */}
                            <div>
                                <div className="flex items-center justify-between pb-3">
                                    <div>
                                        <h2 className="text-base font-bold text-slate-900">
                                            Incoming Requests ({pendingConsultations.length})
                                        </h2>
                                        <p className="text-xs text-slate-500">
                                            New consultation requests awaiting your response
                                        </p>
                                    </div>
                                    {pendingConsultations.length > 0 && (
                                        <Link
                                            to="/field-experts/consultations?tab=incoming"
                                            className="text-xs font-semibold text-amber-700 hover:text-amber-800"
                                        >
                                            View All &rarr;
                                        </Link>
                                    )}
                                </div>

                                {pendingConsultations.length === 0 ? (
                                    <Card className="card-modern border-dashed border-2 border-slate-200/80 bg-white/60">
                                        <CardContent className="flex flex-col items-center justify-center py-10 text-center">
                                            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-3">
                                                <PackageOpen className="h-6 w-6" />
                                            </div>
                                            <p className="text-slate-800 font-semibold text-sm">No incoming requests</p>
                                            <p className="text-xs text-slate-500 mt-1 max-w-xs">
                                                New client consultation bookings will appear here with instant accept/decline actions.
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
                                    <div>
                                        <h2 className="text-base font-bold text-slate-900">Consultations</h2>
                                        <p className="text-xs text-slate-500">Active and upcoming client sessions</p>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        {upcomingConsultations.length > 4 && (
                                            <Link
                                                to="/field-experts/consultations?tab=upcoming"
                                                className="text-xs font-semibold text-amber-700 hover:text-amber-800"
                                            >
                                                View All
                                            </Link>
                                        )}
                                        <Button
                                            className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold px-4 py-2 rounded-xl text-xs shadow-xs"
                                            onClick={() => navigate("/field-experts/create-consultation")}
                                        >
                                            Add New Consult
                                        </Button>
                                    </div>
                                </div>

                                {upcomingConsultations.length === 0 ? (
                                    <Card className="card-modern border-dashed border-2 border-slate-200/80 bg-white/60">
                                        <CardContent className="flex flex-col items-center justify-center py-10 text-center">
                                            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-3">
                                                <Calendar className="h-6 w-6" />
                                            </div>
                                            <p className="text-slate-800 font-semibold text-sm">No upcoming consultations</p>
                                            <p className="text-xs text-slate-500 mt-1 max-w-xs">
                                                Accepted consultations will appear here with direct session links.
                                            </p>
                                        </CardContent>
                                    </Card>
                                ) : (
                                    <div className="grid lg:grid-cols-2 grid-cols-1 gap-3.5">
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
                                        <h2 className="text-base font-bold text-slate-900">
                                            My Courses ({liveCourseCount})
                                        </h2>
                                        <p className="text-xs text-slate-500">
                                            Manage modules, video lessons, and student exams.
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            variant="outline"
                                            className="text-xs font-semibold border-slate-300 rounded-xl"
                                            onClick={() => navigate("/bookings/grade-candidate")}
                                        >
                                            Gradebook
                                        </Button>
                                        <Button
                                            className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold px-4 py-2 rounded-xl text-xs shadow-xs"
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
                                    <Card className="card-modern mt-3 border-dashed border-2 border-slate-200/80 bg-white/60">
                                        <CardContent className="flex flex-col items-center justify-center py-10 text-center">
                                            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-3">
                                                <BookOpen className="h-6 w-6" />
                                            </div>
                                            <p className="text-slate-800 font-semibold text-sm">No courses published yet</p>
                                            <p className="text-xs text-slate-500 mt-1 max-w-sm">
                                                Create your first course to start teaching learners, issuing certifications, and scheduling exams.
                                            </p>
                                        </CardContent>
                                    </Card>
                                ) : (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
                                        {recentCourses.slice(0, 4).map((c: any) => (
                                            <Card
                                                key={c.id}
                                                className="card-modern hover:border-amber-400/80 hover:shadow-md transition-all cursor-pointer overflow-hidden"
                                                onClick={() => navigate(`/field-experts/course-details/${c.id}`)}
                                            >
                                                <CardContent className="p-4 flex flex-col justify-between h-full">
                                                    <div>
                                                        <div className="flex items-center justify-between mb-1.5">
                                                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-800 border border-amber-500/20">
                                                                {c.category || "Course"}
                                                            </span>
                                                            <span className="text-xs font-bold text-slate-900">
                                                                ₦{Number(c.price || 0).toLocaleString()}
                                                            </span>
                                                        </div>
                                                        <h3 className="font-bold text-sm text-slate-900 line-clamp-1">
                                                            {c.title}
                                                        </h3>
                                                        <p className="text-xs text-slate-500 line-clamp-2 mt-1">
                                                            {c.description || "Comprehensive masterclass curriculum"}
                                                        </p>
                                                    </div>
                                                    <div className="flex items-center justify-between pt-3 mt-3 border-t border-slate-100 text-xs text-slate-600">
                                                        <span className="font-medium">{c.enrolledCount || 0} enrolled</span>
                                                        <span className="text-amber-600 font-semibold inline-flex items-center gap-0.5">
                                                            Manage Course &rarr;
                                                        </span>
                                                    </div>
                                                </CardContent>
                                            </Card>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Scheduling calendar */}
                            <div className="w-full self-start pt-2">
                                <FieldExpertCalendar expertId={expertId} />
                            </div>
                        </div>

                        {/* ── Upcoming bookings sidebar (existing) ─────────────── */}
                        <div className="flex-1 w-full flex flex-col gap-6">
                            <div>
                                <div className="flex items-center justify-between pb-3">
                                    <div>
                                        <h2 className="text-base font-bold text-slate-900">Upcoming Bookings</h2>
                                        <p className="text-xs text-slate-500">Quick list of next appointments</p>
                                    </div>
                                    <Link to="/field-experts/consultations?tab=upcoming" className="text-xs font-semibold text-amber-700 hover:text-amber-800">
                                        View All &rarr;
                                    </Link>
                                </div>

                                {upcomingConsultations.length === 0 ? (
                                    <Card className="card-modern border-dashed border-2 border-slate-200/80 bg-white/60">
                                        <CardContent className="flex flex-col items-center justify-center py-8 text-center">
                                            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-2">
                                                <PackageOpen className="h-5 w-5" />
                                            </div>
                                            <p className="text-xs font-medium text-slate-600">No upcoming bookings</p>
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

                            {/* ── Client reviews ───────────────────────────────── */}
                            <div>
                                <div className="flex items-center justify-between pb-3">
                                    <div>
                                        <h2 className="text-base font-bold text-slate-900">Client Reviews</h2>
                                        <p className="text-xs text-slate-500">Verified feedback from learners</p>
                                    </div>
                                </div>

                                {reviewsLoading ? (
                                    <div className="flex items-center justify-center py-8">
                                        <MiniSpinner size="md" />
                                    </div>
                                ) : reviews.length === 0 ? (
                                    <Card className="card-modern border-dashed border-2 border-slate-200/80 bg-white/60">
                                        <CardContent className="flex flex-col items-center justify-center py-8 text-center">
                                            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-2">
                                                <Star className="h-5 w-5" />
                                            </div>
                                            <p className="text-xs font-semibold text-slate-800">No reviews yet</p>
                                            <p className="text-[11px] text-slate-500 mt-1 max-w-xs">
                                                Client ratings from completed consultations will appear here.
                                            </p>
                                        </CardContent>
                                    </Card>
                                ) : (
                                    <div className="flex flex-col gap-3 w-full">
                                        {reviews.map((r) => (
                                            <Card key={r.id} className="card-modern">
                                                <CardContent className="p-4">
                                                    <div className="flex items-center justify-between mb-1.5">
                                                        <p className="font-semibold text-sm text-slate-900">{r.userName}</p>
                                                        <ReviewStars rating={r.rating} />
                                                    </div>
                                                    {r.comment && (
                                                        <p className="text-xs text-slate-600 leading-relaxed">{r.comment}</p>
                                                    )}
                                                </CardContent>
                                            </Card>
                                        ))}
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

export default FieldExpertPage;