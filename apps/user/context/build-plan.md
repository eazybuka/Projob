# Build Plan — EazyBuka (User App)

## Core Principle

Full page UI is built first (with mock/static data) and verified visually, **then** logic is
wired to it step by step. Every feature must be visible and testable before the next.

> **Status of this project.** Unlike a greenfield build, most of EazyBuka's UI **and** logic is
> already built for the two live features (**Services**, **Field Experts**) and the shared
> **Payments/Orders** backend. So this plan is a **completion plan**: it records what exists,
> what's partial, and the exact remaining work to make each feature production-ready. New
> features (Dashboard, Events, Courses, Wallet, Settings, Messaging) still follow the UI-first
> rule above.
>
> Read alongside [architecture.md](./architecture.md) — collections, Cloud Functions, and
> status machines referenced here are defined there. Update
> [progress-tracker.md](./progress-tracker.md) after every completed item.

**Legend:** ✅ done · 🔨 partial / needs work · ⬜ not started

---

## Phase 1 — Foundation

### 01 App shell & routing ✅
- **UI:** Vite + React 19 SPA. `App.tsx` defines `BrowserRouter`, `DashboardLayout` (sidebar +
  `DashboardHeader`) and `AuthLayout`. `<Toaster/>` (sonner) + `Suspense` fallback mounted.
- **Logic:** Nested route table (see architecture.md route table). Unknown routes →
  `<Navigate to="/" replace/>`.
- **Remaining:** 🔨 Fix events child route typo `path={'event:id'}` → `path={'event/:id'}`.

### 02 Firebase initialisation ✅
- **Logic:** `src/config/firebase.ts` is the single init point exporting `auth`, `db`,
  `storage`, `functions` (region `us-central1`), `messaging`. Project `eazybuka-v2`.

### 03 Auth (email + password) ✅
- **UI:** `page/auth/` — sign-in, sign-up, forgot-password (`AuthLayout`).
- **Logic:** `AuthProvider` (`context/auth-context.tsx`) exposes `{ user, loading, signIn,
  signUp, signOut }` via `useAuth`; subscribes to `onAuthStateChanged`, renders children only
  after first resolve. `ProtectedRoute` / `PublicRoute` guards.
- **Remaining:** ⬜ Forgot-password flow wiring · ⬜ decide if OAuth is ever needed.

### 04 Security rules ✅ (hardened)
- **Logic:** `firestore.rules` + `storage.rules` reconciled to deployed prod and hardened
  (orders/payments/wallets backend-write, verification owner-only, admin catch-all).
- **Remaining:** 🔨 Reconcile `serviceRequests/{userId}` & `cart/{userId}` doc-id assumption
  vs `addDoc` auto-ids. 🔨 Consider `provider-profiles` collection to stop `/users` over-exposure.

### 05 PWA + FCM ✅
- **Logic:** `vite-plugin-pwa` + combined `src/sw.ts` (offline precache + FCM background).
  `services/fcmServices.ts` requests permission, saves `users/{uid}.fcmToken`, listens
  foreground; mounted in `DashboardHeader`. Server sends via `sendPushNotification` (auto-prunes
  dead tokens).
- **Remaining:** ⬜ Verify install/offline behaviour on iOS Safari · ⬜ notification-preferences UI.

---

## Phase 2 — Services (on-demand booking)

### 06 Services catalog ✅
- **UI:** `page/services/services.tsx` — category grid from `services-catalog`, search.
- **Logic:** `getDocs`/live read of `services-catalog`.

### 07 Service details + cart ✅
- **UI:** `service-details.tsx` — hero, cart indicator (top), **Book Now** with running total,
  `subcategories[] → subServices[]` accordion, add/remove per sub-service, general rating
  (currently hardcoded 4.9★).
- **Logic:** Cart writes `cart/{autoId}` (`madePayment:false`), de-dupes by name, filters to
  unpaid. **Book Now** → `/services/book-service?cartIds=…`.
- **Remaining:** 🔨 Replace hardcoded rating with a real aggregate.

### 08 Booking form + provider match ✅
- **UI:** `book-service.tsx` — map **LocationPicker** (drives matching), date/time/address/
  phone/notes, provider-search dialog with spinner → accepted-provider card.
