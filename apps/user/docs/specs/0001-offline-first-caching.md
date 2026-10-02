# 0001. Offline first caching with Firestore persistence and Cloud Functions sync queue

**Date**: 2026-10-02
**Status**: Proposed

## Summary

The app enables Firestore's native `persistentLocalCache` for offline reads and automatic write queuing to Firestore. Additionally, a custom background sync queue persists Cloud Functions calls (bookings, messaging, consultation confirmations) to IndexedDB and syncs them automatically when reconnected. Queued actions show in the UI with retry controls and per-item discard. This keeps the app functional offline and guarantees users never lose work to Cloud Functions services.

## Context

The PWA Phase 1 (install prompts, notifications, offline indicator) is built and deployed. Phase 2 now adds offline capability. Today, when users go offline and try to fetch data or transact with Cloud Functions, the app breaks: reads fail and writes to backend services (bookings via callable, messaging via callable, payment init via callable, consultation confirmation via callable) are lost. A services marketplace must serve field experts and customers in areas with spotty connectivity, and both depend on being able to queue writes and track work even when the network drops. 

The Firestore SDK (already in use) includes `persistentLocalCache`, which handles offline reads and caches writes automatically. However, Cloud Functions callables (booking creation, message sending, payment init, consultation confirmation) do not queue automatically; writes to those must be custom-queued. The scope of this phase is to add a minimal custom queue for these callables only, leveraging Firestore's native offline support for everything else.

The project already runs a service worker with Workbox (from Phase 1), making this the right time to add background sync for queued callables. The stack is Firebase (Firestore, Cloud Functions) and React 19 on Vite, both chosen for offline support.

## Requirements

**User stories**:
- As a user booking a service, I want my booking request to succeed offline and sync when I reconnect, so I never lose work to a network glitch.
- As a user viewing orders, I want to see my recent orders even offline, and the app refreshes them silently when I reconnect.
- As a provider consulting with a client, I want to confirm consultation completion offline and have it sync automatically, so connectivity does not block my work.

**Acceptance criteria** (the contract, each criterion is independently checkable):
- **AC-1**: Firestore reads (onSnapshot, get) return cached data from `persistentLocalCache` when offline; when online, background refresh syncs silently via the SDK.
- **AC-2**: Firestore writes (set, update, delete) queued by `persistentLocalCache` sync automatically on reconnection; queue persists across browser restart (native SDK behavior).
- **AC-3**: Cloud Functions callables that fail offline (no network) are queued to IndexedDB; queue persists across browser restart.
- **AC-4**: Queued Cloud Functions callables sync immediately when the app detects a connection (via Firestore online state, not bare navigator.onLine); no user action required.
- **AC-5**: Queued callables retry automatically up to 3 times with exponential backoff (1s, 2s, 4s delay between attempts) on failure; each retry reschedules via persistent timestamp, surviving SW restarts.
- **AC-6**: Users see queued callables in the UI with status (pending, syncing, error) and completion info (e.g., booking ID once confirmed); failed callables expose retry and per-item discard buttons.
- **AC-7**: The useOfflineSync hook exposes {queueCallable(callable, payload), pendingActions: Array, syncStatus: 'idle' | 'syncing' | 'error', discardAction(id), clearQueue()}; components can query and react to queue state.
- **AC-8**: Service Worker background sync API (tagName: 'offline-sync') handles persistent sync via `addEventListener('sync', ...)` on browsers that support it; app-level fallback syncs on next app open or visibility change.
- **AC-9**: Synced callables execute as the authenticated user; the SW receives the current UID from the app on auth state changes and rejects processing if UID is absent (enforces user scoping).
- **AC-10**: On sign-out, all cached Firestore data and queued callables are cleared immediately to prevent leakage on shared devices.
- **AC-11**: Offline conflicts on Firestore writes use Firestore's native last-write-wins (server overwrites local if concurrent). For Cloud Functions callables, idempotency is enforced: each callable includes a `sync_queue_id` (UUID) as an idempotency key; Functions must deduplicate on this key across retries.

## Options considered

### Option 1: Custom Firestore caching layer (skip Firestore offline persistence, build custom)

Implement custom caching and retry logic in the app layer via React hooks and IndexedDB. Do not enable Firestore's native `persistentLocalCache`. Full control, no new dependencies.

**Pros**:
- Full control over caching TTL, invalidation, and retry timing
- Easy to instrument and debug (all logic in app)
- Can optimize per collection (different policies for orders vs consultations)

