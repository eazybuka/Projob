# 0004 Verify: consultation match, hours pricing, reviews

Manual and check steps for [index.md](index.md). Each maps to an acceptance criterion. `DEMO_MODE`
in `functions/src/index.ts` compresses the timeout windows for local runs; set it true when checking
AC-9.

## Gates

- `npm run build` (root) passes (tsc + vite).
- `cd functions && npm run build` passes.
- `firebase deploy --only firestore:rules,firestore:indexes` succeeds (rules + new indexes).

## Steps

1. **Dialog shape (AC-1)**: open a field, click Find Expert. Step 1 asks why you need the consultation;
   step 2 asks experience and number of hours; step 3 asks session type only. Submit is blocked with
   hours empty, 0, or above 8.
2. **Rate source + display (AC-3)**: set `consultationRatePerHour` on one `services-catalog` doc, leave
   another unset. The set field shows "from ₦<rate>/hour"; the unset field shows
   "from ₦<DEFAULT_CONSULTATION_RATE>/hour".
3. **Server priced (AC-2)**: complete a request for 3 hours; on the booking page the total is
   `3 × rate × 1.075` (rounded to the nearest naira). The client sends no `amount`; using dev tools,
   inject one into the `initializeConsultationPayment` call and confirm the Paystack amount is still the
   server computed total read from the stored request.
4. **End to end (AC-6, AC-7)**: as a second signed in expert account (verified, offersConsultation,
   matching expertise), accept the request. As the user: match result → Book → pick date, time, session
   type, hours → pay on Paystack (test card) → callback verifies → `consultationRequests` is
   `confirmed`/`paid`, one consultation order exists, and it shows under Orders → Consultations. Re run
   the callback with the same reference: same booking, no duplicate order.
5. **No expert (AC-8)**: create a request in a field no expert matches. Within the window the match page
   shows "no expert available" (and a push arrives); the client safety timeout also resolves the page;
   the request ends `no_experts_available`.
6. **Payment timeout (AC-9)**: with `DEMO_MODE = true`, accept a request and do not pay. Confirm a
   reminder push, then a second, then the request is `cancelled`, the expert's `incomingConsultations`
   copy is released, and both sides are notified.
7. **Review unlock (AC-10)**: on a confirmed consultation order, before `sessionEndsAt` the rate prompt
   is hidden/blocked. After `sessionEndsAt` (set a near past date/time to test), submit 1..5 stars +
   comment once; the expert's `field-experts.rating` updates. A second submit is rejected.
8. **Curfew (AC-11)**: try to book a physical consultation starting after 10 PM → rejected server side.
   The same time as online → accepted.
9. **Top experts + reviews (AC-4, AC-5)**: the field page shows real verified experts ranked by rating
   (field first, global fallback when few), and real reviews for the field, most recent first, with an
   empty state when none. No mock data remains in `field-expert-details.tsx`.
10. **Rules (AC-12)**: signed in as user A, attempt to read user B's `consultationRequests` doc →
    denied. Attempt a direct client write to `consultationReviews` → denied. Reads of
    `consultationReviews` succeed.
