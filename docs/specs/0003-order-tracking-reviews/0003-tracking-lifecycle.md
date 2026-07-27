# 0003a. Order tracking lifecycle hardening

Child of [index.md](index.md). Shares the order state machine and `orders` fields defined there.

## Summary

Make the order flow trustworthy. Lock `orders` to backend writes so every change goes through a Cloud
Function, gate "service started" to the scheduled time, and turn the buried Approve button into a clear
settlement step with a Report a problem option and an auto approve safety net so nothing hangs. Then
make sure every state change that matters sends a push notification.

## Requirements

**User stories**:
- As a user, I want a clear, obvious way to confirm I got the service (or report that I did not), so
  settlement reflects reality.
- As a provider, I do not want to be stuck unpaid because a user forgot to approve.
- As a user, I do not want a provider marking a job started before its scheduled time.

**Acceptance criteria**:
- **AC-1**: `firestore.rules` denies all direct client and provider writes to `orders`; the only writers
  are Cloud Functions (Admin SDK). Reads stay allowed for the owning client and assigned provider.
- **AC-2**: `updateOrderStatus` rejects `service_started` when now is before `dueDate` minus a 15 minute
  grace, with a clear error; en route and completed are not time gated. When `dueDate` is `null` (a parse
  failure upstream), the gate fails open (allows the start) and logs a warning, rather than blocking a real
  job over a missing timestamp.
- **AC-3**: On `orders/{id}` details, when status is `completed`, the user sees a prominent Approve action
  and a Report a problem action (not hidden in a side sheet).
- **AC-4**: Approve moves the order to `approved` (via `updateOrderStatus`); Report a problem moves it to
  `disputed` with a reason, stamps `disputedAt`, and stops auto approve.
- **AC-5**: A scheduler auto approves orders that sit in `completed` past the window (24 hours in
  production, compressed under `DEMO_MODE`) with no user action, setting `orderStatus: "approved"` and
  `autoApproved: true`. It re-reads each order inside a transaction and only writes if it is still
  `completed`, so a dispute that lands after the scheduler's query cannot be stomped back to `approved`.
- **AC-6**: Every state change notifies the party who needs to know (matrix below); no state change is
  silent. Dispute also notifies the admin.
- **AC-7**: The user cannot approve or dispute an order that is not `completed`, and only the order's own
  client can (enforced server side).

## Rationale (inline)

Routing every mutation through callables is the real fix for the write bypass (see rationale.md flaw 1):
once `orders` is backend write only, the callable's checks are the only path and cannot be skipped. The
due time gate lives server side for the same reason. Auto approve and dispute are the settlement safety
net the money step needs. The notification audit is folded here because status changes already live in
`updateOrderStatus`.

## Feature design

**State machine & new fields**: see the Shared contract in [index.md](index.md). This child implements it.

**API surface** (all in `functions/src/index.ts`):
| Surface | Change | Inputs | Outputs | Auth | Errors |
|---|---|---|---|---|---|
| `updateOrderStatus` | add due time gate on `service_started`; add `disputed` as a client action carrying `disputeReason`; keep existing gates | `orderId`, `newStatus`, `disputeReason?` | `{ success, orderId, newStatus }` | provider for provider statuses, client for `approved`/`disputed` | not found, unauthorized, `too early` (before due time), invalid transition |
| `autoApproveCompletedOrders` (new `onSchedule`) | approve stale `completed` orders | none (scheduled) | writes | Admin SDK | logged only |
| `firestore.rules` `/orders/{orderId}` | remove `allow update`; keep read for client and provider; no client create/update/delete | | | | |

**Notification matrix** (all via the existing `sendPushNotification`; keep the current en route / started /
completed / approved messages, add the new rows):
| Event | Notify | Message intent |
|---|---|---|
| `provider_en_route` | user | provider is on the way (existing) |
| `service_started` | user | provider started your service (existing) |
| `completed` | user | mark complete, please approve (existing) |
| `approved` (by user) | provider | user approved, great work (existing) |
| `approved` (auto) | user and provider | auto approved after the window (new) |
| `disputed` | provider and admin | user reported a problem (new) |
| review submitted | provider | you received a rating (in 0003-reviews-ratings) |

