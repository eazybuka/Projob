# Verify: Order tracking, live location, and reviews · spec 0003 · updated 2026-07-27
_Steps derived from spec 0003 acceptance criteria (children 0003a/b/c). `/check verify` runs these; `/test` locks the durable ones._

## UI / manual

### Tracking lifecycle (0003a)
- [ ] As a provider, advance an order to `provider_en_route`, then `service_started` (at/after due time), then `completed` → user gets a push at each step, order-details reflects each status → AC-6
- [ ] On a `completed` order, open order-details → a prominent **Approve** and **Report a problem** appear inline (not hidden in the Track sheet) → AC-3
- [ ] Tap **Approve** → order → `approved`, provider notified → AC-4
- [ ] On another `completed` order tap **Report a problem**, enter a reason, submit → order → `disputed`, `disputeReason`/`disputedAt` stamped, provider + admin notified, the dispute banner shows → AC-4, AC-6
- [ ] Before an order's `dueDate`, view a `confirmed`/`provider_en_route` order → the scheduled-time "locked" hint shows → AC-2 (context)

### Live location (0003b)
- [ ] While `provider_en_route`, seed `liveLocations/{orderId}` points ~10s apart → marker glides between points (no teleport), rotates to heading, label reads **Moving** → AC-1, AC-2, AC-3
- [ ] Stop changing the point → label reads **Stopped** within threshold → AC-4
- [ ] Move the point within ~50 m of `userLocation` → label reads **Arrived** (status unchanged) → AC-4
- [ ] Provide no point / let it go stale (>30s) → map shows the waiting / "out of date" state, not a frozen wrong marker → AC-7
- [ ] Leave `provider_en_route` (advance status) → the live map/listener tears down → AC-1

### Reviews and ratings (0003c)
- [ ] On an `approved`, unrated order → optional review prompt (provider stars, service stars, comment) shows; it can be skipped → AC-1
- [ ] Submit provider 5 / service 4 with a comment → prompt disappears, order stamps `rating`/`serviceRating`/`review`/`ratedAt`, provider gets a push → AC-2, AC-6
- [ ] Open the service details page → header + Reviews section show the real aggregated service rating and the review list (no hardcoded 4.9 / 768) → AC-5
- [ ] Book again and reach the match result → provider card shows the provider's real aggregated rating and review count → AC-5

## Commands
- [ ] `npm run build` (root) → passes (tsc + vite) → all
- [ ] `cd functions && npm run build` → passes → all backend
- [ ] Deploy rules, then attempt a direct client `updateDoc(doc(db,'orders',id), …)` from the browser console → **permission denied** → AC-1 (0003a)
- [ ] Attempt a direct client write to `liveLocations/{orderId}` as a non-assigned user → **denied**; a direct client write to `reviews/{id}` → **denied** → AC-6 (0003b), AC-7 (0003c)

## Value-sourcing checks (edge that breaks if mis-sourced)
- [ ] Due-time gate: try `service_started` before `dueDate − 15 min` → rejected "too early"; with `dueDate == null` → allowed + warning logged (fails open) → 0003a AC-2
- [ ] Auto-approve: a `completed` order older than `AUTO_APPROVE_AFTER_MS` with no action → scheduler sets `approved` + `autoApproved: true`; a dispute landing first is **not** stomped (transactional re-read) → 0003a AC-5
- [ ] Review idempotency: submit twice for one order → second rejected, provider/service aggregates unchanged, single `reviews/{orderId}` doc → 0003c AC-4
- [ ] Service aggregate target: an order whose `service.serviceId` is empty → `submitReview` rejects rather than aggregating into `services-catalog/""` → 0003c value sourcing
- [ ] Aggregate math: after N reviews, `users/{providerId}.rating == ratingSum/ratingCount` and `services-catalog/{serviceId}.rating == serviceRatingSum/serviceRatingCount` → 0003c AC-3

## Acceptance-criteria coverage
- **0003a** AC-1 (orders lock) · AC-2 (due gate) · AC-3 (prominent settlement) · AC-4 (approve/dispute) · AC-5 (auto-approve) · AC-6 (notifications) · AC-7 (only client, only from completed)
- **0003b** AC-1 (subscribe/teardown) · AC-2 (interpolate) · AC-3 (heading) · AC-4 (Moving/Stopped/Arrived) · AC-5 (throttled route) · AC-6 (write rules) · AC-7 (waiting/stale)
- **0003c** AC-1 (prompt) · AC-2 (submitReview + order stamp) · AC-3 (aggregates) · AC-4 (idempotent) · AC-5 (real display) · AC-6 (provider notified) · AC-7 (rules)
