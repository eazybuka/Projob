# 0003. Order tracking, live location, and reviews

**Date**: 2026-07-27
**Status**: In Progress

## Summary

The order tracking flow (the user's "orders", the provider's "bookings") works but has real holes:
orders can be written straight from the client (bypassing the one Cloud Function that guards them),
the map is not truly live (it teleports the marker and re-routes on every move), the provider can
start a job before its scheduled time, the user's "I actually got the service" step is buried with no
safety net, and there is no rating or review anywhere. This umbrella decision fixes the tracking flow
and adds live location and reviews, split into three child specs so each can be built on its own. It
covers services only for now (consultations and events keep their current, simpler pages).

## Structure

This is an umbrella. Each child is a self contained build spec; build them in this order.

- [0003-tracking-lifecycle.md](0003-tracking-lifecycle.md): harden the order lifecycle. Lock orders
  to backend writes, gate "service started" to the due time, add a prominent Approve plus Report a
  problem step with an auto approve safety net, and audit every state change for a push notification.
- [0003-live-location.md](0003-live-location.md): real live tracking. A dedicated `liveLocations/{orderId}`
  channel the assigned provider streams to, and a smooth, rotating marker on the user's map that shows
  Moving, Stopped, or Arrived.
- [0003-reviews-ratings.md](0003-reviews-ratings.md): reviews and ratings. After approval the user
  rates the provider and the service; a backend function aggregates into the provider's rating and the
  catalog service's rating, and reviews show publicly.

## Requirements

Umbrella level acceptance criteria (each child spec carries its own detailed criteria):

- **AC-U1**: Every change to an `orders` document happens through a Cloud Function; the client and the
  provider can no longer write `orders` directly (detailed in 0003-tracking-lifecycle).
- **AC-U2**: The provider's live position shows on the user's order map as a smoothly moving, rotating
  marker with a Moving / Stopped / Arrived label, not a teleporting pin (detailed in 0003-live-location).
- **AC-U3**: After a service is approved, the user can rate the provider and the service, and those
  ratings replace the hardcoded stars on the service and provider surfaces (detailed in 0003-reviews-ratings).
- **AC-U4**: Every state change that matters to the other party sends a push notification (the full
  matrix lives in 0003-tracking-lifecycle).

## Decision

**Chosen option**: Harden the existing Firestore + Cloud Functions + FCM flow in place (do not add new
infrastructure); split the work into three child specs under one umbrella.

Keep every mutation on the server side (`updateOrderStatus`, a new `submitReview`, and the auto approve
scheduler), reuse Firestore for live location through a dedicated, tightly ruled channel rather than
adding a new database, and render live movement smoothly on the client with interpolation.

**Implementation skills**: `shadcn` (`shadcn/ui`, `.agents/skills/shadcn/`) · `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`) · `firebase-security-rules-auditor` (`firebase/agent-skills`, `.agents/skills/firebase-security-rules-auditor/`)

## Shared contract (cross child)

All three children share one order model. Define it once here; each child references it.

**Order state machine** (`orders.orderStatus`):
```
confirmed → provider_en_route → service_started → completed → approved
                                                   completed → disputed        (user reports a problem)
                                                   completed → approved         (auto approve scheduler,
                                                                                  sets autoApproved: true)
```
Gates and ownership (all enforced in `updateOrderStatus`, the only path that writes status):
- `provider_en_route`: the assigned provider, any time after `confirmed`.
- `service_started`: the assigned provider, only on or after `dueDate` minus a 15 minute grace.
- `completed`: the assigned provider, only from `service_started`.
- `approved` / `disputed`: the client only, only from `completed`.
- Auto approve: the scheduler only, from `completed` when the window passes with no user action.

**New `orders` fields**: `autoApproved: boolean`, `disputeReason: string | null`, `disputedAt: Timestamp | null`,
`rating: number | null` (provider rating from the review), `serviceRating: number | null`,
`review: string | null`, `ratedAt: Timestamp | null`. (`providerLocation` on the order is retired; live
position moves to the `liveLocations` channel, see 0003-live-location.)

