# Marketplace Shipping Rates by Route

**Date:** 2026-10-23
**Status:** Built: backend, provider screens, checkout quote, admin screens and migration script (build order steps 1–6, except removing the legacy flat fee)
**Goal:** The provider sets their own delivery prices based on where the order goes: within Abuja, Abuja → Lagos, and so on. This replaces the fixed ₦2,500. Places, zones and limits are data the admin manages, not constants in code.

---

## 1. What exists today

| Where | Hardcoded |
|---|---|
| `functions/src/payments/marketplace.ts:29` | `MARKETPLACE_MIN_SHIPPING_FEE = 2500`, applied as a floor to every seller order |
| `apps/user/src/page/marketplace/marketplace-checkout.tsx:202` | Client-side estimate `Math.max(...fees, 2500)` |
| `apps/provider/src/pages/marketplace/edit-product.tsx:67` | Product form defaults to `"2500"`; a single `shipping.shippingFee` per product; `location.state` falls back to `"Lagos"` |
| Checkout address | `state` / `city` are free-text inputs (default `"Lagos"`), so they can't be matched reliably to a rate |
| `ProductShippingInfo` (`packages/shared/src/product-types.ts`) | One flat `shippingFee` |

---

## 2. Concepts

- **Places** (`geo_regions`): Nigeria's 36 states + FCT, each with its cities/LGAs. This is reference data seeded once from a JSON file by a script, then edited in admin. It is **not** an array in code.
- **Zones** (`shipping_zones`): admin-defined groups of states, e.g. the six geopolitical zones (South-West, North-Central, …). They let a provider price "anywhere in the South-West" in one line instead of six. The admin can add or rename them.
- **Shipping profile** (`shipping_profiles`): a provider's price list. It has an origin (where they ship from) and a list of rates, each rate being a destination → fee + delivery estimate. A provider can have several, e.g. "Small items" and "Bulky/furniture", and each product points at one.

### How a fee is found (most specific match wins)

For an order shipping from origin **O** to the buyer's address **D**:

1. A rate for **D's exact city/LGA** (e.g. Gwarinpa)
2. A rate for **"same city as origin"** (only if D's city = O's city)
3. A rate for **D's state** (e.g. Lagos)
4. A rate for **"same state as origin"**
5. A rate for **D's zone** (e.g. South-West)
6. A **"rest of Nigeria"** rate
7. Nothing matches → **this seller doesn't deliver there.** Checkout shows "Pickup only" or "Not available to your location" for that seller's items.

Example profile for an Abuja seller:

| Destination | Fee | ETA |
|---|---|---|
| Same city (Abuja) | ₦1,500 | 1 day |
| Same state (FCT) | ₦2,000 | 1–2 days |
| Lagos (state) | ₦4,500 | 2–4 days |
| North-Central (zone) | ₦3,000 | 2–3 days |
| Rest of Nigeria | ₦6,000 | 3–6 days |

---

## 3. Data model

### `geo_regions/{stateCode}` (admin-managed, public read)
```ts
{
  code: "FC" | "LA" | ...;          // ISO 3166-2:NG codes
  name: "Federal Capital Territory";
  aliases: ["FCT", "Abuja"];        // other names buyers type, matched when resolving old addresses
  cities: { id: "abuja_municipal", name: "Abuja Municipal (AMAC)" }[];
  isActive: boolean;
}
```
Seeded by `functions/scripts/seed-geo-regions.cjs` from `functions/scripts/data/ng-states.json`. Which states are in which zone lives only on `shipping_zones.stateCodes` (no `zoneIds` copy here), so the admin edits it in one place. The seed has the main cities/towns per state (all 20 LGAs for Lagos, all 6 area councils for FCT), not every LGA. The address dropdown should allow "Other"; an unmatched city still prices by state.

### `shipping_zones/{zoneId}` (admin-managed, public read)
`{ name: "South-West", stateCodes: ["LA","OG","OY","OS","ON","EK"], isActive }`

