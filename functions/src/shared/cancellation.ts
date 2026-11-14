// Who gets what when a paid consultation is cancelled before it starts. Pure, so the
// rules can be unit-tested and the app can preview them (cancelPaidConsultation with
// preview: true). Money moves through processConsultationAutoResolution in index.ts.
import {CONSULTATION_EXPERT_SHARE, consultationCharges} from "./pricing.js";

/** A client cancelling this long before the start gets everything back. */
export const FREE_CANCEL_HOURS = 24;
/** A client who changes their mind this soon after paying gets everything back... */
export const GRACE_MINUTES = 30;
/** ...as long as the session is still at least this far away. */
export const GRACE_MIN_LEAD_HOURS = 3;
/** A later cancellation forfeits this share of the session price (transport is always refunded). */
export const LATE_CANCEL_SHARE = 0.25;

export type CancellationTier = "grace" | "free" | "late" | "en_route" | "by_expert";

export interface CancellationTerms {
  allowed: boolean;
  /** Why not, or what will happen, in words the app shows as is. */
  message: string;
  tier?: CancellationTier;
  /** Naira back to the client's wallet. */
  clientRefund: number;
  /** Naira to the expert (held 48h like other earnings). */
  expertPayout: number;
}

const CLOSED_STATUSES = ["service_started", "completed", "approved", "disputed", "refunded", "cancelled"];

/**
 * @param {unknown} ts A Firestore Timestamp, Date or millis.
 * @return {number | null} Millis, or null.
 */
function toMs(ts: unknown): number | null {
  const t = ts as {toMillis?: () => number; seconds?: number} | null;
  if (typeof ts === "number") return ts;
  if (ts instanceof Date) return ts.getTime();
  if (t?.toMillis) return t.toMillis();
  if (typeof t?.seconds === "number") return t.seconds * 1000;
  return null;
}

/**
 * The travel allowance an expert already on their way keeps when the client cancels.
 * Same formula as cancelPhysicalConsultationEnRoute: ₦2,000 or 20% of the total, whichever is less.
 * @param {any} order The consultation order.
 * @return {number} Naira.
 */
export function enRouteAllowance(order: any): number {
  const total = Number(order?.totalAmount) || 0;
  const pricing = order?.pricing || {};
  const allowance = Number(pricing.transportFee) || Number(pricing.providerTransportEarnings) || Math.min(2000, Math.round(total * 0.20));
  return Math.min(allowance, total);
}

/**
 * Work out a cancellation of a paid consultation.
 *
 * Client: free within 30 minutes of paying if the session is 3+ hours away; free 24+ hours
 * before; later, 75% of the session price back (transport in full) and the expert gets 85%
 * of the forfeited 25% of their fee; once the expert is en route, the travel allowance.
 * Expert: the client always gets everything back (and the expert gets a no-show strike).
 * Nobody cancels a session that has started or been settled: the no-show rules apply then.
 *
 * @param {any} order The consultation order (orders/{id}).
 * @param {"client" | "expert"} by Who is cancelling.
 * @param {number} nowMs Now, in millis.
 * @param {number | null} startMs The booked start (toWatInstant), or null if unknown.
 * @return {CancellationTerms} The terms.
 */
export function consultationCancellationTerms(order: any, by: "client" | "expert", nowMs: number, startMs: number | null): CancellationTerms {
  const total = Number(order?.totalAmount) || 0;
  const refuse = (message: string): CancellationTerms => ({allowed: false, message, clientRefund: 0, expertPayout: 0});

  if (order?.escrowSettled || order?.escrowRefunded || CLOSED_STATUSES.includes(order?.orderStatus)) {
    return refuse("This consultation has started or been settled, so it can't be cancelled.");
  }
  if (startMs === null) return refuse("This booking has no start time on record. Please contact support to cancel it.");
  if (nowMs >= startMs) {
    return refuse("This consultation's start time has passed. If the other person didn't show up, report a no-show instead.");
  }

  if (by === "expert") {
    return {allowed: true, tier: "by_expert", clientRefund: total, expertPayout: 0,
      message: "The client gets a full refund, and the cancellation counts against your reliability."};
  }

  if (order?.orderStatus === "provider_en_route") {
    const allowance = enRouteAllowance(order);
    return {allowed: true, tier: "en_route", clientRefund: total - allowance, expertPayout: allowance,
      message: `Your expert is on the way, so ₦${allowance.toLocaleString("en-NG")} goes to them for transport and the rest comes back to your wallet.`};
  }

  const leadMs = startMs - nowMs;
  const paidMs = toMs(order?.createdAt);
  if (paidMs !== null && nowMs - paidMs <= GRACE_MINUTES * 60 * 1000 && leadMs >= GRACE_MIN_LEAD_HOURS * 3600 * 1000) {
    return {allowed: true, tier: "grace", clientRefund: total, expertPayout: 0,
      message: `You booked less than ${GRACE_MINUTES} minutes ago, so you get a full refund to your wallet.`};
  }
  if (leadMs >= FREE_CANCEL_HOURS * 3600 * 1000) {
    return {allowed: true, tier: "free", clientRefund: total, expertPayout: 0,
      message: `It's more than ${FREE_CANCEL_HOURS} hours before the session, so you get a full refund to your wallet.`};
  }

  const {fee, transport} = consultationCharges(order);
  const forfeited = Math.round((total - transport) * LATE_CANCEL_SHARE);
  const expertPayout = Math.min(forfeited, Math.round(fee * LATE_CANCEL_SHARE * CONSULTATION_EXPERT_SHARE));
  return {allowed: true, tier: "late", clientRefund: total - forfeited, expertPayout,
    message: `It's less than ${FREE_CANCEL_HOURS} hours before the session, so there's a late-cancellation charge of ` +
      `₦${forfeited.toLocaleString("en-NG")} (25% of the session price, mostly paid to your expert for the reserved time). ` +
      `₦${(total - forfeited).toLocaleString("en-NG")} comes back to your wallet.`};
}
