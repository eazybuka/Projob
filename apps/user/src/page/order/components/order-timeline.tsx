import { CheckCircle2, CircleDashed, Package, RotateCcw, ShieldCheck, Store, Truck, XCircle, AlertTriangle, Wallet } from "lucide-react";
import { type ProductOrder, formatDay, formatDeadline, toMillis } from "@easybuka/shared";

type StepState = "done" | "current" | "upcoming" | "failed";

interface Step {
    key: string;
    label: string;
    /** When it happened, or the deadline it's due by. */
    when: string;
    state: StepState;
    icon: typeof Package;
}

const at = (order: ProductOrder, field: string) => toMillis((order as unknown as Record<string, unknown>)[field]);

/**
 * The order's steps with real dates (spec 0009 lifecycle): what happened when, and for the
 * next step, the deadline it's due by ("Seller confirms by Thu 2pm", "Ships by Sat").
 */
function buildSteps(order: ProductOrder): Step[] {
    const status = order.deliveryStatus;
    // After delivery (spec 0009 returns window) the delivery steps are all done.
    const returning = ["return_requested", "return_accepted", "return_shipped", "returned"].includes(status);
    const disputedFrom = String((order as unknown as Record<string, unknown>).disputedFrom || "");
    // A return that went to support: delivered, then stopped at the dispute.
    const returnDisputed = status === "disputed" && ["delivered", "return_requested", "return_accepted", "return_shipped"].includes(disputedFrom);
    const afterDelivery = status === "delivered" || returning || returnDisputed;
    const s = afterDelivery ? "completed" : status;
    const pickup = order.deliveryOption === "pickup";
    const placed = at(order, "placedAt") ?? at(order, "createdAt");
    const accepted = at(order, "acceptedAt");
    const acceptBy = at(order, "acceptBy");
    const shipped = at(order, "dispatchedAt");
    const shipBy = at(order, "shipBy");
    const deliverBy = at(order, "deliverBy");
    const claimed = at(order, "deliveryClaimedAt");
    const completed = at(order, "completedAt") ?? at(order, "deliveredAt");
    const autoComplete = at(order, "autoCompleteAt");
    const eta = order.shippingQuote;

    const order_ = ["order_placed", "confirmed", "processing", "dispatched", "ready_for_pickup", "delivery_claimed", "completed"];
    const reached = (status: string) => order_.indexOf(s) >= order_.indexOf(status);
    const stateOf = (doneIf: boolean, currentIf: boolean): StepState => (doneIf ? "done" : currentIf ? "current" : "upcoming");

    const arrivesText = (() => {
        if (claimed) return formatDeadline(claimed);
        // Completed without a delivery claim (PIN or the buyer confirming): it arrived when it completed.
        if (s === "completed") return completed ? formatDeadline(completed) : "";
        if (deliverBy) return `By ${formatDay(deliverBy)}`;
        if (shipBy && eta?.etaMinDays && eta?.etaMaxDays) {
            const day = 24 * 3600_000;
            return `${formatDay(shipBy + eta.etaMinDays * day)} – ${formatDay(shipBy + eta.etaMaxDays * day)}`;
        }
        return "After it ships";
    })();

    const steps: Step[] = [
        { key: "placed", label: "Order placed", when: placed ? formatDeadline(placed) : "", state: "done", icon: Package },
        {
            key: "confirmed",
            label: "Seller confirms",
            when: accepted ? formatDeadline(accepted) : acceptBy ? `By ${formatDeadline(acceptBy)}` : "",
            state: stateOf(reached("confirmed") && s !== "order_placed", s === "order_placed"),
            icon: CheckCircle2,
        },
        pickup
            ? {
                  key: "ready",
                  label: "Ready to collect",
                  when: at(order, "readyAt") ? formatDeadline(at(order, "readyAt")!) : shipBy ? `By ${formatDeadline(shipBy)}` : "",
                  state: stateOf(["ready_for_pickup", "completed"].includes(s), s === "confirmed" || s === "processing"),
                  icon: Store,
              }
            : {
                  key: "shipped",
                  label: "Shipped",
                  when: shipped ? formatDeadline(shipped) : shipBy ? `By ${formatDeadline(shipBy)}` : "",
                  state: stateOf(["dispatched", "delivery_claimed", "completed"].includes(s), s === "confirmed" || s === "processing"),
                  icon: Truck,
              },
        pickup
            ? {
                  key: "collected",
                  label: "Collected",
                  when: completed ? formatDeadline(completed) : at(order, "pickupBy") ? `By ${formatDeadline(at(order, "pickupBy")!)}` : "",
                  state: stateOf(s === "completed", s === "ready_for_pickup"),
                  icon: ShieldCheck,
              }
            : {
                  key: "arrives",
                  label: "Arrives",
                  when: arrivesText,
                  state: stateOf(["delivery_claimed", "completed"].includes(s), s === "dispatched"),
                  icon: Package,
              },
    ];
    const windowEnds = at(order, "returnWindowEndsAt");
    if (returnDisputed) {
        const when = toMillis(order.disputedAt);
        steps.push({ key: "disputed", label: "Return with support", when: when ? formatDeadline(when) : "", state: "failed", icon: AlertTriangle });
        return steps;
    }
    if (returning) {
        const done = status === "returned";
        const due = status === "return_requested" ? at(order, "returnRespondBy") : status === "return_accepted" ? at(order, "returnSendBy") : at(order, "returnReceiveBy");
        steps.push({
            key: "return",
            label: done ? "Returned" : "Return",
            when: done ? (at(order, "returnedAt") ? formatDeadline(at(order, "returnedAt")!) : "") : due ? `Next step by ${formatDeadline(due)}` : "",
            state: done ? "done" : "current",
            icon: RotateCcw,
        });
        return steps;
    }
    if (windowEnds !== null) {
        // Delivered with a return window: the seller is paid when it closes (or the buyer keeps it).
        const paid = at(order, "completedAt");
        steps.push({
            key: "paid",
            label: "Seller paid",
            when: status === "completed" && paid ? formatDeadline(paid) : `When returns close, ${formatDay(windowEnds)}`,
            state: stateOf(status === "completed", status === "delivered"),
            icon: Wallet,
        });
    } else if (!pickup) {
        steps.push({
            key: "completed",
            label: "Completed",
            when: completed ? formatDeadline(completed) : autoComplete ? `Automatically ${formatDeadline(autoComplete)}` : "When you confirm",
            state: stateOf(s === "completed", s === "delivery_claimed"),
            icon: ShieldCheck,
        });
    }

    // A cancelled or disputed order stops where it was.
    if (s === "cancelled" || s === "disputed") {
        const firstOpen = steps.findIndex((st) => st.state !== "done");
        const label = s === "cancelled" ? "Cancelled" : "Disputed";
        const when = toMillis(s === "cancelled" ? order.cancelledAt : order.disputedAt);
        const stop: Step = { key: s, label, when: when ? formatDeadline(when) : "", state: "failed", icon: s === "cancelled" ? XCircle : AlertTriangle };
        return [...steps.slice(0, firstOpen === -1 ? steps.length : firstOpen), stop];
    }
    return steps;
}

