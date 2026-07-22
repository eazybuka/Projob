import { useEffect, useState } from "react";
import { collection, query, where, onSnapshot, Timestamp } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import { getAuth } from "firebase/auth";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable } from "@/components/ui/table.tsx";
import { useNavigate } from "react-router-dom";
import { useServicesColumns, useConsultationColumns, useCoursesColumns } from "@/lib/table/columns.tsx";

export interface Order {
    id: string;
    bookingId: string;
    trackOrderId: string;
    orderType: "service" | "consultation" | "course";
    orderStatus: "confirmed" | "provider_en_route" | "service_started" | "completed" | "approved";
    paymentStatus: "paid" | "unpaid";
    service?: {
        serviceName: string;
        subcategoryName: string;
        subServiceName: string;
        price: number;
        duration: string;
    };
    totalAmount: number;
    dueDate: Timestamp | null;
    preferredDate: string;
    preferredTime: string;
    userName: string;
    userPhone: string;
    providerName: string;
    location: string;
    duration:any;
    rating: number | null;
    createdAt: Timestamp;
}

function OrdersPage() {
    const navigate = useNavigate();
    const auth = getAuth();
    const providerId = auth.currentUser?.uid;

    const [orders, setOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!providerId) return;

        const q = query(
            collection(db, "orders"),
            where("providerId", "==", providerId)
        );

        const unsub = onSnapshot(q, (snap) => {
            const data = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Order));
            setOrders(data);
            setLoading(false);
        });

        return () => unsub();
    }, [providerId]);

    const serviceOrders = orders.filter((o) => o.orderType === "service");
    const consultationOrders = orders.filter((o) => o.orderType === "consultation");
    const courseOrders = orders.filter((o) => o.orderType === "course");

    const upcoming = orders.filter((o) =>
        ["confirmed", "provider_en_route", "service_started"].includes(o.orderStatus)
    );
    const past = orders.filter((o) =>
        ["completed", "approved"].includes(o.orderStatus)
    );

    const handleView = (row: any, url: string) => {
        navigate(`${url}/${row.id}`);
    };

    return (
        <div className="overflow-x-hidden">
            <Header
                Title="My Orders"
                Buttons={
                    <Button className="px-5 py-5 border-[#FFDB58] border-2 text-[#FFDB58]" variant="outline">
                        Book a Service
                    </Button>
                }
            />

            {/* Cards — same layout as BookingsPage */}
            <div className="grid lg:grid-cols-3 md:grid-cols-2 grid-cols-1 gap-4 lg:w-[75%]">
                <Card>
                    <CardContent className="flex flex-col gap-3 justify-start items-start">
                        <p className="text-sm">All Orders</p>
                        <p className="text-2xl">{loading ? "—" : orders.length}</p>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="flex flex-col gap-3 justify-start items-start">
                        <p className="text-sm">Upcoming Orders</p>
                        <p className="text-2xl">{loading ? "—" : upcoming.length}</p>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="flex flex-col gap-3 justify-start items-start">
                        <p className="text-sm">Past Orders</p>
                        <p className="text-2xl">{loading ? "—" : past.length}</p>
                    </CardContent>
                </Card>
            </div>

            {/* Table — same tab structure as BookingsPage */}
            <div className="pt-20 overflow-hidden">
                <h1 className="text-start text-2xl mb-4">Orders</h1>
                <Tabs defaultValue="services" className="">
                    <TabsList>
                        <TabsTrigger value="services">Services</TabsTrigger>
                        <TabsTrigger value="consultations">Consultations</TabsTrigger>
                        <TabsTrigger value="courses">Courses</TabsTrigger>
                    </TabsList>

                    <TabsContent value="services">
                        <DataTable
                            data={serviceOrders}
                            columns={useServicesColumns()}
                            searchPlaceholder="Search services, names, or status..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) => handleView(row, "services")}
                            className="mb-8 w-full"
                        />
                    </TabsContent>

                    <TabsContent value="consultations">
                        <DataTable
                            data={consultationOrders}
                            columns={useConsultationColumns()}
                            searchPlaceholder="Search consultations, or status..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) => handleView(row, "/orders")}
                            className="mb-8 w-full"
                        />
                    </TabsContent>

                    <TabsContent value="courses">
                        <DataTable
                            data={courseOrders}
                            columns={useCoursesColumns()}
                            searchPlaceholder="Search courses, or status..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) => handleView(row, "/orders")}
                            className="mb-8 w-full"
                        />
                    </TabsContent>
                </Tabs>
            </div>
        </div>
    );
}

export default OrdersPage;