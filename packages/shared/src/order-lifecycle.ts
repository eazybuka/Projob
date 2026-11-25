// Order lifecycle (spec 0009) helpers both apps use to explain an order: labels,
// deadlines and what each side may do now. The server decides (functions/src/payments/
// order-rules.ts); these only mirror it for display.

/** A Firestore Timestamp, Date, millis or nothing → millis or null. */
export function toMillis(v: unknown): number | null {
    if (v == null) return null;
    if (typeof v === "number") return v;
    if (v instanceof Date) return v.getTime();
    const t = v as { toMillis?: () => number; seconds?: number };
    if (typeof t.toMillis === "function") return t.toMillis();
    if (typeof t.seconds === "number") return t.seconds * 1000;
    return null;
}

/** "Thu 26 Nov, 2:00 pm" in Lagos time. */
export function formatDeadline(ms: number): string {
    return new Date(ms).toLocaleString("en-NG", {
        weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos",
    });
}

/** "Thu 26 Nov" in Lagos time. */
export function formatDay(ms: number): string {
    return new Date(ms).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" });
}

/** Time left, short: "3h 20m", "2d 4h", "45m"; "overdue" once past. */
export function timeLeft(ms: number, now = Date.now()): string {
    const left = ms - now;
    if (left <= 0) return "overdue";
    const mins = Math.floor(left / 60000);
    const days = Math.floor(mins / 1440);
    const hours = Math.floor((mins % 1440) / 60);
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${mins % 60}m`;
    return `${Math.max(1, mins)}m`;
}

/** What each status is called, for buyers and sellers. */
export const ORDER_STATUS_LABEL: Record<string, string> = {
    awaiting_team: "Waiting for team",
    order_placed: "Waiting for seller",
    confirmed: "Preparing",
    processing: "Preparing",
    dispatched: "On its way",
    delivery_claimed: "Delivered",
    ready_for_pickup: "Ready to collect",
    delivered: "Delivered",
    return_requested: "Return requested",
    return_accepted: "Return accepted",
    return_shipped: "Return on its way",
    returned: "Returned",
    completed: "Completed",
    disputed: "Disputed",
    cancelled: "Cancelled",
};

/** Why a seller can't take an order (declineProductOrder). */
export const DECLINE_REASONS = [
    { id: "out_of_stock", label: "Out of stock", hint: "The product is set to 0 in stock so nobody else orders it." },
    { id: "cannot_deliver", label: "Can't deliver to this address" },
    { id: "price_error", label: "Price error" },
] as const;

/** Why a buyer cancels (cancelProductOrder / requestOrderCancellation). */
export const BUYER_CANCEL_REASONS = [
    { id: "changed_mind", label: "Changed my mind" },
    { id: "found_cheaper", label: "Found it cheaper elsewhere" },
    { id: "ordered_by_mistake", label: "Ordered by mistake" },
    { id: "too_slow", label: "It's taking too long" },
    { id: "other", label: "Other" },
] as const;

/** Who cancelled and why, in words for the order page. */
export function cancelSummary(order: { cancelledBy?: string; cancelReason?: string; cancelNote?: string }): string {
    const r = String(order.cancelReason || "");
    if (r === "accept_missed") return "The seller didn't confirm in time.";
    if (r === "late_ship") return "The seller didn't ship in time.";
    if (r === "failed_delivery") return "The delivery failed after repeated attempts.";
    if (r === "team_not_filled") return "Your team didn't fill in time.";
    if (r === "buyer_request_auto_approved") return "The seller didn't answer your cancellation request in time.";
    if (r === "buyer_request_approved") return "The seller agreed to cancel.";
    if (r === "admin_refund") return "EazyBuka support cancelled and refunded it.";
    if (r.startsWith("declined:")) return `The seller couldn't take it${order.cancelNote ? `: ${order.cancelNote}` : "."}`;
    if (r.startsWith("buyer:")) return "You cancelled it.";
    if (r.startsWith("returned:")) return "Returned and refunded.";
    return order.cancelNote || "";
}

/**
 * What the buyer may do about cancelling now (mirrors the server's buyerCancelMode):
 * cancel at once, ask the seller, already asked, or not at all.
 */
export function buyerCancelMode(
    status: string, shipByMs: number | null, requestPending: boolean, now = Date.now()
): "instant" | "request" | "pending" | "none" {
    if (status === "order_placed") return "instant";
    if (status === "confirmed" || status === "processing") {
        if (shipByMs && now >= shipByMs) return "instant";
        return requestPending ? "pending" : "request";
    }
    return "none";
}

/** States in which the seller has something to do, most urgent deadline first. */
export const SELLER_ACTION_STATUSES = ["order_placed", "confirmed", "processing", "dispatched"] as const;

/** The deadline that's running for an order in each state (a field on the order). */
export const RUNNING_DEADLINE: Record<string, string> = {
    order_placed: "acceptBy",
    confirmed: "shipBy",
    processing: "shipBy",
    dispatched: "deliverBy",
    delivery_claimed: "autoCompleteAt",
    ready_for_pickup: "pickupBy",
    delivered: "returnWindowEndsAt",
    return_requested: "returnRespondBy",
    return_accepted: "returnSendBy",
    return_shipped: "returnReceiveBy",
};

/** Why a buyer returns an item (requestOrderReturn). Everything but a change of mind is a fault. */
export const RETURN_REASONS = [
    { id: "damaged", label: "Arrived damaged or broken", fault: true },
    { id: "wrong_item", label: "Wrong item, size or colour", fault: true },
    { id: "missing_items", label: "Parts or items missing", fault: true },
    { id: "not_as_described", label: "Doesn't work or isn't as described", fault: true },
    { id: "counterfeit", label: "Not genuine", fault: true },
    { id: "changed_mind", label: "Changed my mind", fault: false },
] as const;

/** platform_settings/returns as the apps read it (the server's parseReturnSettings decides). */
export interface ReturnSettingsView {
    windowDays: number;
    respondHours: number;
    sendBackDays: number;
    receiveDays: number;
    changeOfMindAllowed: boolean;
    returnShipping: "buyer" | "seller" | "seller_if_fault";
    nonReturnableCategoryIds: string[];
}

export const DEFAULT_RETURN_SETTINGS_VIEW: ReturnSettingsView = {
    windowDays: 7, respondHours: 48, sendBackDays: 7, receiveDays: 7,
    changeOfMindAllowed: true, returnShipping: "seller_if_fault", nonReturnableCategoryIds: [],
};

/** States after delivery while the seller's money is still held. */
export const RETURN_STATUSES = ["delivered", "return_requested", "return_accepted", "return_shipped"] as const;
