import { useState } from "react";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useNavigate } from "react-router-dom";
import { Plus, Trash2, ArrowLeft, CheckCircle2, Ticket } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { ProgressBar } from "@/components/ui/progress-bars.tsx";
import { useEventCreation } from "@/context/event-creation-context";
import { toast } from "sonner";
import { z } from "zod";

const ticketTierSchema = z
    .object({
        name: z.string().trim().min(2, "Please enter a ticket tier name").max(60, "Tier name must be at most 60 characters"),
        description: z.string().trim().max(300, "Description must be at most 300 characters"),
        type: z.enum(["paid", "free"]),
        price: z.number({ error: "Please enter a valid price for this paid ticket" }),
        totalStock: z.number({ error: "Please enter available ticket quantity" }).int("Quantity must be a whole number").min(1, "Please enter available ticket quantity").max(100000, "At most 100,000 tickets"),
        maxPerOrder: z.number({ error: "Enter the most tickets one buyer can take" }).int("Whole number only").min(1, "At least 1 per order").max(100, "At most 100 per order"),
        perks: z.array(z.string().trim().min(1).max(80, "Each perk must be at most 80 characters")).max(20, "At most 20 perks"),
    })
    .superRefine((v, ctx) => {
        if (v.type === "paid" && !(Number.isInteger(v.price) && v.price >= 100)) {
            ctx.addIssue({ code: "custom", path: ["price"], message: "Paid tickets must cost at least ₦100 (whole naira)" });
        }
        if (v.maxPerOrder > v.totalStock) {
            ctx.addIssue({ code: "custom", path: ["maxPerOrder"], message: "Max per order can't be more than the tickets available" });
        }
    });
import type { TicketTier, TicketTierType } from "@easybuka/shared";

