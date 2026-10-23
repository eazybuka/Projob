# Prompt: Ticket queries that fit the tightened eventTickets / eventOrders rules

## Goal

`firestore.rules` used to let anyone read every ticket (`eventTickets`: `allow read: if true`) and
any signed-in user read every ticket order, exposing attendees' emails, phones and entry codes.
Both are now readable only by the buyer (`userId`), the event's organiser (`providerId`) and admins.
Firestore refuses a query unless its filters prove every result is allowed, so queries that filter
only on `orderId` or `ticketCode` would now fail. Requested by the owner ("yes please fix them").

## Changes (`src/services/eventService.ts`)

- Import `auth` from `@/config/firebase`.
- `getTicketsByOrderId`: add `where("userId", "==", auth.currentUser?.uid || "")`.
- `getTicketPassById`, the `ticketCode` lookup: add the same `userId` filter.
- Direct `getDoc` reads (`getTicketPassById` step 1, `getEventOrderById`, the order fallback) need no
  change: a buyer reading their own document is allowed; another user's document now fails, and
  those functions already catch errors and return nothing.

Unchanged and already compatible: `getUserTickets` and the Orders/home `eventOrders` listeners
(all filter on `userId`). The ticket page (`/event/:id`) is inside `ProtectedRoute`.

## Checks

- `npm run build`; lint the file.
- A buyer opens their ticket page by order id and by ticket code; another user's id shows "not found".