- **Logic:** Creates `serviceRequests/{autoId}` (`status:'pending'`, `paymentStatus:'unpaid'`,
  `cartIds`), then navigates to the dedicated match result page `/services/match-result/:id`
  which `onSnapshot` listens for `accepted` / `no_providers_available`; 3-minute client safety
  timeout. Backend: `notifyNearbyProviders` (proximity `MAX_DISTANCE_KM=10` + verified + service
  match) → `notifyUserOnAcceptance` (now also writes `acceptedByDistance`). See spec 0001.
- **Remaining:**
  - ✅ **`payment_status` naming** — fixed (spec 0001); client writes `paymentStatus:'unpaid'`.
  - ✅ Dangling `/profile/settings` — fixed (spec 0001); missing location now prompts in place.
  - ⬜ Promo-code handling (captured but not applied).

### 09 Payment summary + checkout ✅
- **UI:** `payment-summary.tsx` — provider card, services, booking details, fee breakdown
  (Booking fee + Transport ₦1000 + ₦50/km + 7.5% VAT), **Proceed to Checkout**.
- **Logic:** Calls `initializePayment` (Cloud Function) → redirect to Paystack
  `authorization_url`. Prices are **system-fixed**.
- **Remaining:** ⬜ Wire promo-code discount into the total.

### 10 Request lifecycle backend ✅
- **Logic (Cloud Functions):** `autoExpireRequests` (5-min sweep, 30-min expiry),
  `notifyUserNoProviders`, `enforcePaymentTimeout` (reminder → cancel unpaid),
  `sendProviderServiceReminder`.
- **Remaining:** 🔨 `DEMO_MODE = true` compresses timers — set `false` for production.

---

## Phase 3 — Field Experts (consultations)

### 11 Field-expert categories + details ✅
- **UI:** `field-expert.tsx` (categories from `services-catalog`),
  `field-expert-details.tsx` (available consultations, expertise, availability, top experts,
  testimonials, **Find an Expert** button → preferences modal).
- **Logic:** `useConsultations` hook streams verified `field-experts` consultations.

### 12 Expert matching ✅
- **UI:** `consultation-match-result.tsx` — waiting spinner, matched-expert profile
  (about / consultations / courses tabs), Message + Book actions; no-experts + error states.
- **Logic:** `createConsultationRequest` → `consultationRequests/{id}`; page `onSnapshot`s the
  request. Backend: `notifyNearbyFieldExperts` (verified + `offersConsultation` + expertise
  match) → `notifyUserOnExpertAcceptance`; `notifyUserNoFieldExperts` (1-min sweep).
  `getConsultationMatchStatus` exists as a poll fallback.

### 13 Book consultation + pay ✅
- **UI:** `book-consultation.tsx` — date, time, type (physical/online), address/notes, contact,
  **Pay**.
- **Logic:** `initializeConsultationPayment` (reference prefixed `consultation_`) → Paystack.
- **Remaining:** 🔨 On success, `consultationRequests.status` is never advanced to `confirmed`
  (order is created as `upcoming`) — decide desired end state.

### 14 Message expert 🔨
- **UI:** `message-expert.tsx` screen exists.
- **Logic:** ⬜ Messaging backend now **decided** — built as native Firestore chat in
  **Phase 6** (items 23–24). This screen becomes a consumer of the shared chat thread. See
  architecture.md → *Feature 3 — Messaging & Calling*.

---

## Phase 4 — Payments & Orders (shared backend)

### 15 Paystack integration ✅
- **Logic:** All Paystack calls in Cloud Functions with `PAYSTACK_SECRET_KEY` secret (never on
  client). NGN, amounts in kobo. `resolveCallbackUrl()` validates origin against an allowlist
  (open-redirect safe). `/payment/callback` routes by reference prefix and is double-run guarded.

### 16 Verify + create order ✅
- **Logic:** `verifyPayment` → service `orders/{id}` (`orderType:'service'`), updates provider
  `incomingBookings`, deletes paid cart, FCMs provider — **idempotent** via stored `orderId`.
  `verifyConsultationPayment` → consultation `orders/{id}` (`upcoming`), appends to expert's
  `upcomingConsultations[]` — idempotent via `bookingId`.

