import { useEffect, useRef, useState, useCallback } from "react";
import { useParams } from "react-router-dom";
import { doc, onSnapshot, Timestamp } from "firebase/firestore";
import { db } from "@/config/firebase";
import { getFunctions, httpsCallable } from "firebase/functions";
import {
    GoogleMap,
    useJsApiLoader,
    Marker,
    DirectionsRenderer,
} from "@react-google-maps/api";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge.tsx";
import { CheckCircle } from "lucide-react";
import type {Order} from "@/page/order/order.tsx";


const GOOGLE_MAPS_LIBRARIES: ("places" | "geometry")[] = ["places", "geometry"];

const MAP_CONTAINER_STYLE = { width: "100%", height: "320px", borderRadius: "12px" };

const ORDER_STEPS: { status: Order["orderStatus"]; title: string }[] = [
    { status: "confirmed", title: "Order Confirmed" },
    { status: "provider_en_route", title: "Provider En Route" },
    { status: "service_started", title: "Service Started" },
    { status: "completed", title: "Service Completed" },
    { status: "approved", title: "Order Approved" },
];

const STATUS_COLOR: Record<Order["orderStatus"], string> = {
    confirmed: "bg-yellow-100 text-yellow-800",
    provider_en_route: "bg-blue-100 text-blue-800",
    service_started: "bg-purple-100 text-purple-800",
    completed: "bg-green-100 text-green-800",
    approved: "bg-emerald-100 text-emerald-800",
};

const STATUS_LABEL: Record<Order["orderStatus"], string> = {
    confirmed: "Confirmed",
    provider_en_route: "En Route",
    service_started: "In Progress",
    completed: "Completed",
    approved: "Approved",
};


const formatDate = (ts: Timestamp | null, fallback?: string): string => {
    if (ts?.toDate)
        return ts.toDate().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    if (fallback) return fallback;
    return "—";
};

