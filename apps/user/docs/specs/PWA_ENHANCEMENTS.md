# PWA Enhancements Specification — EazyBuka

**Status**: Design Phase  
**Version**: 1.0  
**Date**: 2024  
**Author**: Claude Code / Architecture  

---

## Executive Summary

This spec defines a world-class Progressive Web App experience for EazyBuka's user app, inspired by industry leaders (Twitter, Gmail, Messenger). The current setup has basic Workbox precaching + FCM, but lacks sophisticated install prompts, update strategies, offline UX, and metrics.

**Goals**:
1. Increase app installability and daily active usage
2. Graceful offline-first UX with network-aware caching
3. Rich, permission-aware notification system
4. Transparent, user-friendly update flow
5. Production reliability with comprehensive monitoring

**Non-goals**:
- Dark patterns or aggressive prompts
- Breaking changes to existing Firebase/Firestore integration
- Server-side changes (this spec is client-only)

---

## Part 1: Install Prompts (Acquisition & Trust)

### 1.1 Strategy Overview

Multi-touch install flow targeting users at high-intent moments:

| Trigger | Timing | UI | Platform |
|---------|--------|-----|----------|
| **Web Install** | Post-auth (1st visit) | Native `beforeinstallprompt` + custom bottom sheet | Chrome, Edge, Samsung |
| **Repeat Nudge** | 3rd visit (if not installed) | Non-intrusive banner at bottom | All browsers |
| **Deep Engagement** | Booking action (post-auth) | Contextual prompt: "Install to book faster" | All browsers |
| **iOS Fallback** | Post-auth on iOS | Add to Home Screen guide overlay | Safari on iOS |

### 1.2 Install Prompt Hook (`useInstallPrompt`)

**Location**: `src/hooks/pwa/useInstallPrompt.ts`

Manages lifecycle of `beforeinstallprompt` event, install state, and dismissal tracking.

```typescript
type InstallPromptState = 'idle' | 'ready' | 'installing' | 'installed' | 'dismissed';

interface UseInstallPromptReturn {
  state: InstallPromptState;
  canPrompt: boolean;
  prompt: () => Promise<'accepted' | 'dismissed'>;
  dismiss: () => void;
  open: boolean; // UI visibility
  dismiss30Days: () => void; // Hide for 30 days
  isIOS: boolean;
}

// Usage:
const { canPrompt, prompt, dismiss30Days, open, isIOS } = useInstallPrompt();
```

**Responsibility**:
- Listen to `beforeinstallprompt` event (attach globally in App.tsx)
- Detect iOS via user-agent
- Track dismissal via cookie (`pwa-dismiss-until`)
- Emit install state changes for UI consumption
- Track analytics: impressions, installs, dismissals

**Events to track**:
- `pwa_install_prompt_shown`
- `pwa_install_prompted`
- `pwa_install_dismissed`
- `pwa_install_dismissed_30days`
- `pwa_install_accepted`
- `pwa_install_success`

### 1.3 Install Prompt UI Components

#### 1.3.1 Bottom Sheet Install Prompt
**Location**: `src/components/pwa/InstallPromptSheet.tsx`

Appears after first auth (or on 3rd visit if not dismissed).

```
┌─────────────────────────────────┐
│         Install EazyBuka?         │  (Optional: mustard icon)
├─────────────────────────────────┤
│ Browse faster, get notifications│
│ offline, and book from anywhere.│
├─────────────────────────────────┤
│ [  Install  ]  [  Not now  ]    │ (Dismiss hides for 30 days)
└─────────────────────────────────┘
```

- Slide up from bottom over modal backdrop
- Auto-dismiss if user taps outside or clicks "Not now"
- "Install" calls `prompt()` and shows permission flow
- Two sub-actions if permission denied: "Ask Again" or "Skip"

#### 1.3.2 Inline Install Banner
**Location**: `src/components/pwa/InstallBanner.tsx`

Small, fixed banner at bottom (3rd+ visit, not dismissed).

```
[🚀] Install EazyBuka to book faster & go offline
                        [ Install ]  [ ✕ ]
```

- Very lightweight; easy to dismiss
- Only shown if user has dismissed sheet < 30 days OR never triggered install
- On desktop: full width banner; on mobile: narrow strip

#### 1.3.3 iOS Add to Home Screen Guide
**Location**: `src/components/pwa/AddToHomescreenGuide.tsx`

Appears on iOS if `beforeinstallprompt` never fires (native limitation).

