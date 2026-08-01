# 0004. Field expert consultations: match, hours pricing, reviews

**Date**: 2026-07-29
**Status**: In Progress

## Summary

Rework the user side field expert flow so it actually completes and bills by time. A user picks a
field, sees real top experts and real client reviews, then opens a three step dialog that asks why
they need help, their experience and how many hours they need, and their preferred session type. An
expert is matched (with the same behind the scenes crons as the service flow, including a "no expert
available" outcome), the user pays hours times a system set rate for that field plus VAT, the payment
is verified, and the booking shows under Orders like a service does. After the session time passes the
user can rate the expert, and those ratings feed the top experts list and the reviews. This replaces
the old fixed price "browse a consultation offering" model, which was broken end to end (the match
result handed the wrong parameters to the booking page, so no consultation could ever be paid for).

## Requirements

**User stories**:
- As a user, I want to tell an expert why I need help, my experience, and how many hours I need, so I
  am matched well and charged for the time I actually book.
- As a user, I want to see the real top rated experts for a field and what past clients said, so I
  can trust the match before I request one.
- As a user, I want the same reliable match, pay, and track experience as a service booking, so
  consultations feel like one product.
- As a user, I want to rate my expert after the session, so my feedback helps others.

**Acceptance criteria** (the contract):
- **AC-1**: The "find an expert" dialog collects, in order: (1) why they need the consultation
  (free text or preset reason), (2) their experience level and the number of hours needed, (3)
  preferred session type only (online or physical). Hours is required and bounded to
  `MIN_HOURS`..`MAX_HOURS` (1 to 8); the dialog cannot be submitted otherwise.
- **AC-2**: The amount charged is computed on the server as `hours × ratePerHour × (1 + VAT)`. The
  client never sets the price; a client supplied amount is ignored and the server recomputes from the
  stored request.
- **AC-3**: `ratePerHour` is the field's system rate, read from `services-catalog/{fieldId}.consultationRatePerHour`;
  when that field is absent the server uses `DEFAULT_CONSULTATION_RATE`. The field page shows it as
  "from ₦X/hour". No provider sets this on the user side.
- **AC-4**: Top Experts on a field page are real verified experts who offer consultations, ranked by
  rating then review count, matching that field, falling back to global top rated when the field has
  too few. No hardcoded experts remain.
- **AC-5**: "What clients say" shows real consultation reviews for that field, most recent first, with
  an empty state when there are none. No hardcoded reviews remain.
- **AC-6**: After an expert accepts, the user completes the flow end to end: match result → book
  (date, time, session type, hours) → Paystack → verified → the booking appears under Orders →
  Consultations. The match result to booking handoff passes `requestId` and the booking page loads the
  accepted request from it (fixes the current broken `consultationId` handoff).
- **AC-7**: On successful payment `consultationRequests.status` becomes `confirmed` and `paymentStatus`
  becomes `paid`, and one consultation order is created. Repeat verification of the same reference is
  idempotent (returns the same booking, creates no duplicate).
- **AC-8**: If no expert accepts within the window, the user is told "no expert available" via push and
  an on screen state, with a client side safety timeout so the page never spins forever; the request
  ends `no_experts_available`. Mirrors the service flow.
- **AC-9**: If the user does not pay within the window after acceptance, background schedulers send
  reminders then cancel the request and release the expert, notifying both sides (parity with the
  service `enforcePaymentTimeout`).
- **AC-10**: After the session end time passes (preferred date and time plus booked hours), the user can
  rate the expert once (1 to 5 stars plus an optional comment) from the consultation order page. The
  rating aggregates into the expert's rating and shows in Top Experts and reviews.
- **AC-11**: Physical consultations still honor the 10 PM curfew (must start by 10 PM), enforced on the
  server; online consultations are unrestricted (preserves spec 0002).
- **AC-12**: `consultationRequests` are created only by the backend callable and readable only by their
  owner. `consultationReviews` are readable by any signed in user but writable only by the backend.

## Decision

**Chosen option**: Option 2: Replace with the strangler pattern, unify on match plus hours pricing.

Rework the existing consultation flow in place, slice by slice: keep the match based path (dialog →
`createConsultationRequest` → expert accepts → book → pay → order), rip out the fixed price
`consultations[]` offering path that the user flow half used, and add time based pricing, cron parity,
and a review lifecycle. The system hourly rate lives on the field's `services-catalog` doc; reviews
unlock on time (no dependency on the separate expert app); top experts and reviews read live
aggregates.

**Implementation skills**: `firebase-security-rules-auditor` (`firebase/agent-skills`, `.agents/skills/firebase-security-rules-auditor/`) · `shadcn` (`shadcn/ui`, `.agents/skills/shadcn/`)

## Rationale

Reasoning, options weighed, and the current state diagnosis: see [rationale.md](rationale.md).

## Feature design

**Data model** (target; new and changed fields only):

- `services-catalog/{fieldId}` (existing) — add:
  - `consultationRatePerHour: number | absent` — system set naira per hour for this field. Absent → server uses `DEFAULT_CONSULTATION_RATE`.

- `consultationRequests/{requestId}` (existing) — the match request; new/changed:
  - `fieldId: string` — the services-catalog doc id (needed to resolve the rate).
  - `preferences: { reason: string; experience: string; hours: number; sessionType: "online" | "physical" }` — the new dialog answers (replaces need/level/budget/urgency).
  - `ratePerHour: number` — resolved server side at create time (snapshot).
  - `quotedSubtotal: number`, `quotedVat: number`, `quotedAmount: number` — server computed at create time; `quotedAmount` is rounded to the nearest whole naira exactly once here and is authoritative for payment. Every later step reads this stored integer; nothing recomputes and re-rounds.
  - `acceptedAt: Timestamp`, `paymentReminderCount: number` — added on acceptance, for the timeout cron.
  - status vocabulary unchanged: `pending → accepted → confirmed | no_experts_available | cancelled | error`.

- `users/{expertId}/incomingConsultations/{requestId}` (existing) — unchanged shape; already carries `preferences` and a 30 minute `expiresAt`.

- `orders/{orderId}` with `orderType: "consultation"` (existing) — new/changed:
  - `hours: number`, `ratePerHour: number`, `subtotal: number`, `vat: number`, `totalAmount: number`.
  - `sessionType: "online" | "physical"`.
  - `sessionEndsAt: Timestamp` — `preferredDate + preferredTime + hours`; drives the review unlock.
  - `rating: number | null`, `review: string | null`, `ratedAt: Timestamp | null`.
  - `orderStatus: "upcoming"` (consultations keep the light lifecycle; no en route / live tracking).

- `consultationReviews/{orderId}` (NEW, one per order):
  - `orderId, userId, expertId, expertiseType (field serviceName), rating (1..5), comment, userName, createdAt`.

- `field-experts/{expertId}` (existing) — add aggregates written only by `submitConsultationReview`:
  - `ratingSum: number`, `ratingCount: number`, `rating: number` (= sum / count).

**State transitions**:
- `consultationRequests`: `pending → accepted` (expert accepts) `→ confirmed` (payment verified) | `→ cancelled` (payment timeout) | `→ no_experts_available` (no accept in window) | `→ error`.
- consultation order: `upcoming` only. Review is unlocked by time (`now ≥ sessionEndsAt`), not a status change.

**API surface** (all callables `us-central1`; triggers noted):

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `createConsultationRequest` (modify) | callable | `fieldId`, `expertiseType`, `preferences{reason,experience,hours,sessionType}`, user fields | `{success, requestId}` | signed in | hours out of range, missing field |
| `notifyNearbyFieldExperts` (trigger, **modify**) | onCreate | `consultationRequests/{id}` | writes incomingConsultations, status | Admin | — |
| `notifyUserOnExpertAcceptance` (trigger, modify) | onUpdate | incomingConsultations status pending→accepted | stamps `acceptedAt`, `paymentReminderCount:0`, acceptedBy*; **only if request still `pending`** | Admin | — |
| `initializeConsultationPayment` (modify) | callable | `requestId`, `email`, `origin`, `metadata{preferredDate,preferredTime,sessionType,address,contactNumber}` (no `amount`) | `{success, authorization_url, reference}` | owner of request | request not accepted, curfew, not owner |
| `verifyConsultationPayment` (modify) | callable | `reference` | `{success, bookingId}` | signed in | verify failed, request missing |
| `enforceConsultationPaymentTimeout` (NEW) | schedule | — | reminders, cancel, release expert | Admin | — |
| `notifyUserNoFieldExperts` (keep) | schedule | — | notifies user, sets no_experts_available | Admin | — |
| `submitConsultationReview` (NEW) | callable | `orderId`, `rating`, `comment` | `{success}` | order's client, after `sessionEndsAt`, once | too early, already rated, not owner |

**Value sourcing**:
| Action | Value produced / displayed | Source |
|---|---|---|
| createConsultationRequest | `ratePerHour` | `services-catalog/{fieldId}.consultationRatePerHour`, else `DEFAULT_CONSULTATION_RATE` constant |
| createConsultationRequest | `hours` | dialog input (`preferences.hours`), validated `MIN_HOURS`..`MAX_HOURS` |
| createConsultationRequest | `quotedAmount` | derived: `hours × ratePerHour × (1 + VAT_PERCENTAGE)` |
| field-expert-details | "from ₦X/hour" | `services-catalog/{fieldId}.consultationRatePerHour` (or default) |
| field-expert-details | Top Experts list | bounded query `field-experts` where `verified==true && offersConsultation==true`, `orderBy(rating desc)`, `limit(20)`; filter expertise==field + sort tiebreak by `ratingCount` in code; global fallback when fewer than `MIN_FIELD_EXPERTS` match |
| field-expert-details | reviews list | `consultationReviews` where `expertiseType == field.serviceName`, order `createdAt` desc |
| initializeConsultationPayment | amount charged | read from `consultationRequests/{requestId}.quotedAmount` (the rounded integer set at create); the client sends no amount, any injected amount is ignored |
| verifyConsultationPayment | `sessionEndsAt` | derived: `preferredDate + preferredTime + hours` (WAT) |
| verifyConsultationPayment | order money fields | `consultationRequests` quote snapshot (`hours`, `ratePerHour`, `quotedSubtotal`, `quotedVat`, `quotedAmount`) |
| submitConsultationReview | review unlocked? | `now ≥ order.sessionEndsAt` |
| submitConsultationReview | expert `rating` | derived: `ratingSum / ratingCount` in a transaction |

**Key invariants**:
- Price is never client authored. `initializeConsultationPayment` reads the stored `quotedAmount`; the client sends no amount and any injected one is discarded.
- `quotedAmount` is rounded to the nearest naira exactly once, at create time; Paystack kobo and the order total both derive from that one integer (no independent re rounding).
- One consultation order per request AND per verified payment reference: `verifyConsultationPayment` returns the existing booking if the request is already `confirmed` (request level guard) or the payment doc already carries a `bookingId` (reference level guard). A second `initializeConsultationPayment` on an already confirmed request cannot yield a second order.
- One review per consultation order (`consultationReviews` doc id = orderId; the order stamps `rating` and a transaction blocks a second write).
- A late acceptance never resurrects a resolved request: `notifyUserOnExpertAcceptance` writes `accepted` only if the request is still `pending`. A request that any expert accepted or that is confirmed is never auto cancelled by the no expert sweep.
- The match window is one shared constant (`MATCH_WINDOW_MS`) used by both the `incomingConsultations` `expiresAt` and the no experts sweep, so the two never disagree.
- Physical consultations must start by 10 PM (server enforced); online unrestricted.

**Security model**:
- `consultationRequests`: create backend only (the callable, Admin SDK); read/update/delete owner only (`isDocOwner`). Mirrors the hardened `serviceRequests`.
- `consultationReviews`: read for any signed in user (they render on public field pages); writes backend only (`submitConsultationReview` via Admin SDK), so a client cannot forge a review or rating.
- `orders` stay backend write only (existing rule).
- `field-experts` read stays open (top experts need it); rating aggregates are written by the Admin SDK.

**Configuration required**:
- No new secrets. New server constants in `functions/src/index.ts`: `DEFAULT_CONSULTATION_RATE` (naira/hour), `CONSULTATION_VAT` (reuse 0.075), `MIN_HOURS`, `MAX_HOURS`, `MATCH_WINDOW_MS` (shared by the expiry and the no experts sweep). Mirror `VAT_PERCENTAGE`, `MIN_HOURS`, `MAX_HOURS`, and `MIN_FIELD_EXPERTS` (top experts fallback threshold, e.g. 3) on the client (a small shared module, e.g. `src/lib/consultation-pricing.ts`).
- New composite Firestore indexes (see Build plan step 7): `consultationRequests(status, paymentStatus, acceptedAt)` for the timeout cron; `field-experts(verified, offersConsultation, rating desc)` for the bounded top experts query; `consultationReviews(expertiseType, createdAt desc)` for the reviews list.

**Critical test scenarios**:
- Happy path: pick field → dialog (reason, experience, 3 hours, online) → matched → book → pay ₦(3 × rate × 1.075) → verified → booking under Orders → Consultations, verifies **AC-1, AC-2, AC-6, AC-7**.
- Rate source: field with `consultationRatePerHour` set uses it; field without it uses `DEFAULT_CONSULTATION_RATE`, verifies **AC-3**.
- Price tamper: client injects a smaller amount; server ignores it and charges the stored `quotedAmount`, verifies **AC-2**.
- Double init: the user calls `initializeConsultationPayment` twice (two tabs) and pays both references; only one order is created (request level guard), verifies **AC-7**.
- Late accept: an expert accepts after the request already became `no_experts_available`; the request is not resurrected, verifies **AC-8**.
- No expert: no acceptance in the window → push + on screen "no expert available" + safety timeout, request `no_experts_available`, verifies **AC-8**.
- Payment timeout: accepted but unpaid past the window → reminders then cancel + expert released + both notified, verifies **AC-9**.
- Review unlock: before `sessionEndsAt` the review action is blocked; after it, one review submits and updates the expert rating; a second submit is rejected, verifies **AC-10**.
- Curfew: a physical consultation set after 10 PM is rejected server side; the same time online is accepted, verifies **AC-11**.
- Rules: a non owner cannot read someone else's `consultationRequests`; a client cannot write `consultationReviews`, verifies **AC-12**.

## Build plan

Ordered as a tracer bullet: first make one working end to end thread (dialog → match → book → pay →
order) on the new hours pricing, because that path is currently broken; then thicken with the crons
and the review lifecycle; then the discovery surfaces (top experts, reviews) that depend on review
data existing. No build approach is recorded in `AGENTS.md`/scope (assumed end to end slices).

1. Add the pricing module and rate field: server constants (`DEFAULT_CONSULTATION_RATE`, VAT, hour
   bounds) and a client mirror (`src/lib/consultation-pricing.ts`); document `consultationRatePerHour`
   on `services-catalog`. Satisfies **AC-2, AC-3**.
2. Redesign the dialog in `field-expert-details.tsx`: three steps (reason; experience + hours; session
   type), hours bounded, and pass `fieldId` + new `preferences` to `createConsultationRequest`. Show
   "from ₦X/hour". Satisfies **AC-1, AC-3**.
3. Modify `createConsultationRequest`: resolve `ratePerHour` from the field, validate hours, store the
   quote snapshot (`ratePerHour`, `quotedSubtotal/Vat/Amount` with `quotedAmount` rounded to the nearest
   naira once, `fieldId`, new `preferences`). Also modify `notifyNearbyFieldExperts`: remove the
   `consultations[].category` gate (`functions/src/index.ts` ~1966-1973) so matching is driven by
   `expertise[]` + `offersConsultation` only, matching the top experts source of truth. Satisfies
   **AC-2, AC-4**.
4. Fix the handoff and booking: `consultation-match-result.tsx` navigates with `requestId` only and
   adds a client safety timeout; rebuild `book-consultation.tsx` to load the accepted request by
   `requestId`, show the matched expert and the quoted hours **read only** (the expert accepted these
   hours; changing them is out of scope), keep date/time/session type/address/contact, and call
   `initializeConsultationPayment({requestId, ...})` with no amount. Modify
   `initializeConsultationPayment` to load the request, verify ownership + accepted, read the stored
   `quotedAmount`, keep the curfew. Satisfies **AC-6, AC-8, AC-11**.
5. Modify `verifyConsultationPayment`: load request + expert (drop the `consultations[]` lookup); if the
   request is already `confirmed` return the existing booking (request level idempotency), else flip the
   request to `confirmed`/`paid`, create the consultation order with hours/rate/subtotal/vat/total and
   `sessionEndsAt`, keep the reference level `bookingId` guard, notify the expert. Satisfies
   **AC-6, AC-7, AC-11**.
6. Add `enforceConsultationPaymentTimeout` (reminders → cancel → release expert → notify both), mirror
   of `enforcePaymentTimeout`; guard `notifyUserOnExpertAcceptance` to write `accepted` only when the
   request is still `pending`; share one `MATCH_WINDOW_MS` between the `incomingConsultations` `expiresAt`
   and the `notifyUserNoFieldExperts` sweep. Satisfies **AC-9, AC-8**.
7. Add the Firestore indexes for the timeout cron, the bounded top experts query, and the reviews query.
   Satisfies **AC-9, AC-4, AC-5**.
8. Review lifecycle: rebuild the consultation order page (`src/page/order/consultation details.tsx`)
   to load the real order, show status/session/hours/total, and after `sessionEndsAt` show a rate
   prompt calling the new `submitConsultationReview`; fix its breadcrumb to `/order`. Satisfies
   **AC-10**.
9. Wire Top Experts and reviews in `field-expert-details.tsx` to live data: the bounded `field-experts`
   query (limit 20, ordered by rating) filtered to the field with a global fallback when fewer than
   `MIN_FIELD_EXPERTS` match, and the reviews list + empty state; remove `MOCK_EXPERTS`/`MOCK_REVIEWS`.
   Satisfies **AC-4, AC-5**.
10. Harden `firestore.rules`: `consultationRequests` create backend only + owner only read; add
    `consultationReviews` (signed in read, backend only write). Remove the now unused
    `use-get-consultation.tsx` browse hook. Satisfies **AC-12**.

## Consequences

**Positive**:
- The consultation flow actually completes for the first time (the match → book → pay handoff is fixed).
- Billing reflects booked time and stays system controlled, honoring the "prices are system defined" rule.
- Consultations reach parity with services: real reviews, real top experts, and the same behind the
  scenes reliability (timeouts, no expert, reminders).

**Negative / tradeoffs**:
- Time based review unlock is a proxy for "the session happened"; a user can rate even if the expert
  no showed (mitigated later if the expert app reports completion). Chosen for zero cross app dependency.
- A single system rate per field ignores expert seniority; a stronger expert earns the same per hour.
  Accepted for now; a per expert or per tier rate is a future decision.
- Rework touches four callables, two triggers, one new cron, rules, indexes, and five screens; it must
  ship as ordered slices, not one drop.

**Neutral**:
- The old fixed price `consultations[]` browse model is retired from the user side; the expert app may
  still own that data, but the user flow no longer reads it for pricing.
- Consultations deliberately skip live location and the full order state machine that services use.

## Migration plan

**Strategy**: feature-flagged by slice order (strangler); no live data backfill.
**Phases**:
1. Deploy the backend changes (constants, `createConsultationRequest`, `initializeConsultationPayment`,
   `verifyConsultationPayment`, the new cron) and the rules + indexes. These are backward tolerant: the
   modified callables read the new request fields, and no old consultation booking depends on them.
2. Ship the client (dialog, match result, booking, order page, top experts, reviews). Until this ships,
   the old broken booking path is simply replaced route for route.
3. Author `consultationRatePerHour` per field in the admin/expert tooling. Until set, the server default
   applies, so pricing works from phase 1.
**Rollback**: revert the client deploy to restore the prior screens; the backend changes are additive
(new fields, new cron, hardened rules) and safe to leave, except the rules hardening, which reverts with
the previous `firestore.rules`. No data cleanup needed (no backfill ran).
**Risks**: the rules hardening on `consultationRequests` (owner only read, backend only create) could
block a client path that still writes directly; confirm no client create remains before deploying phase
1 rules. A field left without `consultationRatePerHour` silently bills the default; phase 3 closes that.

## Follow-up

- [ ] Decide whether the expert app should report real session completion (would replace the time based
      review unlock and enable a true `completed` state).
- [ ] Decide a per expert or per tier consultation rate if a single field rate proves too blunt.
- [ ] Unrelated pre existing bug: `App.tsx` events route is `event:id` (should be `event/:id`); not in
      this scope (see known gaps).
- [ ] `consultationRatePerHour` is authored in the admin/expert tooling, not this repo; confirm who sets
      it per field before launch.
- [ ] **In-app chat + call/video (post-0004 add-on, see `prompts/consultation-chat.md`).** Cross-app
      contract for the expert app to implement the mirror side: the thread is `conversations/{requestId}`
      (`conversationId == the consultation requestId`), `participants: [userId, expertId]`. Messages live
      at `conversations/{requestId}/messages/{id}` with `{ senderId, senderRole: "user"|"expert", text,
      createdAt }`; the expert writes with `senderRole: "expert"` and `senderId == expertUid`. Typing
      presence is `conversations/{requestId}/typing/{uid}` (`{ isTyping, updatedAt }`, a participant writes
      only their own doc). `lastMessage`/`lastMessageAt` on the parent are maintained by the backend
      trigger `onConsultationMessageCreated`, which also FCM-pushes the recipient. Voice/video is
      **Stream Video** (`@stream-io/video-react-sdk`): both apps join call type `default`, id
      `consult-{requestId}`. Each app mints its own user token server-side (this app: the
      `getStreamVideoToken` callable, secrets `STREAM_API_KEY`/`STREAM_API_SECRET`); the expert app must
      mint an expert-uid token the same way. The user-side call launches only from the paid consultation
      order page, is capped to the order's booked `hours` (countdown auto-ends the call), and redirects to
      the consultation details page afterward.

## Rationale pointer

Full context, options, and the current state diagnosis live in [rationale.md](rationale.md).
