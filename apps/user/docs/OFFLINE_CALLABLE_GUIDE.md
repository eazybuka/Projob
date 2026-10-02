# Offline Cloud Functions Callable Guide

## Overview

EasyBuka now supports offline-first functionality for Cloud Functions callables. When users go offline and attempt to call a Cloud Function (e.g., booking a service, sending a message), the call is automatically queued to IndexedDB and synced when the user reconnects.

This guide covers:
- How offline sync works
- How to integrate it with your components
- How to handle errors
- How to test offline flows
- Idempotency requirements for callables

## How It Works

### Three-Layer Architecture

1. **Firestore Offline Persistence** (automatic via SDK)
   - All Firestore reads are cached automatically
   - Firestore writes (set, update, delete) are queued automatically by the SDK
   - No app-level code needed

2. **Cloud Functions Callable Queue** (custom, in Service Worker)
   - Cloud Function calls that fail offline are queued to IndexedDB
   - Queue persists across browser restart
   - Syncs automatically when reconnected

3. **UI Feedback** (via React components)
   - `PendingCallablesIndicator` shows queued/failed actions
   - Users can retry or discard failed items
   - Toast notifications on success/failure

### Data Flow

```
User goes offline
    ↓
Component calls Cloud Function via callOfflineAware()
    ↓
Call fails (network error)
    ↓
Error caught, callable queued to IndexedDB
    ↓
User sees pending status in PendingCallablesIndicator
    ↓
User reconnects (online event or tab visible)
    ↓
Service Worker notifies app to sync
    ↓
App executes queued callables
    ↓
Queued item removed on success, shows error on failure
    ↓
User sees success notification or retry button
```

## Integration: Wrapping Your Callables

### Step 1: Extract `useOfflineSync` in Your Component

```typescript
import { useOfflineSync } from '@/hooks/use-offline-sync';

export function BookingForm() {
  const { queueCallable } = useOfflineSync();
  
  // ... rest of component
}
```

### Step 2: Wrap Cloud Function Calls

Use `callOfflineAware()` to wrap any Cloud Functions callable:

```typescript
import { callOfflineAware } from '@/lib/offline-callable';
import { functions } from '@/config/firebase';
import { httpsCallable } from 'firebase/functions';

export async function handleBooking(bookingData: any, queueCallable: any) {
  try {
    const result = await callOfflineAware(
      'createServiceRequest',  // Cloud Function name
      bookingData,             // Payload (includes idempotency_key automatically)
      queueCallable            // Queue function from useOfflineSync
    );
    
    // Success: booking created
    toast.success('Booking confirmed!');
    return result.requestId;
  } catch (error) {
    // Error was either not a network error, or queuing failed
    toast.error('Failed to book service');
    throw error;
  }
}
```

### Step 3: Handle Async Nature of Queued Calls

When a call is queued offline, it returns a never-resolving promise (by design). The actual result comes via sync later. For components that need immediate feedback:

```typescript
export function BookingForm() {
  const { queueCallable, pendingActions, syncStatus } = useOfflineSync();
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(data: any) {
    setIsSubmitting(true);
    
    try {
      const result = await callOfflineAware(
        'createServiceRequest',
        data,
        queueCallable
      );
      
      // If we get here, call succeeded immediately
      toast.success('Booking confirmed!');
      navigate(`/orders/${result.requestId}`);
    } catch (error) {
      // Either network error (queued) or non-network error
      if (navigator.onLine) {
        // Online but got an error—something's wrong
        toast.error('Booking failed. Please try again.');
      } else {
        // Offline—call was queued
        toast.info('Offline. Your booking will be sent when online.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  // Show pending count while syncing
  const pendingCount = pendingActions.filter(a => a.status !== 'error').length;
  
  return (
    <>
      <form onSubmit={handleSubmit}>
        <button disabled={isSubmitting || pendingCount > 0}>
          {syncStatus === 'syncing' ? 'Syncing...' : 'Book Service'}
        </button>
      </form>
      <PendingCallablesIndicator />
    </>
  );
}
```

## Cloud Functions: Idempotency Requirements

**Every Cloud Function callable that can be queued offline MUST implement idempotency checks.**

### Why Idempotency Matters

