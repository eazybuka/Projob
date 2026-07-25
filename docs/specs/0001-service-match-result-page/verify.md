# Verify: service-match-result-page · spec 0001 · updated 2026-07-25
_Steps derived from spec 0001 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

## UI / manual
- [ ] From a service, add sub-services to the cart, open `/services/book-service?cartIds=…`, set the map pin, fill date/time/address/phone, submit → a `serviceRequests` doc is created and the app navigates to `/services/match-result/:id`; no dialog appears → AC-1
- [ ] On the match page while the request is `pending` (nobody accepted yet) → the waiting/searching state shows → AC-2
- [ ] Have a provider accept (or set the request to `status:"accepted"` with `acceptedBy*` in Firestore) → the matched view shows: name, avatar, verified badge, rating + review count, distance + rough arrival time, the sub-services with prices and total, contact (phone/email), and a map with a provider pin and the user's pin → AC-3
- [ ] Click **Proceed to Payment** → lands on `/services/payment-summary?requestId=:id`; the summary shows the provider, services, and a transport fee of `1000 + acceptedByDistance × 50` (+7.5% VAT) → AC-4
- [ ] On the payment page, hit browser refresh → the page reloads from the request id and still shows the same summary (no bounce back to `/services`) → AC-4, AC-7
- [ ] Set the request to `status:"no_providers_available"` (or leave it `pending` past the 3-minute safety timeout) → the "no providers" state shows with **Try Again** and **Go Back**; Try Again returns to `/services/book-service?cartIds=…` with the same cart → AC-5
- [ ] Open `/services/match-result/does-not-exist` (bad id) → the error state shows with a **Go Back** button → AC-6
- [ ] Navigate away from the match page while waiting → the `onSnapshot` listener is torn down (no console warnings about updates on an unmounted component); re-open an already-`accepted` request → the matched view renders immediately, no stuck spinner → AC-7
- [ ] On the booking page with no location set, submit → an in-place toast asks to set the location on the map; the app does NOT navigate to `/profile/settings` → AC-9

## Data / Firestore
- [ ] After a provider accepts, inspect `serviceRequests/{id}` → it has `acceptedByDistance` (km, a number) written by `notifyUserOnAcceptance`, matching the accepted booking's `distance` → AC-8
- [ ] After booking submit, inspect the new `serviceRequests/{id}` → `paymentStatus === "unpaid"` (camelCase; there is no `payment_status` field) and `cartIds` holds the cart doc ids → AC-9
- [ ] Value sourcing — provider identity: the matched view's name/phone/email/photo/rating equal `serviceRequests.acceptedBy*` (not re-fetched differently) → AC-3
- [ ] Value sourcing — distance vs fee: the distance shown on the match page and the distance used in the payment transport fee are the SAME `acceptedByDistance`; edit `acceptedByDistance` to a new value and confirm both the arrival estimate and the fee move together → AC-3, AC-4, AC-8
- [ ] Value sourcing — arrival time: shown minutes ≈ `round(acceptedByDistance / 25 × 60)`; a larger distance yields a larger estimate → AC-3
- [ ] Value sourcing — review count: matched view review count equals `users/{acceptedBy}.reviewsCount` (0 when the field is absent) → AC-3
- [ ] Value sourcing — map markers: provider pin from `users/{acceptedBy}.location`, user pin from `serviceRequests.userLocation`; with the provider doc missing a `location`, the map still renders on the user pin without crashing → AC-3
- [ ] Value sourcing — services + total: the listed sub-services and total equal `serviceRequests.services[]` and `serviceRequests.totalAmount` → AC-3

## Commands
- [x] `npx tsc -b` → passes (frontend typecheck, `noUnusedLocals`/`noUnusedParameters` clean) → AC-1..AC-9 _(verified 2026-07-25, exit 0)_
- [x] `cd functions && npm run build` → passes (`acceptedByDistance` change compiles) → AC-8 _(verified 2026-07-25, exit 0)_

## Acceptance-criteria coverage
- AC-1 … booking submit creates the request and routes to the match page, no dialog
- AC-2 … waiting state while `pending`
- AC-3 … matched provider view (identity, badge, rating+reviews, distance+arrival, services+total, contact, map) + every value-sourcing row
- AC-4 … Proceed to Payment routes with `requestId`, payment page loads by id and survives refresh, fee from stored distance
- AC-5 … no-providers state (status or safety timeout) with Retry (same cart) + Go Back
- AC-6 … error state on missing/bad request
- AC-7 … listener torn down on unmount; already-accepted renders immediately
- AC-8 … `acceptedByDistance` written server side by `notifyUserOnAcceptance`
- AC-9 … `paymentStatus:"unpaid"` written; no `/profile/settings` redirect