**Cons**:
- High boilerplate; every hook that reads data must wrap Firestore calls
- Easy to miss edge cases (sign-out, security rules, cache eviction)
- No deduplication of concurrent reads; potential duplicate writes
- Duplicates work Firestore SDK already does
- Maintenance burden; more code to own long term

### Option 2: Firestore's native persistentLocalCache plus custom callable queue (recommended)

Enable Firestore's built-in `persistentLocalCache` for all Firestore reads and writes (Firestore does this automatically). Build a separate minimal custom queue in IndexedDB for Cloud Functions callables only (bookings, messaging, confirmations), which Firestore cannot queue.

**Pros**:
- Firestore offline persistence is battle tested, mature, and already in the SDK
- Security rules and write ordering enforced by the SDK
- Minimal custom code; only the callable queue is custom built
- Separates concerns: reads and Firestore writes on SDK, callables on custom queue
- Easier to test and debug; less surface area
- No new dependencies; no learning curve

**Cons**:
- Must integrate with Service Worker for callable background sync (medium complexity)
- Requires callable idempotency keys for safe retries
- Firebase security rules still apply; offline writes that fail auth rules are still lost on sync

### Option 3: TanStack Query for reads plus custom callable queue

Use react-query for Firestore read caching and stale while revalidate, plus a separate custom queue for callables. Requires learning a new library.

**Pros**:
- react-query handles stale while revalidate natively
- Enterprise proven; good ecosystem and DevTools

**Cons**:
- Extra dependency; added learning curve
- Still need custom callable queue on top (option 2 already has that)
- Complicates onSnapshot adaptation; not a perfect fit for Firestore realtime
- Duplicates Firestore's own offline persistence

## Decision

**Chosen option**: Option 2: Firestore's native persistentLocalCache plus custom callable queue

Enable `persistentLocalCache({ tabManager: persistentMultipleTabManager() })` in the Firebase config to handle all Firestore reads and writes offline. Build a minimal custom IndexedDB queue in the Service Worker for Cloud Functions callables that fail offline (booking creation, messaging, consultation confirmation). The Service Worker background sync API syncs queued callables on reconnection and on app visibility change. Callables include a `sync_queue_id` (UUID) as an idempotency key for safe retries.

This approach leverages Firestore's battle tested offline support (which the SDK provides automatically) and scopes custom code to only what Firestore cannot queue (callables). The result is simpler, more maintainable, and reduces the blast radius of bugs.

**Implementation skills**: None (no community skills needed for this enhancement)

## Rationale

Firestore's `persistentLocalCache` is a first class feature of the JS SDK; it is battle tested, enforces security rules, handles write ordering, and is already available with no new dependencies. Building a custom caching layer duplicates this work and introduces surface area for bugs (cache eviction, TTL enforcement, concurrency). Option 1 is not recommended.

Option 2 (Firestore native plus custom callable queue) is minimal and clean: Firestore handles the hard part (reads, writes, conflict resolution), and the custom queue handles only what Firestore cannot (Cloud Functions callables). This separation is easy to reason about, test, and maintain. The callable queue is small enough that the team can own it long term.

Option 3 (react-query) is mature but adds a dependency and learning curve. It would still require a custom callable queue on top (so Option 2 is strictly simpler). react-query does not adapt well to Firestore's realtime listeners (onSnapshot); the integration is clunky.

Service Worker background sync API is a huge win for callables: syncs even when the app is closed or the browser restarts. Option 2 leverages this for the callable queue via a secondary index key (idempotency key) to ensure retries are safe.

## Feature design

**Data model sketch**:

Offline state is managed by two independent systems:

1. **Firestore offline persistence** (native to SDK, transparent to app):
   - Managed entirely by the Firebase JS SDK via `persistentLocalCache`
   - Automatic caching and queuing of Firestore reads and writes
   - No app-layer IndexedDB needed for Firestore operations

2. **Cloud Functions callable queue** (IndexedDB, database name: `easybuka_cache`):
   - Table: sync_queue (stores only Cloud Functions callables, not Firestore writes)
     - id (string, primary): UUID
     - callable (string): Cloud Function name (e.g., "confirmBooking", "createBooking")
     - payload (JSON): function arguments
     - sync_queue_id (string): idempotency key (same as id, passed to function for deduplication)
     - userId (string): the authenticated user UID at queue time
     - timestamp (number): when queued (milliseconds since epoch)
     - status (string): "pending" or "syncing" or "error"
     - error (string): error message if status is "error"
     - errorCode (string): error code from the callable (e.g., "BOOKING_NOT_AVAILABLE")
     - retries (number): how many times retried; max 3
     - lastAttempt (number): timestamp of last attempt
     - result (JSON, nullable): the successful return value from the callable once synced

