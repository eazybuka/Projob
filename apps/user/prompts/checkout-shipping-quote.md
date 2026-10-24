# Prompt: Live delivery quote at marketplace checkout (spec 0008, step 5)

## Goal

Providers can now set delivery prices by location (`shipping_profiles`), and `placeProductOrder`
charges from them. Checkout still shows a client-side guess (`max(item fee, ₦2,500)` per seller),
so as soon as a provider sets prices the total on screen and the amount charged differ. The state
and city are free text, so they can't be matched to a rate reliably. Requested by the owner
("yes please start", after recommending this as the next step). Spec:
`docs/specs/0008-marketplace-shipping-rates.md` §4.2.

## Changes

### 1. `src/lib/shipping.ts` (new)
- `useGeoRegions()`: loads active `geo_regions` once (public read), sorted by name.
- `matchRegion(regions, stateText)` / `matchCity(region, cityText)`: same name matching as the
  server's `resolveDestination` (code, name, aliases; ignores case, "State" and punctuation), used to
  prefill the dropdowns from the saved profile address.
- `useShippingQuote({ items, stateCode, cityId, city, enabled })`: calls the `quoteShipping`
  callable when the destination or cart changes (debounced ~400ms, stale responses ignored).
  Returns `{ quote, loading, error, retry }`. Types from `@easybuka/shared` (`QuoteShippingResponse`).

### 2. `src/page/marketplace/marketplace-checkout.tsx`
- **Address form**: "State" becomes a dropdown of the 37 states (value = state code). "City / LGA"
  becomes a dropdown of that state's cities plus "Other (type it)", which shows a text box. Prefilled
  from the profile by name matching; nothing pre-selected if it doesn't match (no more "Lagos" default).
- **Zod schema** (existing `checkoutSchema`): for delivery, `stateCode` must be a known state and
  the city must be chosen or typed (2–60 chars).
- **Order summary**: "Estimated Shipping" is replaced by "Delivery" with one line per seller:
  `Seller name: ₦X · 2–4 days`, `FREE`, or `Doesn't deliver to <state>`. While loading it shows
  "Calculating…"; if the call fails, "Couldn't work out delivery fees" with a Retry link.
  If a seller sets "free over ₦X", a hint says so (the server checks it after any coupon).
- **Total and pay button**: total uses `quote.totalShipping`. The pay button is disabled while the
  quote loads, when it failed, or when any seller doesn't deliver to the address (message: "Remove
  <seller>'s items or choose pickup"). Pickup: no quote call, delivery ₦0, as now.
- **`placeProductOrder` call**: `shippingAddress` also sends `stateCode` and `cityId` (the server
  already prefers them over names). The client-side `₦2,500` estimate and `sellerGroups` are removed.

## Not in this change

The settings page address stays free text (checkout matches it by name). Admin screens and the
migration script are separate steps.

## Checks

- `npm run build`; lint the touched files.
- Seller with no price list: delivery shows ₦2,500 (or their product fee), as before.
- Seller with a price list: changing the state updates the fee and days; a state they don't serve
  shows "Doesn't deliver" and disables Pay; switching to Pickup re-enables it.
- The total on screen equals what the order charges (`product_orders.totalAmount`).
