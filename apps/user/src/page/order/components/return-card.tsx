import React, { useState } from "react";
import { functions } from "@/config/firebase";
import { httpsCallable } from "@/lib/callable";
import { type ProductOrder, formatDeadline, toMillis } from "@easybuka/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CheckCircle2, Clock, RotateCcw, Star, Truck } from "lucide-react";
import { toast } from "sonner";
import { ReturnRequestModal } from "./return-request-modal";
import { useReturnSettings } from "@/lib/marketplace/return-settings";

interface ReturnCardProps {
    order: ProductOrder;
    onReview: () => void;
}

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

/**
 * The returns window on the buyer's order page (spec 0009 Phase 3): keep it or
 * return it while delivered, then each step of a return with its deadline.
 */
export const ReturnCard: React.FC<ReturnCardProps> = ({ order, onReview }) => {
    const settings = useReturnSettings();
    const [requestOpen, setRequestOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [courierName, setCourierName] = useState("");
    const [trackingNumber, setTrackingNumber] = useState("");
    const [note, setNote] = useState("");
    const status = order.deliveryStatus;
    const req = order.returnRequest;
    const at = (v: unknown) => toMillis(v);

    const keep = async () => {
        const msg = status === "delivered"
            ? `Keep this order? ${order.providerName} is paid now and you can't return it after this.`
            : "Withdraw your return and keep the item? The seller is paid now.";
        if (!window.confirm(msg)) return;
        setBusy(true);
        try {
            await httpsCallable(functions, "keepOrderItem")({ orderId: order.id });
            toast.success("Done. Thanks for confirming!");
        } catch (error) {
            console.error("Error keeping item:", error);
            toast.error((error as Error)?.message || "Couldn't update the order");
        } finally {
            setBusy(false);
        }
    };

    const markSent = async () => {
        if (!trackingNumber.trim() && !note.trim()) {
            toast.error("Add a tracking number, or say how you sent it.");
            return;
        }
        setBusy(true);
        try {
            await httpsCallable(functions, "markReturnSent")({
                orderId: order.id, courierName: courierName.trim(), trackingNumber: trackingNumber.trim(), note: note.trim(),
            });
            toast.success("Marked as sent. You're refunded once the seller has it.");
        } catch (error) {
            console.error("Error marking return sent:", error);
            toast.error((error as Error)?.message || "Couldn't mark it sent");
        } finally {
            setBusy(false);
        }
    };

    const box = "p-5 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-3";
    const keepButton = (
        <Button onClick={keep} disabled={busy} variant="outline" className="w-full font-bold text-xs h-11 rounded-2xl cursor-pointer">
            <CheckCircle2 className="w-4 h-4 mr-2 text-emerald-600" />
            {status === "delivered" ? "Keep item: pay the seller now" : "Withdraw return and keep it"}
        </Button>
    );

    if (status === "delivered") {
        const ends = at(order.returnWindowEndsAt);
        const open = ends === null || Date.now() < ends;
        return (
            <div className={box}>
                <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    <div className="text-xs text-emerald-900">
                        <p className="font-black">Delivered</p>
                        <p className="text-emerald-800/80">
                            {open && ends
                                ? `Something wrong? You can return it until ${formatDeadline(ends)}. Your payment is held until then.`
                                : "The return window has closed."}
                        </p>
                    </div>
                </div>
                <Button
                    onClick={onReview}
                    className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs h-12 rounded-2xl cursor-pointer"
                >
                    <Star className="w-4 h-4 mr-2 fill-current text-amber-600" />
                    Leave a review
                </Button>
                {open && keepButton}
                {open && (
                    <button
                        onClick={() => setRequestOpen(true)}
                        className="w-full text-center text-xs text-rose-600 hover:text-rose-700 font-bold hover:underline cursor-pointer flex items-center justify-center gap-1.5"
                    >
                        <RotateCcw className="w-3.5 h-3.5" /> Return item
                    </button>
                )}
                <p className="text-[11px] text-gray-500 text-center">A review of 4 stars or more also pays the seller now.</p>
                <ReturnRequestModal isOpen={requestOpen} onClose={() => setRequestOpen(false)} order={order} settings={settings} />
            </div>
        );
    }

    if (status === "return_requested") {
        const by = at(order.returnRespondBy);
        return (
            <div className={box}>
                <div className="flex items-start gap-3 text-xs text-amber-950">
                    <Clock className="w-5 h-5 text-amber-600 shrink-0" />
                    <div className="space-y-1">
                        <p className="font-black">Return requested: {req?.label}</p>
                        <p>
                            Waiting for {order.providerName} to answer{by ? ` by ${formatDeadline(by)}` : ""}. If they don't, it's accepted.
                        </p>
                    </div>
                </div>
                {keepButton}
            </div>
        );
    }

    if (status === "return_accepted") {
        const by = at(order.returnSendBy);
        const sellerShips = req?.shippedBy === "seller";
        return (
            <div className={box}>
                <div className="flex items-start gap-3 text-xs text-gray-800">
                    <Truck className="w-5 h-5 text-amber-600 shrink-0" />
                    <div className="space-y-1">
                        <p className="font-black text-gray-950">Return accepted: send it back{by ? ` by ${formatDeadline(by)}` : ""}</p>
                        <p>
                            {sellerShips
                                ? `${order.providerName} arranges and pays for the pickup. Agree a time with them in chat.`
                                : "Send it back at your own cost and keep the receipt."}
                        </p>
                        {req?.instructions && <p className="italic">Seller's note: "{req.instructions}"</p>}
                        <p className="text-gray-500">If you don't mark it sent in time, the return closes and the seller is paid.</p>
                    </div>
                </div>
                <div className="space-y-2">
                    <Input value={courierName} onChange={(e) => setCourierName(e.target.value)} placeholder="Courier (e.g. GIG, the seller's rider)" className="text-xs rounded-xl" maxLength={60} />
                    <Input value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} placeholder="Tracking number" className="text-xs rounded-xl" maxLength={60} />
                    <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Or a note, e.g. handed to the seller's rider" className="text-xs rounded-xl" maxLength={300} />
                    <Button onClick={markSent} disabled={busy} className="w-full bg-gray-950 hover:bg-black text-white font-black text-xs h-11 rounded-2xl cursor-pointer">
                        I've sent it back
                    </Button>
                </div>
                {keepButton}
            </div>
        );
    }

    if (status === "return_shipped") {
        const by = at(order.returnReceiveBy);
        return (
            <div className={box}>
                <div className="flex items-start gap-3 text-xs text-gray-800">
                    <Truck className="w-5 h-5 text-amber-600 shrink-0" />
                    <div className="space-y-1">
                        <p className="font-black text-gray-950">Return on its way back</p>
                        <p>
                            Sent with {order.returnShipment?.courierName || "a courier"}
                            {order.returnShipment?.trackingNumber ? ` (${order.returnShipment.trackingNumber})` : ""}. You're refunded once{" "}
                            {order.providerName} confirms it arrived{by ? `, or automatically on ${formatDeadline(by)}` : ""}.
                        </p>
                    </div>
                </div>
            </div>
        );
    }

    if (status === "returned") {
        return (
            <div className={box}>
                <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-gray-800">
                    <RotateCcw className="w-5 h-5 text-gray-600 shrink-0" />
                    <div className="space-y-1">
                        <p className="font-black text-gray-950">Returned and refunded</p>
                        {(order.refundAmount || 0) > 0 && (
                            <p>
                                {naira(order.refundAmount || 0)}{" "}
                                {order.refundMethod === "card"
                                    ? order.refundStatus === "refunded" ? "was refunded to your card." : "is on its way back to your card (your bank may take a few days)."
                                    : "was refunded to your EazyBuka wallet."}
                                {order.sellerKeptFee ? ` The ${naira(order.sellerKeptFee)} delivery fee isn't refunded on a change-of-mind return.` : ""}
                            </p>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    return null;
};
