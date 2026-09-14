# 0001. Move service provider matching to a dedicated match result page

**Date**: 2026-07-25
**Status**: In Progress

> Decision history (Context, Options considered, Rationale) lives in [rationale.md](./rationale.md).
> Verification steps live in [verify.md](./verify.md).

## Summary

Today, after a user submits the service booking form, the app finds a provider inside a popup
dialog on `book-service.tsx` and shows a small provider card. The field expert flow does the same
job much better: it sends the user to its own full page (`/field-experts/match-result/:id`) that
listens for the match and then shows a rich result. This decision brings the service flow up to the
same shape: a new full page at `/services/match-result/:id` that listens on the request, shows a
waiting state, then a proper matched provider view (identity, rating, distance and rough arrival
time, the services being booked, contact, and a small map), with Proceed to Payment, Cancel, and
Retry. A provider is a plain user (no courses or consultations like an expert), so the matched view
shows provider appropriate content, built with your normal shadcn and Tailwind styling. Two small
bugs that live in this exact flow are fixed along the way.

## Requirements

**User stories**:
- As a user booking a service, I want to watch for a provider on a clear full screen (not a cramped
  popup) so that I understand what is happening and can refresh or come back without losing my place.
- As a user who gets matched, I want to see who the provider is, how far away they are, roughly when
  they can arrive, and exactly what I am paying for, so that I can decide to pay with confidence.
- As a user, I want the transport fee to reflect the real distance to the matched provider.

**Acceptance criteria** (each is independently checkable):
- **AC-1**: Submitting the booking form creates the `serviceRequests` document and navigates to
  `/services/match-result/:id` (the request id in the URL). No provider dialog is shown.
- **AC-2**: The match page subscribes to `serviceRequests/{id}` with `onSnapshot` and shows a waiting
  state while the status is `pending` (or before the first snapshot).
- **AC-3**: When the status becomes `accepted`, the page shows the matched provider: name, avatar,
  verified badge, rating with review count, distance and a rough arrival time, the sub services being
  booked with their prices and the total, provider contact, and a small map showing the provider and
  the user's pinned location.
- **AC-4**: The primary action navigates to `/services/payment-summary?requestId=:id`; the payment
  page loads the request by that id (so a refresh keeps working) and computes the transport fee from
  the request's stored distance.
- **AC-5**: When the status becomes `no_providers_available`, or the client safety timeout is reached
  while still waiting, the page shows a "no providers" state with Retry (return to the booking form
  with the same cart so a fresh request is created) and Go back.
- **AC-6**: If the request document is missing or the snapshot errors, the page shows an error state
  with a way back.
- **AC-7**: The listener unsubscribes on unmount, and landing on an already `accepted` request renders
  the matched state immediately (no stuck spinner).
- **AC-8**: The accept Cloud Function (`notifyUserOnAcceptance`) writes `acceptedByDistance` (km) onto
  the `serviceRequests` document, so distance, arrival time, and the transport fee all read one server
  set source.
- **AC-9**: The booking submit writes `paymentStatus: "unpaid"` (camelCase, no more `payment_status`),
  and the missing location path no longer redirects to the nonexistent `/profile/settings`.

## Decision

**Chosen option**: Option 1: Dedicated match result route, mirror the expert flow, provider
appropriate content.

Build a new `/services/match-result/:id` page that mirrors the field expert flow's shape and states,
implemented in shadcn and Tailwind; refactor the payment page to load the request by id; and record
the match distance on the request from the accept Cloud Function. Keep the service page separate from
the inline styled expert page.

**Implementation skills**: `shadcn` (`shadcn/ui`, `.agents/skills/shadcn/`) · `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`)

## Feature design

**Data model sketch**:
- `serviceRequests/{id}` (existing, backend and client written): add `acceptedByDistance: number`
  (kilometers, from the accepted booking). The accept-provider fields already exist: `acceptedBy`,
  `acceptedByName`, `acceptedByPhone`, `acceptedByEmail`, `acceptedByProfileImage`, `acceptedByRating`.
  `services[]`, `totalAmount`, `userLocation { latitude, longitude }`, `userAddress`, `status`,
  `paymentStatus` already exist. `cartIds[]` is also written at creation (the cart doc ids), so the
  payment page, loaded by request id, can still clean up the cart on checkout without router state.
