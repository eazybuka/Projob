# Prompt: Admin-only coupons at checkout, and state/city dropdowns in settings

## Goal

Two small fixes the owner asked for ("let works on this", from the list of smaller fixes):

1. Checkout honours three hardcoded promo codes (`WELCOME10`, `SAVE1000`, `EAZYBUKA5`) when no
   `marketplace_coupons` document exists, and advertises them on the page. The server now accepts
   only admin-managed coupons (same branch: `placeProductOrder` no longer has the fallback; admins
   get a Coupons tab; `functions/scripts/migrate-legacy-coupons.cjs` turns the three codes into
   real documents so they keep working until an admin switches them off).
2. The settings page address has free-text city and state, so checkout has to guess-match them.

## Changes

### 1. `src/page/marketplace/marketplace-checkout.tsx`
- `handleApplyCoupon`: only the Firestore lookup; remove the hardcoded `WELCOME10` / `SAVE1000` /
  `EAZYBUKA5` objects. Unknown code → "Invalid promo code".
- Check the coupon's `validUntil` and `discountType`/`discountValue` the same way the server does,
  so the preview never shows a discount the order will refuse.
- Remove the "Try WELCOME10 / SAVE1000" hint and placeholder (placeholder becomes "Promo code").

### 2. `src/page/settings/settings.tsx` (profile tab)
- "State" becomes a dropdown of the 37 states and "City" a dropdown of that state's cities plus
  "Other (type it)", using `useGeoRegions` / `matchRegion` / `matchCity` from `src/lib/shipping.ts`
  (already used by checkout). Existing free-text values are matched by name on load; anything that
  doesn't match shows as "Other" with the old text, so nothing is lost.
- Saved to the user doc as now (`state`, `city` names) plus `stateCode` and `cityId`, so checkout
  can prefill exactly. The zod `profileSchema` checks the state is a known code when one is chosen.

## Checks

- `npm run build`; lint the touched files.
- Checkout: a code with a document applies; `SAVE1000` with no document → "Invalid promo code";
  an expired coupon → "has expired".
- Settings: an old "Lagos State" / "Ikeja" profile shows Lagos / Ikeja selected; saving writes
  `stateCode: "LA"`, `cityId: "ikeja"`; checkout then prefills them.
