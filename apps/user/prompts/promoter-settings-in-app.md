# Prompt: Use the admin's promoter settings in the user app (spec 0007 follow-up)

## Goal

The owner asked to finish the items left out of the promoters feature ("work on the reaining
thingd you lsited please"). In this branch the backend now reads `platform_settings/promoters` for
`holdHours`, `minWithdrawal` and `attributionWindowDays` (admin edits them in Marketplace >
Commission), and signed-in users can read that document. The user app still hardcodes two of them.

## Changes

### 1. `src/lib/promo-ref.ts`
- `getSavedRefCode(windowDays = 7)`: the window becomes a parameter (default kept for when the
  setting can't be read).

### 2. `src/page/marketplace/marketplace-checkout.tsx`
- Read `platform_settings/promoters` once (try/catch; fall back to 7 days) and pass
  `attributionWindowDays` to `getSavedRefCode`.

### 3. `src/page/promote/promoter-dashboard.tsx`
- Withdraw tab: the minimum comes from `platform_settings/promoters.minWithdrawal` (fallback
  ₦1,000) instead of the constant; the button, placeholder and message use it.

## Checks
- `npm run build`; lint touched files.
- Admin sets the link window to 1 day and the minimum to ₦3,000: a 2-day-old saved link is no longer
  applied at checkout, and the Withdraw tab asks for at least ₦3,000.
