import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PackageOpen, User, ChevronRight } from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { useAuth } from "@/context/auth-context.tsx";
import { useFieldExpert, updateConsultationStatus, acceptConsultationAndConfirm } from "@/hooks/use-field-expert.tsx";
import type { ConsultationBooking } from "../../../interfaces/interfaces.ts";

// Dedicated "view all" for the field expert's client consultations, so the dashboard
// only needs to show a short preview. Incoming = pending requests (accept/decline);
// Upcoming = accepted, ready to run.
function AllConsultationsPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const expertId = user?.uid || "";
    const [searchParams] = useSearchParams();
    const initialTab = searchParams.get("tab") === "upcoming" ? "upcoming" : "incoming";

    const { incomingConsultations, upcomingConsultations, loading } = useFieldExpert(expertId);
    const [processing, setProcessing] = useState<{ [key: string]: boolean }>({});

    const pending = incomingConsultations.filter((b) => b.status === "pending");

    const act = async (booking: ConsultationBooking, status: "accepted" | "declined") => {
        if (!expertId) return;
        try {
            setProcessing((p) => ({ ...p, [booking.id]: true }));

            if (status === "accepted") {
                // Another expert may have already claimed this same request within
                // the match window — wait for the backend's claim transaction to
                // settle before trusting the optimistic write.
                const outcome = await acceptConsultationAndConfirm(expertId, booking.id);
                if (outcome === "expired") {
                    toast.error("Too late — already claimed", {
                        description: `${booking.userName}'s request was accepted by another expert first.`,
                    });
                } else {
                    toast.success("Request accepted", {
                        description: `${booking.userName} will be notified.`,
                    });
                }
            } else {
                await updateConsultationStatus(expertId, booking.id, status);
                toast.success("Request declined", {
                    description: `${booking.userName}'s request was declined.`,
                });
            }
        } catch (err) {
            console.error("Error updating consultation:", err);
            toast.error("Couldn't update the request. Please try again.");
        } finally {
            setProcessing((p) => ({ ...p, [booking.id]: false }));
        }
    };

    const avatar = (b: ConsultationBooking) => (
        <div className="rounded-full overflow-hidden w-11 h-11 bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center flex-shrink-0">
            {b.userProfileImage ? (
                <img src={b.userProfileImage} alt={b.userName} className="object-cover w-full h-full" />
            ) : (
                <User className="w-5 h-5 text-amber-600" />
            )}
        </div>
    );

    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12">
            <div className="py-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts">Field Experts</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Consultations</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title="Consultations" />

            {loading ? (
                <div className="w-full flex items-center justify-center py-20">
                    <BrandLoader size="md" message="Loading consultations..." />
                </div>
            ) : (
                <Tabs defaultValue={initialTab} className="pt-4">
                    <TabsList>
                        <TabsTrigger value="incoming">Incoming ({pending.length})</TabsTrigger>
                        <TabsTrigger value="upcoming">Upcoming ({upcomingConsultations.length})</TabsTrigger>
                    </TabsList>

                    {/* Incoming — pending requests */}
                    <TabsContent value="incoming">
                        {pending.length === 0 ? (
                            <Card className="mt-4">
                                <CardContent className="flex flex-col items-center justify-center py-12">
                                    <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                                    <p className="text-gray-600">No incoming requests</p>
                                </CardContent>
                            </Card>
                        ) : (
                            <div className="grid lg:grid-cols-2 grid-cols-1 gap-3 mt-4">
                                {pending.map((b) => (
                                    <Card key={b.id}>
                                        <CardContent className="p-4">
                                            <div className="flex items-center gap-3 mb-4">
                                                {avatar(b)}
                                                <div className="min-w-0">
                                                    <p className="font-medium truncate">{b.userName}</p>
                                                    <p className="text-sm text-gray-500 truncate">
                                                        {b.category || b.expertiseType}
                                                    </p>
                                                </div>
                                            </div>
                                            {(b.preferences?.reason || b.preferences?.sessionType || typeof b.preferences?.hours === "number") && (
                                                <div className="text-sm text-gray-600 mb-4 space-y-1">
                                                    {b.preferences?.reason && (
                                                        <p className="line-clamp-2">{b.preferences.reason}</p>
                                                    )}
                                                    <p className="text-xs text-gray-400 capitalize">
                                                        {[
                                                            b.preferences?.sessionType,
                                                            typeof b.preferences?.hours === "number"
                                                                ? `${b.preferences.hours}${b.preferences.hours === 1 ? " hour" : " hours"}`
                                                                : null,
                                                        ]
                                                            .filter(Boolean)
                                                            .join(" · ")}
                                                    </p>
                                                </div>
                                            )}
                                            <div className="flex gap-2">
                                                <Button
                                                    variant="outline"
                                                    className="flex-1 border-red-200 text-red-600 hover:bg-red-50"
                                                    disabled={processing[b.id]}
                                                    onClick={() => act(b, "declined")}
                                                >
                                                    {processing[b.id] ? <MiniSpinner size="sm" /> : "Decline"}
                                                </Button>
                                                <Button
                                                    className="flex-1 bg-[#E6C34F] text-gray-900"
                                                    disabled={processing[b.id]}
                                                    onClick={() => act(b, "accepted")}
                                                >
                                                    {processing[b.id] ? <MiniSpinner size="sm" /> : "Accept"}
                                                </Button>
                                            </div>
                                        </CardContent>
                                    </Card>
                                ))}
                            </div>
                        )}
                    </TabsContent>

                    {/* Upcoming — accepted */}
                    <TabsContent value="upcoming">
                        {upcomingConsultations.length === 0 ? (
                            <Card className="mt-4">
                                <CardContent className="flex flex-col items-center justify-center py-12">
                                    <PackageOpen className="h-12 w-12 text-gray-400 mb-2" />
                                    <p className="text-gray-600">No upcoming consultations</p>
                                </CardContent>
                            </Card>
                        ) : (
                            <div className="flex flex-col gap-3 mt-4">
                                {upcomingConsultations.map((b) => (
                                    <Card
                                        key={b.id}
                                        className="cursor-pointer hover:shadow-md transition-shadow"
                                        onClick={() => navigate(`/bookings/consultations/${b.requestId || b.id}`)}
                                    >
                                        <CardContent className="flex items-center gap-3 p-4">
                                            {avatar(b)}
                                            <div className="flex-1 min-w-0">
                                                <p className="font-medium truncate">{b.userName}</p>
                                                <p className="text-sm text-gray-500 truncate">{b.category}</p>
                                            </div>
                                            <span className="text-xs text-gray-400 hidden sm:block capitalize">
                                                {[
                                                    b.preferences?.sessionType,
                                                    typeof b.preferences?.hours === "number"
                                                        ? `${b.preferences.hours}${b.preferences.hours === 1 ? " hour" : " hours"}`
                                                        : null,
                                                ]
                                                    .filter(Boolean)
                                                    .join(" · ") || "Details pending"}
                                            </span>
                                            <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                                        </CardContent>
                                    </Card>
                                ))}
                            </div>
                        )}
                    </TabsContent>
                </Tabs>
            )}
        </div>
    );
}

export default AllConsultationsPage;
