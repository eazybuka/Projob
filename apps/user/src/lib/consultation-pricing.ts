// Consultation pricing, shared client constants and the quote formula.
//
// This mirrors the authoritative server constants and computeConsultationQuote
// helper in functions/src/index.ts. The client uses these ONLY to preview the
// price and bound the hours input; the server always recomputes and stores the
// real quote from the stored request (see spec 0004, "Price is never client
// authored"). Keep the two in sync.

/** Booked hours are bounded to this range in the dialog and re-checked server side. */
export const MIN_HOURS = 1;
export const MAX_HOURS = 8;

/** Nigerian VAT, matches VAT_PERCENTAGE in payment-summary and the server. */
export const VAT_PERCENTAGE = 0.075;

/**
 * Fallback naira-per-hour when a field has no `consultationRatePerHour` authored.
 * A placeholder until per-field rates are set in the admin/expert tooling
 * (spec 0004 migration phase 3). Mirror of the server DEFAULT_CONSULTATION_RATE.
 */
export const DEFAULT_CONSULTATION_RATE = 5000;

/**
 * The field page shows real Top Experts for the field when at least this many
 * match; below it, it falls back to global top rated experts (AC-4).
 */
export const MIN_FIELD_EXPERTS = 3;

/**
 * Client safety timeout for the match-result page: after this long with no
 * accepted expert and no server verdict, the page stops spinning and shows the
 * "no expert available" fallback so it never spins forever (AC-8). Set a little
 * longer than the server match window (1 min) plus the no-experts sweep cadence
 * (every 1 min) so a real server verdict wins the race.
 */
export const CLIENT_MATCH_TIMEOUT_MS = 2.5 * 60 * 1000;

/** EazyBuka's 2.5% platform fee on the session fee. Mirror of CONSULTATION_TRANSPORT_MAINTENANCE_FEE. */
export const CONSULTATION_PLATFORM_FEE = 0.025;

/** Flat transport fee added to in-person sessions. Mirror of FLAT_TRANSPORTATION_FEE. */
export const CONSULTATION_TRANSPORT_FEE = 5000;

export interface ConsultationQuote {
    subtotal: number;
    vat: number;
    /** The 2.5% platform fee. */
    platformFee: number;
    /** Transport, in-person sessions only. */
    transportFee: number;
    /** What the client pays, in whole naira. */
    amount: number;
}

/**
 * The same quote the server stores and charges (computeConsultationQuote in
 * functions/src/index.ts): the fee, VAT and the 2.5% platform fee each rounded
 * to whole naira, plus transport for in-person sessions. BUG-040: the preview
 * used to leave out the platform fee, so it showed less than the charge.
 */
export function computeConsultationQuote(hours: number, ratePerHour: number, isPhysical = false): ConsultationQuote {
    const subtotal = hours * ratePerHour;
    const vat = Math.round(subtotal * VAT_PERCENTAGE);
    const platformFee = Math.round(subtotal * CONSULTATION_PLATFORM_FEE);
    const transportFee = isPhysical ? CONSULTATION_TRANSPORT_FEE : 0;
    return { subtotal, vat, platformFee, transportFee, amount: subtotal + vat + platformFee + transportFee };
}

/** "₦12,345" formatting, matches the field-expert screens. */
export function formatNaira(amount: number): string {
    return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

/** The fields of a consultation order these helpers read. */
interface OrderMoney {
    totalAmount: number;
    transportFee?: number;
    pricing?: { transportFee?: number };
}

/** The transport the customer paid: consultation orders keep it as `transportFee` (BUG-054). */
export function orderTransport(order: OrderMoney): number {
    return Number(order.transportFee ?? order.pricing?.transportFee ?? 0) || 0;
}

/**
 * The customer's refund when the expert started 15+ minutes late and they kept the booked end:
 * 25% of the session price, never of the transport (BUG-056). Mirrors the server's
 * consultationLateRefund.
 */
export function lateStartRefund(order: OrderMoney): number {
    return Math.round(Math.max(0, order.totalAmount - orderTransport(order)) * 0.25);
}