When a callable fails and retries, the same operation may execute multiple times. Without idempotency, you get:
- Duplicate bookings
- Duplicate messages
- Duplicate charges

Idempotency ensures the same call executed 10 times produces the same result as executed once.

### How to Implement

At the top of your callable, extract and check the `idempotency_key`:

```typescript
export const createServiceRequest = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) throw new Error("You must be signed in.");

      const userId = request.auth.uid;
      const { idempotency_key, /* ...other fields... */ } = request.data;

      // Check if this is a duplicate call (offline sync retry)
      const {isDuplicate, cachedResult} = await checkIdempotency(
        idempotency_key,
        request.data
      );
      
      if (isDuplicate) {
        logger.log(`Returning cached result for ${idempotency_key}`);
        return cachedResult;  // Return same result as first attempt
      }

      // ... Proceed with normal logic ...
      // Create the service request, etc.

      // On success, store the result for future duplicate calls
      const result = {success: true, requestId};
      await storeIdempotencyResult(idempotency_key, result);
      return result;
    } catch (error: any) {
      logger.error("Error:", error);
      throw new Error(error.message || "Failed");
    }
  }
);
```

### The `idempotency_key` Field

- Comes from the offline sync queue (UUID)
- Included automatically by `callOfflineAware()`
- Persists across retries
- Expires after 24 hours in Firestore (`idempotencyKeys` collection)

### Idempotent Callables (Already Implemented)

- ✅ `createServiceRequest`
- ✅ `createConsultationRequest`

### Callables That Need Updates

Check these to see if they need idempotency:
- `sendMessage`
- Any other mutation that could be called offline

## Testing Offline Flows

### Simulate Offline in Chrome DevTools

1. Open DevTools (F12)
2. Go to **Network** tab
3. Check the **Offline** checkbox
4. Perform an action (booking, messaging, etc.)
5. Verify it queues in `PendingCallablesIndicator`
6. Uncheck **Offline** to reconnect
7. Verify sync happens automatically

### Manual Test Checklist

- [ ] Go offline, book a service
  - [ ] See "pending" status in indicator
  - [ ] Reconnect
  - [ ] Booking syncs automatically
  - [ ] Booking appears in orders list

- [ ] Go offline, send a message
  - [ ] See pending in indicator
  - [ ] Reconnect
  - [ ] Message syncs
  - [ ] Message appears in conversation

- [ ] Go offline, trigger a failure (e.g., booking an unavailable service)
  - [ ] See error in indicator
  - [ ] Verify error message shown
  - [ ] Click "Retry" button
  - [ ] See retry count increase (up to 3)
  - [ ] After 3 retries, offer manual discard

- [ ] Go offline, then sign out
  - [ ] See queue cleared
  - [ ] Reconnect
  - [ ] No sync occurs
  - [ ] Sign in as different user
  - [ ] No cross-user leakage

- [ ] Go offline, queue multiple actions
  - [ ] Close browser entirely
  - [ ] Reopen app
  - [ ] Queue still persists
  - [ ] Go online
  - [ ] All actions sync in order (FIFO by timestamp)

### Reading Debug Logs

Check browser console for offline sync logs:

```
[useOfflineSync] Booking1 synced successfully
[offline-callable] createServiceRequest failed, queuing for sync
[sw] Background sync triggered. 2 items to sync.
[useOfflineSync] Booking2 failed, will retry in 1000ms
[idempotency] Returning cached result for key: <uuid>
```

## Known Limitations

### 1. Browsers Without Service Worker Background Sync

**Affected:** Firefox, Safari on iOS
**Behavior:** Queued actions sync only when:
- App tab becomes visible
- App is opened again (on next session)

**Workaround:** App-level visibility listener triggers sync on visibility change (see `useOfflineDetection` hook).

### 2. Never-Resolving Promise for Queued Calls

When a call is queued offline, it returns a promise that never resolves. This is intentional—the sync queue owns the retry logic.

**In practice:** Show optimistic UI immediately, don't wait for the promise. Example:

