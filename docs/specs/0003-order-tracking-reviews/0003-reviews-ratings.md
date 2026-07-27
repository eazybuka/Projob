# 0003c. Reviews and ratings

Child of [index.md](index.md). Depends on 0003-tracking-lifecycle (the `approved` state).

## Summary

After a service is approved, let the user rate two things: the individual provider (their work) and the
service in general. A backend function stores the review and rolls the numbers up into the provider's
rating and the catalog service's rating, so the stars shown around the app become real instead of the
hardcoded 4.9. Reviews are optional (approval never waits on them) and shown publicly.

## Requirements

**User stories**:
- As a user, after I approve a service I want to rate the provider and the service and leave a comment, so
  others can trust who they book.
- As a future user, I want to see real ratings and reviews on a service and a matched provider, not a fake
  number.

**Acceptance criteria**:
- **AC-1**: On an order that is `approved` and not yet rated (`rating == null`), the user sees an optional
  review prompt: a star rating for the provider, a star rating for the service, and an optional comment. It
  can be skipped, and it disappears once a review exists.
- **AC-2**: Submitting calls a `submitReview` Cloud Function that writes one `reviews/{orderId}` document
  (doc id is the order id, so a duplicate submit cannot create a second review) and stamps `rating`,
  `serviceRating`, `review`, and `ratedAt` on the order.
- **AC-3**: `submitReview` updates the provider's aggregate rating on `users/{providerId}` (running count
  and average) and the catalog service's aggregate on `services-catalog/{serviceId}`, where `serviceId`
  comes from `orders/{orderId}.service.serviceId`.
- **AC-4**: One review per order, enforced by the `reviews/{orderId}` doc id plus a transaction: the order
  stamp and both aggregate increments happen atomically, re-reading the order inside the transaction, so a
  double tap or a retry cannot double count.
- **AC-5**: The service details page shows the real aggregated service rating and a list of reviews; the
  matched provider card shows the provider's real aggregated rating (replacing the hardcoded values).
- **AC-6**: The provider is notified by push when they receive a review.
- **AC-7**: `reviews` is readable by signed in users and writable only by the backend; a client cannot write
  a review or a rating directly.

## Rationale (inline)

Ratings feed money and trust, so they are computed server side: `submitReview` is the only writer, which
keeps `orders`, `users`, and `services-catalog` backend write only and lets the aggregate stay correct and
idempotent (one review per order, guarded by the order already carrying a rating). Running counters (a sum
and a count) avoid recomputing an average over every past review on each submit. Aggregating the service
rating at the catalog service level matches the single star figure the service page already shows, so the
replacement is one to one. Reviews are optional so the settlement step (approval) is never blocked.

## Feature design

**Data model**: `reviews/{orderId}` (the doc id IS the order id, which makes "one review per order" true
by construction and lets the rule be `create` only)
| Field | Type | Notes |
|---|---|---|
| `orderId` | string | equals the doc id and the order |
| `userId` | string | reviewer |
| `providerId` | string | rated provider |
| `serviceId` | string | catalog service id (for the service aggregate) |
| `providerRating` | number | 1 to 5 |
| `serviceRating` | number | 1 to 5 |
| `comment` | string | optional |
| `userName` | string | for public display |
| `createdAt` | Timestamp | server time |

Aggregate fields added by `submitReview`:
- `users/{providerId}`: `ratingSum`, `ratingCount`, `rating` (= sum / count).
- `services-catalog/{serviceId}`: `serviceRatingSum`, `serviceRatingCount`, `rating`.
- `orders/{orderId}`: `rating`, `serviceRating`, `review`, `ratedAt`.

**API surface**:
| Surface | Method | Inputs | Outputs | Auth | Errors |
|---|---|---|---|---|---|
| `submitReview` (new `onCall`) | callable | `orderId`, `providerRating`, `serviceRating`, `comment?` | `{ success, reviewId }` | client of the order only | not found, not `approved`, already reviewed, ratings out of 1..5 range, empty `service.serviceId` |
| `reviews` (rules) | read | | | signed in read; no client write (backend Admin SDK only) | |

**Value sourcing**:
| Action | Value produced | Source |
|---|---|---|
| write review | `providerId`, `userId` | read from `orders/{orderId}` server side (not trusted from the client) |
| service aggregate target | `serviceId` | `orders/{orderId}.service.serviceId` (nested, set by `verifyPayment`); reject the review if it is empty rather than aggregating into `services-catalog/""` |
| write review | `userName` | `users/{userId}` |
| ratings, comment | 1 to 5, text | client input, range validated server side |
| provider aggregate | new average | `users/{providerId}.ratingSum`/`ratingCount` incremented |
| service aggregate | new average | `services-catalog/{serviceId}.serviceRatingSum`/`serviceRatingCount` incremented |
| service page stars | aggregated rating | `services-catalog/{serviceId}.rating` (was hardcoded 4.9) |

**Key invariants**:
- Exactly one review per order: the doc id is the order id, and the order stamp plus both aggregate
  increments run in one Firestore transaction that re-reads the order and aborts if it is already rated, so
  concurrent double taps or retries cannot double count.
- `providerId` and `serviceId` come from the order on the server (`serviceId` from `order.service.serviceId`),
  never from client input; a user cannot rate a provider they were not served by, and an order with an empty
  `serviceId` is rejected rather than corrupting the catalog aggregate.
- `reviews`, `users`, and `services-catalog` aggregates are only written by the backend.

**Security model**:
- Only the order's client may submit its review, only when the order is `approved`.
- `reviews` reads are public to signed in users (they render on public pages); writes are backend only.

**Configuration required**: none.

**Critical test scenarios**:
- Happy path: approve, rate provider 5 and service 4 with a comment; review stored, both aggregates move,
  provider notified, verifies **AC-1, AC-2, AC-3, AC-6**.
- Idempotent: submit twice for one order; second rejected, aggregates unchanged, verifies **AC-4**.
- Display: service page and provider card show the real averages and the review list, verifies **AC-5**.
- Authz: a non client or a not yet approved order is rejected; a direct client write to `reviews` is denied,
  verifies **AC-7**.

## Build plan

1. `submitReview` Cloud Function: validate (client of an `approved`, unrated order; ratings within 1..5;
   non empty `order.service.serviceId`), then in one transaction write `reviews/{orderId}`, stamp the order,
   and increment both aggregates (re-reading the order to abort if already rated); notify the provider,
   satisfies **AC-2, AC-3, AC-4, AC-6, AC-7**.
2. `firestore.rules`: add `/reviews` (signed in read, no client write), satisfies **AC-7**.
3. Review prompt UI on `order-details.tsx`, shown only when `orderStatus === "approved" && rating == null`:
   two star inputs plus an optional comment, optional and skippable, calling `submitReview`, satisfies **AC-1**.
4. Render real ratings: service details page shows the aggregated service rating and a reviews list; the
   matched provider card shows the provider's aggregated rating (remove the hardcoded 4.9), satisfies **AC-5**.
5. Walk it: approve, review, and confirm the numbers update on the public pages. (Verification.)

## Consequences

**Positive**: real, trustworthy ratings replace fake ones; aggregates stay correct and cheap (counters);
provider gets feedback.
**Negative**: more backend surface (a callable plus aggregate writes); a review touches several documents,
so the write runs in one transaction (all or nothing) to avoid a partial update or a double count.
**Neutral**: reviews are public, so basic wording or abuse handling may become a later concern; expert
consultation reviews are deferred.
