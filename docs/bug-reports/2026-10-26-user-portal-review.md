# User portal review — 26 Oct 2026

Source: external walkthrough deck "EazyBuka Website Review" (claude.ai artifact `2q7aYyJdjbB3AY6romj7qy`).
Tester was logged in as a client on `projob-user.vercel.app`. Not tested: booking/checkout submission,
payments and wallet top-up, phone-size layout, provider/admin side.

## Status (branch `fix/user-portal-review-bugs`)

| Item | Status |
|---|---|
| B1, B2, B4 (code part), B5, B10 (both apps), C6 | Fixed |
| B6, B7 (user pages; provider placeholder page removed), B8, B9 (code part), B12 (fixed titles), "1 Lessons" (both apps) | Fixed |
| B11 | Likely fixed: content column was missing `min-w-0` in both apps' `DashboardLayout`. Confirm in a browser. |
| B3, C1–C5, bad event/course docs | Firestore data, not done |
| C7, improvements | Not started |

Note: "Starting ₦5,000/hr" is the real `DEFAULT_CONSULTATION_RATE` (mirrors the server), so it was kept.

Each item below has been traced to code. **Type** says whether the fix is code, data (Firestore edits), or both.
**Provider** says whether the same problem exists in `apps/provider`.

---

## Fix first — wrong information shown to customers

### B1. Dashboard search is ignored
- **Seen:** Searching "hair" on the dashboard opens Services showing every service.
- **Cause:** Dashboard navigates to `/services?search=hair` (`apps/user/src/page/dashboard/home.tsx:388`, also the tag chips at `:532` and category tiles at `:560-563`), but `ServicesPage` initialises `searchTerm` to `""` and never reads the query string (`apps/user/src/page/services/services.tsx:23`).
- **Fix:** Seed `searchTerm` from `useSearchParams().get("search")` and keep it in sync when the param changes.
- **Type:** Code. **Provider:** No.

### B2. Testimonials always show 5 stars
- **Seen:** A 2★ "bad swrvice" review appears as 5★ on the dashboard carousel.
- **Cause:** `reviews` docs written by `submitReview` (`functions/src/index.ts:3109`) store `serviceRating` and `providerRating`, not `rating`. The dashboard reads `Number(data.rating) || 5` (`home.tsx:299`), so every service review falls back to 5. Same `|| 5` fallback at `:326` (consultationReviews, which do have `rating`) and `:361` (orders).
- **Fix:** Read `data.serviceRating ?? data.providerRating ?? data.rating`; drop the `|| 5` default (skip or hide stars when no rating). Consider only showing reviews ≥ 4★ as "testimonials", newest first.
- **Type:** Code. **Provider:** No.

### B3. Wrong product photos
- **Seen:** "Comb" listing shows a baby-shampoo bottle, including the Garnier image from another product.
- **Cause:** Data. The user app renders `thumbnailUrl || images[0]` faithfully (`apps/user/src/page/marketplace/components/ProductCard.tsx:100`). The provider form loads/saves images per product correctly (`apps/provider/src/pages/marketplace/edit-product.tsx:191-192, 389-390`), and new/edit always pass through the products list, so no state carry-over was found.
- **Fix:** Correct `images`/`thumbnailUrl` on the Comb product doc (and audit other seeded products).
- **Type:** Data. **Provider:** n/a.

### B4. Past and untitled events promoted
- **Seen:** "Untitled Event", Sep 19, 12:50–12:50 AM shown under Popular Events and on Events.
- **Cause:**
  - `getPublishedEvents` (`apps/user/src/services/eventService.ts:20`) returns every published event with no date filter or sort; dashboard takes the first 3 (`home.tsx:248`). Events page uses the same list (`page/event/event.tsx:36`).
  - Missing title falls back to `"Untitled Event"` (`eventService.ts:34, 64`).
  - Same start/end time is legacy data — the provider wizard now requires a future start and end > start (`apps/provider/src/pages/events/add-event2.tsx:34-38`).
