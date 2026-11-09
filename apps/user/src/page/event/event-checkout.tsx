import { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Calendar, MapPin, Ticket, ShieldCheck, ArrowLeft } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { getEventById, initializeTicketPayment, claimFreeTicket } from "@/services/eventService";
import type { EventDocument, TicketTier } from "@easybuka/shared";
import { toast } from "sonner";
import { z } from "zod";
import { emailAddress, fieldErrors, optionalNigerianPhone, personName } from "@/lib/validation";

const attendeeSchema = z.object({
    fullName: personName,
    email: emailAddress,
    phone: optionalNigerianPhone,
    totalQuantity: z.number().int().min(1, "Please select at least 1 ticket"),
});

interface SelectedTierItem {
    tier: TicketTier;
    quantity: number;
}

function EventCheckoutPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useAuth();

    const [event, setEvent] = useState<EventDocument | null>(null);
    const [selectedItems, setSelectedItems] = useState<SelectedTierItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    // Attendee form fields
    const [fullName, setFullName] = useState(
        (user as any)?.firstName
            ? `${(user as any).firstName} ${(user as any).lastName || ""}`.trim()
            : user?.displayName || ""
    );
    const [email, setEmail] = useState(user?.email || "");
    const [phone, setPhone] = useState((user as any)?.phoneNumber || "");

    useEffect(() => {
        if (!id) return;

        const load = async () => {
            setIsLoading(true);
            try {
                const evt = await getEventById(id);
                setEvent(evt);

                // Read selected items from state or default to 1 ticket of first tier
                const stateItems = location.state?.selectedTiers as
                    | { tierId: string; quantity: number }[]
                    | undefined;

                if (stateItems && evt?.ticketTiers) {
                    const mapped: SelectedTierItem[] = [];
                    for (const s of stateItems) {
                        const t = evt.ticketTiers.find((tier) => tier.id === s.tierId);
                        if (t) mapped.push({ tier: t, quantity: s.quantity });
                    }
                    setSelectedItems(mapped);
                } else if (evt?.ticketTiers && evt.ticketTiers.length > 0) {
                    setSelectedItems([{ tier: evt.ticketTiers[0], quantity: 1 }]);
                }
            } catch (err) {
                console.error("Error loading checkout:", err);
                toast.error("Failed to load event for checkout");
            } finally {
                setIsLoading(false);
            }
        };

        load();
    }, [id, location.state]);

    const subtotal = selectedItems.reduce(
        (sum, item) => sum + (Number(item.tier.price) || 0) * item.quantity,
        0
    );
    const totalQuantity = selectedItems.reduce((sum, item) => sum + item.quantity, 0);

    const isFreeOrder = subtotal === 0;
    const platformFee = isFreeOrder ? 0 : Math.round(subtotal * 0.05);
    const vat = isFreeOrder ? 0 : Math.round((subtotal + platformFee) * 0.075);
    const grandTotal = subtotal + platformFee + vat;

    const handleConfirmOrder = async () => {
        const parsed = attendeeSchema.safeParse({ fullName, email, phone, totalQuantity });
        if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            toast.error(parsed.error.issues[0]?.message || "Please check the attendee details");
            return;
        }
        setErrors({});
        if (!id) return;

        setIsSubmitting(true);
        try {
            const attendeeDetails = {
                name: fullName.trim(),
                email: email.trim(),
                phone: phone.trim(),
            };

            if (isFreeOrder) {
                // Free ticket claim
                const tierId = selectedItems[0]?.tier?.id;
                const res = await claimFreeTicket(id, tierId, totalQuantity, attendeeDetails);
                toast.success("Free tickets claimed successfully!");
                navigate(`/order/event/${res.orderId}`, { replace: true });
            } else {
                // Paid Paystack initialization
                const payloadTiers = selectedItems.map((item) => ({
                    tierId: item.tier.id,
                    quantity: item.quantity,
                }));

                const res = await initializeTicketPayment(id, payloadTiers, email.trim(), attendeeDetails);

                if (res.authorization_url) {
                    toast.info("Redirecting to Paystack secure checkout...");
                    window.location.href = res.authorization_url;
                } else {
                    throw new Error("Failed to obtain Paystack payment authorization URL");
                }
            }
        } catch (error: any) {
            console.error("Checkout failed:", error);
            toast.error(error.message || "Failed to process order. Please try again.");
        } finally {
            setIsSubmitting(false);
        }
    };

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <BrandLoader size="md" message="Loading checkout..." />
            </div>
        );
    }

    if (!event || (event.status !== "published" && (event.status as any) !== "Active")) {
        return (
            <div className="py-20 text-center max-w-md mx-auto px-4">
                <h3 className="text-lg font-bold text-gray-900 mb-2">Event Under Review</h3>
                <p className="text-sm text-gray-500 mb-6">
                    This event is currently undergoing administrative review and is not accepting ticket bookings.
                </p>
                <Button onClick={() => navigate("/events")} className="bg-[#FFDB58] hover:bg-[#ecd04f] text-gray-950 font-bold px-6">
                    Back to Events
                </Button>
            </div>
        );
    }

    return (
        <div className="w-full pb-16 px-2.5 sm:px-4 md:px-6">
            <div className="py-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Events</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink href={`/events/${id}`}>{event.title}</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Checkout</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header
                leftSide={<h1 className="text-xl font-bold text-gray-900 whitespace-nowrap">Confirm Your Tickets</h1>}
                rightSide={
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => navigate(`/events/${id}`)}
                        className="flex items-center gap-1.5 text-xs text-gray-600"
                    >
                        <ArrowLeft size={14} /> Back to Event
                    </Button>
                }
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 pt-4 text-start">
                {/* Left: Attendee Form & Selected Tickets */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Attendee Info Card */}
                    <Card className="border-gray-200 shadow-sm">
                        <CardContent className="p-6 space-y-4">
                            <h3 className="font-bold text-gray-900 text-base">Attendee Information</h3>
                            <p className="text-xs text-gray-500">
                                Your digital ticket pass and confirmation QR code will be delivered to this email.
                            </p>

                            <div className="space-y-4 pt-1">
                                <div>
                                    <Label className="text-xs font-medium text-gray-700">Full Name *</Label>
                                    <Input
                                        placeholder="e.g. Oluwaseun Adeleke"
                                        value={fullName}
                                        onChange={(e) => setFullName(e.target.value)}
                                        className="mt-1"
                                    />
                                    {errors.fullName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.fullName}</p>}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <Label className="text-xs font-medium text-gray-700">Email Address *</Label>
                                        <Input
                                            type="email"
                                            placeholder="you@example.com"
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            className="mt-1"
                                        />
                                        {errors.email && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.email}</p>}
                                    </div>
                                    <div>
                                        <Label className="text-xs font-medium text-gray-700">Phone Number (Optional)</Label>
                                        <Input
                                            placeholder="+234 801 234 5678"
                                            value={phone}
                                            onChange={(e) => setPhone(e.target.value)}
                                            className="mt-1"
                                        />
                                        {errors.phone && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.phone}</p>}
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Ticket Summary List */}
                    <Card className="border-gray-200 shadow-sm">
                        <CardContent className="p-6 space-y-4">
                            <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                                <Ticket size={18} className="text-[#CCAB46]" /> Selected Ticket(s)
                            </h3>

                            <div className="space-y-3 divide-y divide-gray-100">
                                {selectedItems.map((item) => (
                                    <div key={item.tier.id} className="pt-3 first:pt-0 flex items-center justify-between">
                                        <div>
                                            <h4 className="font-semibold text-gray-900 text-sm">{item.tier.name}</h4>
                                            <p className="text-xs text-gray-500">
                                                Qty: {item.quantity} × {item.tier.type === "free" ? "FREE" : `₦${Number(item.tier.price).toLocaleString()}`}
                                            </p>
                                        </div>
                                        <div className="font-bold text-gray-900 text-sm">
                                            {item.tier.type === "free"
                                                ? "FREE"
                                                : `₦${(Number(item.tier.price) * item.quantity).toLocaleString()}`}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Right: Order Summary Sidebar */}
                <div className="space-y-6">
                    <Card className="border-gray-200 shadow-sm bg-gray-50/50">
                        <CardContent className="p-6 space-y-4">
                            {/* Mini event thumbnail header */}
                            <div className="flex gap-3 pb-4 border-b border-gray-200">
                                <img
                                    src={event.bannerUrl}
                                    alt={event.title}
                                    className="w-16 h-16 rounded-lg object-cover flex-shrink-0"
                                />
                                <div className="min-w-0">
                                    <h4 className="font-bold text-gray-900 text-sm line-clamp-1">{event.title}</h4>
                                    <p className="text-xs text-gray-500 flex items-center gap-1 mt-1">
                                        <Calendar size={12} />
                                        {event.startDateTime
                                            ? new Date(event.startDateTime).toLocaleDateString("en-US", {
                                                  day: "numeric",
                                                  month: "short",
                                              })
                                            : "Date TBA"}
                                    </p>
                                    <p className="text-xs text-gray-500 flex items-center gap-1">
                                        <MapPin size={12} />
                                        {event.eventType === "virtual" ? "Virtual Online" : event.venueName || "Venue TBA"}
                                    </p>
                                </div>
                            </div>

                            <h4 className="font-bold text-gray-900 text-sm">Payment Breakdown</h4>

                            <div className="space-y-2 text-xs">
                                <div className="flex justify-between text-gray-600">
                                    <span>Tickets Subtotal ({totalQuantity})</span>
                                    <span className="font-medium text-gray-900">
                                        {isFreeOrder ? "FREE" : `₦${subtotal.toLocaleString()}`}
                                    </span>
                                </div>

                                {!isFreeOrder && (
                                    <>
                                        <div className="flex justify-between text-gray-600">
                                            <span>Platform Processing Fee (5%)</span>
                                            <span>₦{platformFee.toLocaleString()}</span>
                                        </div>
                                        <div className="flex justify-between text-gray-600">
                                            <span>VAT (7.5%)</span>
                                            <span>₦{vat.toLocaleString()}</span>
                                        </div>
                                    </>
                                )}

                                <div className="border-t border-gray-200 pt-3 flex justify-between text-base font-bold text-gray-950">
                                    <span>Total Payable</span>
                                    <span className="text-[#CCAB46]">
                                        {isFreeOrder ? "FREE" : `₦${grandTotal.toLocaleString()}`}
                                    </span>
                                </div>
                            </div>

                            <Button
                                className="w-full bg-[#FFDB58] hover:bg-[#ebd04f] text-gray-950 font-bold py-6 text-sm shadow-md transition-all"
                                onClick={handleConfirmOrder}
                                disabled={isSubmitting}
                            >
                                {isSubmitting
                                    ? "Processing..."
                                    : isFreeOrder
                                    ? "Confirm Free Registration"
                                    : `Pay ₦${grandTotal.toLocaleString()} via Paystack`}
                            </Button>

                            <div className="flex items-center justify-center gap-1.5 text-[11px] text-gray-500 pt-1">
                                <ShieldCheck size={14} className="text-green-600" />
                                <span>SSL Encrypted & Guaranteed Instant Ticket Delivery</span>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </div>
    );
}

export default EventCheckoutPage;
