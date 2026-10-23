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

// Course sales: the provider keeps 95%, the platform 5% (as before), with the
// provider's share held 48 hours like every other payout.
export const COURSE_PROVIDER_SHARE = 0.95;
