# PWA Architecture & System Design

Visual overview of the PWA system, component interactions, and data flow.

---

## 1. System Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│                          BROWSER / USER DEVICE                       │
├─────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │                     REACT APPLICATION                         │   │
│  │                                                                │   │
│  │  ┌─────────────────────────────────────────────────────────┐ │   │
│  │  │  App.tsx                                                │ │   │
│  │  │  ├─ <InstallPromptSheet />                             │ │   │
│  │  │  ├─ <UpdatePrompt />                                   │ │   │
│  │  │  ├─ <OfflineIndicator />                               │ │   │
│  │  │  ├─ <NotificationPermissionCard />                     │ │   │
│  │  │  └─ useInstallPrompt()                                 │ │   │
│  │  │     usePwaUpdate()                                      │ │   │
│  │  │     useForegroundNotifications()                        │ │   │
│  │  │     useBackgroundSync()                                 │ │   │
│  │  │     useNotificationPermission()                         │ │   │
│  │  └─────────────────────────────────────────────────────────┘ │   │
│  │                                                                │   │
│  │  ┌─────────────────────────────────────────────────────────┐ │   │
│  │  │  HOOKS LAYER (React 19)                                │ │   │
│  │  │                                                          │ │   │
│  │  │  useInstallPrompt()       → beforeinstallprompt event   │ │   │
│  │  │  usePwaUpdate()           → Vite PWA update events      │ │   │
│  │  │  useNotificationPermission() → Notification API         │ │   │
│  │  │  useForegroundNotifications() → Firebase FCM listener   │ │   │
│  │  │  useBackgroundSync()      → IndexedDB + online events   │ │   │
│  │  └─────────────────────────────────────────────────────────┘ │   │
│  │                                                                │   │
│  │  ┌─────────────────────────────────────────────────────────┐ │   │
│  │  │  STORAGE LAYER                                          │ │   │
│  │  │                                                          │ │   │
│  │  │  localStorage:                                           │ │   │
│  │  │  ├─ pwa-visit-count (Number)                            │ │   │
│  │  │  ├─ pwa-dismiss-until (Timestamp)                       │ │   │
│  │  │  ├─ pwa-installed (Boolean)                             │ │   │
│  │  │  └─ pwa-last-update-dismiss (Timestamp)                 │ │   │
│  │  │                                                          │ │   │
│  │  │  IndexedDB (easybuka-sync):                              │ │   │
│  │  │  └─ queued-actions (QueuedAction[])                     │ │   │
│  │  │     ├─ id: string (type-timestamp)                      │ │   │
│  │  │     ├─ type: 'book' | 'message' | 'payment'            │ │   │
│  │  │     ├─ payload: unknown                                 │ │   │
│  │  │     ├─ timestamp: number                                │ │   │
│  │  │     └─ retries: number                                  │ │   │
│  │  └─────────────────────────────────────────────────────────┘ │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                       │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │                   SERVICE WORKER (sw.ts)                      │   │
│  │                                                                │   │
│  │  ┌─────────────────────────────────────────────────────────┐ │   │
│  │  │  PRECACHING (Workbox)                                   │ │   │
│  │  │  └─ App shell, icons, static assets (5 MB max)          │ │   │
│  │  └─────────────────────────────────────────────────────────┘ │   │
│  │                                                                │   │
│  │  ┌─────────────────────────────────────────────────────────┐ │   │
│  │  │  RUNTIME CACHING STRATEGIES                             │ │   │
│  │  │  ├─ api-cache (Stale-While-Revalidate, 5 min)          │ │   │
│  │  │  └─ image-cache (Cache-First, 30 days)                 │ │   │
│  │  └─────────────────────────────────────────────────────────┘ │   │
│  │                                                                │   │
│  │  ┌─────────────────────────────────────────────────────────┐ │   │
│  │  │  FIREBASE CLOUD MESSAGING (FCM)                         │ │   │
│  │  │                                                          │ │   │
│  │  │  onBackgroundMessage(payload)                           │ │   │
│  │  │  └─ showNotification()                                  │ │   │
│  │  │     ├─ title, body, icon, badge                        │ │   │
│  │  │     ├─ actions: [Open, Snooze, Dismiss]                │ │   │
│  │  │     └─ data: { click_action, orderId, ... }            │ │   │
│  │  │                                                          │ │   │
│  │  │  notificationclick event                                │ │   │
│  │  │  └─ Deep link navigation                               │ │   │
│  │  │     ├─ OPEN_CONSULTATION_CALL → /consultation-call    │ │   │
│  │  │     ├─ OPEN_ORDER → /orders/{orderId}                 │ │   │
│  │  │     └─ OPEN_MESSAGES → /messages/{messageId}           │ │   │
│  │  └─────────────────────────────────────────────────────────┘ │   │
│  │                                                                │   │
│  │  ┌─────────────────────────────────────────────────────────┐ │   │
│  │  │  BACKGROUND SYNC (Future)                               │ │   │
│  │  │  ├─ periodicsync event                                  │ │   │
│  │  │  ├─ check-updates (60 min)                              │ │   │
│  │  │  └─ sync-messages (15 min)                              │ │   │
│  │  └─────────────────────────────────────────────────────────┘ │   │
│  │                                                                │   │
│  │  ┌─────────────────────────────────────────────────────────┐ │   │
│  │  │  MESSAGE PASSING                                        │ │   │
│  │  │  ├─ postMessage({ type: 'SKIP_WAITING' })             │ │   │
│  │  │  └─ skipWaiting() → controllerchange event            │ │   │
│  │  └─────────────────────────────────────────────────────────┘ │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                       │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │              NETWORK LAYER                                    │   │
│  │                                                                │   │
│  │  ┌────────────────────────────────┐  ┌─────────────────────┐ │   │
│  │  │   FIREBASE CLOUD MESSAGING     │  │  BROWSER APIS       │ │   │
│  │  │   (FCM)                        │  │                     │ │   │
│  │  │                                │  │  Notification API   │ │   │
│  │  │   getMessaging()               │  │  Service Worker API │ │   │
│  │  │   onMessage() (foreground)     │  │  NavigatorOnLine    │ │   │
│  │  │   onBackgroundMessage()        │  │  IndexedDB API      │ │   │
│  │  │   getToken(vapidKey)           │  │  localStorage       │ │   │
│  │  └────────────────────────────────┘  └─────────────────────┘ │   │
│  │                                                                │   │
│  │  ┌────────────────────────────────┐  ┌─────────────────────┐ │   │
│  │  │   FIRESTORE                    │  │  FIREBASE ANALYTICS │ │   │
│  │  │   (Read-Only from Client)      │  │  (logEvent)         │ │   │
│  │  │                                │  │                     │ │   │
│  │  │   /users/{userId}/fcm-tokens   │  │  pwa_install_*      │ │   │
│  │  │   (Store FCM tokens)           │  │  pwa_notification_* │ │   │
│  │  │                                │  │  pwa_offline_*      │ │   │
│  │  │                                │  │  pwa_update_*       │ │   │
│  │  └────────────────────────────────┘  └─────────────────────┘ │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 2. Data Flow Diagrams

