# Returns window (spec 0009, Phase 3 item 11)

## Goal

After a marketplace order is delivered, the buyer has a short window (default 7 days, admin-set) to
return it. The seller's money stays in escrow until the window closes (decided 2026-11-24), so an
accepted return is refunded from money that's still held. Nothing is ever taken back from a seller's wallet.

## Decisions (agreed 2026-11-25)

| Question | Decision |
|---|---|
| When an accepted return is refunded | **When the item is back.** The buyer sends it and marks it sent, then the seller confirms it arrived. If the seller says nothing within `receiveDays` of it being sent, the refund runs anyway. If the buyer never sends it within `sendBackDays`, the return lapses and the seller is paid. |
| Seller doesn't answer a return request | **Auto-accept** after `respondHours` (48h), like cancellation requests. |
| Window | **7 days** by default (admin-set; 0 turns returns off). |
| Non-returnable items | Sellers can switch a product to **not returnable** (`products.returnable: false`), and admins can list whole categories (`platform_settings/returns.nonReturnableCategoryIds`). Each order line keeps `returnable` from the moment of purchase. Non-returnable items can only be returned for a fault, never for a change of mind. |
| Seller's wait | Once the window has run, the extra 48-hour earnings hold is skipped: the hold ends at `deliveredAt + 48h`, so after a 7-day window the seller can withdraw at once. |
| Change of mind | **Allowed** (admin can switch it off). Fault returns (damaged, wrong item, missing items, not as described, counterfeit) refund **in full**. Change-of-mind returns refund the **items only**, and the seller keeps the delivery fee (the same rule as failed deliveries). |

## States

`delivered` (already in the shared type, marked deprecated and never reached) becomes the window state.
Three new states follow it. Each waiting state has one owner and one deadline field, and
`advanceProductOrders` acts on each deadline:

| `deliveryStatus` | Who acts | Deadline field | If nobody acts |
|---|---|---|---|
| `delivered` | Buyer: Keep item, Return item, or leave a review | `returnWindowEndsAt` | Escrow released (`return_window_closed`) |
| `return_requested` | Seller: accept or dispute | `returnRespondBy` (48h) | Accepted automatically |
| `return_accepted` | Buyer: mark sent back (courier + tracking or note) | `returnSendBy` (7d) | Return lapses → escrow released to the seller |
| `return_shipped` | Seller: confirm received, or report a problem | `returnReceiveBy` (7d) | Refunded automatically |
| `returned` (final) | — | — | `paymentStatus: refunded` |

A seller disputing a request, or reporting a problem with what came back, moves the order to the existing
`disputed` state (`disputedFrom` set). Support settles it with `adminSettleProductOrder` (release or
refund), as it does other disputes today. The buyer can cancel a return with "Keep item" while it's
`return_requested` or `return_accepted`; that releases escrow straight away.

## Backend (`functions/`)

1. **`src/payments/return-rules.ts`** (new, pure, unit-tested like `order-rules.ts`):
   - `DEFAULT_RETURN_SETTINGS`: `windowDays: 7` (0 = returns off, ≤ 30), `respondHours: 48`,
     `sendBackDays: 7`, `receiveDays: 7`, `changeOfMindAllowed: true`,
     `returnShipping: "seller_if_fault"` (`"buyer" | "seller" | "seller_if_fault"`).
     `parseReturnSettings` and `loadReturnSettings` read `platform_settings/returns` (cached 1 min).
   - `RETURN_REASONS` (`damaged`, `wrong_item`, `missing_items`, `not_as_described`, `counterfeit`,
     `changed_mind`) and `isFaultReason`.
   - Deadline maths: `windowEndsAt(deliveredMs, nowMs, s)` (measured from the moment of handover, which is
     `deliveryClaimedAt` when the seller claimed delivery, else now; always at least 24h from now),
     `respondBy`, `sendBy` and `receiveBy`.
   - `whoShipsReturn(reason, s)` returns `"buyer" | "seller"`, for the order page's text.
     **No money moves for return postage.** Postage is arranged between the two sides, and the setting only says who arranges it.

