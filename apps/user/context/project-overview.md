# Project Overview — EazyBuka (User App)

## About the Project

**EazyBuka** (branded **EazyBuka** in the UI; Firebase project `eazybuka-v2`) is a services
marketplace. End users can **get everyday services on demand** — book a task, get matched to a
nearby verified provider, pay, and track the job — and **grow their skills** by booking
consultations with field experts (and, later, buying courses and attending events).

This repository is the **user-facing web app** only. Service providers and field experts operate
from a **separate provider app**, and the platform is run from a **separate admin dashboard**.
Those apps own onboarding, verification/KYC, and catalog/profile management; this app consumes
what they publish.

Two features are fully built today — **Services** and **Field Experts** — on top of a shared
**Payments + Orders** backend. Dashboard, Events, Courses, Wallet, Settings and Messaging exist
as screens but their end-to-end logic is still being designed.

---

## The Problem It Solves

Finding a trustworthy person to do a job — or the right expert to advise you — is slow and
uncertain: you don't know who's nearby, who's verified, or what it should cost. EazyBuka removes
that friction. The user picks the exact service they need, the system matches them to a
**nearby, verified** provider automatically, prices are **fixed by the platform** (no haggling),
and payment + tracking happen in one place. For skills, the same matching model connects users
to verified field experts for paid consultations.

---

## Pages

Protected app routes live under the dashboard layout (sidebar + header). Auth routes use a bare layout.

```
/                                   → Sign In            (public)
/sign-up, /forgot-password          → Auth              (public)
/dashboard                          → Home dashboard
/services                           → Services catalog
/services/service/:id               → Service details + cart
/services/book-service              → Booking form + provider match
/services/payment-summary           → Fees + Paystack checkout
/field-experts                      → Field-expert categories
/field-experts/:id                  → Category details (+ Find an Expert)
/field-experts/match-result/:id     → Live expert-match result
/field-experts/book-consultation    → Consultation booking + pay
/field-experts/message-expert       → Message expert
/payment/callback                   → Paystack verify + redirect
/order, /order/:id                  → Orders list / details
/order/consultation/:id             → Consultation tracking (Join / Message / Call)
/order/event/:id                    → Event order
/events, /events/event/:id          → Events
/courses, /courses/:id              → Courses
```

Unknown routes redirect to `/`. See the full table in [architecture.md](./architecture.md).

---

## Navigation

**Sidebar + top header** (not a top navbar). `DashboardLayout` renders `AppSidebar` alongside a
fixed `DashboardHeader` (hamburger toggle, **EazyBuka** wordmark, and on mobile a "⋮" dropdown
with Profile, Wallet, Banks, Settings, Refer & Earn, Logout). Content renders through `<Outlet/>`.

Primary destinations: **Dashboard · Services · Field Experts · Events · Orders · Courses**
(plus Wallet / Settings). Currency is **Naira (₦)**; payments via **Paystack**; timezone
**Africa/Lagos**.

---

## Core User Flow

### Onboarding
- User signs in with **email + password** (Firebase Auth). Signed-in users are routed into the
  app; signed-out users are held on the auth screens by the route guards.

### Services — on-demand booking
1. **Browse** `/services` — service categories from the catalog.
2. **Details** — open a service, see subcategories → sub-services (name, price, duration), a
   cart indicator and **Book Now**; add the sub-services needed to the cart.
3. **Book** — confirm location on a **map pin** (this drives matching), plus date, time, address,
   phone, notes. Submit creates a request.
4. **Match** — the system notifies nearby, verified providers who offer those sub-services. A
   dialog shows a spinner while it waits (roughly a minute); if a provider **accepts**, their
   details (name, rating, distance) appear. If none accept in time, the request is cancelled /
   marked unavailable.
5. **Pay** — after acceptance, the summary adds a **fixed** transport fee (₦1000 + ₦50/km) and
   **7.5% VAT**, then checkout goes to Paystack.