**Value sourcing**:
| Action | Value produced | Source |
|---|---|---|
| due time gate | `dueDate` | `orders/{id}.dueDate` (set by `verifyPayment`, may be `null`); grace is a constant `SERVICE_START_GRACE_MS` (15 min) |
| auto approve trigger | completed timestamp | `orders/{id}.statusHistory.completed`; window `AUTO_APPROVE_AFTER_MS`; scheduler cadence `SCHEDULER_AUTO_APPROVE` (see Configuration) |
| dispute reason | text | client input, passed to `updateOrderStatus` |
| admin notification target | admin fcmToken | `users/{ADMIN_UID}.fcmToken` (ADMIN_UID already in `firestore.rules`); skip send if absent, still flag |

**Key invariants**:
- `orders` is only ever written by Cloud Functions.
- Status only advances along the state machine; `updateOrderStatus` rejects any other jump.
- Auto approve never fires on a `disputed` order, enforced by a transactional re-read of the status just
  before the write (not merely by the initial query), so a dispute racing the scheduler wins.
- Due time gate cannot be bypassed (server enforced), independent of what the provider app shows.

**Security model**:
- `orders`: read by the owning client or assigned provider; no client writes at all.
- `updateOrderStatus`: provider only for `provider_en_route`/`service_started`/`completed`; client only for
  `approved`/`disputed`, and only from `completed`.

**Configuration required** (constants beside the existing `DEMO_MODE`/`TIMING` block in `functions/src/index.ts`):
- `SERVICE_START_GRACE_MS`: 15 min (how early before `dueDate` a provider may mark started).
- `AUTO_APPROVE_AFTER_MS`: 24h in production, `DEMO_MODE` compressed (mirror the `TIMING` pattern, e.g. a few
  minutes in demo).
- `SCHEDULER_AUTO_APPROVE`: the `onSchedule` cadence, e.g. `every 15 minutes` (production) / `every 1 minutes`
  (`DEMO_MODE`), matching how `enforcePaymentTimeout` is set.

**Critical test scenarios**:
- Happy path: provider advances en route then (after due time) started then completed; user taps Approve;
  both notified, verifies **AC-2, AC-3, AC-6**.
- Too early: provider tries `service_started` before due time minus grace; rejected, verifies **AC-2**.
- Bypass blocked: a direct client/provider write to `orders` is denied by rules, verifies **AC-1**.
- Auto approve: a `completed` order with no user action past the window is auto approved, verifies **AC-5**.
- Dispute: user reports a problem; order becomes `disputed`, auto approve does not fire, admin notified,
  verifies **AC-4, AC-6**.
- Authz: a non owner tries to approve; rejected, verifies **AC-7**.

## Build plan

Thin end to end first (no build approach on record, so end to end slices assumed), then thicken:

1. `firestore.rules`: remove `allow update` on `/orders`; keep read for client and provider; deploy,
   satisfies **AC-1**.
2. `updateOrderStatus`: add the `service_started` due time gate (`SERVICE_START_GRACE_MS`) and the
   `disputed` client action (`disputeReason`, `disputedAt`), with notifications for both, satisfies **AC-2, AC-4, AC-6, AC-7**.
3. `autoApproveCompletedOrders` scheduler (`SCHEDULER_AUTO_APPROVE`): query stale `completed` orders past
   `AUTO_APPROVE_AFTER_MS`, then for each, in a transaction, re-check it is still `completed` before setting
   `approved` + `autoApproved: true` (so a late dispute is not stomped), notify both, satisfies **AC-5, AC-6**.
4. `order-details.tsx`: replace the buried Approve with a prominent action bar at `completed` (Approve +
   Report a problem with a reason input), and use the shared `functions` from `@/config/firebase`;
   show the due time and a locked hint before it, satisfies **AC-3, AC-4**.
5. Walk the flow in the running app (advance, approve, dispute, and let one auto approve). (Verification.)

## Consequences

**Positive**: closes the write bypass; timing is enforced where it cannot be skipped; settlement never
hangs; the notification gaps are filled.
**Negative**: the provider app must call `updateOrderStatus` for every change (no more direct writes) or
its updates stop working; auto approve and dispute add terminal paths downstream systems must handle.
**Neutral**: a new scheduler joins the existing schedulers; `autoApproved` and `disputed` become states
reporting must account for.
