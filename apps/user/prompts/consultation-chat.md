# Implementation prompt: In-app consultation chat (call + message the field expert)

## Goal

After a user is matched with / has booked a field expert, let them **call** the expert (native
dialer) and **message** them in a real in-app chat thread. Wire the existing but dead
call/message buttons on the match-result screen and the consultation order page to this.

Reviews & rating are already done (spec 0004 AC-10) — out of scope here.

## Why in-app chat (not WhatsApp/SMS)

User asked for in-app chat. The expert lives in a separate app, so the thread must be a shared
Firestore resource both apps can read/write. No chat backend exists yet — we build the minimal one.

## Data model

**`conversations/{conversationId}`** — one per consultation request. `conversationId === requestId`
(the request exists from the moment of match, before payment, and the order carries `requestId`, so
both surfaces resolve to the same thread). Fields:

- `requestId: string`, `orderId: string | null` (set later, optional)
- `participants: [userId, expertId]` (array, used by rules)
- `userId, userName, userProfileImage`
- `expertId, expertName, expertProfileImage`
- `title: string` (consultationName / expertiseType, for the header)
- `lastMessage: string`, `lastMessageAt: Timestamp | null`, `lastSenderId: string` — **maintained by
  the trigger, not the client**
- `createdAt, updatedAt: Timestamp`

**`conversations/{conversationId}/messages/{messageId}`** (auto-id):

- `senderId: string`, `senderRole: "user" | "expert"`, `text: string`, `createdAt: Timestamp`

No composite index needed (messages order by `createdAt` asc — single field).

## Security rules (add to `firestore.rules`)

Follows the `liveLocations` precedent (client-direct writes to a shared per-request channel, guarded).
Chat messages are the sender's own content, not a privileged/cross-user write, so client-direct writes
+ `onSnapshot` reads are appropriate and match the "Realtime UX uses onSnapshot" rule.

```
match /conversations/{conversationId} {
  allow read: if isSignedIn() && request.auth.uid in resource.data.participants;
  // The user opens the thread, so the user creates the doc; must list self as owner + participant.
  allow create: if isSignedIn()
      && request.auth.uid == request.resource.data.userId
      && request.auth.uid in request.resource.data.participants;
  // lastMessage/updatedAt are maintained by the Admin SDK trigger only — no client update.

  match /messages/{messageId} {
    allow read: if isSignedIn()
      && request.auth.uid in
         get(/databases/$(database)/documents/conversations/$(conversationId)).data.participants;
    allow create: if isSignedIn()
      && request.auth.uid == request.resource.data.senderId
      && request.auth.uid in
         get(/databases/$(database)/documents/conversations/$(conversationId)).data.participants;
    // no update/delete: messages are immutable
  }
}
```

## Cloud Function (add to `functions/src/index.ts`)

**`onConsultationMessageCreated`** — `onDocumentCreated("conversations/{conversationId}/messages/{messageId}")`,
region `us-central1`. On each new message:

1. Update the parent conversation: `lastMessage` (truncated ~120 chars), `lastMessageAt`,
   `lastSenderId`, `updatedAt` (Admin SDK, bypasses the no-client-update rule).
2. Resolve the recipient = the participant who is NOT `senderId`.
3. Look up recipient `users/{uid}.fcmToken`; if present, `sendPushNotificationFieldExpert(...)` with
   title = sender's name, body = the message text, data `{ conversationId, type: "consultation_message",
   click_action: "OPEN_CONVERSATION" }`. Wrap in try/catch + `logger.error("❌ onConsultationMessageCreated error:", e)`.

No new secrets. Must pass `cd functions && npm run build`.

## Client

**New hook `src/hooks/use-conversation.tsx`** (named export `useConversation`):
- Input: `requestId` + the participant/display fields needed to seed the doc (expertId, expertName,
  expertProfileImage, userId, userName, userProfileImage, title, orderId?).
- On mount: `getDoc(conversations/{requestId})`; if missing, `setDoc` with the seed payload
  (`participants: [userId, expertId]`, timestamps via `serverTimestamp()`). Then subscribe with
  `onSnapshot` to `messages` ordered by `createdAt` asc; unsubscribe on cleanup.
- Returns `{ messages, loading, sendMessage(text) }`. `sendMessage` does `addDoc` to the messages
  subcollection with `senderId=auth.uid`, `senderRole="user"`, `text`, `createdAt: serverTimestamp()`.
  Wrap in try/catch → `toast.error` + `console.error`.

**Rebuild `src/page/field-expert/message-expert.tsx`** into a real chat screen (currently a mock
pointing at provider-app routes):
- Read `requestId` (+ optional `orderId`) from query params (`useSearchParams`).
- Load the source doc to get expert/user display fields: prefer the order (`orders/{orderId}`) if
  `orderId` present, else the request (`consultationRequests/{requestId}` — owner-readable). Derive
  `userId/userName/userProfileImage` from `auth.currentUser` + the user's `users` doc as needed.
- Header with the expert's avatar + name + a **Call** button (`<a href={tel:expertPhone}>`) when a phone
  is known.
- Message list (own messages right-aligned mustard `#FFDB58`, expert left-aligned grey), auto-scroll to
  bottom on new messages, empty state ("Say hello 👋").
- Composer: `Textarea`/`Input` + send button; Enter to send; disabled while empty. Brand accent `#FFDB58`.
- Follow code-standards: kebab-case filename, page `export default`, `@/` alias, try/catch + `toast`.

**Wire the buttons:**
- `consultation-match-result.tsx` — the sticky bar Message button currently navigates to the non-existent
  `/messages?...` (404 → home). Change to `/field-experts/message-expert?requestId=${requestId}`. Add a
  **Call** button using `expert.expertPhone` (`tel:`) shown when a phone exists.
- `consultation details.tsx` (order page) — the dead **"Message Consultant"** button gets an onClick →
  `/field-experts/message-expert?requestId=${order.requestId}&orderId=${id}`. Add a **Call** button
  (`tel:${order.expertPhone}`) when present.

Route already exists: `/field-experts/message-expert` → `MessageExpert` (App.tsx). No routing changes
needed (optionally accept the query params only).

## Cross-app contract (document, don't build the expert side)

The expert app must: read/write `conversations/{requestId}` where it is a participant, write messages
with `senderId = expertUid`, `senderRole = "expert"`. Note this in the spec follow-ups / functions
AGENTS.md so the other app team implements the mirror. Reuse `conversationId = requestId`.

## Acceptance checks

1. From a matched consultation, tapping **Message** opens a chat thread; sending a message persists and
   appears instantly (onSnapshot).
2. Tapping **Call** opens the dialer with the expert's number.
3. From Orders → a consultation, **Message Consultant** opens the same thread (same `requestId`).
4. A signed-in non-participant cannot read the conversation or its messages (rules).
5. `cd functions && npm run build` passes; `npm run build` (web) passes; `npm run lint` clean.
6. New message triggers an FCM push to the expert (recipient), not the sender.

## Out of scope (note as follow-ups)

- Unread badges / read receipts (v2).
- A conversations inbox/list screen (this slice is 1:1 per consultation).
- Attachments / images.