6. **Confirmed** — on successful payment the booking becomes a tracked **order**, the provider is
   notified, and the user can follow it to completion (en route → started → completed → approved).

### Field Experts — consultations
1. **Browse** `/field-experts` — categories; a details page shows available consultations,
   expertise, availability, top experts and testimonials.
2. **Find an Expert** — submit preferences; the system matches a verified expert whose expertise
   fits. The match-result page **waits live** and then shows the matched expert's full profile
   (about / consultations / courses) with **Message** and **Book Consultation** actions.
3. **Book & pay** — pick date, time, type (physical/online), contact; pay via Paystack.
4. **Confirmed** — a consultation order is created (`upcoming`) and the expert is notified. The
   user tracks it on the consultation order page (intended: a **date-gated Join Now** for online
   sessions, plus Message/Call the expert).

### Orders
- `/order` lists the user's bookings; details pages track status in realtime. Service and
  consultation orders share the `orders` collection, distinguished by `orderType`.

---

## Data Architecture

Firestore-backed (see [architecture.md](./architecture.md) for full schemas). Key ideas:

- **Catalog vs offerings.** `services-catalog` is the master list users browse; a provider's
  bookable services live in `services/{providerId}` (with `verified` gating), and experts in
  `field-experts/{expertId}`.
- **Requests → orders.** A booking starts as a `serviceRequests` / `consultationRequests` doc
  (status machine: pending → accepted → confirmed / no-match / cancelled), and becomes an
  `orders` doc on successful payment.
- **Backend-write, client-read.** `orders`, `payments`, and `wallets` are only written by Cloud
  Functions (Admin SDK). The client reads them but never mutates balances or creates orders directly.
- **Prices are system-defined** — catalog price + fixed VAT + transport formula. Providers/experts
  never set the price the user pays.
- **Realtime matching/tracking** uses Firestore `onSnapshot`; push updates use FCM.

---

## Features In Scope (this repo, built)

- Email/password auth with route guards; installable **PWA** with offline + **FCM** push.
- **Services**: catalog, details + cart, map-based booking, nearby-provider matching, fixed-fee
  payment (Paystack), order creation + status tracking.
- **Field Experts**: categories/details, expert matching, consultation booking + payment,
  consultation order creation.
- Shared **Payments** (Paystack init/verify inside Cloud Functions, idempotent) and **Orders**.
- **Notifications** for every request/accept/payment/status change.

## Planned / not yet finalised (this repo)

Screens exist; logic is being designed — treat as draft:
- **Dashboard/Home** aggregation, **Orders** completion UX (tracking map, approval,
  ratings/reviews, consultation **Join Now** page 17a), **Events**, **Courses**, **Wallet**,
  **Settings**, **Message Expert** backend.

## Out of Scope (belongs to other apps)

- **Provider app**: provider/expert onboarding, service/consultation/course creation, accepting
  requests, provider earnings.
- **Admin dashboard**: verification/KYC approval, catalog administration, disputes, platform config.

---

## Target User

Everyday users (Nigeria-first: ₦ pricing, Paystack, local providers) who want to:
- book a nearby, **verified** service provider without vetting people themselves,
- pay a **transparent, fixed** price and track the job to completion,
- and get expert guidance / grow skills via paid consultations (and later courses/events).

Comfortable with a modern mobile-friendly web app (installable PWA).

---

## Success Criteria

- A user can sign in, add services to cart, get matched to a nearby verified provider, pay, and
  see a tracked order — end to end — without confusion.
- Matching only ever surfaces **verified** providers/experts **within range** who offer the exact
  requested service.
- Prices shown (service + transport + VAT) are correct and consistent between summary and order.
- Payments are secure (secret keys server-side only), **idempotent**, and reliably produce an order.
- Realtime states (searching → accepted / no-match, order status) update without manual refresh.
- Push notifications reach the right party for each key event.
- The app installs and works acceptably offline as a PWA.
- Behaviour matches the flows and status machines documented in
  [architecture.md](./architecture.md) and the plan in [build-plan.md](./build-plan.md).
