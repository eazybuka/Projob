# 0003b. Live provider location tracking

Child of [index.md](index.md). Depends on 0003-tracking-lifecycle (orders locked to backend writes).

## Summary

Make the provider's position on the user's map genuinely live, the way a ride app feels. Add a dedicated
`liveLocations/{orderId}` channel the assigned provider streams to about every 10 seconds, and render it
on the user side as a marker that glides between updates, points the way it is heading, and clearly shows
Moving, Stopped, or Arrived, instead of a pin that jumps and a route that re-fetches on every tick.

## Requirements

**User stories**:
- As a user, I want to watch my provider actually approach in real time and tell whether they are moving
  or have stopped, so I know what to expect.

**Acceptance criteria**:
- **AC-1**: While the order is `provider_en_route`, the user's map subscribes to `liveLocations/{orderId}`
  and updates as new points arrive, with the listener torn down on unmount or when the status leaves en route.
- **AC-2**: The provider marker animates smoothly between two received points over the update interval
  (interpolation), instead of teleporting.
- **AC-3**: The marker rotates to the direction of travel (heading computed from consecutive points).
- **AC-4**: A label shows Moving, Stopped, or Arrived, derived from the speed between points and the
  distance to the service location (Arrived when within about 50 meters); Arrived is display only and does
  not change the order status.
- **AC-5**: The driving route line is drawn but recomputed only occasionally (about every 30 seconds or
  when the provider drifts off the current route), not on every point.
- **AC-6**: Only the assigned provider can write `liveLocations/{orderId}`, and the write is pinned to the
  real order (its `providerId`, `userId`, and `orderId` must match the order), so a provider cannot forge the
  `userId` or point the doc at another order; only that order's client and provider can read it.
- **AC-7**: If no location has arrived yet (or the stream went stale), the map shows a clear waiting or
  stale state rather than a frozen or wrong marker.

## Rationale (inline)

Because orders are now backend write only (0003-tracking-lifecycle), provider location cannot ride on the
order doc anyway, which is good: a separate `liveLocations` channel avoids rewriting the whole order on
every GPS tick and stops location updates from re-rendering the entire order view. (It also stays clear of
Firestore's per document write contention guidance, a soft limit a single 10 second stream would not
actually hit, so that is hygiene, not the main reason.) Firestore is enough
at one active trip per order; the Realtime Database would be cheaper at fleet scale and is recorded as a
future move in rationale.md, not taken now (reuse over sprawl). Smoothness is a client concern: real ride
apps interpolate between sparse updates, so the marker glides while the stream stays cheap at 10 seconds.

## Feature design

**Data model**: `liveLocations/{orderId}`
| Field | Type | Notes |
|---|---|---|
| `orderId` | string | equals the doc id and the order |
| `providerId` | string | the assigned provider (writer) |
| `userId` | string | the order's client (for the read rule) |
| `lat`, `lng` | number | latest position |
| `updatedAt` | Timestamp | server time of the write; drives staleness |
| `active` | boolean | true while streaming; false on arrival/stop |

Written by the provider app about every 10 seconds while `provider_en_route`. This repo reads it; the
provider side write is the cross app contract from [index.md](index.md).

**Security rules** (`firestore.rules`):
```
match /liveLocations/{orderId} {
  allow read: if isSignedIn() &&
    (request.auth.uid == resource.data.userId || request.auth.uid == resource.data.providerId);
  allow create, update: if isSignedIn()
    && request.resource.data.orderId == orderId
    && request.auth.uid == request.resource.data.providerId
    && get(/databases/$(database)/documents/orders/$(orderId)).data.providerId == request.auth.uid
    && get(/databases/$(database)/documents/orders/$(orderId)).data.userId == request.resource.data.userId;
}
```
The write pins `providerId`, `userId`, and `orderId` to the real order (via `get()`), so the provider can
neither forge the `userId` on the doc (which the read rule trusts, an access control leak otherwise) nor
point the doc at a different order. One extra rule read per write, fine at the 10 second cadence.