- **Fix:** Filter out events whose `endDateTime` (or `startDateTime`) is in the past for Popular/Upcoming; sort by start date; show past events with an "Ended" badge if listed at all; skip events with no title. Clean up the bad event doc.
- **Type:** Code + data. **Provider:** Form already validates; consider an "Ended" state on the provider events list too.

### B5. Wallet "Total Spending" is wrong
- **Seen:** ₦0 spent next to a ₦7,000 payment.
- **Cause:** The card reads `wallets/{uid}.totalSpending` (`apps/user/src/page/wallet/wallet.tsx:98`). That counter is only incremented by wallet-paid flows (`functions/src/payments/wallet-callables.ts:230, 411, 576`, `payments/marketplace.ts:396`). Card (Paystack) payments go through `fulfillPayment` handlers and never touch it.
- **Fix:** Either increment `totalSpending` in the card handlers (service, marketplace, course, event, consultation) plus a backfill, or compute the figure from the user's paid orders. Server-side counter is preferred.
- **Type:** Code (functions) + backfill. **Provider:** Check provider wallet's earning counters follow the same paths (they're set in the payout code, so likely fine).

---

## Fix next — medium impact

### B6. Field-expert filter chips return nothing
- **Seen:** Tech, Electric, Legal… return no experts.
- **Cause:** Hardcoded chips `["tech","electric","plumb","legal","auto","health","consult"]` (`apps/user/src/page/field-expert/field-expert.tsx:187`) are substring-matched against `serviceName` (`:110`), which doesn't match the real domains (e.g. "Hairstyle").
- **Fix:** Build chips from the loaded `services-catalog` names (or a `category` field), not a fixed list.
- **Type:** Code. **Provider:** No.

### B7. Hardcoded 4.9 ratings
- **Seen:** Field-expert cards show "4.9 (Verified)"; Hairstyle is really 4.1.
- **Cause / other places with fake ratings:**
  - `apps/user/src/page/field-expert/field-expert.tsx:270` — literal `4.9 (Verified)`.
  - `apps/user/src/page/marketplace/provider-storefront.tsx:98, 185` — 4.9 fallback for store rating.
  - `apps/user/src/page/order/order-details.tsx:689` — shows "4.9" when the order has no rating.
  - `field-expert.tsx:272` — "Starting ₦5,000/hr" when no rate is set.
  - **Provider:** `apps/provider/src/pages/service-provider/service-details.tsx:45` — whole page is a placeholder (lorem ipsum, "Ratings (4.9)"). Route `/service-provider/service-details` exists in `apps/provider/src/App.tsx:503` but nothing links to it — delete it or build it.
- **Fix:** Use real aggregates (`serviceRatingSum / serviceRatingCount`, `ratingSum / ratingCount`); show "New" / no rating when count is 0.
- **Type:** Code.

### B8. Orders table shows "Client Name"
- **Seen:** On the client's Orders, the column is "Client Name" — the user *is* the client.
- **Cause:** `apps/user/src/lib/column.tsx:27-28` — accessor `userName`, header "Client Name" (copied from provider).
- **Fix:** Show the provider (`acceptedByName` / provider name) with header "Provider".
- **Type:** Code. **Provider:** No — "Client Name" is correct in `apps/provider/src/lib/table/columns.tsx`.

### B9. Broken course thumbnail
- **Seen:** The "dying" course image fails to load.
- **Cause:** Bad `thumbnailUrl` on the course doc. `apps/user/src/page/courses/courses.tsx:170` has a fallback for a *missing* URL but no `onError` for a *broken* one (same at `course-details.tsx:198`, dashboard `home.tsx:1033`).
- **Fix:** Add an `onError` fallback (as `field-expert.tsx:254` does); fix the course doc.
- **Type:** Code + data. **Provider:** Check course thumbnails in provider course lists for the same missing `onError`.

### B10. Blank white screen on first load (2–3 s)
- **Seen:** White page with no loader after the splash.
- **Cause:** `AuthProvider` renders `{!loading && children}` — nothing at all while Firebase auth resolves, which replaces the `index.html` splash with an empty root.
  - User: `apps/user/src/context/auth-context.tsx:133`
  - **Provider:** `apps/provider/src/context/auth-context.tsx:118` — same bug.
