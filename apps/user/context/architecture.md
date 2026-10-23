# Architecture — EazyBuka (User App)

> **What this is.** EazyBuka is a services marketplace. End users can (a) request on‑demand
> **services** and get matched to a nearby verified **service provider**, and (b) find a
> **field expert** and book a paid **consultation**. Providers and field experts live in a
> separate provider app + admin dashboard; this repo is the **user-facing web app** only.
>
> The Firebase project is `eazybuka-v2` and the app is branded **"EazyBuka"** in the UI,
> so you'll see both names ("EazyBuka" = product, "EazyBuka"/"eazybuka" = project/brand).
>
> **Scope of this document.** Only the two features that are actually built are documented in
> depth: **Services** and **Field Experts**. Dashboard, Events, Orders, Wallet, Courses and
> Settings exist as routes/pages but their end‑to‑end logic is still being designed — they are
> listed under [Not-yet-finalised areas](#not-yet-finalised-areas) and will be filled in as we go.

---

## Stack

| Layer                | Tool                                             | Notes                                                     |
| -------------------- | ------------------------------------------------ | --------------------------------------------------------- |
| Build tool           | Vite 7                                           | SPA — **not** Next.js. `tsc -b && vite build`             |
| UI framework         | React 19                                         | Function components + hooks only                          |
| Language             | TypeScript ~5.9                                  | Throughout                                                |
| Routing              | React Router DOM 7                               | `BrowserRouter`, nested routes, guards                    |
| Backend (BaaS)       | Firebase                                         | Auth, Firestore, Storage, Cloud Functions, Messaging      |
| Server logic         | Firebase Cloud Functions v2 (Node 24, TS)        | In `/functions` — matching, payments, notifications       |
| Payments             | Paystack                                         | Initialised + verified inside Cloud Functions             |
| Push notifications   | Firebase Cloud Messaging (FCM)                   | Foreground + background via service worker                |
| Maps / location      | `@react-google-maps/api` + custom haversine      | Map pin picker; distance computed in code                 |
| Styling              | Tailwind CSS 4 + shadcn/ui (Radix primitives)    | `components/ui/*`. Brand accent `#FFDB58` (mustard)       |
| Forms / validation   | react-hook-form + zod                            | `@hookform/resolvers`                                     |
| Toasts               | sonner                                           | `<Toaster />` mounted in `App.tsx`                        |
| Tables               | `@tanstack/react-table`                          | Orders / list views                                       |
| PWA / offline        | `vite-plugin-pwa` + custom `src/sw.ts`           | Installable; combined SW for offline + FCM                |
| Email (functions)    | nodemailer                                       | Server-side transactional email                           |
| Messaging (chat)     | Firestore realtime (`chats` + `messages`)        | 1-to-1 text chat — no third-party SDK; reuses Firestore + FCM |
| Calling (voice/video)| ZEGOCLOUD UIKit (`@zegocloud/zego-uikit-prebuilt-call`) | 1-to-1 voice + video; token minted server-side; ring via FCM |
| Hosting              | Vercel (frontend SPA) + Firebase (functions/rules) | `vercel.json` SPA rewrite                               |

---

## Folder Structure

```
/
├── context/                         → Project docs (this folder)
├── functions/                       → Firebase Cloud Functions (backend logic)
│   ├── src/index.ts                 → ALL functions: matching, payments, notifications
│   └── package.json                 → firebase-admin, firebase-functions, axios, paystack, nodemailer
├── src/
│   ├── main.tsx                     → App entry; wraps <App/> in <AuthProvider>
│   ├── App.tsx                      → Router, layouts, DashboardHeader, route table
│   ├── sw.ts                        → Combined service worker (PWA precache + FCM background)
│   ├── config/
│   │   └── firebase.ts              → Firebase init; exports auth, db, storage, functions, messaging
│   ├── context/
│   │   └── auth-context.tsx         → AuthProvider + useAuth (email/password auth)
│   ├── components/
│   │   ├── protected-route.tsx      → Guard: redirects unauthenticated users to /
│   │   ├── public-route.tsx         → Guard: redirects signed-in users away from auth pages
│   │   ├── location-picker.tsx      → Google Maps pin picker (PickedLocation)
│   │   └── ui/                       → shadcn/ui + Header, AppSidebar, Sidebar, etc.
│   ├── context (auth), hooks/
│   │   ├── use-get-service.ts        → live services list
│   │   ├── use-get-consultation.tsx  → live consultations from field-experts (useConsultations)
│   │   ├── use-geocode.tsx           → address ↔ coords
│   │   ├── use-media-query.ts / use-mobile.ts
│   ├── services/
│   │   ├── services.ts               → nearby providers/services (haversine), Service type
│   │   └── fcmServices.ts            → requestNotificationPermission, listenToForegroundMessages
│   ├── lib/
│   │   ├── geolocation.ts, utils.ts, column.tsx, data.ts
│   │   └── data/services.json        → seed/static catalog data
│   ├── interface/interface.ts        → shared TS interfaces (ServiceRequest, Provider, …)
│   ├── payment/payment.tsx           → /payment/callback — verifies Paystack result
│   └── page/
│       ├── auth/                      → sign-in, sign-up, forgot-password
│       ├── dashboard/home.tsx         → landing dashboard
│       ├── services/                  → services, service-details, book-service,
│       │                                service-match-result, payment-summary
│       ├── field-expert/              → field-expert, field-expert-details, book-consultation,
│       │                                consultation-match-result, message-expert
│       ├── order/                     → order, order-details, event-details, consultation details
│       ├── event/                     → event, event-details
│       └── courses/                   → courses, course-details
├── firestore.rules                   → Firestore security rules
├── firestore.indexes.json            → Composite indexes
├── storage.rules                     → Storage security rules
├── firebase.json / .firebaserc       → Firebase project config (eazybuka-v2)
└── vercel.json                       → SPA rewrite for Vercel
```

---

## System Boundaries

| Area                     | Owns                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| `src/page/`              | Route screens. Fetch/display data, drive flows. Most business orchestration lives here today. |
| `src/components/ui/`     | Presentational + shadcn primitives. No Firestore calls.                                    |
| `src/services/`, `hooks/`| Reusable Firestore reads + client-side helpers (distance, FCM, geocode).                   |
| `src/config/firebase.ts` | The **only** place Firebase is initialised. Import `db`, `auth`, `functions` from here.    |
| `functions/src/index.ts` | **All privileged/server logic**: matching, payment init+verify, order creation, FCM fan-out, schedulers. Runs with Admin SDK (bypasses security rules). |
| `firestore.rules` / `storage.rules` | Client access control. Anything sensitive (orders, wallets) is backend-write-only. |

**Rule of thumb:** if it must be trusted (money, creating orders, mutating another user's
data, reading everyone for matching), it belongs in a Cloud Function — not the client.

---

## Auth

- **Provider:** Firebase Auth, **email + password only** (`signInWithEmailAndPassword`,
  `createUserWithEmailAndPassword`). No OAuth yet.
- `AuthProvider` (`src/context/auth-context.tsx`) subscribes to `onAuthStateChanged`, exposes
  `{ user, loading, signIn, signUp, signOut }` via `useAuth()`. Children render only after the
  first auth state resolves (`!loading && children`).
- **Route guards** (in `App.tsx`):
  - `PublicRoute` — wraps `/`, `/sign-up`, `/forgot-password`. A signed-in user is bounced into the app.
  - `ProtectedRoute` — wraps everything else. Unauthenticated users are sent to `/`.
- **Unknown routes** → `<Navigate to="/" replace />`.

### Route table

| Path                                   | Screen                          | Guard      |
| -------------------------------------- | ------------------------------- | ---------- |
| `/`                                    | Sign In                         | Public     |
| `/sign-up`, `/forgot-password`         | Sign Up / Forgot Password       | Public     |
| `/dashboard`                           | Home dashboard                  | Protected  |
| `/services`                            | Services catalog                | Protected  |
| `/services/service/:id`                | Service details (+ cart)        | Protected  |
| `/services/book-service`               | Booking form (creates request)  | Protected  |
| `/services/match-result/:id`           | Live provider-match result      | Protected  |
| `/services/payment-summary?requestId=` | Fees + Paystack checkout        | Protected  |
| `/field-experts`                       | Field-expert categories         | Protected  |
| `/field-experts/:id`                   | Field-expert category details   | Protected  |
| `/field-experts/match-result/:id`      | Live expert-match result        | Protected  |
| `/field-experts/book-consultation`     | Consultation booking + pay      | Protected  |
| `/field-experts/message-expert`        | Message expert                  | Protected  |
| `/payment/callback`                    | Paystack verify + redirect      | Protected  |
| `/order`, `/order/:id`                 | Orders list / details           | Protected  |
| `/order/consultation/:id`, `/order/event/:id` | Consultation / event order   | Protected  |
| `/events`, `/courses` (+ `:id`)        | Events / Courses                | Protected  |

> ⚠️ **Note:** the events child route is declared as `path={'event:id'}` (missing `/`), which
> won't match `/events/event/:id` as intended. Flagged in [Not-yet-finalised areas](#not-yet-finalised-areas).

Layouts: `DashboardLayout` (sidebar + `DashboardHeader`, protected screens) and `AuthLayout`
(bare, auth screens). `DashboardHeader` also mounts FCM: on a signed-in user it calls
`requestNotificationPermission(uid)` and `listenToForegroundMessages()`.

---

## Actors & how they relate

| Actor              | Where they live                                                    |
| ------------------ | ----------------------------------------------------------------- |
| **User** (client)  | `users/{uid}` with `role != 'provider'`. This app.                |
| **Service provider** | `users/{uid}` with `role == 'provider'` **plus** a `services/{uid}` doc listing verified services. Managed in the provider app. |
| **Field expert**   | `field-experts/{uid}` doc (expertise, consultations, courses) **plus** a `users/{uid}` doc for FCM/contact. |
| **Admin**          | Fixed UID in `firestore.rules` (`isAdmin()`), full read/write.     |

Providers/experts accept requests from **their** app; the user app only **creates** requests
and **listens** for the outcome in realtime.

---

## Feature 1 — Services (on-demand booking)

### User journey
1. **Browse** `/services` — list of service categories from `services-catalog`.
2. **Details** `/services/service/:id` — a `services-catalog` doc with `subcategories[] →
   subServices[]` (name, price, duration). A **cart indicator** + **Book Now** sit at the top;
   there's a general 4.9★ rating (currently hardcoded). User adds sub-services to the cart.
3. **Cart** — each add writes a `cart/{autoId}` doc (`userId`, service/subcategory/subService
   ids + names, price, duration, `madePayment:false`). Cart is de-duped by name and filtered to
   `madePayment == false`.
4. **Book** `/services/book-service?cartIds=…` — user confirms **location on a map pin**
   (this drives provider matching), date, time, address, phone, notes. Submitting creates a
   `serviceRequests/{autoId}` doc with `status:'pending'`, `paymentStatus:'unpaid'`, the cart
   items snapshot, and `cartIds` (kept for cart cleanup at checkout), then navigates to the
   match result page. No dialog.
5. **Match result** `/services/match-result/:id` — a dedicated full page (mirrors the field
   expert flow) that **listens** (`onSnapshot`) on the request doc. A Cloud Function fans the
   request out to nearby, verified providers who offer the requested sub-services. The page
   shows a **waiting** state, then **matched**, **no providers**, or **error**. Client-side
   safety timeout is **3 minutes**.
6. **Accepted** — when a provider accepts, the request flips to `accepted` with `acceptedBy*`
   fields and `acceptedByDistance` (km, set server side). The matched view shows the provider
   (identity + verified badge, rating + review count, distance + rough arrival time, the
   services and total, contact, and a map), with **Proceed to Payment** and **Cancel**.
7. **Payment summary** `/services/payment-summary?requestId=:id` — loads the request by id (so
   a refresh keeps working), then computes **Booking fee + Transport (₦1000 base + ₦50/km, from
   `acceptedByDistance`) + 7.5% VAT**, and calls `initializePayment` → redirects to Paystack.
8. **Callback** `/payment/callback` — calls `verifyPayment`; on success an **order** is created
   and the user is routed to `/order`.

### Prices are system-fixed
Sub-service prices come from the `services-catalog`; VAT (7.5%) and transport (₦1000 + ₦50/km)
are constants in `payment-summary.tsx`. Providers do **not** set prices.

### Backend functions (service flow)
| Function | Trigger | Responsibility |
| -------- | ------- | -------------- |
| `notifyNearbyProviders` | onCreate `serviceRequests/{id}` | For every `role=='provider'` user: skip if opted out of location, missing coords, farther than **`MAX_DISTANCE_KM = 10`**, no `services/{id}` doc, not `verified`, or service doesn't match (`checkServiceMatch` on serviceId→subcategoryId→subServiceId). Matches get an `incomingBookings/{requestId}` doc (30-min `expiresAt`) + FCM. Sets request `status` to `pending` or `no_providers_available`. |
| `notifyUserOnAcceptance` | onUpdate `users/{providerId}/incomingBookings/{requestId}` (pending→accepted) | Copies provider details onto `serviceRequests` (`acceptedBy*` + `acceptedByDistance` in km, from the accepted booking), FCMs the user, and **expires all other providers'** pending copies of the request. |
| `autoExpireRequests` | schedule every 5 min | Expires `incomingBookings` still `pending` past `expiresAt`. |
| `notifyUserNoProviders` | onUpdate `serviceRequests` | If still `pending` past the notify window with no acceptance, marks `no_providers_available` + FCM. |
| `enforcePaymentTimeout` | schedule | For `accepted` + `unpaid`: sends a payment reminder, then **cancels** if unpaid past the limit (both the request and the provider's copy), notifying both sides. Timings from `DEMO_MODE`. |
| `sendProviderServiceReminder` | schedule | For `confirmed` + `paid`, reminds the provider shortly before the scheduled service time. |
| `initializePayment` | callable | Creates Paystack transaction (`reference = {requestId}_{ts}`), stores a `payments/{reference}` doc, returns `authorization_url`. |
| `verifyPayment` | callable | Verifies with Paystack; sets request `confirmed`/`paid`; updates provider's `incomingBookings`; **creates `orders/{id}`** (`orderType:'service'`); FCMs provider; deletes the paid cart items. **Idempotent** via stored `orderId`. |
| `updateOrderStatus` | callable | Provider advances `provider_en_route → service_started → completed`; client sets `approved`. Authorised by `providerId`/`userId`; notifies the other party. |

### Status machines (service)
```
serviceRequests.status :  pending → accepted → confirmed → cancelled | no_providers_available  (+ error)
serviceRequests.paymentStatus :  unpaid → paid
orders.orderStatus (service) :  confirmed → provider_en_route → service_started → completed → approved
```

---

## Feature 2 — Field Experts (consultations)

### User journey
1. **Browse** `/field-experts` — categories read from `services-catalog` (same catalog images/names).
2. **Details** `/field-experts/:id` — shows available consultations, expertise, availability,
   top experts and testimonials, and a **Find an Expert** button that opens a preferences modal.
3. **Match** — submitting the modal creates a `consultationRequests/{autoId}` doc (via
   `createConsultationRequest`, or directly), and the user lands on
   `/field-experts/match-result/:id` which **listens** (`onSnapshot`) on that request. It shows a
   spinner ("Finding your expert…"), and resolves to `accepted`, `no_experts_available`, or `error`.
4. **Accepted** — the matched expert's full profile renders (about / consultations / courses tabs)
   with **Message** and **Book Consultation** actions.
5. **Book** `/field-experts/book-consultation?providerId=…&consultationId=…` — pick date, time,
   type (physical/online), address/notes, contact. **Pay** calls `initializeConsultationPayment`
   → Paystack.
6. **Callback** `/payment/callback` — a reference prefixed `consultation_` routes to
   `verifyConsultationPayment`, which books the consultation and redirects to `/order`.

### Backend functions (consultation flow)
| Function | Trigger | Responsibility |
| -------- | ------- | -------------- |
| `createConsultationRequest` | callable | Creates `consultationRequests/{id}` (`expertiseType`, `preferences`, `pending`). |
| `notifyNearbyFieldExperts` | onCreate `consultationRequests/{id}` | For each `verified` + `offersConsultation` expert whose `expertise` and a `consultation.category` match `expertiseType`: writes `users/{expertId}/incomingConsultations/{requestId}` (30-min expiry) + pushes to the expert doc's `pendingConsultationRequests[]` + FCM. Sets `pending` / `no_experts_available`. |
| `notifyUserOnExpertAcceptance` | onUpdate `incomingConsultations` (pending→accepted) | Copies expert profile onto `consultationRequests` (`acceptedBy*` incl. bio/education/expertise/courses/consultations), FCMs the user, expires other experts' pending copies. |
| `getConsultationMatchStatus` | callable | Poll endpoint returning match status (the client actually uses `onSnapshot`, so this is a fallback). |
| `notifyUserNoFieldExperts` | schedule every 3 min | Marks stale `pending` requests `no_experts_available` + FCM. |
| `initializeConsultationPayment` | callable | Paystack init, `reference = consultation_{consultationId}_{userId}_{ts}`, stores `payments/{reference}` (`paymentType:'consultation'`). |
| `verifyConsultationPayment` | callable | Verifies; creates `orders/{id}` (`orderType:'consultation'`, `orderStatus:'confirmed'`); appends to the expert's `field-experts.upcomingConsultations[]`; FCMs the expert. **Idempotent** via stored `bookingId`. |

### Status machine (consultation)
```
consultationRequests.status :  pending → accepted → confirmed | no_experts_available | cancelled  (+ error)
consultationRequests.paymentStatus :  unpaid → paid
orders.orderStatus (consultation, online)   :  confirmed → completed (auto, time-based) → approved
orders.orderStatus (consultation, physical) :  confirmed → provider_en_route → service_started → completed → approved
```
The physical sub-machine is provider-only (`updateConsultationSessionStatus` callable, plus the
doorstep-OTP `service_started` leg via the generic `updateOrderStatus`) and reuses the service
flow's `provider_en_route`/`service_started`/`completed` vocabulary. Online consultations have no
provider-attested step — `autoApproveCompletedOrders`'s `autoCompleteEndedOnlineConsultations`
phase is the sole writer that flips them `confirmed → completed`, once `sessionEndsAt` has passed
(`autoCompleted: true`). Both sub-machines then fall through the same generic
`autoApproveCompletedOrders` → `settleOrderEscrow` pipeline as service orders.
`submitConsultationReview` unlocks on either `orderStatus === "completed"` or the booked
`sessionEndsAt` passing, whichever comes first — a pure time gate for online sessions.

---

## Feature 3 — Messaging & Calling (in-app comms)

> **Superseded design note.** An earlier plan (2026-07-24) called for ZEGOCLOUD
> (`@zegocloud/zego-uikit-prebuilt-call`) for voice/video. The shipped implementation uses
> **Stream Video** (`@stream-io/video-react-sdk`) instead — keep that in mind if you find
> older specs/prompts referencing Zego; they predate this switch.

### Who can talk to whom
A chat/call thread is keyed by the **consultation request**: `conversationId == requestId`, so
it only exists between the user and the field expert on that specific `consultationRequests`/
`orders` pair. Identity on both sides is the Firebase `uid`.

### Text chat (Firestore-native)
1. **Thread** — `conversations/{requestId}` holds `participants[]`, `lastMessage`, `updatedAt`;
   the client seeds the doc on first open, guarded by participant-membership security rules.
2. **Send/receive** — messages live in `conversations/{requestId}/messages/{autoId}`, written
   directly by the client (rules-guarded) and subscribed to with `onSnapshot`. `serverTimestamp()`
   for `createdAt`.
3. **Notify** — `onConsultationMessageCreated` (`onDocumentCreated` on a new message) is the
   privileged side: it maintains the parent conversation's `lastMessage`/`updatedAt` (clients
   can't write those directly) and FCMs the recipient.

### Voice/video calling (Stream Video)
1. **Token** — `getStreamVideoToken` (callable, secrets `STREAM_API_KEY`/`STREAM_API_SECRET`)
   verifies the caller is a participant on the order (`userId`, `expertId`, or `providerId`),
   gates on the booked call window (`preferredDate`/`preferredTime` + `hours`, a
   `CALL_JOIN_EARLY_GRACE_MIN`-minute early-join grace — see
   `packages/shared/src/consultation-window.ts`, mirrored server-side), stamps a first-join
   `callStartedAt` anchor (so a rejoin doesn't reset the countdown), and returns
   `{ apiKey, token, userId, callStartedAt }` — no client-side Stream env var needed.
2. **Client** — `StreamVideoClient` from `@stream-io/video-react-sdk` joins call type
   `default`, id `consult-{requestId}`; both apps' `consultation-call.tsx` pages run the same
   window-gating check locally first so a stale/early attempt fails fast with a friendly
   message before round-tripping to mint a token that would be rejected anyway.
3. **Ringing** — `notifyConsultationCallPeer` (callable, throttled per order+caller) FCMs the
   other participant when one side joins, since no push provider is registered in the Stream
   dashboard yet for Stream's own ringing.

### Backend functions (comms flow)
| Function | Trigger | Responsibility |
| -------- | ------- | -------------- |
| `onConsultationMessageCreated` | onCreate `conversations/{id}/messages/{id}` | Updates the parent conversation's `lastMessage`/`updatedAt` and FCMs the recipient. |
| `getStreamVideoToken` | callable | Mints a Stream Video user token for a consultation-order participant, gated to the booked call window. |
| `notifyConsultationCallPeer` | callable | Rings the other participant via FCM when one side joins the call. |

---

## Firestore Data Model

> Collections marked **backend-write** are only written by Cloud Functions (Admin SDK); the
> client can read but not create/mutate them directly.

### `users/{uid}`
Client profile **and** the FCM/contact record for providers & experts.
Key fields: `role` (`'provider'` marks a service provider), `firstName`, `lastName`, `email`,
`phoneNumber`/`phone`, `profileImage`, `location { latitude, longitude, address }`,
`locationEnabled`, `notificationsEnabled`, `fcmToken`, `rating`, `isActive`.
Subcollections:
- `incomingBookings/{requestId}` — a provider's inbound service requests (status pending→accepted→confirmed / expired / cancelled).
- `incomingConsultations/{requestId}` — a field expert's inbound consultation requests.

### `services-catalog/{serviceId}` — master catalog users browse
`serviceName`, `description`, `image`, `subcategories[] → subServices[] { id, name, description, price, currency, duration }`.

### `services/{providerId}` — a provider's offered services (docId = provider uid)
`verified` (source of truth that services are bookable), `verifiedServices[]` (mirrors catalog
shape with ids used by `checkServiceMatch`), `verifying` (⚠️ stale flag — intentionally ignored by matching).

### `field-experts/{expertId}` (docId = expert uid)
`verified`, `offersConsultation`, `userName`, `phoneNumber`, `bio`, `education`, `rating`,
`profileImage`, `expertise[] { id, name }`, `consultations[] { id, title, bio, category, price,
rating, imageUrl }`, `courses[] { id, title, bio, category, price, videoUrl }`,
`upcomingConsultations[]` (booked), `pendingConsultationRequests[]`.

### `cart/{autoId}`
`userId`, `serviceId`, `serviceName`, `subcategoryId/Name`, `subServiceId/Name`, `price`,
`duration`, `madePayment`, `createdAt`. Deleted after successful payment.

### `serviceRequests/{autoId}`
The service match request. `userId`, `userName`, `userPhone`, `userEmail`, `userProfileImage`,
`userLocation { latitude, longitude, address }`, `userAddress`, `services[]` (cart snapshot),
`cartIds[]` (cart doc ids, kept so the payment page can clean up the cart on checkout),
`totalAmount`, `preferredDate`, `preferredTime`, `additionalNotes`, `promoCode`,
`status`, `paymentStatus`, `notifiedProvidersCount`, `notificationSentAt`,
`acceptedBy` + `acceptedByName/Phone/Email/ProfileImage/Rating`, `acceptedByDistance` (km to the
matched provider, set by `notifyUserOnAcceptance`; drives arrival time + transport fee), timestamps.

### `consultationRequests/{autoId}`
`userId`, `userName`, `userEmail`, `userProfileImage`, `expertiseType`, `category`,
`preferences {}`, `additionalNotes`, `status`, `paymentStatus`, `notifiedExpertsCount`,
`acceptedBy` + `acceptedBy*` (incl. bio/education/expertise/courses/consultations).

### `payments/{reference}` — **backend-write**
`userId`, `amount`, `status` (`pending`→`success`), `access_code`, `paystackResponse`, plus
service (`requestId`, `cartIds`, `orderId`) or consultation (`providerId`, `consultationId`,
`paymentType`, `bookingId`) fields. `reference` is the Paystack reference and the doc id.

### `orders/{autoId}` — **backend-write** (read/update by client or provider)
Unified order record. `bookingId`, `trackOrderId` (= own id, used for `/order/:id` realtime
tracking), `orderType` (`service` | `consultation` | `event` | `course`), `orderStatus`,
`paymentStatus`, `service {}`, user + provider snapshot fields, `dueDate`, `statusHistory {}`,
`paymentReference`, `rating`, `review`, timestamps.

### `chats/{chatId}` (+ `messages/{autoId}` subcollection)
1-to-1 conversation between a user and a provider/expert. `chatId` is the **sorted uid pair**
(`[uidA, uidB].sort().join('_')`) so it's deterministic/idempotent. Doc fields: `participants[]`
(the two uids), `lastMessage { text, senderId, createdAt }`, `updatedAt`, and per-user
`unread { [uid]: number }`. Optional context link: `relatedOrderId` / `relatedRequestId`.
Subcollection `messages/{autoId}`: `{ senderId, text, createdAt, readBy[] }`.
Client read/write is restricted to the two `participants` (see `firestore.rules`); the
`unread`/`lastMessage` roll-up is maintained by `notifyOnNewMessage`.

### Other collections
`events`, `bookings`, `verification` (KYC, owner/admin only), `wallets/{uid}` (**read-only**
client — balances mutated only by backend), `settings/{uid}`, `admins/{uid}`.

---

## Storage layout (`storage.rules`)
Each path is scoped to its owning user (`request.auth.uid == userId`):
`verification/{userId}/**`, `field-experts/{userId}/**`, `courses/{userId}/**`,
`consultations/{userId}/**`.

---

## Notifications (FCM)
- **Client:** `src/services/fcmServices.ts` — `requestNotificationPermission(uid)` obtains a
  token and saves it to `users/{uid}.fcmToken`; `listenToForegroundMessages()` handles
  in-app messages. Mounted from `DashboardHeader`.
- **Service worker:** `src/sw.ts` — one combined SW handling PWA precache/offline **and** FCM
  background messages.
- **Server:** `sendPushNotification(...)` in `functions/src/index.ts` sends to a stored token
  and **auto-deletes invalid/unregistered tokens**. Every request/accept/payment/status change
  fans out a push to the relevant party.

---

## Payments (Paystack)
- All Paystack calls happen **inside Cloud Functions** with `PAYSTACK_SECRET_KEY` (a Functions
  secret) — the key never reaches the client. Currency **NGN**, amounts sent in **kobo** (`×100`).
- **Callback safety:** the client passes `window.location.origin`; `resolveCallbackUrl()`
  validates it against an allowlist (`localhost` always + `ALLOWED_ORIGINS`/`APP_URL`) to prevent
  open redirects, then builds `{origin}/payment/callback`.
- `/payment/callback` (`src/payment/payment.tsx`) routes by reference prefix: `consultation_` →
  `verifyConsultationPayment`, everything else → `verifyPayment`. Verification is guarded against
  double-run (`hasVerified` ref + backend idempotency).

---

## `DEMO_MODE`
`functions/src/index.ts` has `const DEMO_MODE = true`, which compresses all timers for demos:
payment warning after **2 min**, expiry after **3 min**, faster scheduler cadences. **Set to
`false` for production** to restore the 20-/30-minute windows.

---

## Environments & deploy
- **Frontend:** Vercel SPA (`vercel.json` rewrites all paths to `index.html`). Build:
  `tsc -b && vite build`.
- **Backend:** `firebase deploy` for Functions, Firestore rules/indexes, Storage rules
  (project `eazybuka-v2`, Functions region `us-central1`).
- **Env:** frontend `.env` (Vite) for public config; Functions use `.env` + secrets
  (`PAYSTACK_SECRET_KEY`, `ALLOWED_ORIGINS`/`APP_URL`).

---

## Invariants (rules the code must keep)
- **Firebase is initialised once** in `src/config/firebase.ts`; always import `db`/`auth`/
  `functions`/`messaging` from there.
- **No secrets or privileged writes on the client.** Payment init/verify, order creation, and
  cross-user matching are Cloud Functions only. `orders`, `payments`, and `wallets` are
  backend-write.
- **Every Firestore read is scoped to the current user** except the deliberate cross-user reads
  matching relies on (see the `/users` warning in `firestore.rules`).
- **Matching is proximity + verification gated:** providers must be `verified`, within
  `MAX_DISTANCE_KM`, and offer the exact `serviceId → subcategoryId → subServiceId`. Experts must
  be `verified` + `offersConsultation` with matching `expertise`/`consultation.category`.
- **Realtime UX uses `onSnapshot`** on the request doc — never poll in a loop (the callable
  poll endpoint is only a fallback).
- **Payment verification must stay idempotent** — reuse the stored `orderId`/`bookingId`.
- **Brand accent is `#FFDB58`** (mustard). Prefer shared `components/ui` primitives over ad-hoc markup.
- **Prices are system-defined** (catalog price + fixed VAT + transport formula); never let a
  provider set the price on the user side.

---

## Not-yet-finalised areas
These exist in the UI but their logic/architecture is still being designed — treat as **draft**:

- **Dashboard / Home, Events, Courses, Wallet, Settings** — routes and pages exist; flows TBD.
- **Orders** — order docs are created and trackable, but the full lifecycle UI (tracking map,
  approval, ratings/reviews, event/course order variants) is incomplete.
- **Messaging & Calling** — approach now **decided** (Firestore chat + ZEGOCLOUD calling; see
  [Feature 3](#feature-3--messaging--calling-in-app-comms) above) but **not yet built**. The
  existing `message-expert.tsx` screen is UI-only; the `chats` collection, rules, chat hook/UI,
  `notifyOnNewMessage`, `getZegoToken`, and the ZEGOCLOUD Call Kit integration are all still to do.

### Known gaps / inconsistencies to reconcile (surfaced from the current code)
1. ~~**`paymentStatus` naming.**~~ ✅ Fixed (spec 0001). `book-service.tsx` now writes
   `paymentStatus:'unpaid'` (camelCase), matching every Cloud Function.
2. **Client vs function status values.** The client sets `status:'pending'` and listens for
   `accepted` / `no_providers_available`, which matches the functions — good. (The old dead
   `/profile/settings` redirect on missing location is ✅ fixed in spec 0001 — it now prompts in
   place on the booking page.)
3. **Security-rule doc-id assumption.** `firestore.rules` matches `serviceRequests/{userId}` and
   `cart/{userId}` as if the doc id were the user's uid, but the client creates them with
   `addDoc` (auto ids). Access still works through the `resource.data.userId` (`isDocOwner`)
   branch, but the `{userId}`/`isOwner` branch is dead and misleading — worth cleaning up.
4. **Events route typo.** `path={'event:id'}` in `App.tsx` should be `path={'event/:id'}`.
5. **`/users` over-exposure.** Read rules are all-or-nothing per doc, so matching reads expose
   every user field (email, precise GeoPoint) to any signed-in user. Recommended follow-up:
   split public provider fields into a `provider-profiles` collection.
6. ~~**Consultation "confirmed" status.**~~ Resolved — `verifyConsultationPayment` does flip
   `consultationRequests.status` to `confirmed` on successful payment, alongside creating the
   `orders/{id}` doc at `upcoming`.
```