const DOT: Record<StepState, string> = {
    done: "bg-amber-400 text-gray-950",
    current: "bg-[#FFDB58] text-gray-950 ring-4 ring-amber-300/50",
    upcoming: "bg-white border-2 border-slate-200 text-gray-400",
    failed: "bg-rose-600 text-white",
};

/** The order's timeline: vertical on phones, across on wider screens. */
export function OrderTimeline({ order }: { order: ProductOrder }) {
    const steps = buildSteps(order);
    return (
        <ol className="grid gap-4 sm:gap-2 sm:grid-flow-col sm:auto-cols-fr">
            {steps.map((st, i) => {
                const Icon = st.state === "upcoming" ? CircleDashed : st.icon;
                return (
                    <li key={st.key} className="relative flex sm:flex-col items-start sm:items-center gap-3 sm:gap-2 sm:text-center">
                        {i < steps.length - 1 && (
                            <span
                                aria-hidden
                                className={`absolute left-4 top-9 bottom-[-1rem] w-0.5 sm:left-1/2 sm:top-4 sm:bottom-auto sm:h-0.5 sm:w-full ${
                                    st.state === "done" ? "bg-amber-400" : "bg-slate-200"
                                }`}
                            />
                        )}
                        <span className={`relative z-10 w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${DOT[st.state]}`}>
                            <Icon className="w-4 h-4" />
                        </span>
                        <span>
                            <span className={`block text-xs font-black ${st.state === "upcoming" ? "text-gray-400" : st.state === "failed" ? "text-rose-700" : "text-gray-900"}`}>
                                {st.label}
                            </span>
                            {st.when && (
                                <span className={`block text-[11px] ${st.state === "current" ? "text-amber-900 font-bold" : "text-gray-500"}`}>{st.when}</span>
                            )}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
}
