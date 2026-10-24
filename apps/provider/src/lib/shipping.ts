import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { z } from "zod";
import { db } from "@/config/firebase";
import type {
    GeoRegion,
    MarketplaceShippingSettings,
    ShippingProfile,
    ShippingRate,
    ShippingZone,
} from "@easybuka/shared";

// Provider-side shipping profiles (docs/specs/0008-marketplace-shipping-rates.md).
// The server (functions/src/payments/shipping.ts) prices every order from these;
// the schemas here only stop providers saving something it would ignore.

/** v1 destination types; city and same_city stay hidden until v2. */
export const RATE_TYPES = ["same_state", "state", "zone", "rest_of_country"] as const;
export type RateType = (typeof RATE_TYPES)[number];

export const RATE_TYPE_LABELS: Record<RateType, string> = {
    same_state: "Within my state",
    state: "A specific state",
    zone: "A region (zone)",
    rest_of_country: "Rest of Nigeria",
};

export const DEFAULT_SETTINGS: MarketplaceShippingSettings = { minShippingFee: 0, maxShippingFee: 50000, legacyFlatFee: 2500 };

// Empty number inputs arrive as NaN (valueAsNumber) or ""; treat both as "not set".
const blankToUndefined = (v: unknown) => (v === "" || v === null || (typeof v === "number" && Number.isNaN(v)) ? undefined : v);
const naira = (label: string) => z.number({ error: `Enter ${label}` }).int(`${label} must be whole naira`).min(0, `${label} can't be negative`);
const days = (label: string) => z.number({ error: `Enter ${label}` }).int("Whole days only").min(0, "Can't be negative").max(60, "At most 60 days");

/**
 * The profile form's schema. Fees are capped at the platform maximum.
 * @param maxFee platform_settings/marketplace.maxShippingFee
 */
export function makeProfileSchema(maxFee: number) {
    const rate = z
        .object({
            id: z.string().min(1),
            type: z.enum(RATE_TYPES),
            stateCode: z.string().optional(),
            zoneId: z.string().optional(),
            fee: naira("the fee").max(maxFee, `The fee can't be more than ₦${maxFee.toLocaleString("en-NG")}`),
            additionalItemFee: z.preprocess(blankToUndefined, naira("the extra item fee").max(maxFee).optional()),
            freeAbove: z.preprocess(blankToUndefined, naira("the free delivery amount").min(1, "Must be more than ₦0").optional()),
            etaMinDays: days("the earliest delivery day"),
            etaMaxDays: days("the latest delivery day"),
        })
        .superRefine((r, ctx) => {
            if (r.type === "state" && !r.stateCode) ctx.addIssue({ code: "custom", path: ["stateCode"], message: "Choose a state" });
            if (r.type === "zone" && !r.zoneId) ctx.addIssue({ code: "custom", path: ["zoneId"], message: "Choose a region" });
            if (r.etaMaxDays < r.etaMinDays) ctx.addIssue({ code: "custom", path: ["etaMaxDays"], message: "Must be on or after the earliest day" });
        });

    return z
        .object({
            name: z.string().trim().min(1, "Give this price list a name").max(60, "At most 60 characters"),
            isDefault: z.boolean(),
            originStateCode: z.string().min(1, "Choose the state you ship from"),
            originCityId: z.string(),
            pickupAvailable: z.boolean(),
            pickupAddress: z.string().trim().max(200, "At most 200 characters"),
            rates: z.array(rate).min(1, "Add at least one delivery price").max(100, "At most 100 delivery prices"),
        })
        .superRefine((p, ctx) => {
            if (p.pickupAvailable && !p.pickupAddress) {
                ctx.addIssue({ code: "custom", path: ["pickupAddress"], message: "Enter the pickup address" });
            }
            const seen = new Map<string, number>();
            p.rates.forEach((r, i) => {
                const key = `${r.type}:${r.type === "state" ? r.stateCode : r.type === "zone" ? r.zoneId : ""}`;
                if (seen.has(key)) {
                    ctx.addIssue({ code: "custom", path: ["rates", i, "type"], message: `Same destination as row ${seen.get(key)! + 1}` });
                } else {
                    seen.set(key, i);
                }
            });
        });
}

export type ProfileSchema = ReturnType<typeof makeProfileSchema>;
export type ProfileFormInput = z.input<ProfileSchema>;
export type ProfileFormValues = z.output<ProfileSchema>;
export type RateFormValues = ProfileFormValues["rates"][number];