```
┌─────────────────────────────────┐
│   Add EazyBuka to Home Screen     │
├─────────────────────────────────┤
│ 1. Tap the Share button (iOS)   │ (with iOS Share icon)
│ 2. Scroll & tap "Add to Home"   │
│ 3. Tap "Add" to confirm         │
├─────────────────────────────────┤
│  [  Got it  ]                   │ (dismiss)
└─────────────────────────────────┘
```

- Show once per session (unless user action)
- Accessible: clear step-by-step with visual aids

### 1.4 Display Timing Logic

**Post-Auth Trigger**:
```
if (user auth success && first visit from this device && !dismissed) {
  show InstallPromptSheet after 500ms delay (UX smoothness)
}
```

**3rd Visit Trigger**:
```
const visitCount = getFromLocalStorage('pwa-visit-count', 0);
if (visitCount >= 3 && !dismissed && !installed && !sheetShown) {
  show InstallBanner
}
```

**Deep Engagement Trigger** (Booking initiated):
```
onBookingButtonClick() {
  if (!installed && userAuthenticated && !recentlyDismissed) {
    show "Install to book faster" contextual prompt
  }
}
```

---

## Part 2: Push Notifications (Engagement & Trust)

### 2.1 Notification Permission UX

**Current**: Browser's native permission prompt (low conversion).  
**Improved**: Custom, explainable permission request before native prompt.

### 2.2 Notification Permission Hook (`useNotificationPermission`)

**Location**: `src/hooks/pwa/useNotificationPermission.ts`

```typescript
interface UseNotificationPermissionReturn {
  permission: NotificationPermission; // 'granted' | 'denied' | 'default'
  isPending: boolean;
  requestPermission: () => Promise<NotificationPermission>;
  canRequest: boolean; // false if denied or quota exhausted
  lastDenialTime?: number; // Avoid re-prompting immediately after denial
}
```

**Responsibility**:
- Check current `Notification.permission`
- Request permission only if user explicitly acts
- Track denial & avoid spam re-requests (exponential backoff: 1h, 1d, 7d)
- Integrate with FCM token retrieval (Cloud Messaging requires notification permission)
- Track analytics: request shown, granted, denied

### 2.3 Notification Permission Request UI

**Location**: `src/components/pwa/NotificationPermissionCard.tsx`

Pre-permission educational card (appears once after auth, or on deep engagement).

```
┌──────────────────────────────────────┐
│  Never Miss an Update                │
├──────────────────────────────────────┤
│  Get instant notifications about:    │
│  • New matching requests              │
│  • Booking confirmations              │
│  • Messages & service updates         │
├──────────────────────────────────────┤
│  [  Enable Notifications  ] [ Skip ] │
└──────────────────────────────────────┘
```

- Only ask after user engages (e.g., 1st booking, after 5 min on app)
- **Respect denial**: If denied, show one-time "Re-enable in settings" link (not re-prompt)
- Analytics: `pwa_notification_permission_requested`, `granted`, `denied`

### 2.4 Foreground Notification Handler

**Location**: `src/hooks/pwa/useForegroundNotifications.ts`

Firebase FCM foreground handler: intercepts messages when app is active.

```typescript
interface ForegroundNotificationOptions {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string; // "order-123" → replaces older notifications with same tag
  data: {
    click_action?: 'OPEN_CONSULTATION_CALL' | 'OPEN_ORDER' | 'OPEN_MESSAGES';
    orderId?: string;
    callId?: string;
    messageId?: string;
    mode?: 'audio' | 'video';
  };
  actions?: NotificationAction[]; // Snooze, Open, Dismiss
}

// Usage in component:
useForegroundNotifications({
  onMessage: (payload) => {
    // Fire toast + optionally browser notification
    toast.custom(
      <NotificationToast payload={payload} />
    );
  }
});
```

**Rich Notification Actions** (Desktop/Android only):
```
[Order #1234 Ready]
[Booking confirmed for tomorrow 3 PM]
    [ Open ]  [ Snooze 1h ]  [ ✕ ]
```

### 2.5 Background Notification (Service Worker)

**Location**: `src/sw.ts` (already implemented, enhance)

Current flow:
1. SW receives `onBackgroundMessage`
2. Calls `self.registration.showNotification()`
3. On click → `notificationclick` → deep link

**Enhancements**:
- Add `tag` for replacing old notifications
- Add `actions` array with buttons
- Handle action clicks in `notificationclick` handler
- Log metrics (impression, click, dismiss)

