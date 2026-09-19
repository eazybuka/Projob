import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { doc, onSnapshot, Timestamp } from "firebase/firestore";
import { db, functions } from "@/config/firebase";
import { httpsCallable } from "firebase/functions";
import { CheckCircle, MapPin, MessageCircle, Phone, Star, Video } from "lucide-react";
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
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { formatNaira } from "@/lib/consultation-pricing.ts";

interface ConsultationOrder {
    requestId: string;
    expertId: string;
    expertName: string;
    expertPhone: string;
    expertiseType: string;
    consultationName: string;
    sessionType: "online" | "physical";
    orderStatus?: "upcoming" | "confirmed" | "provider_en_route" | "service_started" | "completed" | string;
    hours: number;
    ratePerHour: number;
    subtotal: number;
    vat: number;
    totalAmount: number;
    preferredDate: string;
    preferredTime: string;
    address: string;
    sessionEndsAt: Timestamp | null;
    rating: number | null;
    review: string | null;
    ratedAt?: Timestamp | null;
    createdAt?: Timestamp;
    statusHistory?: Record<string, Timestamp>;
}

const ORDER_STEPS_PHYSICAL = [
    { status: "upcoming", title: "Consultation Confirmed" },
    { status: "provider_en_route", title: "Expert En Route" },
    { status: "service_started", title: "Session Started" },
    { status: "completed", title: "Session Completed" },
    { status: "reviewed", title: "Session Reviewed" },
];

const ORDER_STEPS_ONLINE = [
    { status: "upcoming", title: "Consultation Confirmed" },
    { status: "service_started", title: "Session Started" },
    { status: "completed", title: "Session Completed" },
    { status: "reviewed", title: "Session Reviewed" },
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

const formatTimestamp = (ts: Timestamp | null | undefined): string => {
    if (!ts?.toDate) return "";
    return ts.toDate().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

// A tappable 1–5 star input (mirrors the service order review).
function StarInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
    return (
        <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((s) => (
                <button
                    key={s}
                    type="button"
                    onClick={() => onChange(s)}
                    aria-label={`Rate ${s} star${s > 1 ? "s" : ""}`}
                    className="p-0.5"
                >
                    <Star className={`w-7 h-7 ${s <= value ? "fill-yellow-400 text-yellow-400" : "text-gray-300"}`} />
                </button>
            ))}
        </div>
    );
}