- **Fix:** Render the `BrandLoader` (full-screen) while `loading` instead of nothing.
- **Type:** Code. **Provider:** Yes.

### B11. Dashboard clips on the right after resize
- **Seen:** Cards cut off after the window is resized.
- **Cause:** Not yet located — needs a repro (likely the carousel / a fixed-width row in `home.tsx` overflowing when the sidebar state changes).
- **Fix:** Reproduce at a few widths with sidebar open/collapsed; add `min-w-0` / `overflow-hidden` to the offending flex/grid child.
- **Type:** Code. **Provider:** Check provider dashboard too.

### B12. Small layout glitches
- "My / Wallet" title wraps — `apps/user/src/page/wallet/wallet.tsx:221` (`text-2xl` in header; add `whitespace-nowrap` / smaller on narrow widths).
- Cut-off placeholders and chips — e.g. the long dashboard search placeholder (`home.tsx:493`). Needs a pass per page.
- **Provider:** Check the provider wallet header the same way.

---

## Content / data cleanup (mostly Firestore edits)

| # | Issue | Where / fix |
|---|---|---|
| C1 | "Projob Verified Hardware Hub" seller name on many products | Data: `providerName` is copied onto product docs at save time, so old products kept the old brand. Update those docs. No "Projob" UI strings remain in app code. (Server fallback `https://projob.ng` in `functions/src/index.ts:6745, 6863, 7000, 7099` should also become the EazyBuka URL.) |
| C2 | Sellers showing only "Verified Provider" with empty avatar | Data (missing `providerName`/`providerProfileImage`); also fallback text in `CartDrawer.tsx:552`. |
| C3 | Typos: "Loong weaves", "dying" (dyeing), "bad swrvice", "the sevice was ok", "1 Lessons" | Data, except "1 Lessons" — hardcoded plural in code. User: `page/courses/courses.tsx:231` (also falls back to a fake `|| 4`), `course-details.tsx:270, 303`. **Provider:** `pages/field-expert/services-course.tsx:242`, `course-details.tsx:294` ("Modules" too), `upload-course.tsx:1502`. |
| C4 | 14 test reviews on Hairstyle, repeats, several empty | Delete test reviews and recompute `serviceRatingSum/Count`. |
| C5 | Seeded Bosch / Fluke / Karcher demo products with fake review counts | Delete or mark as draft. |
| C6 | Mixed currency: "NGN13,400" on service pages | Code: `apps/user/src/page/services/service-details.tsx:461` prints `subService.currency` ("NGN") as the symbol. Always use `₦` (or `formatNaira` from `lib/consultation-pricing.ts`). |
| C7 | "Home Cleaning" and "Repairs & Tech" promoted with only 3 services | `home.tsx:561-562` hardcoded category tiles — build from catalog or hide empty ones. |

---

## Improvements (not bugs)

- **Fake "Hot Deals" timer** — `apps/user/src/page/marketplace/marketplace-home.tsx:43-62` counts down to midnight every day. Tie to a real sale end date or remove (consumer-protection risk).
- Show shipping before checkout (₦2,470 shipping on a ₦2,000 comb).
- Dated, moderated reviews.
- Mark past events "Ended" (see B4).
- Link the empty cart to the Marketplace.
- Pre-fill State from the user's location.
- One profile picture everywhere — `apps/user/src/components/ui/header.tsx:24` falls back to a stock Unsplash face for users without a photo; use initials avatar instead.
- Remove the duplicate user menu.
- Per-page `<title>` (currently always "EazyBuka" / "EazyBuka Provider"; no `document.title` anywhere) — both apps.
- `aria-label` on icon-only buttons; tooltips on the collapsed sidebar — both apps.
- Phone-layout test pass (not covered by this review).

---

## Suggested order

1. **This week (code):** B1, B2, B5, B10 (both apps), C6 — plus B4 date filter.
2. **This week (data):** B3, C1–C5, bad event and course docs.
3. **Next:** B6, B7 (incl. provider placeholder page), B8, B9, B11, B12, C7.
4. **Later:** improvements list, then a second review including phone and checkout.