```typescript
onBackgroundMessage(messaging, (payload) => {
  const { data } = payload;
  
  // Deep link resolution
  let target = '/';
  if (data?.click_action === 'OPEN_ORDER' && data?.orderId) {
    target = `/orders/${data.orderId}`;
  } else if (data?.click_action === 'OPEN_CONSULTATION_CALL' && data?.callId) {
    target = `/consultation-call?callId=${data.callId}`;
  }

  self.registration.showNotification(
    payload.notification?.title || 'EazyBuka',
    {
      body: payload.notification?.body || '',
      icon: '/icons/pwa-192x192.png',
      badge: '/icons/notification-badge-72x72.png',
      tag: data?.type || 'default', // Replaces old ones
      data: { target, ...data },
      actions: [
        { action: 'open', title: 'Open' },
        { action: 'snooze-1h', title: 'Snooze 1h' },
        { action: 'dismiss', title: 'Dismiss' },
      ],
      requireInteraction: data?.type === 'urgent', // Keeps notification sticky
    }
  );
});

self.addEventListener('notificationclick', (event) => {
  if (event.action === 'snooze-1h') {
    // Snooze: don't navigate, just close + schedule re-show in 1h
    event.notification.close();
    scheduleNotificationReshow(event.notification, 3600000);
    return;
  }
  
  event.notification.close();
  const target = event.notification.data.target || '/';
  event.waitUntil(navigateOrFocus(target));
});
```

---

## Part 3: Service Worker Enhancements (Offline & Caching)

### 3.1 Cache Strategy Roadmap

**Current**: Only precache via Workbox.  
**Target**: Layer-based caching per content type.

```
Layer 1: Precache (Workbox)
  └─ App shell: index.html, main.js, CSS
  └─ Icons, fonts, static images
  └─ Max: 5 MB

Layer 2: API Cache (Runtime)
  └─ GET /firestore/*  → Stale-while-revalidate (5 min)
  └─ GET /images/*     → Cache-first (30 days)
  └─ POST /orders      → Network-only (must be fresh)

Layer 3: User-Generated Data
  └─ Order drafts, form saves → IndexedDB (local)
```

### 3.2 Cache Strategy Plugins

**Location**: `src/sw-strategies/` (new folder)

Extend Workbox with custom handlers:

```
src/sw-strategies/
  ├── api-cache.ts       # Stale-while-revalidate for Firestore queries
  ├── image-cache.ts     # Cache-first for images
  ├── offline-fallback.ts # Serve offline page if network fails
  └── index.ts           # Export all strategies
```

**Example: api-cache.ts**
```typescript
import { staleWhileRevalidate } from 'workbox-strategies';
import { registerRoute } from 'workbox-routing';
import { CacheExpiration } from 'workbox-expiration';

// Cache Firestore reads for 5 min, then revalidate in background
registerRoute(
  ({ url }) => url.hostname === 'firestore.googleapis.com' && url.pathname.includes('/get'),
  staleWhileRevalidate({
    cacheName: 'firestore-api',
    plugins: [
      new CacheExpiration({
        maxAgeSeconds: 5 * 60,
        maxEntries: 100,
      }),
    ],
  })
);
```

### 3.3 Background Sync (Offline Actions)

**Location**: `src/hooks/pwa/useBackgroundSync.ts`

Queue failed mutations (e.g., form submissions) and retry when online.

```typescript
interface QueuedAction {
  id: string;
  type: 'book' | 'message' | 'payment';
  payload: unknown;
  timestamp: number;
  retries: number;
}

// Usage in booking component:
const { queueAction, isOnline } = useBackgroundSync();

const handleBooking = async (data) => {
  if (isOnline) {
    // Normal flow
    await submitBooking(data);
  } else {
    // Queue & show notification
    queueAction('book', data);
    toast('Booking saved. Will send when online.');
  }
};
```

**Implementation**:
- Store queue in IndexedDB (`queued-actions`)
- On SW startup, check queue
- Retry with exponential backoff (1s, 5s, 30s, 5m)
- Clear completed items
- Emit events to UI for progress updates

### 3.4 Periodic Background Sync

**Location**: `src/sw.ts`

Check for app updates and new messages periodically (even if app is closed).

```typescript
// In SW (requires "backgroundSync" permission)
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'check-updates') {
    event.waitUntil(checkForUpdates());
  } else if (event.tag === 'sync-messages') {
    event.waitUntil(syncNewMessages());
  }
});
```

**Manifest registration**:
```json
{
  "name": "EazyBuka",
  "permissions": ["notifications", "backgroundSync"],
  "periodic_background_sync": [
    { "tag": "check-updates", "periodInMinutes": 60 },
    { "tag": "sync-messages", "periodInMinutes": 15 }
  ]
}
```

