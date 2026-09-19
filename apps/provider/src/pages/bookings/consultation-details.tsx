import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Card, CardAction, CardContent} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {useNavigate, useParams} from "react-router-dom";
import {Header} from "@/components/ui/header.tsx";
import {useEffect, useState} from "react";
import {doc, getDoc} from "firebase/firestore";
import {db, functions} from "@/config/firebase";
import {httpsCallable} from "firebase/functions";
import {toast} from "sonner";
import {resolveConsultationOrderId, subscribeToOrder} from "@/services/services.tsx";
import {useAuth} from "@/context/auth-context.tsx";
import type {Order} from "@/pages/bookings/bookings.tsx";
import {CALL_JOIN_EARLY_GRACE_MIN, watInstant} from "@easybuka/shared";
import {CheckCircle, ExternalLink, MapPin} from "lucide-react";
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";

const ORDER_STEPS_PHYSICAL = [
    { status: "upcoming", title: "Order Confirmed" },
    { status: "provider_en_route", title: "Expert En Route" },
    { status: "service_started", title: "Session Started" },
    { status: "completed", title: "Session Completed" },
];

const ORDER_STEPS_ONLINE = [
    { status: "upcoming", title: "Order Confirmed" },
    { status: "service_started", title: "Session Started" },
    { status: "completed", title: "Session Completed" },
];

const STATUS_COLOR: Record<string, string> = {
    upcoming: "bg-yellow-100 text-yellow-800",
    confirmed: "bg-yellow-100 text-yellow-800",
    provider_en_route: "bg-blue-100 text-blue-800",
    service_started: "bg-purple-100 text-purple-800",
    completed: "bg-green-100 text-green-800",
};

const STATUS_LABEL: Record<string, string> = {
    upcoming: "Upcoming",
    confirmed: "Confirmed",
    provider_en_route: "En Route",
    service_started: "In Progress",
    completed: "Completed",
};