const formatTimestamp = (ts: Timestamp | null | undefined): string => {
    if (!ts?.toDate) return "";
    return ts.toDate().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

const formatCurrency = (n: number) => `₦${n.toLocaleString("en-NG")}`;

interface LiveMapProps {
    providerLocation: { latitude: number; longitude: number };
    clientLocation: { latitude: number; longitude: number };
}

function LiveMap({ providerLocation, clientLocation }: LiveMapProps) {
    const { isLoaded } = useJsApiLoader({
        googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string,
        libraries: GOOGLE_MAPS_LIBRARIES,
    });

    const [directions, setDirections] = useState<google.maps.DirectionsResult | null>(null);
    const mapRef = useRef<google.maps.Map | null>(null);

    const providerLatLng = {
        lat: providerLocation.latitude,
        lng: providerLocation.longitude,
    };
    const clientLatLng = {
        lat: clientLocation.latitude,
        lng: clientLocation.longitude,
    };

    const onMapLoad = useCallback((map: google.maps.Map) => {
        mapRef.current = map;
    }, []);

    useEffect(() => {
        if (!isLoaded || !providerLocation || !clientLocation) return;

        const directionsService = new window.google.maps.DirectionsService();
        directionsService.route(
            {
                origin: providerLatLng,
                destination: clientLatLng,
                travelMode: window.google.maps.TravelMode.DRIVING,
            },
            (result, status) => {
                if (status === "OK" && result) {
                    setDirections(result);
                    if (mapRef.current) {
                        const bounds = new window.google.maps.LatLngBounds();
                        bounds.extend(providerLatLng);
                        bounds.extend(clientLatLng);
                        mapRef.current.fitBounds(bounds);
                    }
                }
            }
        );
    }, [isLoaded, providerLocation.latitude, providerLocation.longitude]);

    if (!isLoaded) {
        return (
            <div className="w-full h-[320px] rounded-xl bg-gray-100 flex items-center justify-center text-sm text-gray-500">
                Loading map...
            </div>
        );
    }

    return (
        <GoogleMap
            mapContainerStyle={MAP_CONTAINER_STYLE}
            center={providerLatLng}
            zoom={13}
            onLoad={onMapLoad}
            options={{
                disableDefaultUI: false,
                zoomControl: true,
                streetViewControl: false,
                mapTypeControl: false,
                fullscreenControl: true,
            }}
        >
            <Marker
                position={providerLatLng}
                title="Your Provider"
                icon={{
                    url: "https://maps.google.com/mapfiles/ms/icons/blue-dot.png",
                    scaledSize: new window.google.maps.Size(40, 40),
                }}
            />
            <Marker
                position={clientLatLng}
                title="Service Location"
                icon={{
                    url: "https://maps.google.com/mapfiles/ms/icons/red-dot.png",
                    scaledSize: new window.google.maps.Size(40, 40),
                }}
            />
            {directions && (
                <DirectionsRenderer
                    directions={directions}
                    options={{ suppressMarkers: true, polylineOptions: { strokeColor: "#3B82F6", strokeWeight: 4 } }}
                />
            )}
        </GoogleMap>
    );
}

function OrderDetailsPage() {
    const { id } = useParams<{ id: string }>();

    const [order, setOrder] = useState<(Order & { statusHistory?: Record<string, Timestamp> }) | null>(null);
    const [loading, setLoading] = useState(true);
    const [approving, setApproving] = useState(false);

    useEffect(() => {
        if (!id) return;

        const unsub = onSnapshot(doc(db, "orders", id), (snap) => {
            if (snap.exists()) {
                setOrder({ id: snap.id, ...snap.data() } as any);
            }
            setLoading(false);
        });

        return () => unsub();
    }, [id]);

    const handleApprove = async () => {
        if (!id) return;
        try {
            setApproving(true);
            const functions = getFunctions();
            const updateOrderStatus = httpsCallable(functions, "updateOrderStatus");
            await updateOrderStatus({ orderId: id, newStatus: "approved" });
            // onSnapshot updates the UI automatically
        } catch (err: any) {
            console.error("Failed to approve order:", err.message);
        } finally {
            setApproving(false);
        }
    };

    const OrderTracker = () => {
        const currentStepIndex = ORDER_STEPS.findIndex((s) => s.status === order?.orderStatus);

        return (
            <div className="flex flex-col space-y-4 px-4">
                {ORDER_STEPS.map((step, index) => {
                    const isCompleted = index <= currentStepIndex;
                    const timestampForStep = order?.statusHistory?.[step.status];

                    return (
                        <div key={step.status} className="flex items-start space-x-4">
                            <div className="flex flex-col items-center">
                                <div
                                    className={`w-8 h-8 rounded-full flex items-center justify-center border-2 ${
                                        isCompleted
                                            ? "bg-green-500 border-green-500"
                                            : "bg-gray-200 border-gray-300"
                                    }`}
                                >
                                    {isCompleted && <CheckCircle className="w-5 h-5 text-white" />}
                                </div>
                                {index < ORDER_STEPS.length - 1 && (
                                    <div
                                        className={`w-px h-12 mt-2 ${
                                            isCompleted ? "bg-green-500" : "bg-gray-300"
                                        }`}
                                    />
                                )}
                            </div>

                            <div className="flex-1 pb-8">
                                <div className="flex flex-col space-y-1">
                                    <h4 className={`font-medium ${isCompleted ? "text-gray-900" : "text-gray-500"}`}>
                                        {step.title}
                                    </h4>
                                    <p className="text-sm text-gray-500">
                                        {timestampForStep
                                            ? formatTimestamp(timestampForStep)
                                            : isCompleted
                                                ? "—"
                                                : "Pending"}
                                    </p>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-48 text-muted-foreground">
                Loading order...
            </div>
        );
    }

    if (!order) {
        return (
            <div className="flex items-center justify-center h-48 text-muted-foreground">
                Order not found.
            </div>
        );
    }

    const showLiveMap =
        order.orderStatus === "provider_en_route" &&
        order.providerLocation &&
        order.userLocation;

    return (
        <div>
            <div className="py-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/order">My Orders</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Order Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header
                leftSide={<p>Order Details</p>}
                rightSide={
                    <Sheet>
                        <SheetTrigger asChild>
                            <Button variant="outline" className="border-[#FFDB58] border-2 text-[#FFDB58]">
                                Track Order
                            </Button>
                        </SheetTrigger>
                        <SheetContent className="overflow-scroll scrollbar-hide">
                            <SheetHeader>
                                <SheetTitle className="text-xl font-semibold">Track Order</SheetTitle>
                            </SheetHeader>

                            <div className="py-2">
                                <OrderTracker />
                            </div>

                            <SheetFooter className="flex flex-col space-y-2">
                                {/* Only appears when provider has marked service as completed */}
                                {order.orderStatus === "completed" && (
                                    <Button
                                        className="w-full bg-green-600 hover:bg-green-700"
                                        onClick={handleApprove}
                                        disabled={approving}
                                    >
                                        {approving ? "Approving..." : "✅ Approve Service"}
                                    </Button>
                                )}
                                <SheetClose asChild>
                                    <Button variant="outline" className="w-full">
                                        Close
                                    </Button>
                                </SheetClose>
                            </SheetFooter>
                        </SheetContent>
                    </Sheet>
                }
            />

            {showLiveMap && (
                <div className="mb-8 lg:w-[65%]">
                    <p className="text-sm text-blue-600 font-medium mb-2 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse inline-block" />
                        Your provider is on the way — live location
                    </p>
                    <LiveMap
                        providerLocation={order.providerLocation!}
                        clientLocation={{
                            latitude: order.userLocation!.latitude,
                            longitude: order.userLocation!.longitude,
                        }}
                    />
                </div>
            )}

            <div className="flex flex-col gap-10 lg:w-[65%] text-sm md:text-md lg:text-md">
                {/* Row 1 — Identifiers */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Booking ID</p>
                        <p>{order.bookingId}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Date Created</p>
                        <p>{formatDate(order.createdAt)}</p>
                    </div>
                </div>

                {/* Row 2 — Status */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Status</p>
                        <Badge className={STATUS_COLOR[order.orderStatus]}>
                            {STATUS_LABEL[order.orderStatus]}
                        </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Track Order</p>
                        <p>{order.trackOrderId}</p>
                    </div>
                </div>

                {/* Row 3 — Service details */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Services</p>
                        <p>{order.service?.serviceName || "—"}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Sub Categories</p>
                        <p>{order.service?.subcategoryName || "—"}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Price</p>
                        <p className="font-semibold">{formatCurrency(order.totalAmount)}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Service Date</p>
                        <p>
                            {formatDate(order.dueDate, order.preferredDate)}
                            {order.preferredTime ? ` at ${order.preferredTime}` : ""}
                        </p>
                    </div>
                </div>

                {/* Row 4 — Provider */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md">
                        <p>Provider Name</p>
                        <p>{order.providerName || "—"}</p>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default OrderDetailsPage;