### 3.5 Offline Fallback UI

**Location**: `src/components/pwa/OfflineIndicator.tsx`

Sticky indicator at top when offline; option to view offline-cached content.

```
[📡 You're offline] [View cached orders]
```

- Dismissible (hides for this session)
- Always shows if last known message was within 1h (reduce interruption)
- Tap "View cached" → read-only view of last-fetched orders/messages

---

## Part 4: Update Strategy (Lifecycle Management)

### 4.1 Update Detection Hook (`usePwaUpdate`)

**Location**: `src/hooks/pwa/usePwaUpdate.ts`

Vite-PWA exposes update events; we wrap them with UX.

```typescript
interface UsePwaUpdateReturn {
  isUpdateAvailable: boolean;
  isUpdating: boolean;
  acceptUpdate: () => void;
  dismissUpdate: () => void;
  updateProgress: number; // 0–100 (if available)
}

// Usage:
const { isUpdateAvailable, acceptUpdate, dismissUpdate } = usePwaUpdate();
```

**Responsibility**:
- Listen to `vite-pwa:updated` event
- Track last dismissal (don't nag within 24h)
- On accept: trigger SW skip-waiting & page reload
- Analytics: `pwa_update_available`, `pwa_update_accepted`, `pwa_update_skipped`

### 4.2 Update Prompt UI

**Location**: `src/components/pwa/UpdatePrompt.tsx`

Appears when new version detected (SW has update queued).

```
┌─────────────────────────────────┐
│  EazyBuka Updated                 │
├─────────────────────────────────┤
│  New features & improvements    │
│  are ready. Reload to get them. │
├─────────────────────────────────┤
│  [  Update  ]  [  Later  ]      │
└─────────────────────────────────┘
```

- Non-blocking: user can dismiss and continue
- Timeout: auto-prompt after 6 hours (if available)
- On accept: `updateServiceWorkerAndReload()`
  - SW sends `skipWaiting()`
  - Listen to `controllerchange` event
  - Reload page

### 4.3 Update Flow Code

**Location**: `src/utils/pwa-update.ts`

```typescript
export const updateServiceWorkerAndReload = async () => {
  const registration = await navigator.serviceWorker.ready;
  if (registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  // Wait for controller change, then reload
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    window.location.reload();
  });
};

// In SW (sw.ts):
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
```

---

## Part 5: Manifest Enhancements

### 5.1 Updated manifest.json (in vite.config.ts)

```json
{
  "name": "EazyBuka – Book Services & Experts Near You",
  "short_name": "EazyBuka",
  "description": "Book verified field experts, services, courses and events. Find, chat, and pay securely.",
  "theme_color": "#FFDB58",
  "background_color": "#ffffff",
  "display": "standalone",
  "orientation": "portrait",
  "scope": "/",
  "start_url": "/?pwa=true",
  "categories": ["business", "shopping"],
  
  "screenshots": [
    {
      "src": "/screenshots/mobile-192x192.png",
      "sizes": "192x192",
      "form_factor": "narrow"
    },
    {
      "src": "/screenshots/mobile-512x512.png",
      "sizes": "512x512",
      "form_factor": "narrow"
    },
    {
      "src": "/screenshots/desktop-1024x768.png",
      "sizes": "1024x768",
      "form_factor": "wide"
    }
  ],

  "icons": [
    {
      "src": "/icons/pwa-192x192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/pwa-512x512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/maskable-192x192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "maskable"
    },
    {
      "src": "/icons/maskable-512x512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "maskable"
    }
  ],

  "shortcuts": [
    {
      "name": "Book a Service",
      "short_name": "Book",
      "description": "Quickly find and book a service provider.",
      "url": "/services?utm_source=pwa-shortcut",
      "icons": [
        {
          "src": "/icons/shortcut-service-192x192.png",
          "sizes": "192x192",
          "type": "image/png"
        }
      ]
    },
    {
      "name": "My Bookings",
      "short_name": "Bookings",
      "description": "View and manage your orders.",
      "url": "/my-orders?utm_source=pwa-shortcut",
      "icons": [
        {
          "src": "/icons/shortcut-orders-192x192.png",
          "sizes": "192x192",
          "type": "image/png"
        }
      ]
    }
  ],

  "share_target": {
    "action": "/share",
    "method": "POST",
    "enctype": "multipart/form-data",
    "params": {
      "title": "title",
      "text": "text",
      "url": "url",
      "files": [
        {
          "name": "files",
          "accept": ["image/*", "application/pdf"]
        }
      ]
    }
  }
}
```

### 5.2 Manifest Features Explained

| Feature | Purpose | Browser Support |
|---------|---------|-----------------|
| `display: standalone` | Hide browser chrome | All modern browsers |
| `categories` | App store classification | Android, some iOS |
| `screenshots` | Install UI preview | All modern |
| `maskable` icons | Safe zone for icons | Android 12+, others |
| `shortcuts` | Quick-launch from home screen | Android, Chrome OS |
| `share_target` | Receive share intents | Android, Chrome |

---

## Part 6: Metrics & Monitoring

### 6.1 PWA Analytics Events

**Location**: `src/services/pwa-analytics.ts`

```typescript
export const PWA_ANALYTICS_EVENTS = {
  // Install prompts
  INSTALL_PROMPT_SHOWN: 'pwa_install_prompt_shown',
  INSTALL_ACCEPTED: 'pwa_install_accepted',
  INSTALL_DISMISSED: 'pwa_install_dismissed',
  INSTALL_DISMISSED_30DAYS: 'pwa_install_dismissed_30days',
  INSTALL_SUCCESS: 'pwa_install_success',

  // Notifications
  NOTIFICATION_PERMISSION_REQUESTED: 'pwa_notification_permission_requested',
  NOTIFICATION_PERMISSION_GRANTED: 'pwa_notification_permission_granted',
  NOTIFICATION_PERMISSION_DENIED: 'pwa_notification_permission_denied',
  NOTIFICATION_RECEIVED: 'pwa_notification_received',
  NOTIFICATION_CLICKED: 'pwa_notification_clicked',
  NOTIFICATION_ACTION_CLICKED: 'pwa_notification_action_clicked', // snooze, dismiss

  // Caching
  CACHE_HIT: 'pwa_cache_hit',
  CACHE_MISS: 'pwa_cache_miss',
  CACHE_UPDATED: 'pwa_cache_updated',

  // Offline
  OFFLINE_DETECTED: 'pwa_offline_detected',
  ONLINE_RESTORED: 'pwa_online_restored',
  OFFLINE_ACTION_QUEUED: 'pwa_offline_action_queued',
  OFFLINE_ACTION_SYNCED: 'pwa_offline_action_synced',

  // Updates
  UPDATE_AVAILABLE: 'pwa_update_available',
  UPDATE_ACCEPTED: 'pwa_update_accepted',
  UPDATE_SKIPPED: 'pwa_update_skipped',
  UPDATE_APPLIED: 'pwa_update_applied',

  // Service Worker
  SW_INSTALLED: 'pwa_sw_installed',
  SW_ACTIVATED: 'pwa_sw_activated',
  SW_ERROR: 'pwa_sw_error',
};

export function logPwaEvent(
  event: string,
  params?: Record<string, string | number | boolean>
) {
  // Send to Firebase Analytics
  analytics().logEvent(event, {
    ...params,
    timestamp: Date.now(),
    userAgent: navigator.userAgent,
  });
}
```

### 6.2 Dashboard Metrics (Firebase Analytics)

Track these KPIs in Firebase Analytics dashboard:

1. **Acquisition**:
   - Install prompt impressions (day 1, day 3)
   - Install acceptance rate (%)
   - iOS fallback guide views

2. **Engagement**:
   - Notification permission grant rate (%)
   - Notification click-through rate (%)
   - Average push notifications per user per day

3. **Performance**:
   - Cache hit ratio (%)
   - Average cache response time
   - Offline page loads (count)

4. **Reliability**:
   - Update adoption time (median hours to update)
   - SW crash/error count
   - Sync retry count & success rate

5. **Retention**:
   - DAU after install (compare installed vs. web)
   - Session length (installed vs. web)
   - Return rate (day 7, day 30)

---

## Part 7: File Structure & Implementation Order

### 7.1 New Files to Create

```
src/
  hooks/pwa/
    ├── useInstallPrompt.ts          # beforeinstallprompt + iOS detection
    ├── useNotificationPermission.ts # Notification permission + denial tracking
    ├── useForegroundNotifications.ts # FCM message listener (foreground)
    ├── usePwaUpdate.ts              # Update detection & trigger
    └── useBackgroundSync.ts         # Queue offline actions (IndexedDB)
  
  components/pwa/
    ├── InstallPromptSheet.tsx       # Bottom sheet (post-auth)
    ├── InstallBanner.tsx            # Inline banner (3rd visit)
    ├── AddToHomescreenGuide.tsx     # iOS guide overlay
    ├── NotificationPermissionCard.tsx # Educational pre-prompt
    ├── UpdatePrompt.tsx             # Update available notification
    ├── OfflineIndicator.tsx         # Sticky offline status bar
    └── NotificationToast.tsx        # Foreground notification toast UI
  
  sw-strategies/
    ├── api-cache.ts                 # Stale-while-revalidate for APIs
    ├── image-cache.ts               # Cache-first for images
    ├── offline-fallback.ts          # Offline page/fallback
    └── index.ts                     # Export all strategies
  
  services/pwa-analytics.ts          # Logging PWA events to Firebase
  
  utils/
    ├── pwa-update.ts                # Update trigger logic
    ├── storage-helpers.ts           # localStorage helpers (30-day dismiss, etc.)
    └── notification-helpers.ts      # Deep-link resolution, etc.

  pages/offline.tsx                  # Offline fallback page (optional)

tests/
  pwa/
    ├── useInstallPrompt.test.ts
    ├── useNotificationPermission.test.ts
    ├── usePwaUpdate.test.ts
    └── background-sync.test.ts
```

### 7.2 Modified Files

```
src/sw.ts
  └─ Add: Background notification actions, periodic sync registration
  └─ Add: Message listener for SKIP_WAITING
  └─ Enhance: onBackgroundMessage with rich options

src/vite.config.ts
  └─ Update: manifest with screenshots, shortcuts, share_target
  └─ Update: injectManifest globPatterns (cache static assets)

src/main.tsx
  └─ Add: Initialize PWA hooks (useInstallPrompt, useNotificationPermission)
  └─ Add: GlobalErrorListener for SW errors

src/App.tsx
  └─ Add: <InstallPromptSheet />, <UpdatePrompt />, <OfflineIndicator />
  └─ Wrap: useNotificationPermission() setup

src/index.html
  └─ Already good (splash screen, meta tags)
  └─ Optional: Add <link rel="icon" type="image/png" ... />
```

---

## Part 8: Implementation Order (Phased)

### Phase 1: Foundation (Week 1)
**Goal**: Core hooks + analytics infrastructure

1. Create `usePwaUpdate()` hook
2. Create `useInstallPrompt()` hook
3. Create PWA analytics service
4. Add update & install prompt UI components
5. Wire up into `App.tsx`
6. Test: Manual browser install, update detection
7. **PR**: "PWA Phase 1: Install & Update prompts"

### Phase 2: Notifications & Permission (Week 2)
**Goal**: Permission request + rich notification UX

1. Create `useNotificationPermission()` hook
2. Create `useForegroundNotifications()` hook
3. Add `NotificationPermissionCard` + `NotificationToast` UI
4. Enhance `src/sw.ts` with actions, tags
5. Test: Send test FCM messages, verify foreground + background
6. **PR**: "PWA Phase 2: Notifications & Permission UX"

### Phase 3: Offline & Caching (Week 3)
**Goal**: Cache strategies + offline queue

1. Create cache strategy plugins (`api-cache`, `image-cache`)
2. Create `useBackgroundSync()` hook (IndexedDB queue)
3. Add `OfflineIndicator` component
4. Enhance SW: register cache strategies, periodic sync
5. Test: Offline mode, queue actions, sync on reconnect
6. **PR**: "PWA Phase 3: Offline-first Caching & Background Sync"

### Phase 4: Polish & Monitoring (Week 4)
**Goal**: Manifest enhancements, edge cases, monitoring

1. Update manifest with screenshots, shortcuts, share_target
2. Create offline fallback page (`pages/offline.tsx`)
3. Add comprehensive error handling
4. Set up Firebase Analytics dashboard
5. Write integration tests (Playwright)
6. **PR**: "PWA Phase 4: Manifest, Monitoring & Polish"

### Phase 5: Optimization (Week 5+)
**Goal**: Performance tuning, A/B testing

1. Measure cache hit rates, identify cold paths
2. Optimize precache size if needed
3. A/B test install prompt timing (post-auth vs. 3rd visit)
4. Measure update adoption time
5. Monitor error rates, fix edge cases
6. **PR**: "PWA Phase 5: Optimization & Metrics Review"

---

## Part 9: Testing Strategy

### 9.1 Unit Tests

**Location**: `tests/pwa/*.test.ts`

- `useInstallPrompt`: mock `beforeinstallprompt`, test state transitions
- `useNotificationPermission`: mock `Notification.requestPermission()`, test backoff
- `usePwaUpdate`: mock vite-pwa events, test accept/dismiss flow
- `useBackgroundSync`: mock IndexedDB, test queue persistence

### 9.2 Integration Tests

**Tool**: Vitest + jsdom

- SW cache strategies: register route, fetch offline, verify cache hit
- Background sync: queue action, go offline, simulate sync event, verify action sent
- Manifest: parse manifest.json, verify all fields

### 9.3 E2E Tests

**Tool**: Playwright (via `/check` skill)

- Install flow: user clicks "Install" → browser prompt → verify app installed
- Notification permission: user grants → verify token in Firestore
- Update flow: new version available → user accepts → verify app reloads
- Offline: kill network → queue action → restore network → verify action sent

### 9.4 Manual Testing

**Devices**:
- Chrome Desktop (Windows, macOS, Linux)
- Android Chrome + Samsung Internet
- iOS Safari (requires physical device for full PWA test)

**Checklist**:
- [ ] Install prompt appears post-auth
- [ ] Install prompt dismissed → hidden 30 days
- [ ] 3rd visit shows banner
- [ ] Notification permission request before native prompt
- [ ] Foreground notification shows toast
- [ ] Background notification shows (kill app, send FCM)
- [ ] Click notification → navigates to deep link
- [ ] Offline: network tab set to offline → app still usable
- [ ] Offline action queued, syncs when online
- [ ] Update available → prompt → accept → app updates & reloads
- [ ] iOS: Add to Home Screen guide shown

---

## Part 10: Security & Privacy

### 10.1 Notification Permissions

- **Never** request notification permission on page load
- **Always** explain benefit before requesting
- **Never** re-prompt after denial (user can re-enable in settings)
- FCM tokens sent to Firestore; auto-delete on app uninstall (via Cloud Functions)

### 10.2 Offline Queue

- Queued actions stored in IndexedDB (local device only)
- No sensitive data (PII) cached without encryption
- Clear queue on logout
- Sync only after re-auth confirmation

### 10.3 Update Security

- HTTPS-only (Vite PWA enforces this)
- SW update signatures verified by browser
- No forced updates; user can defer

### 10.4 Service Worker Scope

- Scope: `/` (entire app)
- No cross-origin requests cached
- Firebase functions calls use existing auth tokens

---

## Part 11: Accessibility

### 11.1 Keyboard Navigation

- Install prompt: Tab → Install button, Tab → Not now button
- Notification permission: Tab to "Enable" and "Skip"
- Update prompt: Accessible button labels

### 11.2 Screen Reader Support

- `<button aria-label="Install EazyBuka app">Install</button>`
- Notification indicator: `aria-label="You are offline"`
- Toast notifications: ARIA Live Region (`aria-live="polite"`)

### 11.3 Visual Accessibility

- Color contrast: Minimum WCAG AA
- No color-only messaging (use icons + text)
- Sufficient tap target size (48px minimum)

---

## Part 12: Rollout & Monitoring

### 12.1 Feature Flags

Wrap new PWA features behind remote config (Firebase):

```typescript
const config = await getRemoteConfig();
const isInstallPromptEnabled = config.getBoolean('pwa_install_prompt_enabled');
```

This allows gradual rollout, A/B testing, and quick disables if issues found.

### 12.2 Gradual Rollout

1. **Day 1–2**: 10% of users
2. **Day 3–4**: 50% of users (if no errors)
3. **Day 5+**: 100% of users

### 12.3 Monitoring Dashboard

**Firebase Analytics**:
- Custom events (see Part 6.1)
- Segment by device (iOS, Android, Desktop)
- Funnel: Prompt Shown → Accepted → Session Length (Installed)

**Crashlytics**:
- Monitor `pwa_sw_error` events
- Track update failures
- Alert on > 1% error rate

### 12.4 Success Criteria

| Metric | Target | Owner |
|--------|--------|-------|
| Install acceptance rate | ≥ 5% | PM |
| Notification permission grant | ≥ 40% | UX |
| Update adoption (24h) | ≥ 70% | Engineering |
| Offline action success rate | ≥ 95% | Engineering |
| DAU (installed vs. web) | +20% | Product |
| Cache hit ratio | ≥ 70% | Performance |

---

## Part 13: Known Limitations & Workarounds

### 13.1 iOS Limitations

| Limitation | Workaround |
|-----------|-----------|
| No `beforeinstallprompt` event | Show manual "Add to Home Screen" guide |
| No push notifications | Explain in app messaging + web notifications |
| Limited background sync | Can't run tasks in background when app closed |
| No site isolation | Share local storage with other sites on same domain |

**iOS PWA Spec**: [Apple PWA Support](https://developer.apple.com/progressive-web-apps/)

### 13.2 Firefox & Safari Limitations

| Browser | Issue | Workaround |
|---------|-------|-----------|
| Firefox | No `beforeinstallprompt` | Show install guide |
| Safari | No background sync | Use FCM polling |
| Edge | Limited background sync | Periodic sync on page load |

### 13.3 Network Limitations

- **Metered connections** (mobile data): Defer large cache updates
- **Slow 3G**: Show skeleton loaders instead of stale data
- **Offline**: Gracefully degrade to cached data (read-only)

---

## Part 14: Success Metrics & KPIs

### 14.1 Primary Metrics

1. **Install Rate**
   - % of users who install (vs. mobile web only)
   - Target: ≥ 5% of new users
   
2. **DAU/Engagement**
   - Increase in DAU post-install
   - Increase in session length (installed vs. web)
   - Target: +20% session length for installed users

3. **Push Notification Engagement**
   - Notification click-through rate (CTR)
   - Notification permission grant rate
   - Target: ≥ 30% CTR, ≥ 40% permission grant

4. **Cache Effectiveness**
   - Cache hit ratio (% of requests served from cache)
   - Time saved by caching (vs. network)
   - Target: ≥ 70% cache hit for API calls

5. **Reliability**
   - Update adoption rate (users on latest version)
   - Offline action success rate
   - Target: ≥ 70% users on latest within 24h, ≥ 95% sync success

### 14.2 Secondary Metrics

- Retention (day 7, day 30) for installed users vs. web
- Average time between app updates
- Offline session count (actions taken offline)
- Bounce rate from install prompt
- Permission denial rate trends over time

---

## Part 15: Migration Path (Existing Users)

### 15.1 Gradual Enablement

- Install prompts initially disabled (feature flag)
- Enable after 1 week (let existing users encounter it)
- Push notifications opt-in (no auto-enable)
- Cache strategies non-breaking (no forced new version)

### 15.2 Communication

1. **In-app notification**: "PWA now available! Install for offline access."
2. **Release notes**: Link to PWA blog post + features
3. **Support docs**: FAQ about app permissions (iOS vs. Android)

### 15.3 Backwards Compatibility

- All changes are opt-in (no breaking changes to existing API)
- SW gracefully degrades if new features unavailable
- Manifest changes are safe (browser ignores unknown keys)

---

## Appendix A: External References

### PWA Standards
- [MDN PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps)
- [Google PWA Checklist](https://web.dev/pwa-checklist/)
- [WebApp Manifest Spec](https://www.w3.org/TR/appmanifest/)

### Libraries Used
- [Workbox Precaching](https://developers.google.com/web/tools/workbox/modules/workbox-precaching)
- [Vite PWA Plugin](https://vite-pwa-org.netlify.app/)
- [Firebase FCM](https://firebase.google.com/docs/cloud-messaging)

### Industry Examples
- [Twitter PWA](https://twitter.com/) — Install prompt, notifications, offline
- [Gmail PWA](https://mail.google.com/) — Rich notifications, background sync
- [Messenger PWA](https://messenger.com/) — Install, chat, notifications

---

## Appendix B: Checklist Before Launch

- [ ] All hooks implemented and unit tested
- [ ] All UI components rendered correctly on iOS, Android, Desktop
- [ ] Service worker manifest injection working (Vite PWA)
- [ ] Firebase FCM tokens generated + stored in Firestore
- [ ] Notification permission request UX approved by design
- [ ] Install prompt analytics events firing
- [ ] Cache strategies tested offline
- [ ] Update flow tested (SW skip-waiting, page reload)
- [ ] Manifest validated (manifest-validator)
- [ ] Lighthouse PWA audit: ≥ 90/100
- [ ] Screenshot assets added (install preview)
- [ ] Remote config flags created + tested
- [ ] E2E tests passing on Chrome, Safari, Firefox
- [ ] Documentation updated (AGENTS.md, README)
- [ ] Rollout plan approved by leadership
- [ ] Monitoring dashboard created + alerts configured

---

## Appendix C: Future Enhancements

1. **Periodic Sync for Messages**: Poll for new messages every 15 min (even if app closed)
2. **Payment Offline Queue**: Allow booking without internet, pay later
3. **Rich Share Target**: Share links to orders, recipes, etc. via system share sheet
4. **App Shortcuts**: Home screen shortcuts to "Book Service", "My Orders"
5. **Badging API**: Show unread message count badge on home screen icon
6. **File Handling**: Open image/PDF files in app (via file handlers)
7. **Splash Screens**: Custom splash matching brand (Android 12+)
8. **Theme Adaptation**: Detect system dark mode, adapt status bar color

---

**End of PWA Enhancements Specification**
