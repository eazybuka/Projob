import React, { useState, useEffect } from "react";
import { httpsCallable } from "@/lib/callable";
import { functions } from "@/config/firebase";
import { type ProductOrder, formatDeadline, toMillis } from "@easybuka/shared";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
    Truck,
    MapPin,
    Phone,
    User,
    Hash,
    Calendar,
    Copy,
    Check,
    ShieldCheck,
    AlertCircle,
    FileText,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { fieldErrors, optionalNigerianPhone } from "@/lib/validation";

const dispatchSchema = z
    .object({
        customCourierName: z.string().trim().max(60, "Courier name must be at most 60 characters"),
        riderName: z.string().trim().max(80, "Rider name must be at most 80 characters"),
        riderPhone: optionalNigerianPhone,
        trackingNumber: z.string().trim().max(60, "Tracking number must be at most 60 characters"),
        estimatedDelivery: z.string().trim().max(80, "At most 80 characters"),
        pickupAddress: z.string().trim().max(200, "Address must be at most 200 characters"),
        dispatchNotes: z.string().trim().max(500, "Notes must be at most 500 characters"),
    })
    .superRefine((v, ctx) => {
        if (!v.riderPhone && !v.trackingNumber) {
            ctx.addIssue({ code: "custom", path: ["riderPhone"], message: "Give the rider's phone number or a tracking number" });
        }
    });

interface DispatchOrderModalProps {
    isOpen: boolean;
    onClose: () => void;
    order: ProductOrder | null;
    onDispatched?: () => void;
}

const PRESET_COURIERS = [
    "GIG Logistics",
    "SpeedAF",
    "FeZ Delivery",
    "Direct Rider / Bike",
    "DHL Express",
    "Custom / Other",
];

