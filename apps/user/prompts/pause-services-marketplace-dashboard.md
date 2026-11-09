# Pause the on-demand Services feature for launch + marketplace-first dashboard

## Why

The stakeholder decided the first market launch ships **without** the on-demand service-provider
feature (book an artisan → matched to a nearby provider). It comes back in a later release, so the
**logic, data, Cloud Functions, rules and pages stay**; only the UI surface goes dark.

The user dashboard is rebuilt around what *is* launching, in this priority:
**Marketplace → Events → Courses → Consultations (Field Experts)**.

## Approach: a launch feature flag (how Shopify/Airbnb/Uber ship "dark" features)

Not deleting code, not commenting it out. One typed flag registry, checked at every entry point:

1. **Registry** `packages/shared/src/features.ts`
   ```ts
   export type FeatureKey = "services";
   export const LAUNCH_FEATURES: Record<FeatureKey, boolean> = { services: false };
   export function isFeatureEnabled(key: FeatureKey, env?: Record<string, unknown>): boolean
   ```
   Env override per app: `VITE_FEATURE_SERVICES=true` turns it back on (internal QA / the future
   release) without a code change. Exported from `@easybuka/shared`.
2. **Route gate** `components/feature-route.tsx` (both apps): `<FeatureRoute feature="services" />`
   wraps the existing route subtree. Off → `<Navigate to="/dashboard" replace />`. Old deep links
   (push notifications, emails, bookmarks, service worker targets) land on the dashboard instead of
   a 404 or a half-working flow.
3. **Nav**: sidebar items get an optional `feature` key and are filtered — no dead links.
4. **Entry points** hidden or retargeted (list below). Any user who *already* has a service order
   keeps read-only access to it (order history is never taken away — grandfathering).

Nothing changes in `functions/`, `firestore.rules`, `storage.rules`, the data model, or admin.

## User app (`apps/user`)

Gate / hide:
- `App.tsx` — wrap the `/services/*` subtree in `FeatureRoute`. `/order/:id` and
  `/bookings/services/:id` stay reachable (history).
- `app-sidebar.tsx` — "Services" item flagged. Reorder nav for launch:
  Home, Marketplace, Saved Items, Events, Courses, Field Experts, Orders, Messages, Notifications,
  Cart, Wallet, Settings.
- Cart (`CartDrawer.tsx`, `cart-page.tsx`) — hide the service-request sections and
  "Browse services" CTAs; empty-cart CTA points to `/marketplace`. Product/course cart untouched.
- `order.tsx` — "Services" and "Pending (service requests)" tabs shown only when the user actually
  has such records; default tab becomes **Products**.
- `not-found.tsx` — search + quick link go to marketplace search, not `/services`.
- `payment/payment.tsx` — "Back to Services" → "Back to Dashboard".
- `field-expert-details.tsx`, `consultation-match-result.tsx` — breadcrumb root
  `Services` → `Field Experts` (`/field-experts`).
- `notification-link-builder.ts` / `notification-routes.ts` / `sw.ts` — unchanged; the route gate
  handles any service link.

## Provider app (`apps/provider`)

- `App.tsx` — wrap `/service-provider/*` in `FeatureRoute`; header button at ~L309 hidden.
- `app-sidebar.tsx` — "Service Providers" item flagged.
- `pages/dashboard/home.tsx` — hide the "Upcoming Services" stat card, "Incoming Service Bookings"
  section, service-verification CTAs and quick-action tiles; stat grid reflows to 3 cards. The
  `useServiceProvider` hook stays (field-expert pages depend on it).
- `pages/dashboard/verify.tsx` — hide the service-provider verification banner.
- `pages/bookings/bookings.tsx` — "Services" tab flagged; default tab Consultations; empty-state
  CTA no longer sends to `/service-provider`.
- `pages/settings/setings.tsx` ~L293 — redirect target → `/dashboard` when flag off.
- Copy: "New service provider?" / "No service provider account found…" / iOS guide /
  notification-card bullet → neutral "provider" wording (the account type is the same).

## New user dashboard (`apps/user/src/page/dashboard/home.tsx`)

Split the 1,200-line file into `page/dashboard/components/*` sections; `home.tsx` composes them.
Modern commerce-home layout (Amazon/Jumia/Shopify Shop pattern): personal summary on top, then
shoppable rails, with every section explaining a part of the product.

1. **Hero** — greeting + location chip, one-line value prop ("Shop trusted sellers, attend events,
   learn new skills and get expert advice — all in one place"), **marketplace search**
   (`/marketplace/search?q=`), quick chips from live product categories + Events/Courses/Experts.
2. **At-a-glance tiles** (live `onSnapshot`): Wallet, Orders in progress (`product_orders`),
   Saved items (wishlist), Event tickets, My courses, Upcoming consultations. Compact, tappable,
   horizontal scroll on mobile.
3. **"Pick up where you left off"** — one smart card: an in-flight product order (track) → next
   upcoming event ticket → a course in progress → next consultation; falls back to a
   "New here? Here's how EazyBuka works" 4-step explainer (Shop · Attend · Learn · Consult).
4. **Shop by category** — icon tiles from `product_categories` (→ marketplace filtered).
5. **Marketplace rails** — "Deals for you" (products with `compareAtPrice > price`) and
   "New arrivals", reusing the existing `ProductCard` (cart + wishlist work as-is). Skeletons
   while loading, rail hidden when empty.
6. **Upcoming events** — next 3 published events, date badge, venue, price.
7. **Courses** — "Continue learning" if enrolled, then top courses with price / "Free".
8. **Consult a field expert** — the existing expert banner (`/lady.png`), restyled.
9. **Why EazyBuka** trust strip — escrow-protected payments, verified sellers & experts,
   nationwide delivery, verifiable certificates.
10. **Community reviews** — product + consultation reviews only (service reviews dropped while
    paused).

Removed from the dashboard: service categories, "Top Services", "Book a Service Now" spotlight,
"Active Services" stat, service-order hero.

Styling: shadcn primitives + semantic tokens (`bg-card`, `text-muted-foreground`, `border-border`)
for new surfaces, brand mustard `#FFDB58` / hover `#E6C34F` with `text-gray-900` for CTAs,
`rounded-2xl` cards, mobile-first, no hardcoded `bg-white` on structural surfaces.

## Checks

- `npm run build` in `apps/user` and `apps/provider` (tsc + vite).
- `npm test` in `apps/user` (vitest); service-page tests keep passing (pages untouched).
- Unit test for `isFeatureEnabled` (default off, env override on).
- `npm run lint` on changed files.

## Manual test steps

1. Sign in on the user app → dashboard shows marketplace first; no "Services" anywhere in nav,
   cart, orders or search.
2. Visit `/services` or `/services/book-service` directly → redirected to `/dashboard`.
3. Set `VITE_FEATURE_SERVICES=true`, restart dev → Services is back everywhere.
4. Provider app: no "Service Providers" nav, no service stat/sections on the dashboard,
   `/service-provider` redirects; consultations, events, courses, marketplace store unchanged.

## Branch

`feat/pause-services-marketplace-dashboard` off `main`, PR to `main`.

## Out of scope (flag for follow-up)

- **Landing page** (`apps/landing/index.html`) is built around "book verified artisans" — needs a
  marketing copy rewrite, separate PR.
- Admin app keeps managing the services catalog (internal tool).