**State transitions**:

Firestore reads and writes: managed by SDK (transparent); no app-level state machine.

Cloud Functions callable queue item: `pending` arrow to `syncing` arrow to (success, remove plus result stored) or (error, stay at `error`, user can retry or discard)

**API surface**:

Only the Cloud Functions callable queue needs custom hooks. Firestore reads and writes use the SDK as is (no app-level wrapper).

| Hook or Event | Signature | Key inputs | Key outputs | Use case |
|---|---|---|---|---|
| useOfflineSync | () arrow {queueCallable, pendingActions, syncStatus, discardAction, clearQueue} | none | Queue management interface | Component visibility into Cloud Functions sync state |
| queueCallable | (callable: string, payload: any) arrow Promise string (queue id) | Cloud Function name, function arguments | Queue ID (UUID) | App catches callable errors, queues for later |
| pendingActions | Array of {id, callable, status, error, errorCode, retries, result} | (read only) | Current queue items | Display pending or failed callables to user |
| syncStatus | 'idle' or 'syncing' or 'error' | (read only) | Global queue status | Show sync indicator in UI |
| discardAction | (id: string) arrow void | Queue item ID | Item removed from queue | User dismisses a failed callable |
| clearQueue | () arrow void | none | All queue cleared | Called on sign-out |
| Service Worker message (sync queue) | postMessage({type: 'queueCallable', callable, payload, sync_queue_id, userId}) | Cloud Function name, arguments, UUID, user UID | acknowledged | App queues a callable after catch block |
| Background sync event | addEventListener('sync', ...) with tag 'offline-sync' | (internal to SW) | Queue items synced; SW posts message to app on completion | Browser persists sync across session close |
| Auth state change message | postMessage({type: 'authStateChanged', uid}) | Current user UID or null | (acknowledged) | App notifies SW of sign in or sign out |

**Value sourcing**:

| Action | Value produced or displayed | Source |
|---|---|---|
| Firestore read returns data | Document content | Firestore SDK's `persistentLocalCache` (automatic) |
| Firestore write offline | Write queued and synced automatically | Firestore SDK's offline write queue (automatic) |
| Cloud Function callable queued offline | Queue ID (UUID) returned to app | App generated in try or catch; stored in sync_queue.sync_queue_id |
| Queued callable shows status | "Pending...", "Syncing...", or "Error: item no longer available" | status and error fields from sync_queue table |
| Retry button state | Enabled if status is 'error' and retries less than 3 | status and retries fields in sync_queue |
| Discard button visibility | Always visible for error or pending items | status field in sync_queue |
| Foreground notification on successful sync | Toast saying "Booking created with ID #123" (example) | App receives result from sync_queue.result after SW posts message |
| Online status used for sync trigger | "Online" or "Offline" | Firestore's built in `onOffline` or `onOnline` listeners (not navigator.onLine) |
| Pending count badge | "2 pending actions" | pendingActions.length from useOfflineSync hook |

**Key invariants**:

- Firestore offline writes respect security rules; if a write fails auth on reconnection, it is removed from the queue and an error is shown
- Sync queue items are scoped to authenticated user ID (stored in sync_queue.userId); cleared on sign-out
- Cloud Functions callables are idempotent: each queued callable includes a `sync_queue_id` (UUID); functions must deduplicate on this key across retries
- Queued callable syncs only once per offline session (idempotency key prevents duplicates); if sync succeeds, item is removed from queue
- Failed callable items remain in the queue until user retries or discards; automatic retries max 3 times
- Service Worker background sync is best effort; if browser does not support it (Firefox, Safari, old browsers), app-level sync on next app open or visibility change is the fallback
- All Cloud Functions callables MUST include `idempotency_key` in their payload for safe retry

**Security model**:

