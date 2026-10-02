# Messaging Access Control for Resolved Services

**Date:** 2026-10-01  
**Status:** Architecture  
**Goal:** Hide messaging UI from users after a service/consultation is resolved, while preserving message history for admin audit.

---

## Overview

When a service or consultation reaches a terminal state (e.g., `completed`, `approved`, `cancelled`, `refunded`), users should **not be able to send new messages** and the messaging UI should be **hidden**. However:

- Messages remain in Firestore (not deleted) for admin/dispute review
- Admins can still view the full conversation history
- Permission checks happen both on client (UX) and backend (security)

**User experience:**
- Active services → messaging visible and functional
- Resolved services → read-only view or hidden (depends on UX choice)
- Admins → always see full history with metadata

---

## 1. Database Schema Changes

### 1.1 Extend `Booking` interface (provider & user apps)

Add a `resolvedAt` timestamp and `resolutionStatus` to track when/why a service ended:

```typescript
export interface Booking {
  // ... existing fields
  id: string;
  status: 'pending' | 'accepted' | 'declined' | 'completed' | 'cancelled' | 'refunded' | 'disputed';
  
  // NEW FIELDS
  resolvedAt?: Timestamp;  // Set when status becomes terminal
  resolutionStatus?: string;  // "completed" | "cancelled_client_no_show" | "cancelled_by_client" | "refunded"
}
```

### 1.2 Extend `ConsultationBooking` interface

```typescript
export interface ConsultationBooking {
  // ... existing fields
  id: string;
  status: string;
  
  // NEW FIELDS
  resolvedAt?: Timestamp;
  resolutionStatus?: string;
}
```

### 1.3 Extend `ConversationDoc` interface

Add a read-only marker to check if the linked booking/consultation is resolved:

```typescript
export interface ConversationDoc {
  // ... existing fields
  requestId: string;
  orderId: string | null;
  
  // NEW FIELDS
  isResolved?: boolean;  // Cached: true if linked booking is resolved
  resolvedAt?: Timestamp;  // Timestamp for consistency
}
```

**Why cache on the conversation?**  
- Reduces Firestore reads per message send
- Single source of truth for the messaging UI
- Updated atomically when booking status changes

---

## 2. Permission Logic (Backend + Client)

### 2.1 Terminal Service States

A service is **resolved** when `status` is:
- `completed` (service finished, payment processed)
- `approved` (user approved after completion)
- `cancelled_client_no_show` | `cancelled_provider_no_show` | `cancelled_by_client` | `cancelled`
- `refunded`
- `disputed` (once admin rules, transitions to `approved` or `refunded`)

### 2.2 Client-Side Permission Check

Before rendering the message input:

```typescript
const isServiceResolved = (booking: Booking | undefined) => {
  if (!booking) return false;
  const RESOLVED_STATUSES = [
    'completed', 'approved', 
    'cancelled_client_no_show', 'cancelled_provider_no_show', 'cancelled_by_client', 'cancelled',
    'refunded', 'disputed',
  ];
  return RESOLVED_STATUSES.includes(booking.status);
};

// In conversation component:
if (isServiceResolved(booking)) {
  return <div className="text-gray-500 p-4">Service resolved. Messaging unavailable.</div>;
}
return <MessageInput />;
```

### 2.3 Backend Permission Check (Cloud Function)

When user calls `sendMessage()`:

```typescript
export const sendMessage = onCall(async (request) => {
  const { requestId, text } = request.data;
  const uid = auth.currentUser?.uid;
  
  // 1. Fetch conversation
  const convoSnap = await firestore.doc(`conversations/${requestId}`).get();
  const orderId = convoSnap.data()?.orderId;
  
  // 2. Check booking status
  if (orderId) {
    const bookingSnap = await firestore.doc(`bookings/${orderId}`).get();
    const status = bookingSnap.data()?.status;
    if (isBookingResolved(status)) {
      throw new HttpsError(
        'failed-precondition',
        'This conversation has ended. Service is resolved.'
      );
    }
  }
  
  // 3. Proceed with send
  await firestore.collection('conversations').doc(requestId).collection('messages').add({
    senderId: uid,
    text: text.trim(),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
});
```

---

## 3. UI Changes

### 3.1 Notification Drawer (both apps)

**File paths:**
- `apps/provider/src/components/notifications/notification-drawer.tsx`
- `apps/user/src/components/notifications/notification-drawer.tsx`

**Change:** Before showing the "Reply" link, fetch the booking and check if resolved:

```typescript
const canReplyToNotification = (notification) => {
  const booking = notification.booking; // Assume populated
  return booking && !isServiceResolved(booking);
};

{canReplyToNotification(notification) ? (
  <Link to={`/messages/${notification.requestId}`}>Reply</Link>
) : (
  <span className="text-gray-400 text-sm">Conversation ended</span>
)}
```

