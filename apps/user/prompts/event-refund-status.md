# Prompt: Show cancelled-event refund status on the buyer's ticket orders

## Goal

When an event is cancelled, `functions/src/payments/event-refunds.ts` refunds each paid ticket order
to the buyer's card and sets `eventOrders/{id}.refundStatus` (`queued` → `processing` → `refunded`,
or `refund_error` while it is retried). Buyers are told by push/in-app notification, but the Orders
page (Events tab) still lists the order as if nothing happened. Show the status there.

Requested directly by the owner ("also do this please … the buyer's side of the user app doesn't
show a Refunded label yet").

## Changes

1. `interfaces/interfaces.ts`: add `refundStatus?: string` to `EventProps`.
2. `src/page/order/order.tsx`, eventOrders listener: map
   `refundStatus: item.refundStatus || (item.paymentStatus === "refunded" ? "refunded" : undefined)`.
3. `src/lib/column.tsx`, `useEventColumns` → `eventName` cell: under the name, a small badge from
   `info.row.original.refundStatus`:
   - `refunded`: green, "Refunded to your card"
   - `queued` / `processing` / `refund_error`: amber, "Event cancelled · refund in progress"
     (`refund_error` is retried by the backend and handled by an admin, so the buyer sees the same
     message; no error detail is shown to them)

No new reads: the page already listens to the buyer's `eventOrders`.

## Checks

- `npm run build`, lint the three files.
- With an order whose `refundStatus` is set, the Events tab shows the badge; other orders unchanged.