- Firestore offline caching enforces security rules automatically; the SDK will not cache data that fails rule checks
- Cloud Functions callables execute as the authenticated user; the SW receives the current UID via postMessage and rejects callable sync if UID is absent (detects sign-out)
- Sync queue is cleared immediately on sign-out; no cross user leakage on shared devices
- Idempotency keys (sync_queue_id) are UUIDs generated by the app; collisions are computationally infeasible, so no special collision handling is needed
- Payment related callables (initiating Paystack) are NOT queued (excluded from offline flow); payment transactions cannot complete offline and require interactive user confirmation
- All callable errors are logged to console for debugging; failed operations show error details in UI so users know what failed and can retry or discard

**Configuration required**:

- `CACHE_ENABLED`: boolean (default: true). Enables Firestore `persistentLocalCache` on app init.
- `CALLABLE_SYNC_RETRY_MAX_ATTEMPTS`: number (default: 3). Max automatic retries for queued callables.
- `CALLABLE_SYNC_RETRY_BACKOFF_BASE_MS`: milliseconds (default: 1000). Retry delay: 1s, 2s, 4s (exponential backoff equals base times 2^attempt).
- `CALLABLE_SYNC_OFFLINE_QUEUE_MAX_SIZE`: number (default: 100). Max items in sync queue; oldest items evicted when exceeded (FIFO).
- `FIRESTORE_PERSISTENCE_ENABLED`: boolean (default: true). Enables `persistentLocalCache` on Firestore init.
- IndexedDB database name: `easybuka_cache` (no env var; hardcoded in SW).
- Service Worker background sync tag: `'offline-sync'` (hardcoded).

**Critical test scenarios**:

- Happy path (offline Firestore read then Cloud Function write): User goes offline. Reads orders via `onSnapshot` (SDK caches automatically). Attempts to create booking via `createBooking()` callable. Callable fails offline; app catches error and queues it via `useOfflineSync.queueCallable()`. User comes online. SW detects connection via Firestore's online state and syncs queued callable. Booking creation succeeds (returns booking ID). App shows success toast and removes item from queue. Verifies AC-1, AC-3, AC-4, AC-6.
- Offline Firestore write: User offline, modifies an order (e.g., cancels via `updateOrder()` Firestore call). SDK queues write automatically. User comes online. SDK syncs the write. If server version also changed while offline, Firestore's last-write-wins (server overwrites local). Verifies AC-2, AC-11.
- Callable retry exhaustion: Offline callable queued. Reconnects. First sync attempt fails (e.g., "item no longer available"). Retries 2 more times at 1s and 2s delays. All fail. Shows error in UI with error code. User can click "Retry" (restart from attempt 0) or "Discard." Verifies AC-5, AC-6.
- Auth or sign-out: User with queued callables signs out. useOfflineSync is notified (app posts auth state to SW). Sync queue and all metadata wiped. User logs in as different user. No cross user leakage. Verifies AC-9, AC-10.
- Service Worker background sync: User queues callable, browser closes entirely (not just app tab). SW registered background sync event with `readyToSync` event. Browser reopens. OS fires background sync for 'offline-sync' tag. SW processes queue independently. App opens; SW has already synced queued callables. App loads queue state from IndexedDB (empty if sync succeeded). Verifies AC-8.
- Idempotent retry: Callable with idempotency key syncs, succeeds, but network error prevents app notification. SW retries. Cloud Function receives same `sync_queue_id`; Cloud Function checks for duplicate via idempotency key, skips re-execution, returns cached result. App shows success. Verifies AC-5, AC-11.
- Firestore write auth failure: User offline, attempts write to another user's order via `updateOrder(otherId, ...)`. SDK queues write (no client-side auth check). Reconnects. SDK syncs write. Firestore security rule rejects it (ownership check fails). SDK removes from queue and fires error event. App shows error. User cannot retry (auth failure is permanent). Verifies AC-2, AC-9.

## Build plan

Build approach (read from AGENTS.md): not specified; default to end to end slices per Phase 1 pattern (thin vertical slices, each delivering observable value).

1. Enable Firestore persistentLocalCache in config, satisfies AC-1, AC-2, AC-11
   - Update `src/config/firebase.ts` to enable `persistentLocalCache({ tabManager: persistentMultipleTabManager() })`
   - No app code changes; SDK handles caching and offline writes transparently
   - Firestore reads now return from cache when offline; writes queue automatically

2. Create Cloud Functions callable sync queue infrastructure in Service Worker, satisfies AC-3, AC-4, AC-5
   - Extend `sw.ts` with IndexedDB table `sync_queue` for Cloud Functions callables
   - Add functions: openQueue(), storeCallable(), getQueue(), updateStatus(), removeItem(), clearQueue()
   - Add message listener in SW to handle `{type: 'queueCallable', callable, payload, sync_queue_id, userId}`
   - Store items with metadata: id, callable, payload, sync_queue_id, userId, timestamp, status, retries, lastAttempt, error, errorCode

