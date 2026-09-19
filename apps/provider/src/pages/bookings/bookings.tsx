import { useEffect, useState } from "react";
import { collection, query, where, onSnapshot, Timestamp } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import { getAuth } from "firebase/auth";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable } from "@/components/ui/table.tsx";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useServicesColumns, useConsultationColumns, useCoursesColumns } from "@/lib/table/columns.tsx";
import { X } from "lucide-react";

export interface Order {
    id: string;
    bookingId: string;
    trackOrderId: string;
    // Present on consultation orders: the shared chat thread is keyed by requestId,
    // and userId is the client half of the conversation participants array.
    requestId?: string;
    userId?: string;
    userProfileImage?: string;
    // Consultation display fields used by the details/chat header.
    consultationName?: string;
    mode?: string;
    // Physical-consultation meetup address, set at booking time (client-entered).
    address?: string;
    orderType: "service" | "consultation" | "course";
    orderStatus: "upcoming" | "confirmed" | "provider_en_route" | "service_started" | "completed" | "approved" | "disputed";
    paymentStatus: "paid" | "unpaid";
    // Set by the client via updateOrderStatus when they report a problem.
    disputeReason?: string;
    // Set by the auto-approve scheduler when the client never acted in the window.
    autoApproved?: boolean;
    statusHistory?: Record<string, Timestamp>;
    service?: {
        serviceName: string;
        subcategoryName: string;
        subServiceName: string;
        price: number;
        duration: string;
    };
    totalAmount: number;
    escrowSettled?: boolean;
    payoutAmount?: number;
    platformFee?: number;
    dueDate: Timestamp | null;
    preferredDate: string;
    preferredTime: string;
    userName: string;
    userPhone: string;
    providerName: string;
    location: string;
    duration?: string | number;
    rating: number | null;
    createdAt: Timestamp;
}

// Local YYYY-MM-DD key for an order's scheduled day: prefer the dueDate
// timestamp, fall back to the preferred-date string chosen at booking time.
const orderDayKey = (order: Order): string | null => {
    let date: Date | null = null;
    if (order.dueDate?.toDate) date = order.dueDate.toDate();
    else if (order.preferredDate) {
        const d = new Date(order.preferredDate);
        if (!isNaN(d.getTime())) date = d;
    }
    if (!date) return null;
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

function OrdersPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const dateFilter = searchParams.get("date"); // YYYY-MM-DD, set by the dashboard calendar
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

    const allServiceOrders = orders.filter((o) => o.orderType === "service");
    // When the dashboard calendar deep-links a day, narrow the services list to it.
    const serviceOrders = dateFilter
        ? allServiceOrders.filter((o) => orderDayKey(o) === dateFilter)
        : allServiceOrders;
    const consultationOrders = orders.filter((o) => o.orderType === "consultation");
    const courseOrders = orders.filter((o) => o.orderType === "course");

    // Pretty label for the active date filter banner, e.g. "12 August 2026".
    const dateFilterLabel = (() => {
        if (!dateFilter) return null;
        const d = new Date(`${dateFilter}T00:00:00`);
        if (isNaN(d.getTime())) return dateFilter;
        return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    })();

    const clearDateFilter = () => {
        const next = new URLSearchParams(searchParams);
        next.delete("date");
        setSearchParams(next, { replace: true });
    };

    const upcoming = orders.filter((o) =>
        ["confirmed", "provider_en_route", "service_started"].includes(o.orderStatus)
    );
    // Past = anything the provider can no longer advance: completed (awaiting the
    // client), approved (done), and disputed (closed pending admin review). Without
    // "disputed" here a reported order would vanish from every count card.
    const past = orders.filter((o) =>
        ["completed", "approved", "disputed"].includes(o.orderStatus)
    );
    const disputed = orders.filter((o) => o.orderStatus === "disputed");

    // Row comes from the table, whose column types expose an optional id; every
    // order in these tables has one, so this just narrows to what we navigate with.
    const handleView = (row: { id?: string }, url: string) => {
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

            {/* Disputed orders need the provider's attention — surface them up top. */}
            {disputed.length > 0 && (
                <div className="mb-4 flex items-center gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 lg:w-[75%]">
                    <span className="font-medium">
                        {disputed.length} order{disputed.length > 1 ? "s" : ""} reported a problem.
                    </span>
                    <span className="text-red-700/80">Open the order to see what the client said.</span>
                </div>
            )}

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
                <div className="flex flex-wrap items-center gap-3 mb-4">
                    <h1 className="text-start text-2xl">Orders</h1>
                    {dateFilterLabel && (
                        <span className="inline-flex items-center gap-2 rounded-full bg-[#FFDB58]/20 border border-[#FFDB58] px-3 py-1 text-sm text-gray-800">
                            Services on {dateFilterLabel}
                            <button
                                type="button"
                                onClick={clearDateFilter}
                                className="rounded-full p-0.5 hover:bg-[#FFDB58]/40 transition-colors"
                                aria-label="Clear date filter"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </span>
                    )}
                </div>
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
                            onView={(row) => handleView(row, "consultations")}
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
                            onView={(row) => handleView(row, "course")}
                            className="mb-8 w-full"
                        />
                    </TabsContent>
                </Tabs>
            </div>
        </div>
    );
}

export default OrdersPage;