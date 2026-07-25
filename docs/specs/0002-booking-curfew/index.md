# 0002 · Booking curfew (10 PM)

**Status**: Assumed
**Date**: 2026-07-25
**Authorized by**: eazybuka, during /develop

## Owed decision
How late users may schedule paid work, and how that limit is computed and enforced across the two
booking flows (on demand services and field expert consultations).

## Assumption built on
A fixed curfew from 10:00 PM to 6:00 AM in Africa/Lagos wall clock, so bookings are only allowed in
the 6:00 AM to 10:00 PM window (both ends inclusive).

- **Services:** the start must be at or after 06:00, and the provider must finish by 22:00, so the
  latest allowed start is `22:00 minus the total duration of the basket`.
- **Physical consultations:** start must be between 06:00 and 22:00 (the consultation model has no
  duration).
- **Online consultations:** unrestricted.
- For same day bookings, times already in the past are also blocked.
- **Enforcement is client plus server.** Service creation moves off the client into a new
  `createServiceRequest` callable that stamps the owner, recomputes duration, and rejects curfew
  breaches before the request doc exists; `serviceRequests` client create is removed from the
  Firestore rules (backend only, like `orders`). The consultation check lives in the existing
  `initializeConsultationPayment` callable and throws before Paystack is touched.
- The curfew hour is hard coded to 22:00 for now (a later change could move it to Remote Config).

## Code area
- `src/lib/curfew.ts` (shared client util) and `src/lib/curfew.test.ts`
- `src/page/services/book-service.tsx`, `src/page/services/book-service.test.tsx`
- `src/page/field-expert/book-consultation.tsx`
- `functions/src/index.ts` (new `createServiceRequest` callable; curfew guard in
  `initializeConsultationPayment`; shared curfew helpers)
- `firestore.rules` (removed client create on `serviceRequests`)
- `functions/AGENTS.md` (lists the new callable)

## Requirements
- A service booking that starts before 06:00, or whose end time would pass 22:00, cannot be created
  (blocked in the UI and rejected by the callable on a bypass).
- A physical consultation cannot start before 06:00 or after 22:00 (blocked in the UI and thrown by
  the callable on a bypass); an online consultation is unaffected.
- Same day bookings cannot pick a time already in the past.
- Full build plan and rationale: `prompts/curfew-booking-time-restriction.md`.

## Ratify
This decision was recorded by /develop, not deliberated in /architect. Run
`/architect booking-curfew` to deliberate and ratify it. The feature cannot be marked `done` until
then.