3. Implement useOfflineSync hook, satisfies AC-6, AC-7
   - New hook `src/hooks/use-offline-sync.ts` with return shape: `{queueCallable, pendingActions, syncStatus, discardAction, clearQueue}`
   - queueCallable() posts message to SW and returns queue ID
   - pendingActions and syncStatus read from SW IndexedDB and update on sync events
   - discardAction(id) posts message to SW to remove item from queue
   - Wire hook into auth context and globally available in app

4. Add error-handling wrapper for Cloud Functions callables, satisfies AC-3, AC-4
   - Create helper function `makeCallableOfflineAware(callable)` that wraps any callable
   - On error, checks if offline (via Firestore online state) or network error
   - If offline or network error, catches and calls `useOfflineSync.queueCallable()`
   - Returns queue ID to component or re-throws other errors
   - Update existing callable sites (createBooking, sendMessage, confirmConsultation) to use this wrapper

5. Implement Cloud Functions callable sync processor in Service Worker, satisfies AC-4, AC-5, AC-8
   - Add function `syncQueue()` in `sw.ts` that iterates queue items by timestamp (FIFO)
   - For each item: check UID matches current auth, get Firebase ID token, call the callable with original payload plus sync_queue_id as idempotency key
   - On success: remove from queue, post message to app with result
   - On error: increment retries, update status, log error plus errorCode
   - On retry limit (3): mark status 'error', persist for user action
   - Sync triggered: addEventListener('sync') for tag 'offline-sync' (background sync API)

6. Implement offline detection and background sync trigger, satisfies AC-4, AC-8
   - In app initialization, register Firestore online state listener (not navigator.onLine)
   - On online transition, post message to SW to trigger sync
   - Register app visibility API listener: when tab becomes visible, also trigger sync
   - SW registers background sync event; sync attempts on OS background sync opportunistically

7. Implement auth state sync to Service Worker, satisfies AC-8, AC-9
   - In auth context, whenever auth state changes, post message to SW: `{type: 'authStateChanged', uid}`
   - SW stores current UID and uses it to scope queue processing
   - On sign-out (uid equals null), SW immediately clears all queue items

8. Add UI for sync queue state, satisfies AC-6, AC-7
   - Create `PendingCallablesIndicator` component showing queued and failed callables
   - Shows: callable name, status badge (pending or syncing or error), error message if failed
   - Retry button (only if error): re-attempt sync
   - Discard button: remove from queue
   - Auto-dismiss on success; persist on error
   - Place in `App.tsx` PwaOverlayManager, conditional on syncStatus not equal 'idle'

9. Implement automatic retry with exponential backoff, satisfies AC-5
   - In SW sync processor, on failure check `retries less than 3`
   - Delay: 1000 ms times 2^(retries) equals 1s, 2s, 4s
   - Store `lastAttempt` timestamp; next sync checks delay and reschedules if needed
   - Use `requestIdleCallback()` or `setTimeout()` in SW to defer retry; persistence handles SW restarts

10. Implement per-item discard and queue cleanup, satisfies AC-6
    - useOfflineSync hook exposes `discardAction(id)` which posts to SW
    - SW removes item from IndexedDB
    - App updates pendingActions and UI reflects removal

11. Handle idempotency for safe callable retries, satisfies AC-5, AC-11
    - App generates UUID (sync_queue_id) on queue; passes in payload as `idempotency_key`
    - Callable implementations (Cloud Functions) must check for duplicate via `idempotency_key` in Firestore (e.g., a dedup table or request ID log)
    - On duplicate, return cached result without side effects
    - Document this requirement in Follow-up

12. Implement sign-out cleanup, satisfies AC-9, AC-10
    - Auth context sign-out calls `useOfflineSync.clearQueue()`
    - App posts `{type: 'clearAuthData'}` to SW
    - SW clears entire sync_queue IndexedDB table
    - Firestore SDK also clears its offline cache (native behavior on sign-out)

13. Add analytics and logging, satisfies AC-5
    - Log on queue: `logEvent('callable_queued', {callable, userId})`
    - Log on sync success: `logEvent('callable_synced', {callable, userId, attempts})`
    - Log on error: `logEvent('callable_sync_error', {callable, userId, error, errorCode})`
    - Console log all retries with timestamps