### `shipping_profiles/{profileId}` (owned by the provider)
```ts
{
  providerId: string;
  name: string;                       // "Default", "Bulky items"
  isDefault: boolean;
  origin: { stateCode: string; cityId: string; address?: string };
  rates: {
    id: string;
    destination:
      | { type: "city"; stateCode: string; cityId: string }
      | { type: "same_city" }
      | { type: "state"; stateCode: string }
      | { type: "same_state" }
      | { type: "zone"; zoneId: string }
      | { type: "rest_of_country" };
    fee: number;                      // naira
    additionalItemFee?: number;       // per extra unit after the first (optional)
    etaMinDays: number; etaMaxDays: number;
    freeAbove?: number;               // free delivery when the seller subtotal ≥ this
  }[];
  pickup: { available: boolean; address?: string };
  updatedAt;
}
```

### Product change
`products.shipping` becomes:
```ts
{ profileId: string | null;           // null = the provider's default profile
  freeShipping: boolean;              // still allowed per product
  pickupAvailable, pickupAddress,
  shippingFee?: number }              // legacy, read only for products not yet migrated
```
`location.state` / `location.city` are filled from the profile's origin, not hardcoded to `"Lagos"`.

### Settings
`platform_settings/marketplace`: `{ minShippingFee: 0, maxShippingFee: 50000, legacyFlatFee: 2500 }`. The old constant becomes `legacyFlatFee`, used only for products and providers without a profile during migration.

### Order snapshot
Each seller order stores what was charged, so later price edits don't change past orders:
`shippingQuote: { profileId, rateId, matchedOn: "city"|"same_city"|..., fee, etaMinDays, etaMaxDays }`.

---

## 4. Flows

### 4.1 Provider (provider app → Marketplace → Shipping)
- Create profiles: pick the origin state → city from dropdowns (loaded from `geo_regions`), then add rate rows by choosing a destination type and filling in fee/ETA.
- One-click starter templates (same city / same state / per zone / rest of Nigeria) that they fill in. These are only starting points, not prices.
- Product form: replace the single fee input with a "Shipping profile" select. "Free shipping" and "Pickup" stay.
- Warning if a provider has no profile: their products show "pickup only" until they create one, after a grace period that uses `legacyFlatFee`.

### 4.2 Buyer
- The address form's `state` and `city` become dropdowns from `geo_regions` (saved as codes and names). Saved addresses are migrated by matching names.
- When the address changes, a new callable `quoteShipping({items, address})` returns a quote for each seller: fee, ETA, or "doesn't deliver here". Checkout shows it under each seller's group. The client-side `2500` estimate is removed.
- `placeProductOrder` **recomputes** the quote on the server with the same function (`resolveShippingFee` in a new `functions/src/payments/shipping.ts`). The client's number is never trusted. If a seller doesn't deliver to the address, the order fails with a clear message.

### 4.3 Several items from one seller
One order per seller (as now). Fee = the highest base `fee` among the matched rates for the items, plus `additionalItemFee` × (units − 1) where it's set. `freeAbove` is checked on that seller's subtotal after discount. All items in a seller order use that seller's profiles; if items point at different profiles, the most expensive matched rate applies.

### 4.4 Admin
- Edit states, cities and zones (rarely needed).
- Edit `platform_settings/marketplace` limits.
- View any provider's profiles to help with disputes.

---

## 5. Rules and validation

- `shipping_profiles`: the provider can create, edit and delete their own (`providerId == auth.uid`), with field validation in the rules (fee is a number from 0 up to the maximum, rates ≤ 100). Everyone can read them, because buyers see the fees.
- `geo_regions`, `shipping_zones`, `platform_settings`: public read, admin write.
- The server clamps every fee into `[minShippingFee, maxShippingFee]`.
- Promoter discounts (spec 0007) never apply to shipping.

---

## 6. Migration

