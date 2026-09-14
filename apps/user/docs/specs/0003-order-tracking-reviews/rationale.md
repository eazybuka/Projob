# 0003 Rationale and decision record

Decision record for the umbrella [index.md](index.md). `/develop` skips this file.

## Context

Once a service payment verifies, `verifyPayment` creates an `orders/{id}` document, and both sides work
from it: the user tracks progress on `order-details.tsx`, the provider drives the status from their own
app. The status machine is `confirmed → provider_en_route → service_started → completed → approved`, the
last step done by the user to confirm they got the service. The pieces exist, but the flow is soft in
several load bearing places, and there is no rating or review at all, so provider and service quality is
invisible (the service page even shows a hardcoded 4.9 stars).

The forces that shaped this decision:
- The app must not let untrusted clients write trusted data. The project invariant is that `orders`,
  `payments`, and `wallets` are backend write only. The current order flow does not hold to it.
- Providers and field experts live in separate apps; this repo only reads outcomes and creates requests.
  So anything the provider does (advance status, stream location) is a cross app contract, and any rule
  that trusts a provider write is only as safe as that other app.
- The stack is Firestore, Cloud Functions, FCM, and Google Maps. Reuse beats adding infrastructure.
- The tracking screen is where the user decides whether they were served, which is tied to settlement,
  so its safety net (or lack of one) has money consequences.

Not deciding leaves a security bypass on `orders`, a map that only looks live, a provider who can act
out of time, a settlement step that can hang forever, and no trust signal for future bookings.

## Flaw inventory (what the current code actually does)

1. **`orders` is client writable.** `firestore.rules` allows `update` on `orders` by `isDocOwner()` or
   `isOrderProvider()`. The `updateOrderStatus` callable enforces order, ownership, and (soon) timing,
   but the rule lets either party skip it and write `orderStatus` (or anything) directly. The guard is
   optional in practice.
2. **The map is not live.** `LiveMap` in `order-details.tsx` calls the Google Directions service on every
   change of `providerLocation`, calls `fitBounds` each time (the view jumps), and the marker snaps to the
   new point. No interpolation, no heading, no speed, no Moving or Stopped signal. It also reads
   `order.providerLocation`, but nothing defines how the provider streams it, and writing GPS ticks into
   the main order doc would rewrite the whole order on every tick (re-rendering the entire page) and lean on
   Firestore's per document write contention guidance (a soft limit); a separate channel is cleaner regardless.
3. **No due time enforcement.** `updateOrderStatus` validates the status value and the caller, but never
   checks `dueDate`. A provider can mark en route, started, or completed at any time.
4. **The user confirmation is buried and unguarded.** The Approve button sits in the footer of a "Track
   Order" side sheet and only when `orderStatus === "completed"`. There is no timeout (an unapproved order
   sits forever) and no way to say the service was not delivered.
5. **No reviews or ratings.** `orders` carries `rating: null` and `review: null` placeholders that nothing
   fills, and there is no aggregation to a provider or service rating.
6. **Consultation and event order pages are stubs.** `consultation details.tsx` is hardcoded placeholder
   text linking to a nonexistent `/bookings` route; only service orders have a real lifecycle.
7. **Minor:** `order-details.tsx` calls `getFunctions()` from a fresh import instead of the shared
   `functions` from `@/config/firebase` (a convention break; fixed in 0003-tracking-lifecycle).

## Options considered

### Option 1: Harden in place on the current stack, split into three child specs (chosen)

Keep Firestore, Cloud Functions, and FCM. Move every order mutation behind callables, add a dedicated
live location channel in Firestore, render movement smoothly on the client, and add a reviews collection
with a backend aggregator.

**Pros**:
- No new infrastructure to learn or operate; matches the invariants and the existing patterns.
- Each child is independently buildable and testable.
- Fixes the security bypass as a side effect of routing writes through callables.

**Cons**:
- Firestore is not purpose built for high frequency location; fine at one trip per order, not fleet scale.
- Depends on the provider app adopting the callable and streaming contract.

### Option 2: Add the Realtime Database for live location, keep the rest in place

Use Firebase Realtime Database for the location stream (its natural fit), Firestore for everything else.

**Pros**:
- Cheaper and lower latency for frequent GPS writes; presence built in.

**Cons**:
- Adds a second database, a second rules language, and a second mental model for a feature that, at this
  scale, Firestore handles. Sprawl against the reuse principle. Left as a documented future move.

### Option 3: Minimal patch, no reviews, no channel change

Just add a due time check and move the Approve button; write provider location into the order doc.

**Pros**:
- Least work now.

**Cons**:
- Leaves the write bypass, the not-live map, and the settlement hang in place, and ignores the reviews
  the engineer explicitly asked for. Solves little.

## Rationale

Option 1 follows every force in Context. The invariant says trusted data is backend write, so moving all
mutations behind callables is not just cleaner, it is the actual fix for the `orders` bypass (flaw 1).
Reuse beats sprawl, so live location goes on Firestore through a dedicated, tightly ruled channel rather
than pulling in the Realtime Database (Option 2), which is recorded as a future option if tracking grows
beyond one trip per order. The settlement step touches money, so it gets a real safety net: a prominent
Approve, a Report a problem path, and an auto approve timeout so neither side hangs. The map is made
honestly live on the client (interpolation, heading, Moving or Stopped) instead of hammering the
Directions API. Splitting into three children keeps each decision reviewable and buildable without one
sprawling file, which is what the umbrella shape is for.

The engineer asked to "lock the tracker action button until the due time". Taken literally that would
also block a provider from showing they are on the way while travelling early, which is normal. So the
gate lands on `service_started` (with a 15 minute grace), not on en route, enforced server side in
`updateOrderStatus` where it cannot be bypassed. That honors the intent (no starting a job before its
time) without breaking early travel.
