# Prompt: Count share-link clicks and show them to promoters (spec 0007, build step 7)

## Goal

Last step of the promoters feature. The owner asked to continue after merging step 6 ("i have
merged continue"). The backend in this branch adds `trackPromoClick`: anyone, signed in or not, can
report a visit through a promoter's link. It's rate-limited per account or IP, stores no buyer data,
and only adds one to the code's campaign, membership and promoter `stats.clicks`. Unknown or
switched-off codes are ignored. The same branch adds the admin Marketplace > Commission report
and per-promoter clicks/orders/commission on the provider's campaign page.

## Changes

### 1. `src/lib/promo-ref.ts`
- `captureRefFromUrl()`, after saving a new valid `?ref=` code, calls `trackPromoClick({code})`
  without waiting on it and ignoring failures (it's analytics, never in the way).
- Each code is reported at most once per browser: a small `localStorage` set of codes already
  counted (try/catch like the rest; if storage is blocked, it's counted at most once per page load).

### 2. `src/page/promote/promoter-dashboard.tsx`
- Overview: a "Link clicks" figure from `promoters/{uid}.stats.clicks`.
- My codes: each code shows its clicks and orders from the membership's `stats`
  (`promo_campaigns/{id}/members/{uid}`, already loaded there).

## Checks
- `npm run build`; lint the touched files.
- Open `/marketplace?ref=CODE` in a fresh browser: the campaign's clicks go up by one in the
  provider app and admin report; reloading the link doesn't count again. A made-up code changes
  nothing and shows no error.
