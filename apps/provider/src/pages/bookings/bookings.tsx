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
import { SERVICES_ENABLED } from "@/lib/features";
import { X, Calendar, Clock, CheckCircle2, Package, AlertCircle } from "lucide-react";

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
    sessionType?: "online" | "physical";
    // Online-consultation review/auto-completion time gate (preferred start + booked hours).
    sessionEndsAt?: Timestamp;
    // Physical-consultation meetup address, set at booking time (client-entered).
    address?: string;
    orderType: "service" | "consultation" | "course";
    orderStatus: "upcoming" | "confirmed" | "provider_en_route" | "provider_arrived" | "service_started" | "completed" | "approved" | "disputed" | "refunded" | "cancelled_client_no_show" | "cancelled_provider_no_show" | "cancelled_by_client" | "cancelled";
    providerArrivedAt?: Timestamp;
    providerLate?: boolean;
    providerLateMinutes?: number;
    providerLateFineApplied?: boolean;
    providerLateFineAmount?: number;
    clientLate?: boolean;
    clientLateMinutes?: number;
    clientLateFee?: number;
    paymentStatus: "paid" | "unpaid";
    // Set by the client via updateOrderStatus when they report a problem.
    disputeReason?: string;
    disputedAt?: Timestamp;
    // Set by submitDisputeRebuttal (provider-only) once they respond to a dispute.
    disputeRebuttal?: {
        text: string;
        evidenceUrls: string[];
        submittedAt?: Timestamp;
    };
    // Set by resolveOrderDispute (admin-only) once a disputed order is resolved.
    disputeResolution?: {
        resolution: "release_to_provider" | "refund_customer";
        adminNotes?: string;
        resolvedBy?: string;
        resolvedAt?: Timestamp;
    };
    // Set by the auto-approve scheduler when the client never acted in the window.
    autoApproved?: boolean;
    // Messaging access control: set when order reaches terminal status (completed, cancelled, refunded, etc.)
    resolvedAt?: Timestamp;
    resolutionStatus?: string;
    statusHistory?: Record<string, Timestamp>;
    service?: {
        serviceName: string;
        subcategoryName: string;
        subServiceName: string;
        price: number;
        duration: string;
    };
    services?: Array<{
        name?: string;
        serviceName?: string;
        price: number;
        subServiceName?: string;
        duration?: string;
        categoryName?: string;
    }>;
    pricing?: {
        servicesSubtotal: number;
        transportFee: number;
        vatAmount: number;
        grossTotal: number;
        platformCommissionRate: number;
        providerTotalPayout: number;
    };
    startOtp?: string;
    startOtpVerified?: boolean;
    totalAmount: number;
    escrowSettled?: boolean;
    payoutAmount?: number;
    platformFee?: number;
    dueDate: Timestamp | null;
    preferredDate: string;
    preferredTime: string;
    userName: string;
    userPhone: string;
    providerId?: string;
    providerName: string;
    location: string;
    userLocation?: { latitude?: number; longitude?: number; lat?: number; lng?: number; address?: string };
    notes?: string;
    duration?: string | number;
    hours?: number;
    price?: number;
    rating: number | null;
    createdAt: Timestamp;
    subStatus?: "client_no_show" | "provider_no_show" | "unattended_mutual_no_show" | "pro_rata_settled" | string;
    clientRefund?: number;
    providerPayout?: number;
    cancellationReason?: string;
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
    // Services are paused for launch, but a provider who already has service jobs keeps them.
    const showServiceOrders = SERVICES_ENABLED || allServiceOrders.length > 0;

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
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12 overflow-x-hidden">
            <Header
                Title="My Orders"
                Buttons={
                    SERVICES_ENABLED ? (
                        <Button
                            className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold px-5 py-2.5 rounded-xl shadow-xs transition-all flex items-center gap-2"
                            onClick={() => navigate("/service-provider")}
                        >
                            <Calendar className="w-4 h-4" /> Provider Services
                        </Button>
                    ) : (
                        <Button
                            className="bg-[#FFDB58] hover:bg-[#F2CE46] text-slate-950 font-bold px-5 py-2.5 rounded-xl shadow-xs transition-all flex items-center gap-2"
                            onClick={() => navigate("/marketplace/orders")}
                        >
                            <Package className="w-4 h-4" /> Store Orders
                        </Button>
                    )
                }
            />

            {/* Disputed orders need the provider's attention — surface them up top. */}
            {disputed.length > 0 && (
                <div className="mb-6 flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50/80 p-4 text-sm text-amber-900 shadow-xs">
                    <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0" />
                    <div>
                        <span className="font-bold">
                            {disputed.length} order{disputed.length > 1 ? "s" : ""} reported a problem.
                        </span>
                        <span className="text-amber-800 ml-1">Open the order to review client feedback and resolve.</span>
                    </div>
                </div>
            )}

            {/* KPI Stat Cards */}
            <div className="grid lg:grid-cols-3 md:grid-cols-3 grid-cols-1 gap-4">
                <Card className="card-modern">
                    <CardContent className="flex flex-col gap-2 p-5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-500">All Orders</span>
                            <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                                <Package className="w-4 h-4" />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-slate-900 tracking-tight">
                            {loading ? "—" : orders.length}
                        </p>
                        <span className="text-[11px] text-slate-400 font-medium">Lifetime bookings</span>
                    </CardContent>
                </Card>

                <Card className="card-modern">
                    <CardContent className="flex flex-col gap-2 p-5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-500">Upcoming Orders</span>
                            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                                <Clock className="w-4 h-4" />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-amber-600 tracking-tight">
                            {loading ? "—" : upcoming.length}
                        </p>
                        <span className="text-[11px] text-slate-400 font-medium">In-progress or scheduled</span>
                    </CardContent>
                </Card>

                <Card className="card-modern">
                    <CardContent className="flex flex-col gap-2 p-5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-500">Past Orders</span>
                            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                                <CheckCircle2 className="w-4 h-4" />
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-slate-700 tracking-tight">
                            {loading ? "—" : past.length}
                        </p>
                        <span className="text-[11px] text-slate-400 font-medium">Completed & settled</span>
                    </CardContent>
                </Card>
            </div>

            {/* Table — same tab structure as BookingsPage */}
            <div className="pt-8 overflow-hidden">
                <div className="flex flex-wrap items-center gap-3 mb-4">
                    <div>
                        <h2 className="text-base font-bold text-slate-900">Order Management</h2>
                        <p className="text-xs text-slate-500">Track and fulfill client bookings across services, consultations, and courses</p>
                    </div>
                    {dateFilterLabel && (
                        <span className="inline-flex items-center gap-2 rounded-full bg-amber-100 border border-amber-300 px-3 py-1 text-xs font-bold text-amber-900 shadow-2xs">
                            Services on {dateFilterLabel}
                            <button
                                type="button"
                                onClick={clearDateFilter}
                                className="rounded-full p-0.5 hover:bg-amber-200 transition-colors"
                                aria-label="Clear date filter"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </span>
                    )}
                </div>

                <div className="card-modern p-4 lg:p-6 bg-white/90">
                    <Tabs defaultValue={showServiceOrders ? "services" : "consultations"} className="w-full">
                        <TabsList className="bg-slate-100 p-1 rounded-xl mb-4">
                            {showServiceOrders && (
                                <TabsTrigger value="services" className="rounded-lg text-xs font-bold data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:shadow-2xs">
                                    Services ({serviceOrders.length})
                                </TabsTrigger>
                            )}
                            <TabsTrigger value="consultations" className="rounded-lg text-xs font-bold data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:shadow-2xs">
                                Consultations ({consultationOrders.length})
                            </TabsTrigger>
                            <TabsTrigger value="courses" className="rounded-lg text-xs font-bold data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:shadow-2xs">
                                Courses ({courseOrders.length})
                            </TabsTrigger>
                        </TabsList>

                        <TabsContent value="services">
                            <DataTable
                                data={serviceOrders}
                                columns={useServicesColumns()}
                                searchPlaceholder="Search services or client names..."
                                filters={[{ id: "status", title: "Status", getValue: (row) => row.orderStatus }]}
                                initialSorting={[{ id: "preferredDate", desc: true }]}
                                emptyState={{ title: "No service bookings yet", description: "Jobs you accept will show up here." }}
                                enableActions={true}
                                onView={(row) => handleView(row, "services")}
                                className="w-full"
                            />
                        </TabsContent>

                        <TabsContent value="consultations">
                            <DataTable
                                data={consultationOrders}
                                columns={useConsultationColumns()}
                                searchPlaceholder="Search consultations or client names..."
                                filters={[{ id: "status", title: "Status", getValue: (row) => row.orderStatus }]}
                                initialSorting={[{ id: "preferredDate", desc: true }]}
                                emptyState={{ title: "No consultations yet", description: "Consultations clients book with you will show up here." }}
                                enableActions={true}
                                onView={(row) => handleView(row, "consultations")}
                                className="w-full"
                            />
                        </TabsContent>

                        <TabsContent value="courses">
                            <DataTable
                                data={courseOrders}
                                columns={useCoursesColumns()}
                                searchPlaceholder="Search courses or student names..."
                                filters={[{ id: "status", title: "Status", getValue: (row) => row.orderStatus }]}
                                initialSorting={[{ id: "preferredDate", desc: true }]}
                                emptyState={{ title: "No course enrolments yet", description: "Students who buy your courses will show up here." }}
                                enableActions={true}
                                onView={(row) => handleView(row, "course")}
                                className="w-full"
                            />
                        </TabsContent>
                    </Tabs>
                </div>
            </div>
        </div>
    );
}

export default OrdersPage;