### 2.1 Install Prompt Flow

```
User visits app (1st time)
         ↓
[useInstallPrompt] listens for beforeinstallprompt event
         ↓
Browser fires beforeinstallprompt (if supported)
         ↓
[useInstallPrompt] sets state = 'ready'
         ↓
[InstallPromptSheet] renders bottom sheet
         ↓
User clicks "Install"
         ↓
[useInstallPrompt.prompt()] called
         ↓
Browser shows native install prompt
         ↓
User clicks "Install" in browser prompt
         ↓
Browser installs app, fires 'appinstalled' event
         ↓
[useInstallPrompt] sets state = 'installed'
         ↓
localStorage['pwa-installed'] = 'true'
         ↓
logPwaEvent('pwa_install_accepted') → Firebase Analytics
```

### 2.2 Foreground Notification Flow

```
Firebase sends message while app is open
         ↓
Service Worker: onBackgroundMessage() does NOT trigger
         ↓
React App: useForegroundNotifications() listener triggers
         ↓
onMessage callback fires
         ↓
Toast notification shown (Sonner)
         ↓
logPwaEvent('pwa_notification_received') → Firebase Analytics
         ↓
User taps notification
         ↓
onMessage callback → navigate or dispatch action
         ↓
logPwaEvent('pwa_notification_clicked') → Firebase Analytics
```

