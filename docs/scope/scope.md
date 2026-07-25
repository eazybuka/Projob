# EasyBuka (Projob) — Scope

**Workflow:** Medium (Design → Build → Verify → Test)

> Coarse scope, seeded by /architect when spec 0001 was captured. Run `/scope` to reconcile this
> against the real app and enroll the rest of the built and planned features.

## At a glance

| Feature | Status |
|---|---|
| [Service match result page](#service-match-result-page) | in-progress |
| [Booking curfew (10 PM)](#booking-curfew-10-pm) | in-progress |

---

## Service match result page

**Intent:** Revamp the service provider matching experience into a dedicated full page that mirrors
the field expert match flow, so booking a service and finding an expert feel like one product.

**Done when:** A user who submits the service booking form watches for and is matched to a provider on
a dedicated `/services/match-result/:id` page (waiting, matched, no providers, error states), can pay
from a refresh safe summary, and the transport fee reflects the real distance to the matched provider.

- [x] Design it (spec): [0001](../specs/0001-service-match-result-page/index.md)
- [x] Build it: /develop service-match-result-page — code in `functions/src/index.ts`, `src/page/services/{service-match-result,payment-summary,book-service}.tsx`, `src/App.tsx`
  - [x] Record the match distance on the request, server side (accept Cloud Function `acceptedByDistance`), covers AC-8
  - [x] Load the payment summary by request id so it survives a refresh, covers AC-4
  - [x] Build the match result page: route, real time listening, matched provider view (identity, rating, distance and arrival time, services, contact, map), plus no providers and error states, covers AC-2, AC-3, AC-5, AC-6, AC-7
  - [x] Switch the booking form to the new route, remove the dialog, and fix the two flow bugs (`paymentStatus`, dead `/profile/settings` redirect), covers AC-1, AC-9
- [ ] Verify it: /check verify service-match-result-page
- [ ] Test it: /test service-match-result-page

---

## Booking curfew (10 PM)

**Intent:** Stop users scheduling paid work during the 10:00 PM to 6:00 AM curfew. Bookings run
6:00 AM to 10:00 PM: a service must start no earlier than 6:00 AM and finish by 10:00 PM (so the
provider is never kept out past curfew), and a physical field-expert consultation must start within
that window.

**Done when:** The service and consultation booking screens restrict the time to the 6:00 AM to
10:00 PM window (services by start + finish time, physical consultations by start time; online
consultations are unaffected; same-day past times are blocked), and the same rule is enforced
server-side so it cannot be bypassed.

> assumed decision (spec [0002](../specs/0002-booking-curfew/index.md)) — recorded by /develop, not yet
> ratified. Run `/architect booking-curfew` to ratify; the feature cannot be `done` until then.

- [x] Design it (spec, assumed): [0002](../specs/0002-booking-curfew/index.md)
- [x] Build it: /develop booking-curfew — code in `src/lib/curfew.ts`, `src/page/services/book-service.tsx`, `src/page/field-expert/book-consultation.tsx`, `functions/src/index.ts`, `firestore.rules`
  - [x] Shared curfew util + tests (`src/lib/curfew.ts`, finish-by / start-by / same-day past)
  - [x] Service booking: time bounds, helper text, submit guard, creation via new `createServiceRequest` callable
  - [x] Physical consultation: 10 PM start cutoff in the UI and in `initializeConsultationPayment`
  - [x] Lock `serviceRequests` creation to the backend in `firestore.rules`
- [ ] Verify it: /check verify booking-curfew
- [ ] Test it: /test booking-curfew