14. Create Cloud Functions idempotency key enforcement, satisfies AC-11
    - Modify existing callables (createBooking, sendMessage, confirmConsultation) to extract `idempotency_key` from payload
    - Query a dedup table or Firestore doc to check if this key was already processed
    - If yes, return cached result; if no, proceed and log the key (atomic write)
    - Document pattern in functions/AGENTS.md for future callables

15. Integration test: offline callable flow end to end, satisfies AC-3, AC-4, AC-5, AC-6, AC-8, AC-11
    - Set up: user online
    - Go offline (DevTools throttle or Network.enable offline)
    - Call a Cloud Function (createBooking)
    - Error caught; callable queued via `makeCallableOfflineAware` wrapper
    - useOfflineSync.pendingActions shows the queued item
    - Reconnect (DevTools restore online)
    - SW syncs queue (retry and success)
    - App receives result from queue; booking ID appears in orders list
    - Retry callable offline, disconnect, reconnect multiple times: verify 3-attempt retry limit
    - Sign-out: queue clears immediately
    - Sign-in as new user: no cross-user items in queue

16. Documentation: offline callable guide, satisfies AC-3, AC-4, AC-5, AC-6, AC-7, AC-8
    - Write `docs/OFFLINE_CALLABLE_GUIDE.md`
    - Explain Cloud Functions callable queueing (not all Firestore writes; only callables)
    - Explain idempotency keys and why they matter for safe retries
    - Code examples: wrapping a callable with `makeCallableOfflineAware`, handling errors
    - Using `useOfflineSync` hook in components
    - Testing: how to simulate offline, inspect sync queue in DevTools
    - Known limitations: browsers without background sync API (will sync on app open)

## Consequences

**Positive**:
- App remains functional offline; users never lose work to Cloud Functions services
- Instant reads from Firestore cache; background refresh eliminates jank
- Service Worker background sync keeps users in sync even if app is closed
- Better UX on spotty networks (common in field service areas)
- Reduced server load; cache hits avoid unnecessary Firestore reads
- Firestore offline persistence is battle tested and mature; minimal custom code

**Negative or tradeoffs**:
- Service Worker and IndexedDB add complexity; harder to debug
- Requires callable implementations to support idempotency keys for safe retries
- Cloud Functions callables need explicit idempotency logic (cannot retry all callables safely)
- Offline conflict resolution for Firestore writes is simple (last-write-wins); complex merge semantics not supported
- Retry logic can mask transient errors; user may not realize action failed until UI shows it
- Service Worker background sync not supported on all browsers (Firefox, Safari); app-level fallback required

**Neutral**:
- New hook (useOfflineSync) is an addition; existing code using direct Firestore and callable patterns still works
- IndexedDB is a new operational concern; team must learn to inspect and clear it
- Service Worker message passing is not familiar to all team members; documentation critical

## Follow-up

- [ ] Implement idempotency key enforcement in existing Cloud Functions (createBooking, sendMessage, confirmConsultation)
- [ ] Set up monitoring dashboard for sync queue depth and error rates in production
- [ ] Decide: should queue be cleared on each app version update (queue versioning strategy)
- [ ] Design UX for long lived queued actions (e.g., a user queued an action 1 hour ago and is still offline; what do they see)
- [ ] Test: browsers without Service Worker background sync (iOS Safari, Firefox) to verify app-level fallback works
- [ ] Profile cache sizes and decide on eviction policy if storage quota nears limit

## References

**Project sources**:
- `AGENTS.md`: Stack (React 19, Firebase, Workbox), established Firebase initialization pattern, security rules approach
- Phase 1 PWA spec (implicit): Service Worker and Workbox setup, offline indicator already present
- Firebase Firestore docs: `persistentLocalCache`, offline persistence, security rules, last-write-wins conflict resolution

**Practices and standards**:
- Offline first: serve cached data immediately, sync in background
- Firestore offline persistence: native SDK feature, battle tested, enforces security rules
- Service Worker background sync API: W3C standard; persists work across browser restart
- Idempotent functions: each Cloud Function call must be safe to retry multiple times with same result (required for safe retries)
- Last-write-wins conflict resolution: simple, eventual consistency approach; used by Firestore and most mobile offline systems
- User scoped cache: isolate cache by authentication context to prevent cross user leakage on shared devices