export const newRateId = () => `rate_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

/** One-click starting rows; the provider fills in the prices. */
export function starterRates(): ProfileFormInput["rates"] {
    return [
        { id: newRateId(), type: "same_state", fee: NaN, etaMinDays: 1, etaMaxDays: 2 },
        { id: newRateId(), type: "rest_of_country", fee: NaN, etaMinDays: 3, etaMaxDays: 7 },
    ];
}

/** A stored profile as form values (v2-only rows are dropped from the form). */
export function profileToForm(p: ShippingProfile): ProfileFormInput {
    return {
        name: p.name,
        isDefault: p.isDefault,
        originStateCode: p.origin?.stateCode || "",
        originCityId: p.origin?.cityId || "",
        pickupAvailable: Boolean(p.pickup?.available),
        pickupAddress: p.pickup?.address || "",
        rates: (p.rates || [])
            .filter((r) => (RATE_TYPES as readonly string[]).includes(r.destination.type))
            .map((r) => ({
                id: r.id,
                type: r.destination.type as RateType,
                stateCode: r.destination.type === "state" ? r.destination.stateCode : undefined,
                zoneId: r.destination.type === "zone" ? r.destination.zoneId : undefined,
                fee: r.fee,
                additionalItemFee: r.additionalItemFee,
                freeAbove: r.freeAbove,
                etaMinDays: r.etaMinDays,
                etaMaxDays: r.etaMaxDays,
            })),
    };
}

/** Validated form values as the shipping_profiles fields the rules allow (no undefined values). */
export function formToProfileFields(v: ProfileFormValues, providerId: string) {
    const rates: ShippingRate[] = v.rates.map((r) => ({
        id: r.id,
        destination:
            r.type === "state" ? { type: "state", stateCode: r.stateCode! } :
            r.type === "zone" ? { type: "zone", zoneId: r.zoneId! } :
            { type: r.type },
        fee: r.fee,
        etaMinDays: r.etaMinDays,
        etaMaxDays: r.etaMaxDays,
        ...(r.additionalItemFee !== undefined ? { additionalItemFee: r.additionalItemFee } : {}),
        ...(r.freeAbove !== undefined ? { freeAbove: r.freeAbove } : {}),
    }));
    return {
        providerId,
        name: v.name,
        isDefault: v.isDefault,
        origin: { stateCode: v.originStateCode, cityId: v.originCityId || null },
        rates,
        pickup: v.pickupAvailable ? { available: true, address: v.pickupAddress } : { available: false },
    };
}

/** States, zones and fee limits, loaded once per page. */
export function useShippingReference() {
    const [regions, setRegions] = useState<GeoRegion[]>([]);
    const [zones, setZones] = useState<ShippingZone[]>([]);
    const [settings, setSettings] = useState<MarketplaceShippingSettings>(DEFAULT_SETTINGS);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        Promise.all([
            getDocs(query(collection(db, "geo_regions"), where("isActive", "==", true))),
            getDocs(query(collection(db, "shipping_zones"), where("isActive", "==", true))),
            getDoc(doc(db, "platform_settings", "marketplace")),
        ])
            .then(([r, z, s]) => {
                if (cancelled) return;
                setRegions(r.docs.map((d) => ({ ...(d.data() as GeoRegion), code: d.id })).sort((a, b) => a.name.localeCompare(b.name)));
                setZones(z.docs.map((d) => ({ ...(d.data() as ShippingZone), id: d.id })).sort((a, b) => a.name.localeCompare(b.name)));
                if (s.exists()) setSettings({ ...DEFAULT_SETTINGS, ...(s.data() as Partial<MarketplaceShippingSettings>) });
            })
            .catch((err) => console.error("Error loading shipping reference data:", err))
            .finally(() => !cancelled && setLoading(false));
        return () => {
            cancelled = true;
        };
    }, []);

    return { regions, zones, settings, loading };
}

/**
 * @param providerId The signed-in provider.
 * @returns Their shipping profiles, default first.
 */
export async function fetchProviderProfiles(providerId: string): Promise<ShippingProfile[]> {
    const snap = await getDocs(query(collection(db, "shipping_profiles"), where("providerId", "==", providerId)));
    return snap.docs
        .map((d) => ({ ...(d.data() as Omit<ShippingProfile, "id">), id: d.id }))
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}

/**
 * @param rate A stored rate.
 * @param regions States, for names.
 * @param zones Zones, for names.
 * @returns e.g. "Lagos" or "South-West".
 */
export function describeDestination(rate: ShippingRate, regions: GeoRegion[], zones: ShippingZone[]): string {
    const d = rate.destination;
    if (d.type === "state") return regions.find((r) => r.code === d.stateCode)?.name || d.stateCode;
    if (d.type === "zone") return zones.find((z) => z.id === d.zoneId)?.name || d.zoneId;
    if (d.type === "city") return d.cityId;
    if (d.type === "same_city") return "Within my city";
    return RATE_TYPE_LABELS[d.type];
}