- `users/{providerId}` (existing): read for `location { latitude, longitude }` (map marker) and
  `reviewsCount` (not denormalized onto the request; read live).
- No new collection.

**State transitions** (client view mirrors the existing request status; no new server states):
```
serviceRequests.status:  pending → accepted → confirmed | no_providers_available (+ error)
match page view:         listening → (pending) → accepted | no_providers_available | error
```

**API surface** (no new callable functions; changed reads and one changed function):
| Surface | Change | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `notifyUserOnAcceptance` (Cloud Function, onUpdate) | add `acceptedByDistance` to the request update | accepted booking's `distance` | request gains `acceptedByDistance` | Admin SDK | none new |
| `/services/match-result/:id` (new route) | new page, `onSnapshot` on `serviceRequests/{id}` | request id (URL) | rendered match states | protected route | missing doc, snapshot error |
| `/services/payment-summary?requestId=:id` | load request by id instead of router state | request id (query) | fee summary + checkout | protected route | missing/unpaid doc |
| `book-service.tsx` submit | navigate to match route; write `paymentStatus:"unpaid"` | form + cart | new request, redirect | protected route | validation |

**Value sourcing**:
| Action | Value produced / displayed | Source |
|---|---|---|
| Show matched provider | name, phone, email, photo, rating | `serviceRequests.acceptedBy*` (denormalized by accept function) |
| Show distance | kilometers to provider | `serviceRequests.acceptedByDistance` (new; from accepted booking `distance`) |
| Show arrival time | rough minutes | derived: `acceptedByDistance / ETA_AVG_SPEED_KMH * 60`, rounded (constant, city speed assumption) |
| Show review count | number of reviews | `users/{acceptedBy}.reviewsCount` (0 if absent) |
| Draw map | provider marker | `users/{acceptedBy}.location`; user marker from `serviceRequests.userLocation` |
| Show services + total | sub services, prices, total | `serviceRequests.services[]`, `serviceRequests.totalAmount` |
| Transport fee (payment page) | fee amount | `TRANSPORT_BASE + acceptedByDistance * TRANSPORT_PER_KM` (constants in `payment-summary.tsx`) |

**Key invariants**:
- Distance shown to the user and distance used for the transport fee are the same value
  (`acceptedByDistance`); never one recomputed differently from the other.
- The match page only reads; it creates and mutates nothing on the request (matching and accept stay
  server side, per the project invariants).
- The listener is always torn down on unmount (return the unsubscribe from the effect).
- Prices and fees stay system defined; the page displays them, it never lets the user set them.

**Security model**:
- The route sits behind `ProtectedRoute` (authenticated Firebase user), like the rest of the app.
- The user reads their own request (`userId == user.uid`) and the matched provider's `users` doc.
  Reading the provider doc relies on the current all or nothing `users` read rule, which over exposes
  provider fields; this is a known gap (architecture.md, gap 5) and is out of scope here, noted as a
  follow up.

**Configuration required**:
- None new. `ETA_AVG_SPEED_KMH` is a code constant. It is only used by the match page (for the
  arrival estimate), so it lives in `service-match-result.tsx`; the fee constants stay in
  `payment-summary.tsx`. Promote to a shared module if reused.

**Critical test scenarios**:
- Happy path: submit booking, land on the waiting page, provider accepts, matched view renders with
  distance and arrival time, Proceed to Payment loads the payment page by id and shows the right
  transport fee, verifies **AC-1, AC-2, AC-3, AC-4, AC-8**.
- Refresh safety: reload the match page and the payment page mid flow; both re-read from the request
  and keep working, verifies **AC-4, AC-7**.
- No providers: request flips to `no_providers_available` (or the safety timeout fires); the no
  providers state shows; Retry returns to the booking form with the same cart, verifies **AC-5**.
- Error: open the route with a bad id; the error state shows, verifies **AC-6**.
- Bug fixes: the created request has `paymentStatus:"unpaid"`; a user with no saved location gets an
  in place prompt, not a redirect to `/profile/settings`, verifies **AC-9**.

## Build plan

1. Cloud Function: in `notifyUserOnAcceptance`, write `acceptedByDistance` onto the `serviceRequests`
   update, taken from the accepted booking's `distance`. Deploy (additive, backward compatible),
   satisfies **AC-8**.