2. **Delivery no longer releases escrow straight away.** New `stageOrderDelivered(t, ref, order, reason)` in
   `marketplace.ts`: when returns are on (`windowDays > 0`), it writes `delivered`, `deliveredAt`,
   `returnWindowEndsAt` and `history`, and clears the lifecycle timers. When returns are off it calls
   `stageProductEscrowRelease` exactly as today. It is used by `confirmProductOrderReceived`,
   `verifyProductDeliveryPin` and the auto-complete step in the scheduler. Their notifications change:
   the buyer hears "Delivered. You can return it until {date}", and the seller hears "Delivered. Your
   ₦X is released on {date} once the return window closes" (no "payout credited" yet).
   `adminSettleProductOrder` release still pays at once (support's decision). The payout notice moves
   to the moment of the actual release.

3. **New callables** (`src/payments/order-returns.ts`, using `transition`, `assertBuyer` and `assertSeller`;
   export these helpers from `order-lifecycle.ts`):
   - Buyer `keepOrderItem({orderId})`: from `delivered`, `return_requested` or `return_accepted`, releases
     escrow (`stageProductEscrowRelease(..., "buyer_kept")`).
   - Buyer `requestOrderReturn({orderId, reason, details, images[≤3]})`: only from `delivered` and before
     `returnWindowEndsAt`. The reason must be allowed (change of mind only when enabled). Photos are
     required for fault reasons (at least 1) and are checked against the Storage path
     `product_returns/{orderId}/{uid}/`. It writes `returnRequest {reason, details, images, requestedAt}`
     and `returnRespondBy`, and tells the seller.
   - Seller `respondToReturn({orderId, accept: true})` → `return_accepted` + `returnSendBy`, and tells the
     buyer who ships and by when. `accept: false` needs a `note` and goes to `disputed`
     (`disputeCategory: "return_refused"`) with an `order_dispute` admin alert.
   - Buyer `markReturnSent({orderId, courierName, trackingNumber?, note?})` → `return_shipped` + `returnReceiveBy`.
   - Seller `confirmReturnReceived({orderId})` → refund (see 4).
   - Seller `reportReturnProblem({orderId, note, images?})` → `disputed` (`return_problem`), with an alert.
   - All money calls go through `guardMoneyCall(request, "order_cancel")`.

4. **Refund through the one refund path.** `refundUndeliveredOrder` gains `finalStatus?: "cancelled" | "returned"`
   (default `cancelled`) and `restock?: boolean` (default true). A return refunds with
   `allowed: ["return_shipped"]`, `reason: "returned:<reason>"`, `by: "buyer"`, `finalStatus: "returned"`,
   `keepShippingFee` for change of mind, and `restock` only for change of mind (faulty items don't go back
   on sale; `soldCount` still drops). The coupon sibling check treats `returned` like `cancelled`. The
   file header and the function's doc comment get updated: it now covers "not yet released" orders.

5. **Scheduler** (`advanceOrders`), with four more steps of the same shape (re-checking transaction, `extended`
   skip), plus counts: window closed → release; `returnRespondBy` passed → accept; `returnSendBy`
   passed → lapse and release; `returnReceiveBy` passed → refund. One reminder:
   `return_window_1d` (buyer: "Return window closes tomorrow") through the existing timer, with
   `TIMER_STATUS.return_window_1d = "delivered"`.

6. **Reviews release early.** `submitProductReview` already allows `delivered`. After the review commits,
   when the order is still `delivered` (not in a return), it calls the keep-item release. A review is also
   blocked while a return is open (`return_*`).

7. **Admin.** `adminSettleProductOrder` refund `allowed` adds `delivered` and the `return_*` states.
   `listStuckOrders` gets "Return not answered/received in time" rows (stale deadlines).
   `RUNNING_DEADLINE` (server and shared) adds the four new fields, so `adminExtendOrderDeadline` works on them.
   `OPEN_STATUSES` adds the four states, so a refund from them is allowed and stats see them as open.

8. **Indexes** (`firestore.indexes.json`): `deliveryStatus ==` + each of `returnWindowEndsAt`,
   `returnRespondBy`, `returnSendBy` and `returnReceiveBy`.

9. **Rules.** `firestore.rules`: `platform_settings/returns` is admin write and public read (the product
   page shows the window). New `product_orders` fields stay server-only (check the update rule covers
   them). `storage.rules`: `product_returns/{orderId}/{userId}` mirrors `product_disputes`.

## Shared (`packages/shared`)

- `ProductDeliveryStatus` adds the `return_*` states and `returned`, and un-deprecates `delivered`.
  `ProductOrder` adds `deliveredAt`, `returnWindowEndsAt`, `returnRequest`, `returnRespondBy`,
  `returnSendBy`, `returnReceiveBy` and `returnShipment`.
- `order-lifecycle.ts`: labels (`delivered: "Delivered"`, `return_requested: "Return requested"`,
  `return_accepted: "Return accepted"`, `return_shipped: "Return on its way"`, `returned: "Returned"`),
  `RETURN_REASONS` with labels, `RUNNING_DEADLINE` additions, and `cancelSummary` for `returned:*`.
  Rebuild `dist`.

## User app

- `product-order-details.tsx`: on `delivered`, show a "Return window" card ("You can return this until
  {date}") with **Keep item** and **Return item**, and keep "Leave a review". On `return_*`, show what's
  happening and the next deadline: waiting for the seller; send it back by {date} with who pays postage,
  plus a **Mark as sent** form; waiting for the seller to receive it. Keep item is shown while
  requested or accepted. `returned` shows the refund. The timeline gets Delivered → Return steps when a
  return exists.
- New `components/return-request-modal.tsx`, modelled on `ReportDisputeModal`: reason chips, details,
  up to 3 photos (required for fault reasons) uploaded to `product_returns/...`, and a line on the refund
  ("Full refund" or "Items refunded; the delivery fee isn't").
- New `components/return-sent-modal.tsx`: courier, tracking number and note.
- Product page guarantee strip: "Free returns" becomes "{N}-day returns" when `windowDays > 0`
  (read `platform_settings/returns`).

## Provider app

- `orders.tsx`: add a "Returns" tab (`return_requested`, `return_shipped`) and include those in "Action
  needed" with their deadlines. Return cards show the reason, details and photos, with **Accept return**
  or **Refuse (goes to support)** on a request, and **Received it** or **Report a problem** once shipped.
  A `delivered` order shows "Payment released {date}".
- The refuse and report-a-problem flows reuse `OrderStepModals` note steps (new steps `refuse_return`
  and `return_problem`).

## Admin app

- `OrderLifecycleAdminPanel.jsx`: a "Returns" settings block (window days, respond hours, send-back days,
  receive days, change of mind on/off, who ships returns) saved to `platform_settings/returns`, with the
  same ranges as `parseReturnSettings`.

## Tests

- Unit (`test/return-rules.test.ts`): settings parsing, deadline maths, fault reasons, who ships.
- Emulator (`test/order-returns.test.ts`, the same style as the lifecycle ledger tests):
  - Delivery with returns on → `delivered`, escrow still held; with returns off → released as before.
  - Keep item → released. A review → released.
  - Fault return, full happy path → refunded in full, `returned`, no restock, trial balance OK.
  - Change-of-mind return → items refunded, seller keeps the delivery fee (held 48h), restocked.
  - Card-paid order return → refund goes through Paystack (queued).
  - Scheduler: window closed → released; respond deadline → accepted; send deadline → lapsed and
    released; receive deadline → refunded; an extended deadline is skipped.
  - Seller refuses → `disputed`, with admin refund and release both working from there.
  - Wrong caller and wrong state are refused; a return after the window is refused.
- Rules: `platform_settings/returns` public read, admin write; storage path.

## Docs

- Spec 0009: mark item 11 done with an "As built" line, and update the status line.
- `functions/AGENTS.md`: a "Returns window" gotcha (states, settings, deploy note: the new indexes must
  build before the scheduler steps can query).

## Out of scope (say so in the PR)

- Paying return postage through EazyBuka. Sides arrange it themselves, and the setting says who.
- Partial returns (some items of an order). The whole order is returned.

## Checks

`cd functions && npm run build && npm run lint && npm run test:unit && npm run test:ledger && npm run test:rules`
(with the openjdk@21 PATH), then `npm run build` in `packages/shared`, `apps/user`, `apps/provider` and `apps/admin`.
