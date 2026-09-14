# 0004 Rationale: consultation match, hours pricing, reviews

Decision record for [index.md](index.md). `/develop` skips this file.

## Context

The user side field expert flow exists but does not work end to end, and it does not bill the way the
product wants. Today a user opens a field (a `services-catalog` doc), sees a hardcoded Top Experts list
and hardcoded reviews, then a three step dialog gathers need / level / budget / session type / urgency
and creates a `consultationRequests` doc. An expert can accept, and the match result page shows the
matched expert. From there the product breaks:

- **The match result to booking handoff is broken.** `consultation-match-result.tsx` navigates to
  `book-consultation?providerId=…&requestId=…`, but `book-consultation.tsx` reads `providerId` and
  `consultationId` (never sent). So the booking page always renders "Consultation not found" and no
  consultation can ever be paid for.
- **Pricing is fixed, not time based.** The booking page charges `consultation.price`, a fixed price
  from the expert's predefined `consultations[]` offering. Nothing captures or bills by hours. The
  product wants hours times a rate, and `AGENTS.md` says prices are system defined, never provider set
  on the user side.
- **Top experts and reviews are hardcoded** (`MOCK_EXPERTS`, `MOCK_REVIEWS`) with no data source behind
  them. There is no consultation review flow anywhere: `submitReview` only handles service orders and
  aggregates into `users` and `services-catalog`; consultation orders never become reviewable, and
  `field-experts` has no rating aggregate.
- **Behind the scenes crons are not at parity with services.** Services have a payment timeout enforcer
  (reminders then cancel), a request auto expirer, a provider reminder, and an auto approve safety net.
  Consultations have only `notifyUserNoFieldExperts`, on a 2 minute timer that mismatches the 30 minute
  `expiresAt` on `incomingConsultations`, and `consultation-match-result.tsx` has no client safety
  timeout, so a pending request can spin forever.
- **`verifyConsultationPayment` is coupled to the old model** and (known gap 5) never flips
  `consultationRequests.status` to `confirmed`; it looks up a specific `consultationId` in
  `field-experts.consultations[]` and throws if absent, which cannot hold under a match plus hours
  model where no single offering is chosen.

The consequence of not deciding: the flow stays unshippable, and any partial fix (for example only
fixing the handoff) would bake in the fixed price model the product is moving away from.

## Options considered

### Option 1: Fix in place, keep fixed price offerings

Fix only the broken handoff (pass a real `consultationId`) and keep charging the offering's fixed
`consultation.price`. Wire top experts and reviews to whatever data exists.

**Pros**:
- Smallest change; touches one navigation call and the booking page.
- No pricing rework, no new review lifecycle.

**Cons**:
- Contradicts the product ask (bill by hours) and the `AGENTS.md` system priced rule (the offering
  price is provider set).
- Leaves two conflicting entry models (browse an offering vs match an expert) half wired together.
- Still no real review data, so top experts and reviews stay fake or empty.

### Option 2: Replace with the strangler pattern, unify on match plus hours pricing

Keep the match based path, retire the fixed price offering path from the user side, and add: a system
rate per field on `services-catalog`, hours captured in the dialog and billed server side, cron parity
with services, and a time based review lifecycle feeding live top experts and reviews. Ship as ordered
slices behind the existing routes.

**Pros**:
- Delivers exactly what the product asked (hours pricing, real reviews, service parity) and honors the
  system priced rule.
- One coherent flow instead of two half wired ones.
- Reuses the proven service patterns (server side amount, idempotent verify, timeout crons, aggregated
  ratings), so little is invented.

**Cons**:
- Larger blast radius: four callables, two triggers, a new cron, rules, indexes, five screens.
- Time based review unlock is a proxy for "the session happened".

### Option 3: Full lifecycle parity (expert reports completion)

Like Option 2 but add an `updateConsultationStatus` callable so the expert app marks a session complete,
plus an auto approve net, before a review is allowed.

**Pros**:
- Most accurate; a review only after a real completion.

**Cons**:
- Depends on the separate expert app calling a new callable that does not exist yet; it would block the
  user side feature on another codebase.
- More surface for little near term gain over a time based unlock.

## Rationale

Option 2 is chosen. The forces from Context that decide it: the product wants time based billing and the
`AGENTS.md` rule forbids provider set prices on the user side, which rules out Option 1's fixed offering
price; a single system rate per field on `services-catalog` satisfies both and matches how services are
already system priced. The review lifecycle is time based (Option 2) rather than completion reported
(Option 3) because the expert app is a separate codebase and this feature must ship on the user side
without waiting on it; the tradeoff (a user could rate a no show) is small and explicitly revisitable
(index Follow-up). The strangler framing (rework in place, slice by slice, behind the existing routes)
is the standard safe path for a live flow and lets each slice be verified before the next.

The engineer set the four load bearing calls up front: system rate per field, time based review unlock,
top experts by this field then global fallback, and dropping the old fixed price model. This spec builds
on those.

## Current state diagnosis (as built, 2026-07-29)

- Entry: `src/page/field-expert/field-expert.tsx` lists `services-catalog` as "field experts".
- Field page: `src/page/field-expert/field-expert-details.tsx` — hardcoded `MOCK_EXPERTS` (line ~72),
  `MOCK_REVIEWS` (~78); `MatchModal` collects need/level/budget/sessionType/urgency;
  `createConsultationRequest` sends `expertiseType = serviceName` and those preferences.
- Match: `src/page/field-expert/consultation-match-result.tsx` — `onSnapshot` on
  `consultationRequests/{id}`; no client safety timeout; "Book Consultation" navigates with
  `providerId` + `requestId`.
- Book: `src/page/field-expert/book-consultation.tsx` — reads `providerId` + `consultationId` (the
  missing param), fetches `field-experts/{providerId}.consultations`, charges `consultation.price`.
- Backend `functions/src/index.ts`: `createConsultationRequest`, `notifyNearbyFieldExperts`,
  `notifyUserOnExpertAcceptance`, `initializeConsultationPayment` (takes providerId + consultationId),
  `verifyConsultationPayment` (looks up `consultations[]`, never sets request `confirmed`),
  `notifyUserNoFieldExperts` (only consultation cron). Service reference patterns to mirror:
  `enforcePaymentTimeout`, `verifyPayment` (idempotent order create), `submitReview` (transactional
  aggregate).
- Rules: `firestore.rules` — `consultationRequests` allow client create + any signed in read (unhardened
  vs `serviceRequests`); no `consultationReviews` block yet.
- Pricing reference: `src/page/services/payment-summary.tsx` — `VAT_PERCENTAGE = 0.075`, transport base
  and per km (transport does not apply to consultations).

## References

Grounded entirely in this repo (no external sources): `AGENTS.md` (system defined prices, camelCase
status machines, backend only money writes), spec 0002 (booking curfew), spec 0003 (order tracking and
reviews patterns), and the service flow code cited above. References level for this spec: none.
