import { useEffect, useState } from "react";
import { collection, query, where, onSnapshot, Timestamp } from "firebase/firestore";
import { db } from "@/config/firebase";
import { getAuth } from "firebase/auth";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable } from "@/components/ui/table.tsx";
import { useServicesColumns, useEventColumns, useConsultationColumns } from "@/lib/column.tsx";
import { useNavigate } from "react-router-dom";
import type { ServicesProps, EventProps, ConsultationProps } from "../../../interfaces/interfaces.ts";

export interface Order {
    id: string;
    bookingId: string;
    trackOrderId: string;
    orderType: "service" | "event" | "consultation";
    orderStatus: "confirmed" | "provider_en_route" | "service_started" | "completed" | "approved" | "disputed" | "refunded";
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
    providerId?: string;
    providerName: string;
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
        <div className="px-4 lg:px-8 pb-16 max-w-7xl mx-auto space-y-8">
            {/* Header */}
            <div className="pt-2">
                <h1 className="text-2xl font-black text-gray-900 tracking-tight">Order Management & Bookings</h1>
                <p className="text-xs sm:text-sm text-gray-500 mt-1">
                    Track incoming services, view verified event passes, and manage expert consultations.
                </p>
            </div>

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
                <Tabs defaultValue="services" className="overflow-hidden">
                    <TabsList className="bg-slate-100/90 p-1 rounded-xl mb-6">
                        <TabsTrigger value="services" className="rounded-lg text-xs font-bold px-4 py-2">
                            Services ({serviceOrders.length})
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