### 2.3 Background Notification Flow

```
Firebase sends message while app is closed/backgrounded
         ↓
Service Worker: onBackgroundMessage() triggers
         ↓
showNotification(title, options) called
         ↓
Native notification appears on device
         ↓
User taps notification
         ↓
Service Worker: notificationclick event fires
         ↓
Deep link resolved from event.notification.data
         ↓
navigateOrFocus(target) opens/focuses window
         ↓
Page navigates to deep link route
         ↓
Component mounts with orderId/callId param
         ↓
User sees order details or consultation call UI
```

### 2.4 Update Flow

```
User has v1 installed
         ↓
New v2 deployed to production
         ↓
Browser checks for SW updates (periodically + on page load)
         ↓
Vite PWA detects new sw.js with different hash
         ↓
SW downloads and installs (but doesn't activate)
         ↓
vite-pwa emits 'updated' event (needRefresh)
         ↓
[usePwaUpdate] sets isUpdateAvailable = true
         ↓
[UpdatePrompt] renders notification
         ↓
User clicks "Update"
         ↓
[usePwaUpdate.acceptUpdate()] called
         ↓
postMessage({ type: 'SKIP_WAITING' }) sent to waiting SW
         ↓
SW receives message, calls skipWaiting()
         ↓
SW becomes active immediately, fires controllerchange event
         ↓
Page reloads: window.location.reload()
         ↓
Browser loads new assets from new SW cache
         ↓
User sees v2 of app
         ↓
logPwaEvent('pwa_update_accepted') → Firebase Analytics
```

### 2.5 Offline → Online Flow

```
User opens app (online)
         ↓
Uses app normally
         ↓
Network drops (user goes underground, flight mode, etc.)
         ↓
[useBackgroundSync] detects offline event
         ↓
logPwaEvent('pwa_offline_detected') → Firebase Analytics
         ↓
<OfflineIndicator /> appears: "You're offline"
         ↓
User tries to book service
         ↓
[useBackgroundSync.queueAction('book', formData)] called
         ↓
Action stored in IndexedDB: easybuka-sync / queued-actions
         ↓
logPwaEvent('pwa_offline_action_queued', { type: 'book' })
         ↓
Toast: "Booking saved. Will send when online."
         ↓
User continues browsing cached content (if available)
         ↓
Network is restored
         ↓
[useBackgroundSync] detects online event
         ↓
<OfflineIndicator /> disappears
         ↓
[useBackgroundSync.syncQueue()] called automatically
         ↓
For each queued action:
  - Fetch from IndexedDB
  - POST to backend API
  - On success: delete from IndexedDB
  - On error: increment retries, schedule retry
         ↓
logPwaEvent('pwa_offline_action_synced', { type: 'book' })
         ↓
Backend processes booking normally
         ↓
User gets push notification: booking confirmed
```

### 2.6 Notification Permission Flow