```typescript
// ❌ Don't do this (will wait forever while offline)
const result = await callOfflineAware('createServiceRequest', data, queueCallable);

// ✅ Do this (show optimistic UI, let queue handle sync)
callOfflineAware('createServiceRequest', data, queueCallable).catch(() => {
  // Only rejects if online and call fails, or queueing fails
  toast.error('Failed to book service');
});

// Optimistic UI update happens immediately
navigate(`/services/match-result/${estimatedRequestId}`);
```

### 3. Idempotency Key Must Be Extracted

Cloud Functions callables must explicitly extract and check `idempotency_key` from the payload. This is NOT automatic—you must call `checkIdempotency()` in each callable.

### 4. Storage Quota

IndexedDB has a ~50MB quota per origin. The sync queue is tiny (a few KB per item), but if the app caches large amounts of data:
- Monitor storage usage: `navigator.storage.estimate()`
- Implement cache eviction if needed (see Follow-up in spec)

## API Reference

### `useOfflineSync()` Hook

```typescript
const {
  queueCallable,      // (callable: string, payload: any) => Promise<string>
  pendingActions,     // Array<{id, callable, status, error, retries, result}>
  syncStatus,         // 'idle' | 'syncing' | 'error'
  discardAction,      // (id: string) => Promise<void>
  clearQueue,         // () => Promise<void>
  performSync,        // () => Promise<void>
} = useOfflineSync();
```

### `callOfflineAware()` Function

```typescript
const result = await callOfflineAware<T, R>(
  functionName: string,     // Cloud Function name
  payload: T,              // Function arguments (includes idempotency_key)
  queueCallable?: (name: string, payload: T) => Promise<string>  // Queue callback
): Promise<R>
```

Returns: The Cloud Function's return value on success, or never-resolves if queued.

### `useOfflineDetection()` Hook

```typescript
const { isOnline, onSyncReady } = useOfflineDetection(
  onSyncReady?: () => void  // Called when going online or tab becomes visible
);
```

### Cloud Functions Utilities

In `functions/src/index.ts`:

```typescript
// Check if a call is a duplicate (offline sync retry)
const {isDuplicate, cachedResult} = await checkIdempotency(
  idempotencyKey: string,
  callableData: any
);

// Store result for future duplicate detection
await storeIdempotencyResult(idempotencyKey: string, result: any);
```

## Analytics Events

The offline system logs these events to Firebase Analytics:

- `offline_callable_queued` — A callable was queued (user went offline)
  - `callable`: function name
  - `userId`: user ID
  - `timestamp`: milliseconds since epoch

- `offline_callable_synced` — A queued callable synced successfully
  - `callable`: function name
  - `userId`: user ID
  - `attempts`: number of sync attempts (including retries)

- `offline_callable_sync_error` — A sync attempt failed (will retry)
  - `callable`: function name
  - `userId`: user ID
  - `error`: error message
  - `errorCode`: Firebase error code
  - `attempt`: which retry attempt (1, 2, or 3)

- `offline_callable_sync_failed` — A callable failed after max retries
  - `callable`: function name
  - `userId`: user ID
  - `error`: error message
  - `errorCode`: Firebase error code
  - `maxAttempts`: 3

Monitor these events in Firebase Console or your analytics dashboard to track offline usage patterns.

## Troubleshooting

### "User is not authenticated" on Sync

**Cause:** The callable requires `request.auth`, but the app signed out while a call was queued.

**Fix:** Queue is automatically cleared on sign-out. This is expected behavior.

### "Failed after 3 retries" - Same Error Each Time

**Cause:** The error is not transient (network glitch), but a real validation failure.

**Examples:**
- "Service not available" (booking sold out while offline)
- "User not verified" (account revoked)
- "Amount too high" (price changed)

**Fix:** User must discard and re-attempt with valid data. Show the error message to guide them.

### "Duplicate call detected" - But I Only Clicked Once

**Cause:** Your callable already has idempotency logic (good!), and the offline queue is hitting it on retry.

**Fix:** This is working as designed. The `idempotencyKeys` collection stores prior results. You can clear it manually if testing, or it expires after 24 hours.

## See Also

- **PWA Guide**: `docs/PWA_ARCHITECTURE.md` — offline indicator, install prompts
- **Firestore Offline Persistence**: Firebase docs on `persistentLocalCache`
- **Spec**: `docs/specs/0001-offline-first-caching.md` — full design decision