function fmtDate(dateStr: string) {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    return isNaN(d.getTime())
        ? dateStr
        : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

function ConsultationDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [order, setOrder] = useState<ConsultationOrder | null>(null);
    const [loading, setLoading] = useState(true);

    const [stars, setStars] = useState(0);
    const [comment, setComment] = useState("");
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!id) return;
        const unsub = onSnapshot(
            doc(db, "orders", id),
            (snap) => {
                setOrder(snap.exists() ? (snap.data() as ConsultationOrder) : null);
                setLoading(false);
            },
            (err) => {
                console.error("Consultation order load error:", err);
                setLoading(false);
            },
        );
        return () => unsub();
    }, [id]);

    const handleSubmitReview = async () => {
        if (!id) return;
        if (stars < 1) {
            toast.error("Please pick a star rating.");
            return;
        }
        try {
            setSubmitting(true);
            const submitConsultationReview = httpsCallable(functions, "submitConsultationReview");
            await submitConsultationReview({ orderId: id, rating: stars, comment: comment.trim() });
            toast.success("Thanks for rating your expert!");
        } catch (err: any) {
            console.error("Failed to submit consultation review:", err);
            toast.error(err?.message || "Could not submit your review. Please try again.");
        } finally {
            setSubmitting(false);
        }
    };

    const endsAtMs = order?.sessionEndsAt?.toMillis?.() ?? null;
    const completed = order?.orderStatus === "completed";
    const sessionOver = completed || (endsAtMs != null && Date.now() >= endsAtMs);
    const alreadyRated = order?.rating != null;
    const isPhysical = order?.sessionType === "physical";

    const OrderTracker = () => {
        if (!order) return null;
        const steps = isPhysical ? ORDER_STEPS_PHYSICAL : ORDER_STEPS_ONLINE;
        let currentStepIndex = 0;
        if (order.rating != null) {
            currentStepIndex = steps.length - 1; // reviewed
        } else if (order.orderStatus === "completed") {
            currentStepIndex = steps.findIndex((s) => s.status === "completed");
        } else if (order.orderStatus === "service_started") {
            currentStepIndex = steps.findIndex((s) => s.status === "service_started");
        } else if (order.orderStatus === "provider_en_route") {
            currentStepIndex = steps.findIndex((s) => s.status === "provider_en_route");
        } else {
            currentStepIndex = 0; // upcoming / confirmed
        }

        return (
            <div className="flex flex-col space-y-3 px-2">
                {steps.map((step, index) => {
                    const isCompleted = index <= currentStepIndex;
                    const isCurrent = index === currentStepIndex;
                    const timestampForStep =
                        step.status === "reviewed"
                            ? order.ratedAt
                            : step.status === "upcoming"
                            ? order.statusHistory?.upcoming || order.createdAt
                            : order.statusHistory?.[step.status];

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
                                            isCurrent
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

    return (
        <div className="px-2.5 sm:px-4 md:px-6 pb-16">
            <Header
                leftSide={
                    <Input placeholder={"Search.."} rightIcon={<FaX size={10} />} leftIcon={<FaSearch size={15} />} />
                }
                EnableProfile
            />

            <div className={"py-3"}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/order">My Orders</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Consultation Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            {loading ? (
                <div className="flex items-center justify-center h-48 text-muted-foreground">Loading...</div>
            ) : !order ? (
                <div className="flex items-center justify-center h-48 text-muted-foreground">
                    Consultation not found.
                </div>
            ) : (
                <div className="max-w-xl space-y-6 py-4">
                    {/* Summary */}
                    <div className="rounded-2xl border border-[#F3F4F6] bg-white p-5 space-y-3">
                        <div className="flex items-center justify-between">
                            <h1 className="text-lg font-bold">
                                {order.consultationName || order.expertiseType || "Consultation"}
                            </h1>
                            <span className="text-xs font-semibold bg-[#FFF7D6] text-[#D4A900] px-3 py-1 rounded-full capitalize">
                                {order.sessionType}
                            </span>
                        </div>
                        <p className="text-sm text-black/70">
                            with <span className="font-medium">{order.expertName}</span>
                        </p>

                        <div className="grid grid-cols-2 gap-3 text-sm pt-2">
                            <div>
                                <p className="text-xs text-gray-400">Date</p>
                                <p className="font-medium">{fmtDate(order.preferredDate)}</p>
                            </div>
                            <div>
                                <p className="text-xs text-gray-400">Time</p>
                                <p className="font-medium">{order.preferredTime || "—"}</p>
                            </div>
                            <div>
                                <p className="text-xs text-gray-400">Duration</p>
                                <p className="font-medium">
                                    {order.hours} {order.hours === 1 ? "hour" : "hours"}
                                </p>
                            </div>
                            <div>
                                <p className="text-xs text-gray-400">Total paid</p>
                                <p className="font-medium">{formatNaira(order.totalAmount)}</p>
                            </div>
                        </div>

                        <div className="rounded-xl bg-[#F9FAF8] p-3 text-sm mt-2">
                            <div className="flex justify-between text-black/70">
                                <span>
                                    {order.hours} × {formatNaira(order.ratePerHour)}/hour
                                </span>
                                <span>{formatNaira(order.subtotal)}</span>
                            </div>
                            <div className="flex justify-between text-black/70 mt-1">
                                <span>VAT (7.5%)</span>
                                <span>{formatNaira(order.vat)}</span>
                            </div>
                            <div className="flex justify-between font-bold text-black mt-2 pt-2 border-t border-[#F3F4F6]">
                                <span>Total</span>
                                <span>{formatNaira(order.totalAmount)}</span>
                            </div>
                        </div>

                        {isPhysical && (
                            <div className="rounded-xl bg-[#FFF7D6] p-3 text-sm mt-3 space-y-1.5 border border-[#FFE082]">
                                <div className="flex items-start gap-2">
                                    <MapPin className="w-4 h-4 text-[#D4A900] mt-0.5 shrink-0" />
                                    <div className="flex-1">
                                        <p className="text-xs text-gray-600 font-medium">Physical Meetup Address</p>
                                        <p className="font-semibold text-gray-900">{order.address || "Not provided"}</p>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Consultation Progress Tracking */}
                    <div className="rounded-2xl border border-[#F3F4F6] bg-white p-5 space-y-4">
                        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                            <h3 className="font-bold text-gray-900 text-sm">Consultation Progress</h3>
                            <span
                                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full capitalize ${
                                    STATUS_COLOR[order.orderStatus || "upcoming"] || "bg-yellow-100 text-yellow-800"
                                }`}
                            >
                                {STATUS_LABEL[order.orderStatus || "upcoming"] || order.orderStatus || "Upcoming"}
                            </span>
                        </div>
                        <OrderTracker />
                    </div>

                    {/* Review */}
                    <div className="rounded-2xl border border-[#F3F4F6] bg-white p-5">
                        {alreadyRated ? (
                            <div className="flex items-center gap-2 text-sm text-green-700">
                                <Star className="w-5 h-5 fill-yellow-400 text-yellow-400" />
                                <span>You rated this expert {order.rating}/5. Thanks for your feedback!</span>
                            </div>
                        ) : sessionOver ? (
                            <div className="space-y-3">
                                <h3 className="font-semibold text-gray-900">Rate your expert</h3>
                                <p className="text-sm text-gray-500">
                                    How was your session with {order.expertName}?
                                </p>
                                <StarInput value={stars} onChange={setStars} />
                                <Textarea
                                    value={comment}
                                    onChange={(e) => setComment(e.target.value)}
                                    placeholder="Share a little about your experience (optional)"
                                    rows={3}
                                />
                                <Button
                                    className="bg-[#FFDB58] text-[#1F2937]"
                                    onClick={handleSubmitReview}
                                    disabled={submitting}
                                >
                                    {submitting ? "Submitting…" : "Submit review"}
                                </Button>
                            </div>
                        ) : (
                            <p className="text-sm text-gray-500">
                                You can rate your expert once the session has ended
                                {endsAtMs ? ` (${new Date(endsAtMs).toLocaleString()})` : ""}.
                            </p>
                        )}
                    </div>

                    {(() => {
                        const chatBase = `/field-experts/message-expert?requestId=${order.requestId}&orderId=${id}`;
                        const callBase = `/field-experts/consultation-call?orderId=${id}`;

                        if (isPhysical) {
                            return (
                                <Button
                                    className={"w-full bg-[#FFDB58] text-[#1F2937]"}
                                    onClick={() => navigate(chatBase)}
                                >
                                    <MessageCircle className="mr-1 h-4 w-4" /> Message
                                </Button>
                            );
                        }

                        return (
                            <div className="grid grid-cols-3 gap-2">
                                <Button
                                    variant={"outline"}
                                    className={"border-[#FFDB58] text-[#B8901F]"}
                                    onClick={() => navigate(`${callBase}&mode=audio`)}
                                >
                                    <Phone className="mr-1 h-4 w-4" /> Call
                                </Button>
                                <Button
                                    variant={"outline"}
                                    className={"border-[#FFDB58] text-[#B8901F]"}
                                    onClick={() => navigate(`${callBase}&mode=video`)}
                                >
                                    <Video className="mr-1 h-4 w-4" /> Video
                                </Button>
                                <Button
                                    className={"bg-[#FFDB58] text-[#1F2937]"}
                                    onClick={() => navigate(chatBase)}
                                >
                                    <MessageCircle className="mr-1 h-4 w-4" /> Message
                                </Button>
                            </div>
                        );
                    })()}
                </div>
            )}
        </div>
    );
}

export default ConsultationDetailsPage;
