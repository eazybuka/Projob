// Team buying on the user app (spec 0009). group_buys/{id} is public; the
// server (functions/src/payments/team-buys.ts) decides who may join.
import { toMs } from "./flash-sale";

export interface GroupBuy {
    id: string;
    productId: string;
    productTitle: string;
    teamPrice: number;
    regularPrice: number;
    size: number;
    reserved: number;
    paid: number;
    leaderName: string;
    status: "forming" | "complete" | "failing" | "failed";
    expiresAt: { toMillis: () => number };
}

/** Whether someone new can still join: forming, not expired, a place free. */
export function canJoin(g: Pick<GroupBuy, "status" | "expiresAt" | "reserved" | "size">, now: number): boolean {
    return g.status === "forming" && toMs(g.expiresAt) > now && g.reserved < g.size;
}

/** The link that invites friends to a team. */
export function teamShareUrl(origin: string, productId: string, groupId: string): string {
    return `${origin}/marketplace/product/${productId}?team=${encodeURIComponent(groupId)}`;
}

/** Where to pay: checkout in team mode. */
export function teamCheckoutPath(productId: string, groupId: string | "start"): string {
    return `/marketplace/checkout?team=${encodeURIComponent(groupId)}&product=${encodeURIComponent(productId)}`;
}
