// Prices and splits shared by service, consultation, course and wallet checkout.


// =============================================================================
// PRICING CONSTANTS (Jami Standard Rates)
// =============================================================================
export const SERVICE_VAT = 0.075; // 7.5% VAT on booking fee only
export const SERVICE_MAINTENANCE_FEE = 0.025; // 2.5% maintenance fee for users
// const PROVIDER_PLATFORM_FEE = 0.10; // 10% platform fee for providers upon completion (future: used in payout logic)
export const FLAT_TRANSPORTATION_FEE = 5000; // ₦5,000 flat fee for 15km radius
export const CONSULTATION_VAT = 0.075; // 7.5% VAT, same rate as services
export const CONSULTATION_TRANSPORT_MAINTENANCE_FEE = 0.025; // 2.5% maintenance on transport for physical consultations
export const MIN_HOURS = 1; // Bounds on booked hours (dialog + server).
export const MAX_HOURS = 8;
// Fallback naira/hour when a field has no consultationRatePerHour authored.
// Placeholder until per-field rates are set in admin/expert tooling (migration
// phase 3); a field left unset silently bills this default.
export const DEFAULT_CONSULTATION_RATE = 5000;
// The expert's share of the consultation fee (hours × rate): EazyBuka keeps 15%, as on courses.
// VAT and the 2.5% fee are never the expert's.
export const CONSULTATION_EXPERT_SHARE = 0.85;
// When the expert joins late and the client gets 25% back, EazyBuka's rate on the rest is 5 points
// above the normal 15% (it was 10% against 5% before the rates changed), so lateness never pays better.
export const CONSULTATION_LATE_EXPERT_FEE_RATE = 0.20;

/**
 * The fee, VAT and transport a consultation order was charged, in naira. Orders booked
 * before these were stored on the order are read back from the quote they were priced
 * with (computeConsultationQuote): total = fee + VAT + 2.5% of the fee + transport.
 * @param {any} order The consultation order (orders/{id}).
 * @return {{fee: number, vat: number, transport: number, total: number}} The parts.
 */
export function consultationCharges(order: any): {fee: number; vat: number; transport: number; total: number} {
  const total = Number(order?.totalAmount) || 0;
  const fee = Number(order?.subtotal) || (Number(order?.hours) || 0) * (Number(order?.ratePerHour) || 0);
  const vat = Number(order?.vat) || Math.round(fee * CONSULTATION_VAT);
  const stored = Number(order?.transportFee);
  const transport = Number.isFinite(stored) && order?.transportFee != null ?
    stored :
    Math.max(0, total - fee - vat - Math.round(fee * CONSULTATION_TRANSPORT_MAINTENANCE_FEE));
  return {fee, vat, transport, total};
}

/**
 * The client's refund when the expert started 15+ minutes late and the client kept the booked end
 * time: 25% of the session price (fee, its VAT and the 2.5% fee), never of the transport, which the
 * expert keeps because they did travel (as on a late cancellation). It used to be 25% of the whole
 * charge, so with transport the refund plus the expert's payout came to more than was paid (BUG-056).
 * @param {any} order The consultation order.
 * @return {number} The refund in naira.
 */
export function consultationLateRefund(order: any): number {
  const {transport, total} = consultationCharges(order);
  return Math.round(Math.max(0, total - transport) * 0.25);
}

/**
 * What the expert earns from a consultation: a share of the consultation fee plus the
 * full transport fee (it pays for their trip, as on service bookings). Never any VAT
 * or platform fee, so the platform always keeps enough to record the VAT in full.
 * @param {any} order The consultation order.
 * @param {number} [feePortion] The part of the session the expert is paid for (0.75 when 25% went back to the client).
 * @param {number} [share] The expert's share of that fee; CONSULTATION_EXPERT_SHARE unless a penalty rate applies.
 * @return {number} The payout in naira, never more than the order's total.
 */
export function consultationExpertPayout(order: any, feePortion = 1, share = CONSULTATION_EXPERT_SHARE): number {
  const {fee, transport, total} = consultationCharges(order);
  return Math.min(total, Math.max(0, Math.round(fee * feePortion * share) + transport));
}

/**
 * Single source of truth for what a service booking costs and how it splits.
 * The customer pays booking fee + VAT on the booking fee + maintenance fee +
 * flat transport (the breakdown payment-summary.tsx shows). The provider earns
 * the booking fee less the maintenance rate plus the full transport fee; the
 * platform keeps both maintenance amounts and owes the VAT. Paystack init,
 * Paystack verify and wallet checkout must all price through this, otherwise
 * the amount charged and the amount recorded on the order drift apart.
 * @param {any} requestData The serviceRequests document data.
 * @return {Object} The authoritative pricing breakdown, in naira.
 */
export function computeServicePricing(requestData: any): {
  servicesList: any[];
  servicesSubtotal: number;
  vatAmount: number;
  maintenanceFee: number;
  transportFee: number;
  grossTotal: number;
  platformCommission: number;
  providerServiceEarnings: number;
  providerTotalPayout: number;
} {
  const servicesList: any[] = Array.isArray(requestData.services) && requestData.services.length > 0 ?
    requestData.services :
    (requestData.services ? [requestData.services] : []);
  const servicesSubtotal = servicesList.reduce((acc: number, s: any) => acc + (Number(s?.price) || 0), 0) ||
    Number(requestData.totalAmount) || 0;
  const vatAmount = Math.round(servicesSubtotal * SERVICE_VAT);
  const maintenanceFee = Math.round(servicesSubtotal * SERVICE_MAINTENANCE_FEE);
  const transportFee = FLAT_TRANSPORTATION_FEE;
  const grossTotal = servicesSubtotal + vatAmount + maintenanceFee + transportFee;
  const providerServiceEarnings = Math.round(servicesSubtotal * (1 - SERVICE_MAINTENANCE_FEE));
  const providerTotalPayout = providerServiceEarnings + transportFee;
  const platformCommission = grossTotal - providerTotalPayout - vatAmount;
  return {
    servicesList,
    servicesSubtotal,
    vatAmount,
    maintenanceFee,
    transportFee,
    grossTotal,
    platformCommission,
    providerServiceEarnings,
    providerTotalPayout,
  };
}

// Course sales: the provider keeps 85%, EazyBuka 15%.
export const COURSE_PROVIDER_SHARE = 0.85;

/**
 * EazyBuka's fee on a marketplace sale: 5% (courses and field-expert consultations are 15%).
 * It comes out of the seller's payout, never the buyer's
 * price, and is charged on the goods the seller sells (after a discount the seller
 * funds themselves), not on shipping, which pays for the delivery.
 */
export const MARKETPLACE_PLATFORM_FEE_RATE = 0.05;

/**
 * The platform fee on one seller order, in naira.
 * @param {number} subtotal The order's items at full price.
 * @param {number} sellerFundedDiscount A discount the seller pays for (their own promoter campaign); 0 for an EazyBuka-funded code.
 * @return {number} The fee, rounded to the naira.
 */
export function marketplacePlatformFee(subtotal: number, sellerFundedDiscount: number): number {
  const goods = Math.max(0, (Number(subtotal) || 0) - Math.max(0, Number(sellerFundedDiscount) || 0));
  return Math.round(goods * MARKETPLACE_PLATFORM_FEE_RATE);
}
