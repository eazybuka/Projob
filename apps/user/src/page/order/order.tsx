import { useEffect, useState } from "react";
import { collection, query, where, onSnapshot, Timestamp } from "firebase/firestore";
import { db } from "@/config/firebase";
import { getAuth } from "firebase/auth";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable } from "@/components/ui/table.tsx";
import { useServicesColumns, useEventColumns, useConsultationColumns } from "@/lib/column.tsx";
import { useNavigate } from "react-router-dom";
import type { ServicesProps, EventProps, ConsultationProps } from "../../../interfaces/interfaces.ts";
import { useCart } from "@/context/cart-context.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar.tsx";
import { ArrowRight, Clock, Star, Sparkles, MapPin } from "lucide-react";

export interface Order {
    id: string;
    bookingId: string;
    trackOrderId: string;
    orderType: "service" | "event" | "consultation";
    orderStatus: "confirmed" | "provider_en_route" | "provider_arrived" | "service_started" | "completed" | "approved" | "disputed" | "refunded" | "cancelled_client_no_show" | "cancelled_provider_no_show" | "cancelled_by_client" | "cancelled";
    providerArrivedAt?: Timestamp;
    providerLate?: boolean;
    providerLateMinutes?: number;
    providerLateFineApplied?: boolean;
    providerLateFineAmount?: number;
    clientLate?: boolean;
    clientLateMinutes?: number;
    clientLateFee?: number;
    refundAmount?: number;
    paymentStatus: "paid" | "unpaid";
    service: {
        serviceName: string;
        subcategoryName: string;
        subServiceName: string;
        serviceId?: string;
        price: number;
        duration: string;
    };
    totalAmount: number;
    dueDate: Timestamp | null;
    preferredDate: string;
    preferredTime: string;
    userId?: string;
    userName: string;
    userPhone: string;
    userProfileImage?: string;
    providerId?: string;
    providerName: string;
    providerPhone?: string;
    providerProfileImage?: string;
    providerDistance?: number;
    location: string;
    userLocation: { latitude: number; longitude: number } | null;
    providerLocation?: { latitude: number; longitude: number } | null;
    rating: number | null;
    serviceRating?: number | null;
    review?: string | null;
    ratedAt?: Timestamp | null;
    autoApproved?: boolean;
    disputeReason?: string | null;
    disputedAt?: Timestamp | null;
    disputeResolution?: {
        resolution: string;
        adminNotes: string;
        resolvedAt: Timestamp | any;
        resolvedBy: string;
    };
    // Messaging access control: set when order reaches terminal status
    resolvedAt?: Timestamp;
    resolutionStatus?: string;
    startOtp?: string;
    startOtpVerified?: boolean;
    services?: Array<{
        serviceId?: string;
        subcategoryId?: string;
        subcategoryName?: string;
        subServiceId?: string;
        serviceName?: string;
        subServiceName?: string;
        price: number;
        duration?: string;
    }>;
    pricing?: {
        servicesSubtotal: number;
        transportFee: number;
        vatAmount: number;
        grossTotal: number;
        platformCommissionRate: number;
        platformCommissionAmount: number;
        providerServiceEarnings: number;
        providerTransportEarnings: number;
        providerTotalPayout: number;
    };
    escrowSettled?: boolean;
    escrowRefunded?: boolean;
    payoutAmount?: number;
    createdAt: Timestamp;
    statusHistory?: Record<string, Timestamp>;
}