### 3.2 Order/Booking Details Page

**File paths:**
- `apps/provider/src/pages/bookings/booking-details.tsx`
- `apps/user/src/page/order/order-details.tsx`

**Change:** Conditionally render messaging UI:

```typescript
{isServiceResolved(booking) ? (
  <div className="p-4 bg-gray-50 rounded border border-gray-200 text-center">
    <p className="text-sm text-gray-600">
      Service resolved ({booking.resolutionStatus}). 
      Messaging is no longer available.
    </p>
  </div>
) : (
  <OrderChatDrawer bookingId={booking.id} />
)}
```

### 3.3 Notifications Page

**File paths:**
- `apps/provider/src/pages/notifications/notifications.tsx`
- `apps/user/src/page/notifications/notifications.tsx`

**Change:** Gray out/disable resolved notification interactions:

```typescript
{notification.booking?.isResolved ? (
  <div className="opacity-60 pointer-events-none">
    <NotificationItem notification={notification} />
    <span className="text-xs text-gray-400 ml-2">Ended</span>
  </div>
) : (
  <button onClick={() => navigate(`/messages/${notification.requestId}`)}>
    <NotificationItem notification={notification} />
  </button>
)}
```

---

## 4. Backend Changes (Cloud Functions)

### 4.1 Update `updateOrderStatus()` 

When booking transitions to a terminal state, sync the conversation:

```typescript
export const updateOrderStatus = onCall(async (request) => {
  const { orderId, newStatus, reason } = request.data;
  
  const TERMINAL_STATUSES = ['completed', 'approved', 'cancelled', 'refunded', 'disputed'];
  
  if (TERMINAL_STATUSES.includes(newStatus)) {
    // Mark booking as resolved
    await firestore.doc(`bookings/${orderId}`).update({
      status: newStatus,
      resolutionStatus: reason,
      resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    
    // Find and mark linked conversation as resolved
    const convoSnap = await firestore
      .collection('conversations')
      .where('orderId', '==', orderId)
      .limit(1)
      .get();
    
    if (!convoSnap.empty) {
      await convoSnap.docs[0].ref.update({
        isResolved: true,
        resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  }
  
  // ... rest of function
});
```

### 4.2 Add Helper: `isBookingResolved()`

```typescript
const isBookingResolved = (status: string): boolean => {
  const RESOLVED_STATUSES = [
    'completed', 'approved',
    'cancelled_client_no_show', 'cancelled_provider_no_show', 'cancelled_by_client', 'cancelled',
    'refunded', 'disputed',
  ];
  return RESOLVED_STATUSES.includes(status);
};
```

---

## 5. Implementation Order

**Phase 1: Backend (1 day)**
1. Add schema fields to interfaces (both apps)
2. Add `isBookingResolved()` helper to `functions/src/index.ts`
3. Update `updateOrderStatus()` to sync conversation doc
4. Update `sendMessage()` with permission check
5. Deploy functions

**Phase 2: Provider App (1 day)**
1. Update notification-drawer.tsx
2. Update booking-details.tsx
3. Update notifications.tsx
4. Test: mark booking as completed, verify messaging hides

**Phase 3: User App (1 day)**
1. Mirror Phase 2 changes
2. Cross-app test with both provider and user

**Phase 4: Polish (0.5 day)**
1. Add read-only conversation view (optional)
2. Update in-app help text

---

## 6. Edge Cases & Notes

| Case | Behavior |
|---|---|
| **Message sent just before resolve** | Backend rejects if status is now terminal |
| **User navigates to old notification** | Shows "Conversation ended" state |
| **Admin needs to respond** | Not covered in this spec; flag for later if needed |
| **Dispute changes status back** | Dispute as `disputed` status → treat as **not resolved** during dispute. Once ruled, transitions to `approved`/`refunded` → **resolved again** |
| **Multiple conversations per booking** | Each conversation has one `orderId`; update logic queries by orderId |

---

## 7. Data Integrity

- **No data deletion:** Messages stay in Firestore forever (audit trail)
- **Backwards compatible:** Missing `isResolved` field defaults to `false` (messaging enabled)
- **Idempotent:** Calling `updateOrderStatus()` twice with same `orderId`/`newStatus` is safe
- **Consistency:** Conversation `isResolved` is a cache; booking `status` is source of truth

---

## Testing Checklist

- [ ] Send message while service is active (succeeds)
- [ ] Manually resolve a booking in Firestore console (set status to `completed`)
- [ ] Refresh messaging page (input hides)
- [ ] Try to send message via DevTools console (backend rejects)
- [ ] Notification for resolved service shows "Conversation ended" label
- [ ] Admin can still view conversation history (if admin panel exists)