2. Refactor `payment-summary.tsx` to read `requestId` from the query string and load
   `serviceRequests/{id}` (services, totals, `acceptedBy*`, `acceptedByDistance`, `cartIds`) instead
   of router state; compute the transport fee from `acceptedByDistance`, satisfies **AC-4**.
3. Add the route `/services/match-result/:id` in `App.tsx` and create `service-match-result.tsx` with
   the `onSnapshot` subscription and the waiting state (shadcn and Tailwind), satisfies **AC-2, AC-7**.
4. Build the matched provider view: identity + verified badge, rating and review count, distance and
   arrival time, the services list with prices and total, contact, and the map (read `users/{acceptedBy}`
   for coordinates and review count), satisfies **AC-3**.
5. Add the action bar: Proceed to Payment to `/services/payment-summary?requestId=:id`, Cancel back to
   services, satisfies **AC-4, AC-5** (cancel).
6. Add the no providers state (from status or the client safety timeout) with Retry to the booking form
   with the same cart, and the error state, satisfies **AC-5, AC-6**.
7. Wire `book-service.tsx`: on submit create the request with `paymentStatus:"unpaid"` and `cartIds`,
   navigate to the new route, delete the dialog and `listenForProviderAcceptance`, and replace the
   `/profile/settings` redirect with an in place prompt, satisfies **AC-1, AC-9**.
8. Walk the whole flow (book, wait, match, pay) once in the running app to confirm the states and the
   fee. (Verification.)

## Consequences

**Positive**:
- One consistent matching experience across both features.
- Match and payment pages are URL addressable and survive a refresh.
- Transport fee is correct because real distance is recorded once, server side.
- Two latent bugs in this flow are removed.

**Negative / tradeoffs**:
- One extra Firestore read per match (the provider `users` doc for map coordinates and review count).
- Two matching pages to keep roughly in step (services and experts) rather than one shared component.
- The payment page now depends on the request document being present and populated; it must handle a
  not yet accepted or missing request cleanly.

**Neutral**:
- The dialog based flow on `book-service.tsx` is removed; the file becomes just the form plus submit.
- Arrival time is an estimate from an assumed average speed, not a routed travel time.
- Requests accepted before this ships have no `acceptedByDistance`, so their transport fee falls back
  to the base amount (see Follow-up).

## Migration plan

**Strategy**: strangler (build the new page beside the old modal, flip the entry point last).
**Phases**:
1. Deploy the Cloud Function field (`acceptedByDistance`). Additive; nothing reads it yet.
2. Ship the new route and page, and the payment page refactor (accepts the query id; can still fall
   back to router state during transition). The old modal still works.
3. Flip `book-service.tsx` to navigate to the new route, remove the modal and its listener, apply the
   two bug fixes, and drop the router state fallback from the payment page.
**Rollback**: each phase reverts on its own. The function field is additive (no rollback needed); the
route addition is isolated; keep the payment page's router state path until phase 3 so a revert of the
booking page still has a working handoff.
**Risks**: old accepted requests lack `acceptedByDistance` (fee falls back to base, acceptable); the
payment page must guard against a request that is missing or not yet accepted.

## Follow-up

- [ ] Requests accepted before this change have no `acceptedByDistance` (transport fee uses base only).
      A one time backfill is optional and low value; decide whether to skip it.
- [ ] Fee and estimate constants (`VAT_PERCENTAGE`, `TRANSPORT_BASE`, `TRANSPORT_PER_KM` in
      `payment-summary.tsx`, and `ETA_AVG_SPEED_KMH` in `service-match-result.tsx`); promote to a
      shared module if reused, per `code-standards.md`.
- [ ] Reading the provider `users` doc for map coordinates and reviews leans on the all or nothing
      `users` read rule that over exposes user fields (architecture.md, gap 5). Revisit with a
      `provider-profiles` split.
- [ ] Message and Call actions are intentionally left off the matched page for now (in app messaging and
      calling are designed but not built; see architecture.md, Feature 3). Add them when that ships.
- [ ] A true user initiated cancel (writing a cancelled status) is not built; Cancel only navigates
      away. The backend timeout handles unpaid or unmatched requests. Add an explicit cancel if wanted.

_Drafted by /architect. Build spec split from the decision record by /develop on save._