function OrderPage() {
    const navigate = useNavigate();
    const auth = getAuth();
    const userId = auth.currentUser?.uid;
    const { pendingRequests, hasAcceptedUnpaid } = useCart();

    const [orders, setOrders] = useState<Order[]>([]);
    const [realEventOrders, setRealEventOrders] = useState<EventProps[]>([]);
    const [loading, setLoading] = useState(true);

    // Realtime listener on orders where userId matches current user
    useEffect(() => {
        if (!userId) return;

        const q = query(
            collection(db, "orders"),
            where("userId", "==", userId)
        );

        const unsub = onSnapshot(q, (snap) => {
            const data = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Order));
            setOrders(data);
            setLoading(false);
        });

        return () => unsub();
    }, [userId]);

    // Realtime listener on eventOrders collection
    useEffect(() => {
        if (!userId) return;

        const q = query(
            collection(db, "eventOrders"),
            where("userId", "==", userId)
        );

        const unsub = onSnapshot(q, (snap) => {
            const data: EventProps[] = snap.docs.map((d) => {
                const item = d.data();
                return {
                    id: d.id,
                    image: item.eventBannerUrl || "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1200&q=80",
                    eventName: item.eventTitle || "Event",
                    ticketId: d.id,
                    Address: item.venueDisplay || "Venue TBA",
                    NumberOfTicket: item.totalQuantity || 1,
                    date: item.eventStartDateTime || (item.createdAt?.toDate ? item.createdAt.toDate().toISOString() : new Date().toISOString()),
                    time: item.eventStartDateTime ? new Date(item.eventStartDateTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "TBA",
                    duration: "Standard",
                };
            });
            setRealEventOrders(data);
        }, (err) => {
            console.warn("Could not listen to eventOrders:", err);
        });

        return () => unsub();
    }, [userId]);

    const serviceOrders = orders.filter((o) => o.orderType === "service");
    const legacyEventOrders = orders.filter((o) => o.orderType === "event");
    const combinedEventOrders = [...realEventOrders, ...(legacyEventOrders as unknown as EventProps[])];
    const consultationOrders = orders.filter((o) => o.orderType === "consultation");

    const upcoming = orders.filter((o) =>
        ["confirmed", "provider_en_route", "service_started"].includes(o.orderStatus)
    );

    const handleView = (row: any, url: string) => {
        navigate(`/${url}/${row.id}`);
    };

    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-16 space-y-8">
            {/* Header */}
            <div className="pt-2">
                <h1 className="text-2xl font-black text-gray-900 tracking-tight">Order Management & Bookings</h1>
                <p className="text-xs sm:text-sm text-gray-500 mt-1">
                    Track incoming services, view verified event passes, and manage expert consultations.
                </p>
            </div>

            {/* Pending Payment Recovery Alert Banner */}
            {hasAcceptedUnpaid && (
                <div className="rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-amber-500/15 via-yellow-500/10 to-amber-500/5 border-2 border-amber-400 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-400 text-gray-950 flex items-center justify-center shrink-0 shadow-xs font-bold">
                            <Sparkles className="w-5 h-5 animate-spin" />
                        </div>
                        <div>
                            <h3 className="text-sm sm:text-base font-extrabold text-gray-950">
                                You have booking(s) awaiting payment!
                            </h3>
                            <p className="text-xs text-gray-600 mt-0.5">
                                A matched service provider is reserved for you. Complete payment to finalize and confirm the appointment.
                            </p>
                        </div>
                    </div>

                    <Button
                        onClick={() => {
                            const firstAccepted = pendingRequests.find((r) => r.status === "accepted");
                            if (firstAccepted) {
                                navigate(`/services/payment-summary?requestId=${firstAccepted.id}`);
                            }
                        }}
                        className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-extrabold text-xs px-5 py-2.5 rounded-xl shadow-xs cursor-pointer shrink-0 w-full sm:w-auto"
                    >
                        <span>Pay For Booking Now</span>
                        <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                    </Button>
                </div>
            )}

            {/* 3 Metric Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="card-modern rounded-2xl p-5 bg-white flex items-center justify-between">
                    <div>
                        <span className="text-xs font-semibold text-gray-500">Upcoming Active Services</span>
                        <p className="text-2xl font-black text-gray-900 mt-1">
                            {loading ? "—" : upcoming.length}
                        </p>
                        <span className="text-[11px] font-bold text-emerald-600">
                            {upcoming.length > 0 ? "Requires your attention" : "All current orders complete"}
                        </span>
                    </div>
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                        <span className="text-lg font-black">⚡</span>
                    </div>
                </div>

                <div className="card-modern rounded-2xl p-5 bg-white flex items-center justify-between">
                    <div>
                        <span className="text-xs font-semibold text-gray-500">All Service Bookings</span>
                        <p className="text-2xl font-black text-gray-900 mt-1">
                            {loading ? "—" : serviceOrders.length}
                        </p>
                        <span className="text-[11px] font-bold text-amber-600">
                            On-demand home & business
                        </span>
                    </div>
                    <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                        <span className="text-lg font-black">🛠️</span>
                    </div>
                </div>

                <div className="card-modern rounded-2xl p-5 bg-white flex items-center justify-between">
                    <div>
                        <span className="text-xs font-semibold text-gray-500">Events & Consultations</span>
                        <p className="text-2xl font-black text-gray-900 mt-1">
                            {loading ? "—" : combinedEventOrders.length + consultationOrders.length}
                        </p>
                        <span className="text-[11px] font-bold text-indigo-600">
                            Tickets & mentorship passes
                        </span>
                    </div>
                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                        <span className="text-lg font-black">🎟️</span>
                    </div>
                </div>
            </div>

            {/* Orders Data Section */}
            <div className="card-modern rounded-2xl p-5 sm:p-6 bg-white overflow-hidden">
                <Tabs defaultValue={hasAcceptedUnpaid ? "pending" : "services"} className="overflow-hidden">
                    <TabsList className="bg-slate-100/90 p-1 rounded-xl mb-6 flex flex-wrap gap-1">
                        <TabsTrigger value="services" className="rounded-lg text-xs font-bold px-4 py-2">
                            Services ({serviceOrders.length})
                        </TabsTrigger>
                        <TabsTrigger value="pending" className="rounded-lg text-xs font-bold px-4 py-2 relative">
                            {hasAcceptedUnpaid && (
                                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                            )}
                            Pending Payments ({pendingRequests.length})
                        </TabsTrigger>
                        <TabsTrigger value="event" className="rounded-lg text-xs font-bold px-4 py-2">
                            Events ({combinedEventOrders.length})
                        </TabsTrigger>
                        <TabsTrigger value="consultation" className="rounded-lg text-xs font-bold px-4 py-2">
                            Consultations ({consultationOrders.length})
                        </TabsTrigger>
                    </TabsList>

                    <TabsContent value="services">
                        <DataTable
                            data={serviceOrders as unknown as ServicesProps[]}
                            columns={useServicesColumns()}
                            searchPlaceholder="Search services, provider name, or status..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) => handleView(row, "order")}
                            className="w-full"
                        />
                    </TabsContent>

                    <TabsContent value="pending">
                        {pendingRequests.length === 0 ? (
                            <div className="py-12 text-center text-gray-500 text-xs">
                                No pending bookings awaiting payment. All your service bookings are settled!
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {pendingRequests.map((req) => {
                                    const isAccepted = req.status === "accepted";
                                    return (
                                        <div
                                            key={req.id}
                                            className={`p-5 rounded-2xl border transition-all ${
                                                isAccepted
                                                    ? "bg-gradient-to-br from-amber-50/70 via-white to-amber-50/40 border-amber-300 shadow-xs"
                                                    : "bg-white border-slate-200"
                                            }`}
                                        >
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                                                <div className="flex items-center gap-2">
                                                    <span
                                                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                                                            isAccepted
                                                                ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                                                : "bg-amber-100 text-amber-800 border border-amber-300 animate-pulse"
                                                        }`}
                                                    >
                                                        <span
                                                            className={`w-2 h-2 rounded-full ${
                                                                isAccepted ? "bg-emerald-600" : "bg-amber-600"
                                                            }`}
                                                        />
                                                        {isAccepted
                                                            ? "Provider Accepted • Payment Required"
                                                            : "Matching Provider"}
                                                    </span>
                                                    <span className="text-xs text-gray-400">
                                                        Request #{req.id.slice(-6)}
                                                    </span>
                                                </div>

                                                <span className="text-base font-black text-gray-950">
                                                    ₦{(req.totalAmount || 0).toLocaleString("en-NG")}
                                                </span>
                                            </div>

                                            {isAccepted && (
                                                <div className="flex items-center justify-between p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 mb-3">
                                                    <div className="flex items-center gap-3">
                                                        <Avatar className="w-10 h-10 border border-amber-300 ring-2 ring-amber-200">
                                                            <AvatarImage src={req.acceptedByProfileImage} />
                                                            <AvatarFallback className="bg-amber-200 font-black text-xs">
                                                                {req.acceptedByName?.slice(0, 2).toUpperCase() || "PRO"}
                                                            </AvatarFallback>
                                                        </Avatar>
                                                        <div>
                                                            <h4 className="text-xs font-bold text-gray-900">
                                                                {req.acceptedByName || "Assigned Provider"}
                                                            </h4>
                                                            <div className="flex items-center gap-2 text-[10px] text-gray-600 mt-0.5">
                                                                {typeof req.acceptedByRating === "number" && (
                                                                    <span className="flex items-center text-amber-600 font-bold">
                                                                        <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400 mr-0.5" />
                                                                        {req.acceptedByRating.toFixed(1)}
                                                                    </span>
                                                                )}
                                                                {req.acceptedByDistance ? (
                                                                    <span>• {req.acceptedByDistance.toFixed(1)} km away</span>
                                                                ) : null}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                                                        Reserved for You
                                                    </span>
                                                </div>
                                            )}

                                            <div className="space-y-1.5 mb-4 text-xs">
                                                <p className="font-bold text-gray-900">
                                                    {req.services?.map((s) => s.subServiceName || s.serviceName).join(", ") ||
                                                        "Requested Services"}
                                                </p>
                                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-gray-500 text-[11px]">
                                                    {req.preferredDate && (
                                                        <div className="flex items-center gap-1">
                                                            <Clock className="w-3.5 h-3.5 text-gray-400" />
                                                            <span>
                                                                {req.preferredDate} at {req.preferredTime}
                                                            </span>
                                                        </div>
                                                    )}
                                                    {req.userAddress && (
                                                        <div className="flex items-center gap-1 truncate max-w-xs">
                                                            <MapPin className="w-3.5 h-3.5 text-gray-400" />
                                                            <span className="truncate">{req.userAddress}</span>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-3 pt-2 border-t border-gray-100">
                                                {isAccepted ? (
                                                    <Button
                                                        onClick={() =>
                                                            navigate(`/services/payment-summary?requestId=${req.id}`)
                                                        }
                                                        className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-extrabold text-xs h-9 px-5 rounded-xl cursor-pointer shadow-xs flex items-center gap-1.5"
                                                    >
                                                        <span>Complete Payment (₦{(req.totalAmount || 0).toLocaleString("en-NG")})</span>
                                                        <ArrowRight className="w-3.5 h-3.5" />
                                                    </Button>
                                                ) : (
                                                    <Button
                                                        variant="outline"
                                                        onClick={() => navigate(`/services/match-result/${req.id}`)}
                                                        className="border-amber-300 text-amber-800 hover:bg-amber-50 font-bold text-xs h-9 px-4 rounded-xl cursor-pointer"
                                                    >
                                                        View Radar Match Status
                                                    </Button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value="event">
                        <DataTable
                            data={combinedEventOrders}
                            columns={useEventColumns()}
                            searchPlaceholder="Search events, venue, or ticket ID..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) => handleView(row, "order/event")}
                            className="w-full"
                        />
                    </TabsContent>

                    <TabsContent value="consultation">
                        <DataTable
                            data={consultationOrders as unknown as ConsultationProps[]}
                            columns={useConsultationColumns()}
                            searchPlaceholder="Search consultations or experts..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) => handleView(row, "order/consultation")}
                            className="w-full"
                        />
                    </TabsContent>
                </Tabs>
            </div>
        </div>
    );
}

export default OrderPage;