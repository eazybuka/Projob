import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Header } from "@/components/ui/header.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import {
    Calendar,
    MapPin,
    Ticket,
    ShieldCheck,
    Plus,
    Minus,
    Share2,
} from "lucide-react";
import { getEventById } from "@/services/eventService";
import type { EventDocument, TicketTier } from "@easybuka/shared";
import { toast } from "sonner";
import { useRequireAuth } from "@/hooks/use-require-auth";

function EventDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const requireAuth = useRequireAuth();

    const [event, setEvent] = useState<EventDocument | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});

    useEffect(() => {
        if (!id) return;
        const load = async () => {
            setIsLoading(true);
            try {
                const data = await getEventById(id);
                setEvent(data);

                // Default 1 ticket on first tier if available
                if (data?.ticketTiers && data.ticketTiers.length > 0) {
                    const first = data.ticketTiers[0];
                    setSelectedQuantities({ [first.id]: 1 });
                }
            } catch (err) {
                console.error("Failed to load event details:", err);
                toast.error("Failed to load event details");
            } finally {
                setIsLoading(false);
            }
        };
        load();
    }, [id]);

    const handleQuantityChange = (tier: TicketTier, delta: number) => {
        const current = selectedQuantities[tier.id] || 0;
        const maxAllowed = Math.min(tier.maxPerOrder || 5, tier.remainingStock ?? tier.totalStock ?? 10);
        const next = Math.max(0, Math.min(maxAllowed, current + delta));

        setSelectedQuantities((prev) => ({
            ...prev,
            [tier.id]: next,
        }));
    };

    const tiers = event?.ticketTiers || [];

    const selectedTiersPayload = tiers
        .filter((t) => (selectedQuantities[t.id] || 0) > 0)
        .map((t) => ({
            tierId: t.id,
            quantity: selectedQuantities[t.id],
        }));

    const totalQuantity = selectedTiersPayload.reduce((sum, item) => sum + item.quantity, 0);

    const subtotal = tiers.reduce((sum, t) => {
        const qty = selectedQuantities[t.id] || 0;
        return sum + (Number(t.price) || 0) * qty;
    }, 0);

    const isFreeOrder = subtotal === 0;
    const platformFee = isFreeOrder ? 0 : Math.round(subtotal * 0.05);
    const vat = isFreeOrder ? 0 : Math.round((subtotal + platformFee) * 0.075);
    const grandTotal = subtotal + platformFee + vat;

    const handleProceedToCheckout = () => {
        if (totalQuantity <= 0) {
            toast.error("Please select at least 1 ticket to proceed");
            return;
        }
        if (!requireAuth("get tickets")) return;

        navigate(`/events/checkout/${id}`, {
            state: { selectedTiers: selectedTiersPayload },
        });
    };

    const handleShare = () => {
        if (navigator.share) {
            navigator
                .share({
                    title: event?.title,
                    text: `Check out ${event?.title} on EazyBuka!`,
                    url: window.location.href,
                })
                .catch(() => {});
        } else {
            navigator.clipboard.writeText(window.location.href);
            toast.success("Event link copied to clipboard!");
        }
    };

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <BrandLoader size="md" message="Loading event details..." />
            </div>
        );
    }

    if (!event || (event.status !== "published" && (event.status as any) !== "Active")) {
        return (
            <div className="py-20 text-center max-w-md mx-auto px-4">
                <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
                    <ShieldCheck size={32} />
                </div>
                <h2 className="text-xl font-bold text-gray-900 mb-2">Event Under Review</h2>
                <p className="text-sm text-gray-500 mb-6">
                    This event is currently undergoing administrative review and is not yet open for ticket bookings. Please check back later.
                </p>
                <Button onClick={() => navigate("/events")} className="bg-[#FFDB58] hover:bg-[#ecd04f] text-gray-950 font-bold px-6">
                    Explore Other Events
                </Button>
            </div>
        );
    }

    return (
        <div className="w-full pb-20 px-2.5 sm:px-4 md:px-6">
            <div className="py-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Events</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>{event.title}</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header
                leftSide={<h1 className="text-xl font-bold text-gray-900">{event.title}</h1>}
                rightSide={
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleShare}
                            className="flex items-center gap-1.5 text-xs"
                        >
                            <Share2 size={14} /> Share
                        </Button>
                    </div>
                }
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 pt-4 text-start">
                {/* Left: Event Details & Description */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Hero Banner */}
                    <div className="relative rounded-2xl overflow-hidden h-72 sm:h-96 border border-gray-200 shadow-sm">
                        <img
                            src={event.bannerUrl}
                            alt={event.title}
                            className="w-full h-full object-cover"
                        />
                        <div className="absolute top-4 left-4 bg-white/95 backdrop-blur-md px-3.5 py-1 rounded-full text-xs font-bold text-gray-800 shadow">
                            {event.category}
                        </div>
                        <div className="absolute top-4 right-4 bg-gray-950/80 backdrop-blur-md text-white px-3 py-1 rounded-full text-xs font-semibold shadow">
                            {event.eventType === "virtual" ? "Virtual Online Event" : "In-Person Event"}
                        </div>
                    </div>

                    {/* Logistics Card */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50/70 p-5 rounded-xl border border-gray-200 text-xs">
                        <div className="flex items-start gap-3">
                            <div className="p-2.5 rounded-lg bg-yellow-100 text-[#CCAB46]">
                                <Calendar size={18} />
                            </div>
                            <div>
                                <span className="font-semibold text-gray-900 block text-sm">Date & Time</span>
                                <span className="text-gray-600 block mt-0.5">
                                    {event.startDateTime
                                        ? new Date(event.startDateTime).toLocaleDateString("en-US", {
                                              dateStyle: "full",
                                          })
                                        : "Date TBA"}
                                </span>
                                <span className="text-gray-500 block">
                                    {event.startDateTime
                                        ? new Date(event.startDateTime).toLocaleTimeString("en-US", {
                                              hour: "numeric",
                                              minute: "2-digit",
                                          })
                                        : "Time TBA"}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-start gap-3">
                            <div className="p-2.5 rounded-lg bg-yellow-100 text-[#CCAB46]">
                                <MapPin size={18} />
                            </div>
                            <div>
                                <span className="font-semibold text-gray-900 block text-sm">Location</span>
                                <span className="text-gray-600 block mt-0.5">
                                    {event.eventType === "virtual"
                                        ? `Online Event (${event.virtualPlatform || "Zoom"})`
                                        : event.venueName || "Venue TBA"}
                                </span>
                                {event.venueAddress && (
                                    <span className="text-gray-500 block mt-0.5">{event.venueAddress}</span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Organizer Profile */}
                    <div className="flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-200">
                        <div className="w-12 h-12 rounded-full bg-[#FFDB58]/20 flex items-center justify-center font-bold text-[#CCAB46] text-base flex-shrink-0">
                            {event.providerName?.charAt(0) || "H"}
                        </div>
                        <div>
                            <div className="flex items-center gap-1.5">
                                <span className="font-bold text-gray-900 text-sm">{event.providerName || "Event Host"}</span>
                                <span className="bg-blue-100 text-blue-700 text-[10px] px-2 py-0.5 rounded-full font-medium">
                                    Verified Host
                                </span>
                            </div>
                            <p className="text-xs text-gray-500">Event Organizer</p>
                        </div>
                    </div>

                    {/* Description Section */}
                    <div className="space-y-3 pt-2">
                        <h3 className="font-bold text-gray-900 text-lg">About the Event</h3>
                        <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                            {event.description || "No description provided."}
                        </p>
                    </div>
                </div>

                {/* Right: Ticket Selection Box */}
                <div className="space-y-6">
                    <Card className="border-gray-200 shadow-md sticky top-24">
                        <CardContent className="p-6 space-y-5">
                            <div className="flex items-center justify-between pb-2 border-b">
                                <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                                    <Ticket size={18} className="text-[#CCAB46]" /> Select Tickets
                                </h3>
                                <span className="text-xs text-gray-500">
                                    {tiers.length} tier(s) available
                                </span>
                            </div>

                            {/* Tiers List */}
                            <div className="space-y-4">
                                {tiers.map((tier) => {
                                    const qty = selectedQuantities[tier.id] || 0;
                                    const isSoldOut = (tier.remainingStock ?? 1) <= 0;

                                    return (
                                        <div
                                            key={tier.id}
                                            className={`p-3.5 rounded-xl border transition-all ${
                                                qty > 0
                                                    ? "border-[#FFDB58] bg-yellow-50/20 shadow-sm"
                                                    : "border-gray-200 bg-white"
                                            }`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <div className="flex items-center gap-1.5">
                                                        <h4 className="font-bold text-gray-900 text-sm">{tier.name}</h4>
                                                        {tier.type === "free" && (
                                                            <span className="text-[10px] bg-green-100 text-green-800 font-semibold px-2 py-0.5 rounded-full">
                                                                FREE
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs font-bold text-gray-950 mt-0.5">
                                                        {tier.type === "free" ? "Free" : `₦${Number(tier.price).toLocaleString()}`}
                                                    </p>
                                                    {tier.description && (
                                                        <p className="text-xs text-gray-500 mt-1">{tier.description}</p>
                                                    )}
                                                </div>

                                                {/* Stepper */}
                                                {!isSoldOut ? (
                                                    <div className="flex items-center gap-2 border border-gray-200 rounded-lg p-1 bg-white">
                                                        <button
                                                            onClick={() => handleQuantityChange(tier, -1)}
                                                            disabled={qty <= 0}
                                                            className="w-7 h-7 flex items-center justify-center rounded text-gray-600 hover:bg-gray-100 disabled:opacity-30 cursor-pointer"
                                                        >
                                                            <Minus size={14} />
                                                        </button>
                                                        <span className="font-bold text-sm w-4 text-center">{qty}</span>
                                                        <button
                                                            onClick={() => handleQuantityChange(tier, 1)}
                                                            className="w-7 h-7 flex items-center justify-center rounded text-gray-600 hover:bg-gray-100 cursor-pointer"
                                                        >
                                                            <Plus size={14} />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <span className="text-xs bg-red-100 text-red-700 px-2 py-1 rounded font-medium">
                                                        Sold Out
                                                    </span>
                                                )}
                                            </div>

                                            {/* Perks */}
                                            {tier.perks && tier.perks.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-gray-100 mt-2">
                                                    {tier.perks.map((p, idx) => (
                                                        <span key={idx} className="text-[10px] bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                                                            ✓ {p}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Summary Box */}
                            {totalQuantity > 0 && (
                                <div className="space-y-2 pt-3 border-t text-xs">
                                    <div className="flex justify-between text-gray-600">
                                        <span>Tickets Selected</span>
                                        <span className="font-semibold text-gray-900">{totalQuantity}</span>
                                    </div>
                                    <div className="flex justify-between text-gray-600">
                                        <span>Subtotal</span>
                                        <span className="font-semibold text-gray-900">
                                            {isFreeOrder ? "FREE" : `₦${subtotal.toLocaleString()}`}
                                        </span>
                                    </div>
                                    {!isFreeOrder && (
                                        <>
                                            <div className="flex justify-between text-gray-500 text-[11px]">
                                                <span>Platform Processing Fee (5%)</span>
                                                <span>₦{platformFee.toLocaleString()}</span>
                                            </div>
                                            <div className="flex justify-between text-gray-500 text-[11px]">
                                                <span>VAT (7.5%)</span>
                                                <span>₦{vat.toLocaleString()}</span>
                                            </div>
                                        </>
                                    )}
                                    <div className="flex justify-between text-base font-bold text-gray-950 pt-2 border-t">
                                        <span>Total</span>
                                        <span className="text-[#CCAB46]">
                                            {isFreeOrder ? "FREE" : `₦${grandTotal.toLocaleString()}`}
                                        </span>
                                    </div>
                                </div>
                            )}

                            {/* Action Button */}
                            <Button
                                className="w-full bg-[#FFDB58] hover:bg-[#ecd04f] text-gray-950 font-bold py-6 text-sm shadow-md transition-all"
                                onClick={handleProceedToCheckout}
                                disabled={totalQuantity <= 0}
                            >
                                {totalQuantity <= 0
                                    ? "Select Tickets"
                                    : isFreeOrder
                                    ? `Claim ${totalQuantity} Free Ticket(s)`
                                    : `Proceed to Checkout (₦${grandTotal.toLocaleString()})`}
                            </Button>

                            <div className="flex items-center justify-center gap-1.5 text-[11px] text-gray-500">
                                <ShieldCheck size={14} className="text-green-600" />
                                <span>Official Verified Tickets • Instant Pass</span>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </div>
    );
}

export default EventDetailsPage;