```
User visits app (post-auth, after 5 sec engagement)
         ↓
[NotificationPermissionCard] renders
         ↓
"Never Miss an Update" card with "Enable Notifications" button
         ↓
User clicks "Enable"
         ↓
[useNotificationPermission.requestPermission()] called
         ↓
logPwaEvent('pwa_notification_permission_requested')
         ↓
Native browser permission prompt appears
         ↓
User allows (or denies)
         ↓
IF granted:
  ├─ permission = 'granted'
  ├─ logPwaEvent('pwa_notification_permission_granted')
  ├─ [App] calls getFCMToken(vapidKey)
  ├─ Token returned by Firebase FCM
  ├─ Token stored in Firestore: /users/{userId}/fcm-tokens/{token}
  ├─ Push notifications now work (foreground + background)
  └─ <NotificationPermissionCard /> removed from UI
  
IF denied:
  ├─ permission = 'denied'
  ├─ logPwaEvent('pwa_notification_permission_denied')
  ├─ localStorage['pwa-notification-last-denial'] = timestamp
  ├─ <NotificationPermissionCard /> shows fallback: "Enable in Settings"
  ├─ No re-prompts for 24 hours (exponential backoff)
  └─ User must enable in browser settings manually
```

---

## 3. Component Hierarchy

```
App
├─ <OfflineIndicator />
│  └─ Shows "You're offline" sticky bar
│
├─ <InstallPromptSheet />
│  └─ Bottom sheet: "Install EazyBuka?"
│     ├─ [Install] button
│     └─ [Not now] button (triggers 30-day dismissal)
│
├─ <UpdatePrompt />
│  └─ Top-right notification: "EazyBuka Updated"
│     ├─ [Update] button
│     └─ [Later] button
│
├─ <NotificationPermissionCard />
│  └─ Amber card: "Never Miss an Update"
│     ├─ [Enable Notifications] button
│     └─ [Skip] button
│
├─ <AuthProvider>
│  └─ User login/logout
│
└─ <Router>
   ├─ <HomePage />
   ├─ <BookingPage />
   │  └─ Uses useBackgroundSync() to queue offline bookings
   ├─ <OrderDetailPage />
   │  └─ Deep-linked from notification click
   └─ ...
```

---

## 4. State Machine Diagrams

### 4.1 Install Prompt State Machine

```
           ┌──────────────┐
           │   IDLE       │◄─────────────────┐
           └──────┬───────┘                  │
                  │ beforeinstallprompt      │
                  │ event received           │
                  ▼                          │
           ┌──────────────┐                  │
           │   READY      │                  │
           └──────┬───────┘                  │
                  │                          │
         ┌────────┴────────┐                 │
         │                 │                 │
         │ prompt()        │ dismiss()       │
         │ called          │ called          │
         ▼                 ▼                 │
    ┌─────────┐   ┌──────────────┐          │
    │INSTALLING│   │  DISMISSED   │          │
    └────┬────┘   └──────┬───────┘          │
         │                │                  │
         │ user accepts   │ 30-day timer    │
         │ in browser     │ expires         │
         ▼                └──────────────────┘
    ┌──────────────┐
    │  INSTALLED   │
    └──────────────┘
```

### 4.2 Notification Permission State Machine

```
           ┌──────────────┐
           │  DEFAULT     │◄─────────────────┐
           │(Never asked) │                  │
           └──────┬───────┘                  │
                  │ requestPermission()      │
                  │ called                   │
                  ▼                          │
           ┌──────────────┐                  │
           │  PENDING     │                  │
           │(Prompt shown)│                  │
           └──┬───────────┘                  │
              │                              │
         ┌────┴────┐                         │
         │          │                        │
         │ user     │ user denies OR          │
         │ allows   │ dismisses               │
         ▼          ▼                         │
    ┌────────┐ ┌─────────────────┐           │
    │GRANTED │ │ DENIED          │           │
    └────────┘ └──────┬──────────┘           │
                      │ wait 24h             │
                      │ (exponential backoff)│
                      └─────────────────────►┘
                      Can re-request after
                      backoff period expires
```