function AddEventPage3() {
    const navigate = useNavigate();
    const {
        eventData,
        ticketTiers,
        addTicketTier,
        removeTicketTier,
        isSubmitting,
        submitEvent,
    } = useEventCreation();

    const [editingTier, setEditingTier] = useState<Partial<TicketTier>>({
        name: "VIP Admission",
        type: "paid",
        price: 15000,
        totalStock: 50,
        maxPerOrder: 5,
        perks: ["VIP Lounge", "Fast-track Entry", "Complimentary Gift Bag"],
    });

    const [perkInput, setPerkInput] = useState("");
    const [showAddTierModal, setShowAddTierModal] = useState(false);

    const handleAddTier = () => {
        const parsed = ticketTierSchema.safeParse({
            name: editingTier.name || "",
            description: editingTier.description || "",
            type: editingTier.type || "paid",
            price: editingTier.type === "free" ? 0 : Number(editingTier.price),
            totalStock: Number(editingTier.totalStock),
            maxPerOrder: Number(editingTier.maxPerOrder) || 5,
            perks: editingTier.perks || [],
        });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || "Please check the form");
            return;
        }

        const newTier: TicketTier = {
            id: `tier_${Date.now()}`,
            name: parsed.data.name,
            description: editingTier.description || "",
            type: (editingTier.type as TicketTierType) || "paid",
            price: editingTier.type === "free" ? 0 : Number(editingTier.price),
            totalStock: Number(editingTier.totalStock),
            remainingStock: Number(editingTier.totalStock),
            maxPerOrder: Number(editingTier.maxPerOrder) || 5,
            perks: editingTier.perks || [],
        };

        addTicketTier(newTier);
        setShowAddTierModal(false);
        setEditingTier({
            name: "",
            type: "paid",
            price: 5000,
            totalStock: 50,
            maxPerOrder: 5,
            perks: [],
        });
        toast.success(`Ticket tier "${newTier.name}" added`);
    };

    const handlePublish = async () => {
        if (!ticketTiers || ticketTiers.length === 0) {
            toast.error("Please add at least one ticket tier for your event");
            return;
        }

        try {
            const eventId = await submitEvent();
            toast.success("Event submitted for admin review! It will be published once approved by our team.");
            navigate(`/events/event-details/${eventId}`);
        } catch (error: any) {
            console.error("Failed to submit event:", error);
            toast.error(error?.message || "Failed to submit event. Please try again.");
        }
    };

    return (
        <div className="py-4 pb-12 px-2.5 sm:px-4 md:px-6">
            <div className="pb-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Events</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events/add-event">Step 1</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events/add-event/step-2">Step 2</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Tickets & Publish (Step 3 of 3)</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <h1 className="lg:text-2xl text-lg font-bold text-start text-gray-900">
                Ticket Tiers & Pricing
            </h1>
            <p className="text-sm text-gray-500 text-start mt-1">
                Configure your event ticket options (Free, General Admission, VIP, or custom tiers).
            </p>

            <div className="lg:w-[60%] pt-4">
                <ProgressBar progressValues={[100, 100, 100]} />
            </div>

            <div className="lg:w-[60%] mt-6 space-y-6 text-start">
                {/* Existing Tiers List */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <h2 className="text-base font-semibold text-gray-800">
                            Active Ticket Tiers ({ticketTiers.length})
                        </h2>
                        <Button
                            variant="outline"
                            size="sm"
                            className="text-[#CCAB46] border-[#E6C34F] hover:bg-yellow-50 flex items-center gap-1.5"
                            onClick={() => setShowAddTierModal(true)}
                        >
                            <Plus size={15} /> Add Another Tier
                        </Button>
                    </div>

                    {ticketTiers.map((tier) => (
                        <Card key={tier.id} className="border border-gray-200 shadow-sm hover:border-yellow-200 transition-all">
                            <CardContent className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className="font-semibold text-gray-900 text-base">{tier.name}</span>
                                        <span
                                            className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                                                tier.type === "free"
                                                    ? "bg-green-100 text-green-700"
                                                    : "bg-blue-100 text-blue-700"
                                            }`}
                                        >
                                            {tier.type === "free" ? "FREE" : `₦${Number(tier.price).toLocaleString()}`}
                                        </span>
                                    </div>
                                    <p className="text-xs text-gray-500">
                                        Capacity: {tier.totalStock} tickets • Max per order: {tier.maxPerOrder}
                                    </p>
                                    {tier.perks && tier.perks.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                            {tier.perks.map((p, i) => (
                                                <span key={i} className="text-[11px] bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                                                    ✓ {p}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="flex items-center gap-2 self-end sm:self-center">
                                    {ticketTiers.length > 1 && (
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="text-red-500 hover:text-red-700 hover:bg-red-50"
                                            onClick={() => removeTicketTier(tier.id)}
                                            title="Delete tier"
                                        >
                                            <Trash2 size={16} />
                                        </Button>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    ))}
                </div>

                {/* Add Tier Drawer / Card */}
                {showAddTierModal && (
                    <Card className="border-2 border-dashed border-[#E6C34F] bg-yellow-50/20 p-5 rounded-xl space-y-4">
                        <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
                            <Ticket size={16} className="text-[#CCAB46]" /> Configure New Ticket Tier
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <Label className="text-xs font-medium text-gray-700">Tier Name *</Label>
                                <Input
                                    placeholder="e.g. VIP Pass, Table of 4"
                                    value={editingTier.name || ""}
                                    onChange={(e) => setEditingTier((prev) => ({ ...prev, name: e.target.value }))}
                                    className="mt-1 bg-white"
                                />
                            </div>

                            <div>
                                <Label className="text-xs font-medium text-gray-700">Pricing Model</Label>
                                <div className="flex gap-2 mt-1">
                                    <Button
                                        type="button"
                                        variant={editingTier.type === "free" ? "default" : "outline"}
                                        className={`flex-1 text-xs py-2 ${editingTier.type === "free" ? "bg-green-600 text-white" : ""}`}
                                        onClick={() => setEditingTier((prev) => ({ ...prev, type: "free", price: 0 }))}
                                    >
                                        Free
                                    </Button>
                                    <Button
                                        type="button"
                                        variant={editingTier.type === "paid" ? "default" : "outline"}
                                        className={`flex-1 text-xs py-2 ${editingTier.type === "paid" ? "bg-[#E6C34F] text-gray-900 font-semibold" : ""}`}
                                        onClick={() => setEditingTier((prev) => ({ ...prev, type: "paid" }))}
                                    >
                                        Paid Ticket
                                    </Button>
                                </div>
                            </div>
                        </div>

                        {editingTier.type === "paid" && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <Label className="text-xs font-medium text-gray-700">Price (₦) *</Label>
                                    <Input
                                        type="number"
                                        placeholder="5000"
                                        value={editingTier.price || ""}
                                        onChange={(e) => setEditingTier((prev) => ({ ...prev, price: Number(e.target.value) }))}
                                        className="mt-1 bg-white"
                                    />
                                </div>
                                <div>
                                    <Label className="text-xs font-medium text-gray-700">Max Tickets Per Order</Label>
                                    <Input
                                        type="number"
                                        value={editingTier.maxPerOrder || 5}
                                        onChange={(e) => setEditingTier((prev) => ({ ...prev, maxPerOrder: Number(e.target.value) }))}
                                        className="mt-1 bg-white"
                                    />
                                </div>
                            </div>
                        )}

                        <div>
                            <Label className="text-xs font-medium text-gray-700">Total Quantity / Stock *</Label>
                            <Input
                                type="number"
                                placeholder="Total purchasable capacity"
                                value={editingTier.totalStock || ""}
                                onChange={(e) => setEditingTier((prev) => ({ ...prev, totalStock: Number(e.target.value) }))}
                                className="mt-1 bg-white"
                            />
                        </div>

                        {/* Perks */}
                        <div>
                            <Label className="text-xs font-medium text-gray-700">Inclusions / Perks</Label>
                            <div className="flex gap-2 mt-1">
                                <Input
                                    placeholder="e.g. Free Cocktail, Backstage Access"
                                    value={perkInput}
                                    onChange={(e) => setPerkInput(e.target.value)}
                                    className="bg-white text-xs"
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && perkInput.trim()) {
                                            e.preventDefault();
                                            setEditingTier((prev) => ({
                                                ...prev,
                                                perks: [...(prev.perks || []), perkInput.trim()],
                                            }));
                                            setPerkInput("");
                                        }
                                    }}
                                />
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                        if (perkInput.trim()) {
                                            setEditingTier((prev) => ({
                                                ...prev,
                                                perks: [...(prev.perks || []), perkInput.trim()],
                                            }));
                                            setPerkInput("");
                                        }
                                    }}
                                >
                                    Add
                                </Button>
                            </div>

                            {editingTier.perks && editingTier.perks.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 mt-2">
                                    {editingTier.perks.map((p, idx) => (
                                        <span key={idx} className="text-xs bg-white border border-gray-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                                            {p}
                                            <button
                                                type="button"
                                                className="text-gray-400 hover:text-red-500 text-xs ml-1"
                                                onClick={() =>
                                                    setEditingTier((prev) => ({
                                                        ...prev,
                                                        perks: (prev.perks || []).filter((_, i) => i !== idx),
                                                    }))
                                                }
                                            >
                                                ×
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <Button variant="ghost" size="sm" onClick={() => setShowAddTierModal(false)}>
                                Cancel
                            </Button>
                            <Button
                                size="sm"
                                className="bg-[#E6C34F] hover:bg-[#d4b03e] text-gray-900 font-semibold"
                                onClick={handleAddTier}
                            >
                                Save Tier
                            </Button>
                        </div>
                    </Card>
                )}

                {/* Event Summary Review Banner */}
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 space-y-2 text-xs text-gray-600">
                    <h4 className="font-semibold text-gray-800 text-sm flex items-center gap-1.5">
                        <CheckCircle2 size={16} className="text-green-600" /> Event Summary Ready
                    </h4>
                    <p>
                        <span className="font-medium text-gray-700">Title:</span> {eventData.title || "Untitled"} •{" "}
                        <span className="font-medium text-gray-700">Category:</span> {eventData.category} •{" "}
                        <span className="font-medium text-gray-700">Format:</span>{" "}
                        {eventData.eventType === "virtual" ? "Virtual Online" : "In-Person"}
                    </p>
                    <p>
                        <span className="font-medium text-gray-700">Total Capacity:</span>{" "}
                        {ticketTiers.reduce((sum, t) => sum + (Number(t.totalStock) || 0), 0)} tickets across{" "}
                        {ticketTiers.length} tier(s).
                    </p>
                </div>

                {/* Navigation Buttons */}
                <div className="flex items-center gap-3 pt-6">
                    <Button
                        variant="outline"
                        className="flex-1 py-5 flex items-center justify-center gap-2"
                        onClick={() => navigate("/events/add-event/step-2")}
                        disabled={isSubmitting}
                    >
                        <ArrowLeft size={16} /> Back
                    </Button>
                    <Button
                        className="bg-[#E6C34F] hover:bg-[#d4b03e] text-gray-950 font-bold flex-2 py-5 shadow-md hover:shadow-lg transition-all"
                        onClick={handlePublish}
                        disabled={isSubmitting}
                    >
                        {isSubmitting ? "Submitting for Review..." : "Submit for Admin Approval"}
                    </Button>
                </div>
            </div>
        </div>
    );
}

export default AddEventPage3;