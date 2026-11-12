# Scaling, phase 2: unbounded reads, images, matching, search, hot documents

Follows phase 1 (runtime options, mail queue, Sentry, settings cache). Each part below
was checked against the code; file references are from that audit.

## 5. Reads that grow with the platform

What's actually unbounded (most frontend queries do have limits; these don't):

| Where | Reads | Fix |
|---|---|---|
| `apps/user/src/page/field-expert/field-expert.tsx:66` (expert directory) | **every** verified expert, to count experts and average ratings per field | New `public_stats/expertDirectory` doc (count, ratingSum, ratingCount per catalog field), rebuilt hourly by `refreshExpertDirectoryStats` (a trigger keeping running totals could drift, since triggers can run twice); the page reads one doc and falls back to the old tally until it exists |
| `apps/user/src/hooks/use-dashboard-summary.ts:134-158` | 4 live listeners on **all** of a user's product/event/course/service orders, ever | Keep the listeners for active orders only (status filter + limit); totals from `getCountFromServer` |
| `functions/src/payments/course-payments.ts:39`, `apps/user/src/services/courseService.ts:45` | every field-expert, as a fallback for legacy courses | Leave: only runs when a course isn't in `courses` (legacy data). Log when it happens so we know when it can go |
| Schedulers on `serviceRequests` / `orders` / `consultationRequests` (`index.ts` ~1164-1404, 2487-2791, 4987-5059) | filtered by status/time, no limit | **Left as is (changed from the first draft):** they read only in-flight items, so they grow with current workload, not history; several skip not-yet-due items, so a per-run limit could fill every page with skipped items and starve the due ones |
| Admin dashboard (`useDashboardData.js`) | every pending verification and course under review, to count them | `getCountFromServer` |
| `apps/user/src/page/marketplace/marketplace-search.tsx` (found during the work) | a **live listener on every active product** | Word-index query (§8), 200 max, debounced; falls back to the category's products if the index has nothing |

## 6. Image compression

New `compressImage(file)` in each app's `src/lib/` (no dependency: `createImageBitmap` + canvas):
images only (not GIF/SVG/PDF/video), skipped under 300 KB, longest side ≤ 1600 px, WebP
(JPEG fallback) at quality 0.82; returns the original file if compressing doesn't make it smaller.

Applied to: product images (`edit-product.tsx`, `services.tsx:722`), profile photos
(both `settings`, both `storage-service.ts`), event banners, course thumbnails, review and
dispute photos.
**Not** applied to KYC/verification documents, certificates or work proof: OCR reads expiry
dates from them (`extractDateFromDocument`), and admins must be able to read them.

## 7. Matching reads only what can match

**Experts** (`notifyNearbyFieldExperts`, `index.ts:4340`): today reads every verified expert,
then one `users` doc per matching expert.
- New `expertiseKeys` array on `field-experts` (each field's id and lowercased name), kept by
  a trigger on `field-experts` writes; backfill callable for existing docs.
- Query `verified == true && offersConsultation == true && expertiseKeys array-contains-any
  [type, type.toLowerCase()]`; then one `getAll` for their user docs (no N+1).
- Composite index added.

**Providers** (`notifyNearbyProviders`, `index.ts:560`): today reads every provider account,
then one `services` doc per provider within 15 km. (Services are paused for launch, so this
runs rarely now; done so it's ready.)
- New `locationGeohash` on `users` (geofire-common), kept by a trigger when a provider's
  `location` changes (locations are written from 3 places in the provider app; one trigger
  covers them all). Backfill callable.
- Query `role == "provider"` + geohash ranges covering 15 km, then exact distance, then one
  `getAll` for their `services` docs.
- Fallback: if no provider has a geohash yet (before the backfill), use today's full scan.

## 8. Search

Today the search box downloads up to 400 products and filters in the browser; product 401+
can't be found.
- New `searchTerms` array on `products` (lowercased word prefixes of title, category, tags,
  seller name, min 2 chars), kept by a trigger on product writes; backfill callable.
- Search queries `products where status in [active, out_of_stock] and searchTerms
  array-contains <longest typed word>`, `limit(20)`, debounced 300 ms; the other typed words
  filter those results. Services, categories and events keep their current small local lists.
- Free and inside Firebase. Typo tolerance and ranking would need Typesense/Algolia later.

## 9. Documents written on every click

`trackPromoClick` increments the campaign, membership and promoter documents on every click; a
popular link would contend on those documents (~1 sustained write/s each).
- Each click writes one new `promo_clicks` doc (no contention); a scheduled job every 5 min
  adds the counts to the three docs in one batch and deletes the click docs. Totals lag by
  up to 5 min.

Event ticket stock (the event doc in every ticket transaction) is left as is: it must stay
transactional, and splitting tiers into their own docs is a larger change worth doing only
if a sale actually queues.

## Verification

- `npm run build`, `npm run lint`, `npm run test:unit` in functions; builds of all three apps.
- Unit tests: `expertiseKeys`, `searchTerms`, geohash bounds/distance filter, click rollup,
  image compression decision (size/type rules).
- Emulator tests still need the Firebase CLI + Java locally.
- Deploy: the new triggers and callables, changed functions, `firestore:indexes`; then run the
  three backfills once from the admin app (or a script).

## As built

- Backfill: `runIndexBackfill` (admin callable), run from the admin app's Treasury page
  ("Rebuild Indexes"). Matching and search fall back to the old full reads until it has run,
  and also when an indexed query fails (e.g. its index still building).
- Unit tests: `test/indexing.test.ts` (functions, 85 pass); `src/lib/compress-image.test.ts` (user app).
  Image compression checked in Chrome: a 2.6 MB 4000×3000 JPEG became a 348 KB 1600×1200 WebP.