### 4.3 Update State Machine

```
           ┌──────────────────┐
           │  NO UPDATE       │
           │  AVAILABLE       │
           └────────┬─────────┘
                    │ SW checks for update
                    │ New hash detected
                    ▼
           ┌──────────────────┐
           │ UPDATE AVAILABLE │
           │ (SW waiting)     │
           └────────┬─────────┘
                    │
              ┌─────┴──────┐
              │            │
              │ accept()   │ dismiss()
              │ called     │ called
              ▼            ▼
         ┌────────┐  ┌──────────────┐
         │UPDATING│  │ DISMISSED    │
         └─┬──────┘  │ (6h timer)   │
           │         └──────┬───────┘
           │                │
           │ skipWaiting()  │ 6h expires
           │ reload page    │ next dismiss()
           ▼                │ forces update
      ┌────────┐            │
      │APPLIED │◄───────────┘
      │(v2)    │
      └────────┘
```

---

## 5. Cache Strategy Flowchart

```
Request to /api/orders/123 (Firestore GET)
         ↓
Service Worker intercepts (registerRoute)
         ↓
Is it in cache?
         │
         ├─ YES (api-cache)
         │   └─ Check expiration (5 min)
         │       ├─ Valid: Return from cache
         │       └─ Expired: Return from cache, revalidate in background
         │
         └─ NO
             └─ Fetch from network
                 ├─ Success: Store in cache, return response
                 └─ Failure: Return offline fallback (if available)
```

---

## 6. Interaction Patterns

### Pattern 1: Post-Auth Install Prompt

```typescript
// In App.tsx or AuthContext
useEffect(() => {
  if (userIsAuthenticated) {
    // InstallPromptSheet will auto-show after 500ms
    // (via useInstallPrompt() hook which tracks visitCount)
  }
}, [userIsAuthenticated]);
```

### Pattern 2: Offline Action Queuing

```typescript
// In BookingForm.tsx
const { isOnline, queueAction } = useBackgroundSync();

const handleSubmit = async (data) => {
  if (isOnline) {
    await submitBooking(data); // Normal flow
  } else {
    await queueAction('book', data); // Queue for later
    toast.info('Booking saved for when you\'re online');
  }
};
```

### Pattern 3: Notification Permission On-Demand

```typescript
// In NotificationPermissionCard.tsx (shown after 5s engagement)
const { permission, requestPermission } = useNotificationPermission();

if (permission === 'default') {
  return <RequestButton onClick={requestPermission} />;
} else if (permission === 'denied') {
  return <EnableInSettingsLink />;
} else {
  return null; // Granted, no need to show card
}
```

---

## 7. Error Handling & Recovery

### Service Worker Registration Error

```typescript
registerSW().catch((error) => {
  console.error('[SW Register Error]:', error);
  logPwaEvent('pwa_sw_error', { type: 'registration', error: error.message });
  // App continues to work without PWA features
});
```

### FCM Token Submission Error

```typescript
getToken(messaging, { vapidKey }).catch((error) => {
  console.error('[FCM Token Error]:', error);
  // User can still use app; just won't get push notifications
  // Show toast: "Notifications unavailable. Check settings."
});
```

### Background Sync Retry Logic

```typescript
const MAX_RETRIES = 5;
const BACKOFF_DELAYS = [1000, 5000, 30000, 300000, 3600000]; // 1s, 5s, 30s, 5m, 1h

async function syncAction(action: QueuedAction) {
  try {
    await submitToBackend(action);
    removeFromQueue(action.id);
  } catch (error) {
    if (action.retries < MAX_RETRIES) {
      action.retries++;
      const delay = BACKOFF_DELAYS[action.retries];
      scheduleRetry(action, delay);
    } else {
      // Max retries exceeded
      logPwaEvent('pwa_sync_failed_max_retries', { actionId: action.id });
      // Show toast: "Failed to sync booking. Please contact support."
    }
  }
}
```