### 17 Order tracking & status 🔨
- **UI:** `page/order/` — order, order-details, consultation details, event-details.
- **Logic:** `updateOrderStatus` callable enforces provider vs client transitions
  (`provider_en_route → service_started → completed → approved`) with FCM.
- **Remaining:**
  - 🔨 Full order-list + details UI wired to `orders` via `onSnapshot` on `trackOrderId`.
  - ⬜ **Service** order-details: live tracking map, completion **approval**, **ratings/reviews**
    (order has `rating`/`review` slots).
  - ⬜ **Consultation tracking page** — see item 17a below.
  - ⬜ Distinct UI variants for `event` / `course` order types.

#### 17a Consultation tracking page (`/order/consultation/:id`) ⬜
> **Intended behaviour:** a page that shows the booked consultation and is **date-gated** —
> when it's the stipulated consultation date/time, a **Join Now** button appears; alongside it,
> buttons to **Message** or **Call** the provider.
>
> **Current state:** `src/page/order/consultation details.tsx` is a **static placeholder**
> (hardcoded name/type/duration/time + one unwired "Message Consultant" button). None of the
> logic below exists yet.

- **UI:**
  - Header + breadcrumb ("My Orders" → "Consultation Details"). Fix the breadcrumb link
    (`/bookings` → `/order`).
  - Consultation summary from the order: `consultationTitle`, `consultationType`
    (Physical/Online), duration, `preferredDate` + `preferredTime`, provider name/avatar/rating.
  - **Join Now** button — visible/enabled only inside the join window (see logic); otherwise show
    a disabled state or a countdown ("Starts in 2h 15m"). Physical consultations show the
    **address** instead of Join (Join is online-only).
  - **Message provider** button (→ Firestore chat thread, Phase 6 items 23–24) and **Call
    provider** button (in-app ZEGOCLOUD voice/video call, Phase 6 items 25–26; a `tel:` link to
    `providerPhone` is an acceptable interim fallback until calling lands).
- **Logic:**
  - Fetch the order by `:id` from `orders` (`orderType == 'consultation'`), ideally via
    `onSnapshot` for realtime status. Guard access to the owning `userId`.
  - **Date-gate:** parse `preferredDate` + `preferredTime` into a `Date`; enable **Join Now**
    when `now` is within a window around it (proposed: from a few minutes before start until
    end = start + duration). Before the window → countdown; after → mark past/completed.
  - **Join target:** `consultationType == 'online'` needs a meeting link. **Gap:** the online
    path in `book-consultation.tsx` currently stores the link/notes in the `address` field, and
    the consultation order has no dedicated `meetingLink`. Decision needed — reuse `address`, or
    (preferred) add a real `meetingLink` field on the consultation order in
    `verifyConsultationPayment` and populate it at booking time.
  - Optional: reflect an `orderStatus` transition (`upcoming → in_progress → completed`) so the
    provider and user views stay in sync.

---

## Phase 5 — Not-yet-finalised features

> UI-first rule applies: build the full screen with mock data, verify, then wire logic.

### 18 Dashboard / Home 🔨
- **UI:** `dashboard/home.tsx` exists. **Logic:** ⬜ Define what it aggregates (active orders,
  recommendations, quick actions).

### 19 Events ⬜
- **UI:** `event/` pages exist (+ fix route typo from item 01). **Logic:** ⬜ Event model,
  booking/payment path (`orderType:'event'` reserved), attendance.

### 20 Courses ⬜
- **UI:** `courses/` pages exist. **Logic:** ⬜ Purchase → access flow (`orderType:'course'`
  reserved), video delivery, ownership.

### 21 Wallet ⬜
- **Logic:** `wallets/{uid}` is client **read-only** (backend-mutated). ⬜ Funding, balance
  display, transaction history, payout rules.

### 22 Settings ⬜
- **Logic:** `settings/{uid}` owner-read/write. ⬜ Profile edit, location, notification prefs
  (ties to Phase 1 item 05).

---

## Phase 6 — Messaging & Calling

