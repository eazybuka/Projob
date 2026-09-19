import { useEffect, useState } from "react";
import { collection, query, where, onSnapshot, Timestamp } from "firebase/firestore";
import { db } from "@/config/firebase";
import { getAuth } from "firebase/auth";
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
import { Header } from "@/components/ui/header.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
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
    orderStatus: "confirmed" | "provider_en_route" | "service_started" | "completed" | "approved" | "disputed";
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
    const [search, setSearch] = useState("");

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
        <div>
            <Header
                leftSide={
                    <>
                        <Input
                            placeholder="Search.."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            rightIcon={search ? <FaX size={10} onClick={() => setSearch("")} className="cursor-pointer" /> : undefined}
                            leftIcon={<FaSearch size={15} />}
                        />
                    </>
                }
                EnableProfile
            />

            <Card className="lg:w-[20%] md:w-[40%]">
                <CardContent>
                    <div className="text-start space-y-2">
                        <p>Upcoming Services</p>
                        <p>{loading ? "—" : upcoming.length}</p>
                    </div>
                </CardContent>
            </Card>

            <div className="pt-20 overflow-hidden">
                <Tabs defaultValue="services" className="overflow-hidden">
                    <TabsList>
                        <TabsTrigger value="services">Services</TabsTrigger>
                        <TabsTrigger value="event">Events</TabsTrigger>
                        <TabsTrigger value="consultation">Consultations</TabsTrigger>
                    </TabsList>

                    <TabsContent value="services">
                        <DataTable
                            data={serviceOrders as unknown as ServicesProps[]}
                            columns={useServicesColumns()}
                            searchPlaceholder="Search services, names, or status..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) => handleView(row, "order")}
                            className="mb-8 w-full"
                        />
                    </TabsContent>

                    <TabsContent value="event">
                        <DataTable
                            data={combinedEventOrders}
                            columns={useEventColumns()}
                            searchPlaceholder="Search services, names, or status..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) => handleView(row, "order/event")}
                            className="mb-8 w-full"
                        />
                    </TabsContent>

                    <TabsContent value="consultation">
                        <DataTable
                            data={consultationOrders as unknown as ConsultationProps[]}
                            columns={useConsultationColumns()}
                            searchPlaceholder="Search services, names, or status..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) => handleView(row, "order/consultation")}
                            className="mb-8 w-full"
                        />
                    </TabsContent>
                </Tabs>
            </div>
        </div>
    );
}

export default OrderPage;