export const DispatchOrderModal: React.FC<DispatchOrderModalProps> = ({
    isOpen,
    onClose,
    order,
    onDispatched,
}) => {
    const [selectedCourierPreset, setSelectedCourierPreset] = useState("Direct Rider / Bike");
    const [customCourierName, setCustomCourierName] = useState("");
    const [riderName, setRiderName] = useState("");
    const [riderPhone, setRiderPhone] = useState("");
    const [trackingNumber, setTrackingNumber] = useState("");
    const [pickupAddress, setPickupAddress] = useState("");
    const [estimatedDelivery, setEstimatedDelivery] = useState("Same Day Delivery (2 - 5 hrs)");
    const [dispatchNotes, setDispatchNotes] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [copiedAddress, setCopiedAddress] = useState(false);

    useEffect(() => {
        if (order) {
            // Auto generate default tracking number if none
            const autoCode = `PB-DISP-${order.id.slice(-4).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
            setTrackingNumber(autoCode);
            setSelectedCourierPreset("Direct Rider / Bike");
            setCustomCourierName("");
            setRiderName("");
            setRiderPhone("");
            setPickupAddress(order.providerName ? `${order.providerName} Store / Warehouse` : "");
            setDispatchNotes("");
        }
    }, [order]);

    if (!order) return null;

    const fullBuyerAddress = `${order.shippingAddress.fullName}, ${order.shippingAddress.phone}, ${order.shippingAddress.street}, ${order.shippingAddress.city}, ${order.shippingAddress.state}`;

    const handleCopyAddress = () => {
        navigator.clipboard.writeText(fullBuyerAddress);
        setCopiedAddress(true);
        toast.success("Delivery address copied to clipboard!");
        setTimeout(() => setCopiedAddress(false), 2000);
    };

    const handleGenerateWaybill = () => {
        const newCode = `PB-DISP-${order.id.slice(-4).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
        setTrackingNumber(newCode);
        toast.success("New waybill number generated");
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        const resolvedCourier =
            selectedCourierPreset === "Custom / Other"
                ? customCourierName.trim() || "Express Delivery"
                : selectedCourierPreset;

        const parsed = dispatchSchema.safeParse({ customCourierName, riderName, riderPhone, trackingNumber, estimatedDelivery, pickupAddress, dispatchNotes });
        if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            toast.error(parsed.error.issues[0]?.message || "Please check the dispatch details");
            return;
        }
        setErrors({});

        setSubmitting(true);
        try {
            // The server moves the order, sets its arrival deadline and tells the buyer (spec 0009).
            const dispatchFn = httpsCallable<
                { orderId: string; trackingInfo: Record<string, string> },
                { success: boolean; updated?: boolean; deliverBy?: number }
            >(functions, "markOrderDispatched");
            const result = await dispatchFn({
                orderId: order.id,
                trackingInfo: {
                    courierName: resolvedCourier,
                    trackingNumber: trackingNumber.trim(),
                    riderName: riderName.trim(),
                    riderPhone: riderPhone.trim(),
                    pickupAddress: pickupAddress.trim(),
                    dispatchNotes: dispatchNotes.trim(),
                    estimatedDeliveryDate: estimatedDelivery,
                },
            });

            toast.success(
                result.data.updated
                    ? "Dispatch details updated."
                    : `Order dispatched. The buyer has the tracking details and expects it by ${result.data.deliverBy ? formatDeadline(result.data.deliverBy) : "the arrival date"}.`
            );
            onDispatched?.();
            onClose();
        } catch (error) {
            console.error("Error dispatching order:", error);
            toast.error((error as Error)?.message || "Failed to mark order as dispatched");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-md sm:max-w-lg max-h-[92vh] flex flex-col p-0 overflow-hidden rounded-3xl bg-white border border-slate-200 shadow-2xl">
                {/* Header Banner */}
                <div className="bg-gradient-to-r from-amber-500 via-amber-400 to-[#FFDB58] p-5 sm:p-6 text-gray-950 shrink-0">
                    <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                            <span className="p-1.5 rounded-xl bg-black/10 text-gray-950">
                                <Truck className="w-5 h-5" />
                            </span>
                            <span className="text-[11px] font-black uppercase tracking-wider">
                                Order Dispatch & Waybill
                            </span>
                        </div>
                        <Badge className="bg-black/10 text-gray-950 border-black/15 font-mono text-[10px] font-bold">
                            #{order.id.slice(-6).toUpperCase()}
                        </Badge>
                    </div>

                    <DialogTitle className="text-xl font-black text-gray-950 tracking-tight">
                        Dispatch Package
                    </DialogTitle>
                    <DialogDescription className="text-xs text-gray-900/80 font-medium mt-1">
                        Assign your courier rider and share delivery contact details so the buyer can track and coordinate arrival.
                    </DialogDescription>
                </div>

                {/* Form Body - Scrollable */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 overscroll-contain">
                    {/* Buyer Delivery Destination Card */}
                    <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-amber-950 flex items-center gap-1.5 uppercase tracking-wider">
                                <MapPin className="w-3.5 h-3.5 text-amber-700" />
                                Buyer Destination Address
                            </span>
                            <button
                                type="button"
                                onClick={handleCopyAddress}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-900 text-[11px] font-bold hover:bg-amber-100 transition-colors cursor-pointer"
                            >
                                {copiedAddress ? (
                                    <>
                                        <Check className="w-3 h-3 text-emerald-600" />
                                        <span>Copied!</span>
                                    </>
                                ) : (
                                    <>
                                        <Copy className="w-3 h-3 text-amber-700" />
                                        <span>Copy Address</span>
                                    </>
                                )}
                            </button>
                        </div>

                        <div className="text-xs text-gray-800 space-y-1">
                            <p className="font-extrabold text-gray-950 flex items-center gap-2">
                                <span>{order.shippingAddress.fullName}</span>
                                <span className="text-[11px] font-mono font-medium text-gray-600">
                                    ({order.shippingAddress.phone})
                                </span>
                            </p>
                            <p className="text-gray-700 leading-relaxed">
                                {order.shippingAddress.street}, {order.shippingAddress.city}, {order.shippingAddress.state}
                            </p>
                        </div>
                    </div>

                    {/* Courier Preset Selection */}
                    <div className="space-y-2">
                        <Label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                            <Truck className="w-3.5 h-3.5 text-gray-500" />
                            <span>Courier Service / Method</span>
                        </Label>
                        <div className="flex flex-wrap gap-1.5">
                            {PRESET_COURIERS.map((courier) => {
                                const isSelected = selectedCourierPreset === courier;
                                return (
                                    <button
                                        key={courier}
                                        type="button"
                                        onClick={() => setSelectedCourierPreset(courier)}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                                            isSelected
                                                ? "bg-[#FFDB58] border-amber-500 text-gray-950 shadow-2xs"
                                                : "bg-white border-slate-200 text-gray-600 hover:border-slate-300 hover:bg-slate-50"
                                        }`}
                                    >
                                        {courier}
                                    </button>
                                );
                            })}
                        </div>

                        {selectedCourierPreset === "Custom / Other" && (
                            <>
                                <Input
                                    placeholder="Enter courier company name..."
                                    value={customCourierName}
                                    onChange={(e) => setCustomCourierName(e.target.value)}
                                    className="text-xs h-10 rounded-xl mt-2"
                                    required
                                />
                                {errors.customCourierName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.customCourierName}</p>}
                            </>
                        )}
                    </div>

                    {/* Dispatch Rider Details: Name & Phone Number */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div className="space-y-1.5">
                            <Label htmlFor="riderName" className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                                <User className="w-3.5 h-3.5 text-gray-500" />
                                <span>Rider Name (Optional)</span>
                            </Label>
                            <Input
                                id="riderName"
                                placeholder="e.g. Musa Ibrahim"
                                value={riderName}
                                onChange={(e) => setRiderName(e.target.value)}
                                className="text-xs h-10 rounded-xl"
                            />
                            {errors.riderName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.riderName}</p>}
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="riderPhone" className="text-xs font-bold text-gray-700 flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                    <Phone className="w-3.5 h-3.5 text-gray-500" />
                                    <span>Rider Phone Number</span>
                                </span>
                                <span className="text-[10px] text-amber-700 font-bold">Recommended</span>
                            </Label>
                            <Input
                                id="riderPhone"
                                type="tel"
                                placeholder="e.g. 08012345678"
                                value={riderPhone}
                                onChange={(e) => setRiderPhone(e.target.value)}
                                className="text-xs h-10 rounded-xl"
                            />
                            {errors.riderPhone && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.riderPhone}</p>}
                        </div>
                    </div>

                    {/* Tracking / Waybill Number & Estimated Delivery */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div className="space-y-1.5">
                            <Label htmlFor="trackingNumber" className="text-xs font-bold text-gray-700 flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                    <Hash className="w-3.5 h-3.5 text-gray-500" />
                                    <span>Tracking / Waybill ID</span>
                                </span>
                                <button
                                    type="button"
                                    onClick={handleGenerateWaybill}
                                    className="text-[10px] text-amber-700 hover:text-amber-800 font-bold underline cursor-pointer"
                                >
                                    Auto-code
                                </button>
                            </Label>
                            <Input
                                id="trackingNumber"
                                placeholder="e.g. GIG-928192 or DISP-1049"
                                value={trackingNumber}
                                onChange={(e) => setTrackingNumber(e.target.value)}
                                className="text-xs font-mono h-10 rounded-xl font-bold"
                            />
                            {errors.trackingNumber && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.trackingNumber}</p>}
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="estimatedDelivery" className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-gray-500" />
                                <span>Estimated Arrival</span>
                            </Label>
                            <Input
                                id="estimatedDelivery"
                                placeholder="e.g. Today by 4 PM, 1-2 days"
                                value={estimatedDelivery}
                                onChange={(e) => setEstimatedDelivery(e.target.value)}
                                className="text-xs h-10 rounded-xl"
                            />
                            {errors.estimatedDelivery && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.estimatedDelivery}</p>}
                        </div>
                    </div>

                    {/* Pickup / Store Origin Address */}
                    <div className="space-y-1.5">
                        <Label htmlFor="pickupAddress" className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-gray-500" />
                            <span>Pickup / Origin Address (Optional)</span>
                        </Label>
                        <Input
                            id="pickupAddress"
                            placeholder="Where rider collected the item (e.g. Store #14, Alaba Market, Lagos)"
                            value={pickupAddress}
                            onChange={(e) => setPickupAddress(e.target.value)}
                            className="text-xs h-10 rounded-xl"
                        />
                        {errors.pickupAddress && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.pickupAddress}</p>}
                    </div>

                    {/* Dispatch Notes / Gate Pass Instructions */}
                    <div className="space-y-1.5">
                        <Label htmlFor="dispatchNotes" className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-gray-500" />
                            <span>Dispatch Notes & Handover Instructions</span>
                        </Label>
                        <Textarea
                            id="dispatchNotes"
                            placeholder="e.g. Fragile electronic equipment. Rider instructed to call buyer 15 minutes before arrival."
                            value={dispatchNotes}
                            onChange={(e) => setDispatchNotes(e.target.value)}
                            rows={2}
                            className="text-xs rounded-xl resize-none"
                        />
                        {errors.dispatchNotes && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.dispatchNotes}</p>}
                    </div>

                    {/* A buyer's cancellation request: shipping now answers it (refused). */}
                    {order.cancellationRequest?.status === "pending" && order.deliveryStatus !== "dispatched" && (
                        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-900">
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            <span>
                                The buyer asked to cancel ({order.cancellationRequest.reason.toLowerCase()}). Shipping it now keeps the order and
                                declines their request{toMillis(order.cancelRespondBy) ? `; otherwise it's cancelled on ${formatDeadline(toMillis(order.cancelRespondBy)!)}` : ""}.
                            </span>
                        </div>
                    )}

                    {/* Escrow Delivery PIN Reminder Notice */}
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-xs text-gray-600">
                        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                            <span className="font-bold text-gray-900 block">
                                Escrow Protected Delivery
                            </span>
                            <span className="text-[11px] text-gray-500">
                                Once dispatched, the buyer receives tracking updates and a 4-digit Delivery PIN. Instruct your rider to collect this PIN from the buyer upon handover so you can unlock escrow payout.
                            </span>
                        </div>
                    </div>

                    {/* Sticky Footer */}
                    <DialogFooter className="pt-3 pb-1 sticky bottom-0 bg-white/95 backdrop-blur-xs flex flex-col sm:flex-row gap-2 border-t border-slate-100 mt-2">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={onClose}
                            disabled={submitting}
                            className="w-full sm:w-auto text-xs font-semibold rounded-xl"
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={submitting}
                            className="w-full sm:flex-1 bg-gray-950 hover:bg-black text-white font-bold text-xs h-10 rounded-xl cursor-pointer flex items-center justify-center gap-2"
                        >
                            <Truck className="w-4 h-4 text-[#FFDB58]" />
                            <span>{submitting ? "Dispatching..." : "Confirm Dispatch & Notify Buyer"}</span>
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
};