**New collections**:
- `liveLocations/{orderId}`: `{ orderId, providerId, userId, lat, lng, updatedAt, active }`. Written by
  the assigned provider (about every 10 seconds) while `provider_en_route`; read by that order's client
  and provider only. Full shape and rules in 0003-live-location.
- `reviews/{autoId}`: `{ orderId, userId, providerId, serviceId, providerRating, serviceRating, comment,
  userName, createdAt }`, one per order. Written only by `submitReview`. Aggregation targets and rules in
  0003-reviews-ratings.

**Provider app dependency (out of this repo).** Live tracking and the status gates assume the separate
provider app calls `updateOrderStatus` (not direct writes) and streams to `liveLocations`. This spec
defines that contract and the user side; the provider app changes are tracked separately.

## Build plan

Sequenced across the children (each child holds its own tagged, atomic tasks):

1. **0003-tracking-lifecycle** first: it locks `orders` to backend writes and defines the state machine
   and gates the other two children build on, satisfies **AC-U1, AC-U4**.
2. **0003-live-location** next: the `liveLocations` channel, its rules, and the smooth map, satisfies **AC-U2**.
3. **0003-reviews-ratings** last: the review flow and aggregation, satisfies **AC-U3**.

## Consequences

**Positive**:
- Orders become genuinely backend write only, closing the rule bypass and matching the stated invariant.
- One coherent, honest tracking experience: real movement, enforced timing, a clear settlement step.
- Real ratings replace hardcoded stars, so future users see trustworthy data.

**Negative / tradeoffs**:
- The provider app must change too (call the callables, stream to `liveLocations`); until it does, live
  tracking shows nothing and status gates only bind whatever already uses the callable.
- More moving parts: a new collection, a new callable, a new scheduler, and rule changes to review.
- Live location on Firestore is fine at one trip per order but is not built for fleet scale; a future
  move to the Realtime Database is possible (noted in 0003-live-location).

**Neutral**:
- Consultation and event order pages stay as they are (no lifecycle); reviews for experts are deferred.
- Auto approve and dispute add two new terminal paths the provider app and any reporting must handle.

## Migration plan

**Strategy**: strangler plus coordinated cutover (the risky part is locking `orders`, because the separate
provider app currently writes it directly).

**Phases**:
1. Additive backend: deploy the updated `updateOrderStatus` (due time gate, dispute), the new
   `autoApproveCompletedOrders` and `submitReview`, and the `liveLocations` and `reviews` rules. Nothing
   breaks yet; `orders` still accepts direct writes.
2. Provider app adopts the callables and streams to `liveLocations` (out of this repo, but must land before
   phase 3).
3. Cutover: flip the `/orders` rule to backend write only (remove `allow update`). Now every change must go
   through a callable. Retire the `order.providerLocation` fallback once the stream is live.

**Rollback**: phases 1 and 2 are additive and revert cleanly. Phase 3 is the only hard gate: if provider
writes break, revert the single `/orders` rule change to restore direct writes while the provider app
catches up. Keep the user side reading `order.providerLocation` as a fallback until phase 3 is proven.

**Risks**: locking `orders` before the provider app uses the callables would freeze provider side updates;
sequence phase 2 before phase 3. `get()` in the `liveLocations` rule adds one read per location write
(acceptable at 10 second cadence). Old orders created before this change lack the new fields (treated as
absent, not errors).

## Follow-up

- [ ] Consultation and event order tracking pages are still stubs (hardcoded text, dead `/bookings`
      link). Design their lifecycle separately if they need real tracking.
- [ ] Extend reviews to field-expert consultations (rate the expert), deferred from this build.
- [ ] Dispute resolution is only a flag plus an admin notification here; a real admin resolution flow
      (refund, reassignment) is its own decision.
- [ ] Revisit the `/users` all or nothing read rule (architecture.md gap 5) when provider ratings start
      being read widely; a `provider-profiles` split would limit exposure.

## Rationale

Reasoning, the flaw inventory, and options considered: see [rationale.md](rationale.md).
