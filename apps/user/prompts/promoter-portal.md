# Prompt: Promoter portal in the user app (spec 0007, build step 6)

## Goal

Steps 1–5 are merged: promoters apply and get approved, providers run campaigns and invite them,
checkout accepts promoter codes, and commission is split off on delivery, held 48h, then paid into
the promoter's wallet. What's missing is everything the promoter does: see invites and open
campaigns, join, copy their code and share link, see what they've earned, and withdraw it. The
owner asked to continue ("its merged can you continue").

## Backend (same branch)

### `requestWithdrawal` (`functions/src/payments/withdrawal-callables.ts`)
- Today only `role == "provider"` may withdraw. Also allow a user with `promoters/{uid}.status ==
  "active"`.
- **A promoter who isn't a provider can only withdraw commission they've earned**, never money
  they topped up by card (customer wallets stay closed-loop, so the wallet can't be used to cash out
  card top-ups). Withdrawable = `promoters/{uid}.stats.earned` − their withdrawals that aren't
  rejected/failed/reversed. Worked out from the `withdrawals` collection, so a rejected or failed
  withdrawal frees the amount again without any extra bookkeeping. Providers are unchanged.
- Same bank checks as today (Paystack name match, payout policy, minimum ₦1,000).
- Tests in `functions/test/` for: promoter withdraws earned commission; more than earned refused;
  a customer who isn't a promoter is still refused.

### `firestore.rules`
- A promoter can read a campaign they're a member of (today they can only read running open
  ones), so "My codes" can show invite-only campaigns' titles and terms. Rules test added.
- Their own `promo_invites` and `promo_attributions` are already readable; the queries filter
  `promoterId == uid` so they pass.

## User app

### 1. `src/lib/promo-ref.ts` (new, named exports)
- `captureRefFromUrl()`: on any page load with `?ref=CODE` (valid code shape), store
  `{code, savedAt}` in `localStorage` (try/catch; private mode just skips it).
- `getSavedRefCode()`: the code if it was saved less than 7 days ago (the spec's
  `attributionWindowDays`), else clears it. `clearSavedRefCode()`.
- Called once from `App.tsx` on load.

### 2. `src/page/marketplace/marketplace-checkout.tsx`
- If there's a saved ref code and no code applied, fill the box and validate it once with
  `validatePromoCode`. If it's refused (expired, own code…), clear it quietly, without an error toast.
  The buyer can still remove it or type another.
- A code with no buyer discount (`discountType: "none"`) shows "Promoter code applied" instead of
  "₦0 off". After a successful order the saved ref code is cleared.

### 3. `src/page/promote/promote.tsx` (new, default export) at `/promote`
One page that follows the live `promoters/{uid}` doc:
- No profile, pending or suspended → the existing join/status content (moved from `join.tsx` into
  a component in the same folder; `/promote/join` keeps working and redirects to `/promote`).
- Active → the dashboard, as tabs:
  - **Overview**: earned, held (pending), orders, delivered orders from `promoters/{uid}.stats`;
    wallet balance from `wallets/{uid}`.
  - **My codes**: their `promo_codes` (`where("promoterId", "==", uid)`) with each campaign and
    membership, showing code, campaign title, provider, commission, buyer discount and status. Each has a
    copy-code button and a copy-share-link button (`<origin>/marketplace?ref=CODE`; if the campaign
    covers specific products, also `/marketplace/product/<id>?ref=CODE` for each).
  - **Invites**: pending `promo_invites` for them, showing title, provider, commission and buyer
    discount, with Accept / Decline (`respondPromoInvite`).
  - **Find campaigns**: running open campaigns (`promo_campaigns` where status active and joinMode
    open), excluding ones they're in and their own, with Join (`joinPromoCampaign`).
  - **Earnings**: their `promo_attributions` newest first: order date, code, commission, status
    in plain words (waiting for payment / waiting for delivery / held 48h / paid / cancelled).
  - **Withdraw**: amount + one of their saved bank accounts (`wallets/{uid}/bankAccounts`, managed
    in Settings > Bank accounts, with a link there if none), calling `requestWithdrawal`. Shows
    how much is withdrawable (earned − withdrawn) and the ₦1,000 minimum.
- Every callable error goes to a sonner toast; raw detail to `console`. All listeners unsubscribe.

### 4. `src/App.tsx`
- Routes `/promote` (new page) and `/promote/join` (redirect) inside `ProtectedRoute` +
  `DashboardLayout`.
- The account menu item reads "Promoter dashboard" and goes to `/promote` (it shows the join
  form to non-promoters).
- Call `captureRefFromUrl()` once on load.

## Not in this step (spec step 7)
Click tracking (`trackPromoClick`), richer reports, and the admin promoter report.

## Checks
- `npm run build` + lint touched files (user app); `npm run build`, `test:ledger`, `test:rules`
  (functions).
- Manual: open `/marketplace?ref=CODE` signed out → sign in → checkout has the code applied.
  As an approved promoter: accept an invite, join an open campaign, copy the share link, see an
  order appear under Earnings as "waiting for delivery", then "held", then "paid"; withdraw up to
  the earned amount and see more than that refused.
