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

export interface ConsultationQuote {
    subtotal: number;
    vat: number;
    /** Rounded to the nearest whole naira; authoritative amount for display. */
    amount: number;
}

/**
 * hours × ratePerHour × (1 + VAT). `amount` is rounded to the nearest whole
 * naira exactly once here, mirroring the server so the preview matches the
 * charge. The server value is the one actually charged.
 */
export function computeConsultationQuote(hours: number, ratePerHour: number): ConsultationQuote {
    const subtotal = hours * ratePerHour;
    const vat = subtotal * VAT_PERCENTAGE;
    const amount = Math.round(subtotal + vat);
    return { subtotal, vat, amount };
}

/** "₦12,345" formatting, matches the field-expert screens. */
export function formatNaira(amount: number): string {
    return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}