---

## 8. Testing Architecture

```
Testing Pyramid
│
│         ┌─────────────────────┐
│         │   E2E TESTS         │ Playwright
│         │  (Real app flow)    │ Headless browsers
│         ├─────────────────────┤
│         │  10% of test count  │
│         └─────────────────────┘
│                 ▲
│                 │
│         ┌─────────────────────┐
│         │ INTEGRATION TESTS    │ Vitest + jsdom
│         │ (Component + Hooks)  │ Firebase emulator
│         ├─────────────────────┤
│         │  30% of test count  │
│         └─────────────────────┘
│                 ▲
│                 │
│         ┌─────────────────────┐
│         │  UNIT TESTS         │ Vitest
│         │  (Hooks, utils)     │ Mock browser APIs
│         ├─────────────────────┤
│         │  60% of test count  │
│         └─────────────────────┘
│
└─────────────────────────────────
```

---

## 9. Rollout Strategy

### Phase 1: Foundation (Week 1)
- Deploy install & update prompts
- Monitor in production with feature flag at 0%
- Internal testing with feature flag at 100%

### Phase 2: Soft Launch (Week 2)
- Enable feature flag for 5% of users
- Monitor errors, analytics, user feedback
- If clean: increase to 25%

### Phase 3: Ramp Up (Week 3)
- Increase to 50% of users
- Monitor retention, install rate, DAU impact
- If positive: increase to 100%

### Phase 4: Full Release (Week 4)
- 100% of users have access
- Monitor long-term metrics
- Plan next iteration (Phase 2: Notifications & Permissions)

---

## 10. Performance Considerations

### Precache Size Budget
```
App Shell: ~2 MB
  - index.html (50 KB)
  - main.js (1.2 MB, minified + gzipped)
  - styles.css (300 KB)
  - Icons & favicons (400 KB)

Reserve for:
  - Image cache (1 MB cold start)
  - Font cache (500 KB)
  - Third-party libs (500 KB)

Total Recommended: < 5 MB
```

### Cache Hit Targets
- **Precache**: 95%+ (app shell, static assets)
- **API Cache**: 60%+ (Firestore queries, user data)
- **Image Cache**: 80%+ (user avatars, service photos)
- **Overall**: 70%+ (weighted average)

### Network Timeouts
- API Requests: 10 seconds (network only)
- Image Requests: 15 seconds (cache first)
- FCM: No timeout (background message)

---

## 11. Monitoring & Debugging

### Key Metrics to Track

```
Daily Active Users (DAU)
├─ DAU (installed app)
├─ DAU (mobile web only)
└─ DAU (desktop web only)

Install Funnel
├─ Prompt impressions (day 1, day 3)
├─ Install clicks
├─ Install completions
└─ Install rate (%)

Notification Engagement
├─ Permission grant rate (%)
├─ Notification received (count)
├─ Notification CTR (%)
└─ Deep link success rate (%)

Performance
├─ Cache hit ratio (%)
├─ Cache response time (ms)
├─ P75 page load time (ms)
└─ Offline session count

Reliability
├─ SW errors (count)
├─ FCM delivery rate (%)
├─ Update adoption rate (%)
└─ Sync action success rate (%)
```

---

## 12. Security Considerations

### Service Worker Scope
- Scope: `/` (entire app)
- Cannot intercept cross-origin requests
- Firebase calls use existing auth tokens

### Notification Permissions
- FCM tokens stored in Firestore (user's own doc, no public read)
- Tokens auto-deleted on logout / app uninstall
- No PII in notification payloads

### Offline Queue
- No encryption (local device only)
- Cleared on logout
- No sensitive data (passwords, payment info)

### Update Integrity
- HTTPS-only (enforced by browser)
- SW update hash verified by browser
- No forced updates (user can defer)

---

**End of PWA Architecture Document**