1. Seed `geo_regions` and `shipping_zones`.
2. For each provider with products: create a "Default" profile whose origin comes from their `users.state/city`, with one `rest_of_country` rate = their current highest product `shippingFee` (or `legacyFlatFee`). Nobody's prices change on day one.
3. Notify providers to review their shipping prices.
4. Once all products have a `profileId`, remove `legacyFlatFee` and the old `shippingFee` reads.

## 7. Build order

1. Seed data + admin screens for regions and zones + `platform_settings/marketplace`.
2. `shipping.ts` with `resolveShippingFee` and unit tests for each matching tier.
3. `quoteShipping` callable; `placeProductOrder` switched to it, with the `shippingQuote` snapshot.
4. Provider shipping-profile screens + product form change.
5. Checkout dropdowns + live quote per seller.
6. Migration script, then the cleanup.

## 8. Later (out of scope)

- Live carrier rates (GIG Logistics, Sendbox, Kwik) as a profile type `carrier`, which is fetched at checkout instead of a table.
- Weight- and size-based pricing (add a `weightKg` to products and weight bands to rates).

## 9. Decisions

Decided on 2026-10-23:

- **v1 prices by state and zone only.** Destination types for v1: `same_state`, `state`, `zone`, `rest_of_country`. `city` and `same_city` stay in the data model, but the provider screens hide them until v2. `geo_regions` still lists cities, because buyers pick one for the delivery address.

Decided on 2026-10-24:

- **Zones:** seed the six geopolitical zones; the admin can edit them.
- **No platform floor:** `minShippingFee` is 0, so a provider can charge ₦0 without ticking "free shipping". The maximum stays at ₦50,000. Free shipping (per product, or `freeAbove`) is never raised by the floor if the admin sets one later.
- **Free-shipping products** still need a matching rate (the seller must deliver there) but add nothing to the fee. The ETA is the slowest matched rate.

## 10. What's built (backend)

- `functions/src/payments/shipping.ts`: `resolveDestination`, `matchRate`, `quoteSellerShipping` (pure, unit-tested in `functions/test/shipping.test.ts`, `npm run test:unit`) and the Firestore loaders.
- `quoteShipping` callable (rate limit `shipping_quote`): `{items, address}` → `{destination, sellers: [{providerId, available, fee, etaMinDays, etaMaxDays, freeAbove} | {available: false, reason}], totalShipping}`. `freeAbove` is checked before any coupon here; `placeProductOrder` checks it after the coupon.
- `placeProductOrder` reads each seller's profiles inside its transaction and refuses orders a seller can't deliver. It stores `shippingQuote` (null for legacy sellers) and the resolved `stateCode`/`cityId` on `shippingAddress`. Sellers without a profile keep `max(legacyFlatFee, product shippingFee)`, the old behaviour.
- Rules: `geo_regions`, `shipping_zones`, `platform_settings/marketplace` public read; `shipping_profiles` public read, owner write with shape checks (rate rows aren't checked one by one; the server skips bad rows and clamps fees).
- Shared types: `packages/shared/src/shipping-types.ts`.

Also built since:

- Provider app: Marketplace → Delivery Prices (create/edit price lists, default list), and the product form's price-list picker.
- User app: checkout state/city dropdowns and a live quote per seller from `quoteShipping`; Pay is blocked when a seller doesn't deliver to the address.
- Admin app: Marketplace → Shipping & Delivery tab: fee limits, zones, states and cities (city ids never change once saved), and a read-only view of every provider's price lists.
- `functions/scripts/migrate-shipping-profiles.cjs`: gives every seller with products and no price list a "Default" list with one "Rest of Nigeria" row at today's fee (max of the flat fee and their highest product fee), and notifies them. Dry run by default; `--apply` writes. Sellers whose state can't be worked out are listed and keep the flat fee.

Left: once every seller has a price list, remove `legacyFlatFee` and the old `shippingFee` reads (step 6.4).