**Client rendering** (`order-details.tsx`, `LiveMap`):
- Subscribe with `onSnapshot` to `liveLocations/{orderId}`; keep the previous and latest point.
- Interpolate the marker from previous to latest over the interval with `requestAnimationFrame`; cancel the
  animation frame and unsubscribe on cleanup.
- Heading: bearing between previous and latest point; rotate the marker icon to it. If the two points are
  identical (no movement), keep the previous heading rather than computing an undefined bearing.
- Speed: distance between points divided by the time delta from `updatedAt`. Guard the boundaries: if
  `updatedAt` is still the unresolved server-timestamp sentinel on a local pending-write snapshot (it reads
  `null`), skip that frame rather than calling `.toMillis()` on it; if the delta is `<= 0`, keep the previous
  heading and treat the state as Stopped. Otherwise: Stopped below `STOPPED_SPEED_MPS` (about 1 m/s), Moving
  above it, Arrived when distance to `order.userLocation` is under `ARRIVED_RADIUS_M` (about 50 m).
- Route: recompute Directions on the `ROUTE_RECOMPUTE_MS` throttle (about 30s) or when the marker drifts far
  from the drawn route; do not refit bounds on every update (fit once, then let the user pan).

**Value sourcing**:
| Action | Value produced | Source |
|---|---|---|
| draw provider marker | provider lat/lng | `liveLocations/{orderId}` |
| draw destination marker | user lat/lng | `orders/{id}.userLocation` |
| heading | bearing | derived from consecutive `liveLocations` points |
| speed / Moving-Stopped | m/s | derived from consecutive points and their `updatedAt` delta |
| Arrived | boolean | distance(provider, `userLocation`) < `ARRIVED_RADIUS_M` (~50 m) |
| stale state | boolean | now minus `updatedAt` over `STALE_AFTER_MS` (a distinct constant from `ROUTE_RECOMPUTE_MS`, even if both are ~30s, so tuning one never changes the other) |

**Key invariants**:
- Only the assigned provider writes `liveLocations`; a mismatched writer is denied.
- The map reads only; it never writes location.
- Interpolation and route timers are always cleaned up (no leaked animation frames or listeners).

**Security model**: read limited to the order's two parties; write limited to the assigned provider,
cross checked against the order. No public read.

**Configuration required**:
- `VITE_GOOGLE_MAPS_API_KEY` (already used by the current map). No new secret.
- Client constants (name them distinctly so tuning one is safe): `STALE_AFTER_MS` (~30s), `ROUTE_RECOMPUTE_MS`
  (~30s), `STOPPED_SPEED_MPS` (~1), `ARRIVED_RADIUS_M` (~50).

**Critical test scenarios**:
- Happy path: points arrive every ~10s; marker glides and rotates; label reads Moving then Arrived,
  verifies **AC-1, AC-2, AC-3, AC-4**.
- Stopped: points stop changing; label reads Stopped within the threshold, verifies **AC-4**.
- Stale / none yet: no or old updates; waiting or stale state shows, verifies **AC-7**.
- Rules: a non assigned user tries to write `liveLocations`; denied, verifies **AC-6**.

## Build plan

1. `firestore.rules`: add the `liveLocations/{orderId}` rules (assigned provider writes, two parties read);
   deploy, satisfies **AC-6**.
2. Rewrite `LiveMap` to subscribe to `liveLocations/{orderId}` and interpolate between points with
   `requestAnimationFrame`, cleaning up on unmount, satisfies **AC-1, AC-2**.
3. Add heading rotation and the Moving / Stopped / Arrived label from speed and distance, satisfies **AC-3, AC-4**.
4. Throttle the Directions recompute and stop refitting bounds each tick; add the waiting and stale states,
   satisfies **AC-5, AC-7**.
5. Retire `order.providerLocation` reads in favor of the channel; walk it with a simulated stream. (Verification.)

## Consequences

**Positive**: a real, smooth, honest tracking map; cheap and within Firestore limits; tight access.
**Negative**: depends entirely on the provider app streaming to `liveLocations`; until then the map shows
the waiting state. Firestore is not ideal for many simultaneous trips (future Realtime Database move).
**Neutral**: interpolation and heading add client math and timers to manage; one extra rule read per write.
