// Marketplace shipping by route (docs/specs/0008-marketplace-shipping-rates.md).
// Mirrors functions/src/payments/shipping.ts, which prices every order.

export type ShippingRateDestination =
    | { type: "city"; stateCode: string; cityId: string }
    | { type: "same_city" }
    | { type: "state"; stateCode: string }
    | { type: "same_state" }
    | { type: "zone"; zoneId: string }
    | { type: "rest_of_country" };

export type ShippingMatchedOn = ShippingRateDestination["type"];

export interface ShippingRate {
    id: string;
    destination: ShippingRateDestination;
    fee: number; // naira
    additionalItemFee?: number; // per extra unit after the first
    etaMinDays: number;
    etaMaxDays: number;
    freeAbove?: number; // free when the seller subtotal reaches this
}

/** `shipping_profiles/{id}`: a provider's delivery price list. */
export interface ShippingProfile {
    id: string;
    providerId: string;
    name: string;
    isDefault: boolean;
    origin: { stateCode: string; cityId: string | null; address?: string };
    rates: ShippingRate[];
    pickup?: { available: boolean; address?: string };
    createdAt?: any;
    updatedAt?: any;
}

/** `geo_regions/{stateCode}` (ISO 3166-2:NG, e.g. "LA", "FC"). */
export interface GeoRegion {
    code: string;
    name: string;
    aliases: string[];
    cities: { id: string; name: string }[];
    isActive: boolean;
}

/** `shipping_zones/{zoneId}`, e.g. "south_west". */
export interface ShippingZone {
    id: string;
    name: string;
    stateCodes: string[];
    isActive: boolean;
}

/** `platform_settings/marketplace`. */
export interface MarketplaceShippingSettings {
    minShippingFee: number;
    maxShippingFee: number;
    legacyFlatFee: number; // providers without a profile yet
}

/** Stored on each seller order: what was charged and why. */
export interface ShippingQuoteSnapshot {
    profileId: string;
    rateId: string;
    matchedOn: ShippingMatchedOn;
    fee: number;
    etaMinDays: number;
    etaMaxDays: number;
}

/** One seller in the `quoteShipping` callable's response. */
export type SellerShippingQuote =
    | { providerId: string; providerName: string; available: true; fee: number; etaMinDays: number | null; etaMaxDays: number | null; freeAbove: number | null }
    | { providerId: string; providerName: string; available: false; reason: "unknown_destination" | "not_delivered" };

export interface QuoteShippingResponse {
    destination: { stateCode: string; cityId: string | null } | null;
    sellers: SellerShippingQuote[];
    totalShipping: number;
}