const formatTimestamp = (ts: any): string => {
    if (!ts?.toDate) return "";
    return ts.toDate().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

function ConsultationDetailsPage() {
    const navigate = useNavigate();
    const {id} = useParams();
    const {user} = useAuth();
    const providerId = user?.uid;

    // The URL param is an order doc id when opened from the Orders table, but a
    // requestId when opened from the field-expert dashboard (its cards are keyed by
    // requestId). Resolve it to the real order id before we subscribe or navigate.
    const [orderId, setOrderId] = useState<string | null>(null);
    const [order, setOrder] = useState<Order | null>(null);
    const [updatingStatus, setUpdatingStatus] = useState(false);

    useEffect(() => {
        if (!id) return;
        let active = true;
        (async () => {
            const direct = await getDoc(doc(db, "orders", id));
            if (!active) return;
            if (direct.exists()) {
                setOrderId(id);
                return;
            }
            // Not an order id — treat it as a requestId and look up the order.
            const resolved = providerId ? await resolveConsultationOrderId(providerId, id) : null;
            if (active) setOrderId(resolved);
        })();
        return () => {
            active = false;
        };
    }, [id, providerId]);

    useEffect(() => {
        if (!orderId) return;
        const unsub = subscribeToOrder(orderId, (o) => setOrder(o));
        return () => unsub();
    }, [orderId]);

    const requestId = order?.requestId;
    const clientName = order?.userName || "Client";
    const consultationName = order?.consultationName || order?.service?.serviceName || "Consultation";
    const mode = order?.mode || "Virtual";
    const isPhysical = order?.mode === "physical";
    const clientImage = order?.userProfileImage || "https://placehold.co/40x40";

    // Message needs the shared thread key (requestId); until the order resolves (or if
    // a legacy order has no requestId) keep the button inert rather than opening a dead
    // thread.
    const canMessage = Boolean(requestId && orderId);

    const openChat = () => {
        if (!canMessage) return;
        navigate(`/bookings/message-client?requestId=${requestId}&orderId=${orderId}`);
    };

    // In-app Stream call (voice or video). The call page bootstraps from the order
    // (mints the token, reads the booked hours, joins call `consult-<requestId>`), so
    // it only needs the order id.
    const openCall = (mode: "audio" | "video") => {
        if (!canMessage) return;
        navigate(`/bookings/consultation-call?orderId=${orderId}&mode=${mode}`);
    };

    // Physical-session status advance (upcoming → provider_en_route → service_started → completed).
    const sessionStart = watInstant(order?.preferredDate || "", order?.preferredTime || "");
    const canStartNow =
        !sessionStart || Date.now() >= sessionStart.getTime() - CALL_JOIN_EARLY_GRACE_MIN * 60 * 1000;

    const handleAdvanceSession = async (newStatus: "provider_en_route" | "service_started" | "completed") => {
        if (!orderId) return;
        try {
            setUpdatingStatus(true);
            const updateConsultationSessionStatus = httpsCallable(functions, "updateConsultationSessionStatus");
            await updateConsultationSessionStatus({ orderId, newStatus });
            const toastMessages: Record<string, string> = {
                provider_en_route: "Client notified that you're on the way.",
                service_started: "Session marked as started.",
                completed: "Session marked complete.",
            };
            toast.success(toastMessages[newStatus] || "Session status updated");
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : "";
            console.error("Failed to update session status:", message);
            toast.error(message || "Couldn't update the session. Please try again.");
        } finally {
            setUpdatingStatus(false);
        }
    };

    const OrderTracker = () => {
        const steps = isPhysical ? ORDER_STEPS_PHYSICAL : ORDER_STEPS_ONLINE;
        let currentStepIndex = 0;
        if (order?.orderStatus === "completed") {
            currentStepIndex = steps.findIndex((s) => s.status === "completed");
        } else if (order?.orderStatus === "service_started") {
            currentStepIndex = steps.findIndex((s) => s.status === "service_started");
        } else if (order?.orderStatus === "provider_en_route") {
            currentStepIndex = steps.findIndex((s) => s.status === "provider_en_route");
        } else {
            currentStepIndex = 0;
        }

        return (
            <div className="flex flex-col space-y-4 px-2">
                {steps.map((step, index) => {
                    const isCompleted = index <= currentStepIndex;
                    const timestampForStep =
                        step.status === "upcoming"
                            ? order?.statusHistory?.upcoming || order?.createdAt
                            : order?.statusHistory?.[step.status];

                    return (
                        <div key={step.status} className="flex items-start space-x-3.5">
                            <div className="flex flex-col items-center">
                                <div
                                    className={`w-7 h-7 rounded-full flex items-center justify-center border-2 transition-colors ${
                                        isCompleted
                                            ? "bg-green-500 border-green-500 text-white"
                                            : "bg-gray-100 border-gray-300 text-gray-400"
                                    }`}
                                >
                                    {isCompleted ? (
                                        <CheckCircle className="w-4 h-4" />
                                    ) : (
                                        <span className="text-xs font-semibold">{index + 1}</span>
                                    )}
                                </div>
                                {index < steps.length - 1 && (
                                    <div
                                        className={`w-0.5 h-8 my-1 ${
                                            index < currentStepIndex ? "bg-green-500" : "bg-gray-200"
                                        }`}
                                    />
                                )}
                            </div>

                            <div className="flex-1 pb-3">
                                <div className="flex items-center justify-between">
                                    <h4
                                        className={`text-sm font-medium ${
                                            index === currentStepIndex
                                                ? "text-gray-900 font-semibold"
                                                : isCompleted
                                                ? "text-gray-800"
                                                : "text-gray-400"
                                        }`}
                                    >
                                        {step.title}
                                    </h4>
                                    <span className="text-xs text-gray-500">
                                        {timestampForStep
                                            ? formatTimestamp(timestampForStep)
                                            : isCompleted
                                            ? "—"
                                            : "Pending"}
                                    </span>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    };

    return(
        <div>
            <div className={'py-3'}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/bookings">My Bookings</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Consultation Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={'Details'} Buttons={
                <div className="flex items-center gap-2">
                    <Sheet>
                        <SheetTrigger asChild>
                            <Button variant={'outline'} className={'border-[#FFDB58] text-amber-800 border-2 lg:px-4 py-2 px-3'}>
                                Track Status
                            </Button>
                        </SheetTrigger>
                        <SheetContent className="overflow-scroll scrollbar-hide">
                            <SheetHeader className="mb-4">
                                <SheetTitle className="text-lg font-semibold">Consultation Progress</SheetTitle>
                            </SheetHeader>
                            <OrderTracker />
                        </SheetContent>
                    </Sheet>
                    {isPhysical ? (
                        <Button className={'bg-[#FFDB58] text-black border-2 lg:px-6 py-4 px-4'} disabled={!canMessage} onClick={openChat}>Message</Button>
                    ) : (
                        <>
                            <Button variant={'outline'} className={' border-[#FFDB58] text-[#FFDB58] border-2 lg:px-6 py-4 px-4'} disabled={!canMessage} onClick={openChat}>Message</Button>
                            <Button variant={'outline'} className={' border-[#FFDB58] text-[#FFDB58] border-2 lg:px-6 py-4 px-4'} disabled={!canMessage} onClick={() => openCall('audio')}>Call</Button>
                            <Button className={'bg-[#FFDB58] text-white border-2 lg:px-6 py-4 px-4'} disabled={!canMessage} onClick={() => openCall('video')}>Video</Button>
                        </>
                    )}
                </div>
            }/>

            <div className={'grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl'}>
                <Card>
                    <CardContent className={'flex flex-col gap-3 items-start w-full'}>
                        <div className="flex-shrink-0">
                            <img src={clientImage} alt={'img'} className="rounded-full w-10 h-10 object-cover"/>
                        </div>
                        <p className="font-semibold text-gray-900">{clientName}</p>
                        <p className="text-gray-700">{consultationName}</p>
                        <p className={'text-sm capitalize text-gray-500'}>{mode}</p>
                        <div className={'flex items-center justify-between text-sm w-full text-gray-600'}>
                            <p>{order?.preferredDate || "—"}</p>
                            <p>{order?.preferredTime || "—"}</p>
                        </div>
                        <p className={'text-sm text-gray-500'}>{order?.duration ?? ""}</p>
                        {isPhysical && (
                            <div className={'w-full rounded-lg bg-[#FFF7D6] p-3 text-sm border border-[#FFE082] space-y-1.5'}>
                                <div className="flex items-start justify-between">
                                    <div className="flex items-start gap-1.5">
                                        <MapPin className="w-4 h-4 text-[#D4A900] mt-0.5 shrink-0" />
                                        <div>
                                            <p className={'text-xs text-gray-600 font-medium'}>Meetup address</p>
                                            <p className={'font-semibold text-gray-900 mt-0.5'}>{order?.address || "Not provided"}</p>
                                        </div>
                                    </div>
                                    {order?.address && (
                                        <a
                                            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.address)}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium shrink-0 ml-2"
                                        >
                                            Directions <ExternalLink className="w-3 h-3" />
                                        </a>
                                    )}
                                </div>
                            </div>
                        )}
                    </CardContent>
                    {isPhysical ? (
                        <CardAction className={'flex flex-col items-stretch gap-2 px-5 pb-5 w-full'}>
                            {order?.orderStatus === "completed" ? (
                                <p className={'text-sm text-green-700 font-medium text-center py-2'}>Session completed</p>
                            ) : order?.orderStatus === "service_started" ? (
                                <Button
                                    className={'bg-[#FFDB58] text-black font-medium'}
                                    disabled={updatingStatus}
                                    onClick={() => handleAdvanceSession("completed")}
                                >
                                    {updatingStatus ? "Updating..." : "Mark as Completed"}
                                </Button>
                            ) : order?.orderStatus === "provider_en_route" ? (
                                <div className="flex flex-col gap-2 w-full">
                                    <p className="text-xs text-blue-700 font-medium text-center">You are en route to the client.</p>
                                    <Button
                                        className={'bg-[#FFDB58] text-black font-medium'}
                                        disabled={updatingStatus || !canStartNow}
                                        onClick={() => handleAdvanceSession("service_started")}
                                    >
                                        {updatingStatus ? "Updating..." : "Start Session"}
                                    </Button>
                                    {!canStartNow && (
                                        <p className={'text-xs text-gray-500 text-center'}>
                                            You can start this up to {CALL_JOIN_EARLY_GRACE_MIN} minutes before the booked time.
                                        </p>
                                    )}
                                </div>
                            ) : (
                                <div className="flex flex-col gap-2 w-full">
                                    <Button
                                        className={'bg-[#FFDB58] text-black font-medium'}
                                        disabled={updatingStatus}
                                        onClick={() => handleAdvanceSession("provider_en_route")}
                                    >
                                        {updatingStatus ? "Updating..." : "I'm On My Way"}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        className={'border-amber-300 text-amber-900'}
                                        disabled={updatingStatus || !canStartNow}
                                        onClick={() => handleAdvanceSession("service_started")}
                                    >
                                        Start Session
                                    </Button>
                                    {!canStartNow && (
                                        <p className={'text-xs text-gray-500 text-center'}>
                                            "Start Session" unlocks up to {CALL_JOIN_EARLY_GRACE_MIN} minutes before booked time.
                                        </p>
                                    )}
                                </div>
                            )}
                        </CardAction>
                    ) : (
                        <CardAction className={'flex items-start px-5 pb-5'}>
                            <Button className={'bg-[#FFDB58] text-black font-medium px-15'} disabled={!canMessage} onClick={() => openCall('video')}>Join Now</Button>
                        </CardAction>
                    )}
                </Card>

                {/* Progress Tracking Stepper Card */}
                <Card>
                    <CardContent className="p-5">
                        <div className="flex items-center justify-between border-b pb-3 mb-4">
                            <h3 className="font-semibold text-gray-900 text-sm">Consultation Progress</h3>
                            <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full capitalize ${STATUS_COLOR[order?.orderStatus || "upcoming"] || "bg-yellow-100 text-yellow-800"}`}>
                                {STATUS_LABEL[order?.orderStatus || "upcoming"] || order?.orderStatus || "Upcoming"}
                            </span>
                        </div>
                        <OrderTracker />
                    </CardContent>
                </Card>
            </div>
        </div>
    )
}

export default ConsultationDetailsPage;