> **Decision (2026-07-24):** in-app comms between a user and their matched/booked provider or
> expert. **Text chat = native Firestore** (realtime + offline + existing FCM; no third-party
> chat SDK). **Voice/video calling = ZEGOCLOUD** (`@zegocloud/zego-uikit-prebuilt-call`), 1-to-1
> voice + video on the free tier (~10k min/month); token minted server-side; ring via FCM. See
> architecture.md → *Feature 3 — Messaging & Calling*. UI-first rule applies: build the chat
> screen with mock messages, verify, then wire Firestore.

### 23 Chat backend — data model + rules ⬜
- **Logic:** `chats/{chatId}` where `chatId` = sorted uid pair (idempotent, no duplicate
  threads); fields `participants[]`, `lastMessage`, `updatedAt`, per-user `unread{}`. Messages in
  `chats/{chatId}/messages/{autoId}` (`senderId`, `text`, `createdAt`, `readBy[]`).
- **Rules:** read/write restricted to the two `participants`; `lastMessage`/`unread` roll-up is
  backend-maintained (see item 25).

### 24 Chat UI + realtime hook ⬜
- **UI:** conversation screen (message list, composer, unread/read state) built from existing
  shadcn primitives; a thread-list entry point. `message-expert.tsx` (item 14) becomes a consumer.
- **Logic:** `useChat(chatId)` hook — `onSnapshot` on messages (return the unsubscribe),
  optimistic send via `addDoc` + `serverTimestamp()`, mark-read on open. Never poll.

### 25 Chat notifications (FCM) ⬜
- **Logic:** `notifyOnNewMessage` (`onDocumentCreated` on a new message) updates the parent chat
  (`lastMessage`, `updatedAt`, recipient `unread++`) and FCMs the recipient via the existing
  `sendPushNotification` (auto-prunes dead tokens). Reuses the combined SW.

### 26 Voice/video calling — ZEGOCLOUD integration ⬜
- **Setup:** create ZEGOCLOUD project → **AppID + ServerSecret**. Add client `VITE_ZEGO_APP_ID`;
  add Functions secret `ZEGO_SERVER_SECRET`.
- **Logic:** callable `getZegoToken` (auth-guarded) mints a kit token from `ZEGO_SERVER_SECRET`
  for the requesting `uid` (secret never leaves the server).
- **UI:** integrate `@zegocloud/zego-uikit-prebuilt-call` (init with `{ appID, token, userID,
  userName }`) — prebuilt call UI (accept/decline, mute, camera flip, hang up). Call buttons on
  the consultation tracking page (17a) and next to chat threads.

### 27 Call ringing / offline invitation ⬜
- **Logic:** wire ZEGOCLOUD call invitations to ring a backgrounded/closed recipient through the
  existing **FCM** pipeline, so calls ring outside the foreground app.
- **Remaining:** ⬜ verify ring behaviour on installed PWA / iOS Safari (ties to Phase 1 item 05).

---

## Feature Count

| Phase                         | Items | Built (✅) | Partial (🔨) | Not started (⬜) |
| ----------------------------- | ----- | --------- | ------------ | ---------------- |
| Phase 1 — Foundation          | 5     | 5*        | —            | —                |
| Phase 2 — Services            | 5     | 5*        | —            | —                |
| Phase 3 — Field Experts       | 4     | 3*        | 1            | —                |
| Phase 4 — Payments & Orders   | 3     | 2         | 1            | —                |
| Phase 5 — Not-yet-finalised   | 5     | —         | 1            | 4                |
| Phase 6 — Messaging & Calling | 5     | —         | —            | 5                |
| **Total**                     | **27**| **15**    | **3**        | **9**            |

\* "Built" items still carry the **Remaining** sub-tasks listed above (naming fixes,
`DEMO_MODE`, rating aggregate, promo codes, rule reconciliation).

---

## Immediate next actions (recommended order)
1. **Standardise `paymentStatus`** across client + functions (item 08).
2. **Fix events route typo** and the dangling `/profile/settings` link (items 01, 08).
3. **Flip `DEMO_MODE` to `false`** before any production run (item 10).
4. **Advance consultation status** post-payment, if desired (item 13).
5. **Finish Orders**: list/details realtime UI + ratings/reviews (item 17).
