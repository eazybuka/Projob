import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Card, CardAction, CardContent} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {useNavigate, useParams} from "react-router-dom";
import {Header} from "@/components/ui/header.tsx";
import {useEffect, useState} from "react";
import {doc, getDoc} from "firebase/firestore";
import {db} from "@/config/firebase";
import {resolveConsultationOrderId, subscribeToOrder} from "@/services/services.tsx";
import {useAuth} from "@/context/auth-context.tsx";
import type {Order} from "@/pages/bookings/bookings.tsx";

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
                <>
                    <Button variant={'outline'} className={' border-[#FFDB58] text-[#FFDB58] border-2 lg:px-6 py-4 px-4'} disabled={!canMessage} onClick={openChat}>Message</Button>
                    <Button variant={'outline'} className={' border-[#FFDB58] text-[#FFDB58] border-2 lg:px-6 py-4 px-4'} disabled={!canMessage} onClick={() => openCall('audio')}>Call</Button>
                    <Button className={'bg-[#FFDB58] text-white border-2 lg:px-6 py-4 px-4'} disabled={!canMessage} onClick={() => openCall('video')}>Video</Button>
                </>
            }/>
<div className={'lg:w-[40%]'}>
            <Card >
                <CardContent className={'flex flex-col gap-3 items-start w-full'}>
                    <div className="flex-shrink-0">
                        <img src={clientImage} alt={'img'} className="rounded-full w-10 h-10 object-cover"/>
                    </div>
                    <p>{clientName}</p>
                    <p>{consultationName}</p>
                    <p className={'text-sm'}>{mode}</p>
                    <div className={'flex items-center justify-between text-sm w-full'}>
                        <p>{order?.preferredDate || "—"}</p>
                        <p>{order?.preferredTime || "—"}</p>
                    </div>
                    <p className={'text-sm'}>{order?.duration ?? ""}</p>
                </CardContent>
                <CardAction className={'flex items-start px-5'}>
                    <Button className={'bg-[#FFDB58] px-15'} disabled={!canMessage} onClick={() => openCall('video')}>Join Now</Button>
                </CardAction>
            </Card>
</div>
        </div>
    )
}

export default ConsultationDetailsPage;
