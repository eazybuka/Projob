# Prompt: "Become a promoter" page (spec 0007, build step 3)

## Goal

The owner approved building the promoters feature ("yes providers acn become promoters youcan
start now", then "i am done" after merging step 2). Step 3 needs a way for anyone with an
EazyBuka login to apply as a promoter and see whether they were approved. The backend is in the
same branch: `registerPromoter` and `setPromoterStatus` (`functions/src/promoters/profiles.ts`),
the `promoters/{uid}` rule (owner reads, backend writes) and an admin Marketplace > Promoters tab.

The full `/promote/*` section (dashboard, campaigns, codes, earnings, withdraw) is build step 6;
this is only the join page.

## Changes

### 1. `src/page/promote/join.tsx` (new, default export)
- Live `onSnapshot` on `promoters/{uid}` (unsubscribed on cleanup).
- No profile → form: handle (3–15 letters/numbers, shown upper case, can't change later), name
  (prefilled from the auth display name), up to 5 optional social links (platform + `https://`
  URL). zod validates the same limits as the server. Submit calls `registerPromoter`; errors go to
  a sonner toast, raw detail to `console`.
- `pending` → "being reviewed"; `active` → "approved, campaigns coming soon" with the handle;
  `suspended` → the admin's reason.
- Copy says customers and providers can both promote, but providers never their own products.

### 2. `src/App.tsx`
- Route `/promote/join` inside `ProtectedRoute` with `DashboardLayout` (sign-in returns there via
  `state.from`).
- Account menu: "Become a Promoter" item under "Refer and Earn", navigating to `/promote/join`.

## Checks

- `npm run build`; lint the touched files.
- Signed in with no profile: form shows; a bad handle or a non-https link is refused before sending;
  a taken handle shows the server's message.
- After applying: "being reviewed". Approve in admin → the page switches to "approved" without a
  reload, and a notification arrives. Suspend with a reason → the reason shows.
