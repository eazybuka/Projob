# PWA Hooks API Reference

Complete hook signatures, types, and usage patterns for the PWA system.

---

## 1. `useInstallPrompt()`

Manages `beforeinstallprompt` event lifecycle and install state.

### Signature

```typescript
function useInstallPrompt(): UseInstallPromptReturn
```

### Return Type

```typescript
interface UseInstallPromptReturn {
  state: 'idle' | 'ready' | 'installing' | 'installed' | 'dismissed';
  canPrompt: boolean;
  prompt: () => Promise<'accepted' | 'dismissed'>;
  dismiss: () => void;
  dismiss30Days: () => void;
  open: boolean;
  isIOS: boolean;
  visitCount: number;
}
```

### Properties

| Property | Type | Description |
|----------|------|-------------|
| `state` | `string` | Current install state (`idle` → `ready` → `installing` → `installed`) |
| `canPrompt` | `boolean` | True if browser supports install & user hasn't dismissed for 30 days |
| `prompt()` | `() => Promise` | Trigger the install prompt; resolves with 'accepted' or 'dismissed' |
| `dismiss()` | `() => void` | Hide the prompt (single session) |
| `dismiss30Days()` | `() => void` | Hide the prompt for 30 days (store in localStorage) |
| `open` | `boolean` | UI visibility flag (currently always false; to be used by InstallPromptSheet) |
| `isIOS` | `boolean` | True if detected as iOS device (user-agent check) |
| `visitCount` | `number` | Incremented on each app load (localStorage-backed) |

### Usage Example

```typescript
export default function MyComponent() {
  const { canPrompt, prompt, dismiss30Days, isIOS, visitCount } = useInstallPrompt();

  // Show prompt after 3rd visit
  if (canPrompt && visitCount >= 3) {
    return (
      <div>
        <button onClick={prompt}>Install App</button>
        <button onClick={dismiss30Days}>Later</button>
      </div>
    );
  }

  // Show iOS guide
  if (isIOS && canPrompt) {
    return <AddToHomescreenGuide />;
  }

  return null;
}
```

### Storage Keys

- `pwa-visit-count` → Tracks visits across sessions
- `pwa-dismiss-until` → Timestamp of 30-day dismissal
- `pwa-installed` → Boolean flag set after successful install

### Events Tracked

- `pwa_install_prompt_shown`
- `pwa_install_accepted`
- `pwa_install_dismissed`
- `pwa_install_dismissed_30days`

---

## 2. `usePwaUpdate()`

Detects service worker updates and manages update flow.

### Signature

```typescript
function usePwaUpdate(): UsePwaUpdateReturn
```

### Return Type

```typescript
interface UsePwaUpdateReturn {
  isUpdateAvailable: boolean;
  isUpdating: boolean;
  acceptUpdate: () => void;
  dismissUpdate: () => void;
  updateProgress: number; // 0–100
}
```

### Properties

| Property | Type | Description |
|----------|------|-------------|
| `isUpdateAvailable` | `boolean` | True when new SW version detected |
| `isUpdating` | `boolean` | True while update is in progress (SW skip-waiting, page reload) |
| `acceptUpdate()` | `() => void` | Send `SKIP_WAITING` to SW, wait for controller change, reload page |
| `dismissUpdate()` | `() => void` | Hide prompt (max 6 hours per dismissal; forced update after 6h) |
| `updateProgress` | `number` | Reserved for future use; currently 0 |

### Usage Example

```typescript
export default function UpdatePrompt() {
  const { isUpdateAvailable, isUpdating, acceptUpdate, dismissUpdate } = usePwaUpdate();

  if (!isUpdateAvailable) {
    return null;
  }

  return (
    <div>
      <h3>Update Available</h3>
      <p>New features & improvements are ready.</p>
      <button 
        onClick={acceptUpdate} 
        disabled={isUpdating}
      >
        {isUpdating ? 'Updating...' : 'Update'}
      </button>
      <button onClick={dismissUpdate}>Later</button>
    </div>
  );
}
```

### Behavior

1. **Detection**: Listens to `vite-pwa:updated` event from Vite PWA plugin
2. **Dismissal**: User can dismiss for up to 6 hours; after 6h, next call to `dismissUpdate()` forces update
3. **Accept Flow**:
   - Send `{ type: 'SKIP_WAITING' }` message to active SW
   - SW calls `self.skipWaiting()`
   - Listen for `controllerchange` event (new SW takes control)
   - Reload page to load new version

### Storage Keys

- `pwa-last-update-dismiss` → Timestamp of last dismissal

### Events Tracked

- `pwa_update_available`
- `pwa_update_accepted`
- `pwa_update_skipped`

---

## 3. `useNotificationPermission()`

Manages Notification API permission request flow.

### Signature

```typescript
function useNotificationPermission(): UseNotificationPermissionReturn
```

### Return Type

```typescript
interface UseNotificationPermissionReturn {
  permission: NotificationPermission; // 'granted' | 'denied' | 'default'
  isPending: boolean;
  requestPermission: () => Promise<NotificationPermission>;
  canRequest: boolean;
  lastDenialTime?: number;
}
```

### Properties

| Property | Type | Description |
|----------|------|-------------|
| `permission` | `NotificationPermission` | Current permission state (native API) |
| `isPending` | `boolean` | True while `requestPermission()` is in progress |
| `requestPermission()` | `async () => Promise` | Trigger native permission prompt; fires analytics events |
| `canRequest` | `boolean` | True if permission is `'default'` (never requested) |
| `lastDenialTime` | `number \| undefined` | Timestamp of last denial (avoid spam re-requests) |

### Usage Example

```typescript
export default function NotificationRequest() {
  const { permission, canRequest, requestPermission, isPending } = useNotificationPermission();

  if (!canRequest) {
    if (permission === 'denied') {
      return (
        <p>
          Notifications are disabled. 
          <a href="#settings">Enable in settings</a>
        </p>
      );
    }
    return null; // Granted
  }

  return (
    <button 
      onClick={requestPermission}
      disabled={isPending}
    >
      {isPending ? 'Enabling...' : 'Enable Notifications'}
    </button>
  );
}
```

### Permission States

| State | Meaning | Behavior |
|-------|---------|----------|
| `'default'` | Never requested | Show request UI; `canRequest` = true |
| `'granted'` | User allowed | Show permission granted UI; get FCM token |
| `'denied'` | User blocked | Show "enable in settings" fallback; never re-prompt |

### Denial Backoff

After user denies:
1. **Stored** in localStorage: `pwa-notification-last-denial`
2. **Checked on** visibility change: if < 1 hour, don't prompt
3. **Future**: Exponential backoff (1h → 1d → 7d)

### Events Tracked

- `pwa_notification_permission_requested`
- `pwa_notification_permission_granted`
- `pwa_notification_permission_denied`

### Post-Grant Flow

After permission is granted:

```typescript
const { permission, requestPermission } = useNotificationPermission();

useEffect(() => {
  if (permission === 'granted') {
    // Get FCM token & send to Firestore
    getFCMToken().then(token => {
      submitTokenToFirestore(token);
    });
  }
}, [permission]);
```

---

## 4. `useForegroundNotifications()`

Listens for Firebase Cloud Messaging messages while app is in foreground.

### Signature

```typescript
function useForegroundNotifications(
  options?: UseForegroundNotificationsOptions
): { isListening: boolean }
```

### Options Type

```typescript
interface UseForegroundNotificationsOptions {
  onMessage?: (payload: ForegroundNotificationPayload) => void;
}

interface ForegroundNotificationPayload {
  title?: string;
  body?: string;
  icon?: string;
  data?: Record<string, string>;
}
```

### Return Type

```typescript
{ isListening: boolean }
```

### Properties

| Property | Type | Description |
|----------|------|-------------|
| `isListening` | `boolean` | True if FCM listener is active |

### Usage Example

```typescript
export default function App() {
  useForegroundNotifications({
    onMessage: (payload) => {
      // Show toast notification
      toast.custom((t) => (
        <NotificationToast 
          payload={payload}
          onDismiss={() => toast.dismiss(t)}
        />
      ));
    },
  });

  return <YourApp />;
}
```

### Payload Structure

```typescript
const payload = {
  title: 'New Order Request',
  body: 'John Doe requested house cleaning',
  icon: 'https://...',
  data: {
    type: 'ORDER',
    orderId: '123',
    click_action: 'OPEN_ORDER',
  },
};
```

### Events Tracked

- `pwa_notification_received` (with `type` parameter)

### Comparison: Foreground vs. Background

| Aspect | Foreground | Background |
|--------|-----------|-----------|
| **Handler** | `useForegroundNotifications()` | Service Worker `onBackgroundMessage` |
| **Trigger** | App is open & active | App is closed or backgrounded |
| **Default Behavior** | Custom JS callback | Native notification + SW handler |
| **User Interaction** | Toast click triggers callback | Notification click triggers SW event listener |

---

## 5. `useBackgroundSync()`

Queue offline actions and sync when online (IndexedDB-backed).

### Signature

```typescript
function useBackgroundSync(): {
  isOnline: boolean;
  queuedCount: number;
  queueAction: (type, payload) => Promise<void>;
  syncQueue: () => Promise<void>;
}
```

### Return Type

```typescript
interface BackgroundSyncReturn {
  isOnline: boolean;
  queuedCount: number;
  queueAction: (type: QueuedActionType, payload: unknown) => Promise<void>;
  syncQueue: () => Promise<void>;
}

type QueuedActionType = 'book' | 'message' | 'payment';

interface QueuedAction {
  id: string;
  type: QueuedActionType;
  payload: unknown;
  timestamp: number;
  retries: number;
}
```

### Properties

| Property | Type | Description |
|----------|------|-------------|
| `isOnline` | `boolean` | Current online status (from `navigator.onLine`) |
| `queuedCount` | `number` | Count of actions in IndexedDB queue |
| `queueAction()` | `async (type, payload) => Promise` | Add action to queue; auto-syncs when online |
| `syncQueue()` | `async () => Promise` | Manually sync all queued actions (called on online event) |

### Usage Example

```typescript
export default function BookingForm() {
  const { isOnline, queueAction, queuedCount } = useBackgroundSync();

  const handleSubmit = async (formData) => {
    if (isOnline) {
      // Normal flow: submit directly
      await submitBooking(formData);
    } else {
      // Offline: queue for later
      await queueAction('book', formData);
      toast.info(`Booking queued. Will send when online. (${queuedCount} pending)`);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      {/* form fields */}
      <button type="submit" disabled={!isOnline && queuedCount > 10}>
        {isOnline ? 'Book' : 'Queue Booking'}
      </button>
      {queuedCount > 0 && (
        <p>{queuedCount} actions waiting to sync</p>
      )}
    </form>
  );
}
```

### Storage

- **Database**: `easybuka-sync` (IndexedDB)
- **Store**: `queued-actions`
- **Schema**: `{ id, type, payload, timestamp, retries }`

### Sync Flow

1. **Online event detected** → `syncQueue()` called automatically
2. **For each action**:
   - Call backend API based on `type` (TODO: implement)
   - On success: delete from IndexedDB
   - On error: increment `retries`, store for retry (exponential backoff: 1s, 5s, 30s, 5m)
3. **User notified**: Success toast or error recovery UI

### Events Tracked

- `pwa_offline_detected`
- `pwa_online_restored`
- `pwa_offline_action_queued` (with `type` param)
- `pwa_offline_action_synced` (with `type` param)

### Constraints

- **No encryption**: Sensitive data should not be queued
- **Local-only**: Queue data stays on device; cleared on logout
- **No background sync**: iOS/Safari won't retry when app is closed (use FCM polling as fallback)

---

## 6. Component Props Reference

### InstallPromptSheet

```typescript
// No props; uses useInstallPrompt internally
<InstallPromptSheet />
```

### InstallBanner

```typescript
<InstallBanner
  onInstall={() => console.log('install clicked')}
  onDismiss={() => console.log('dismiss clicked')}
/>
```

### UpdatePrompt

```typescript
// No props; uses usePwaUpdate internally
<UpdatePrompt />
```

### NotificationPermissionCard

```typescript
<NotificationPermissionCard
  onGranted={() => {
    // Get FCM token & send to Firestore
  }}
  onDismissed={() => {
    // User skipped
  }}
/>
```

### NotificationToast

```typescript
import { ForegroundNotificationPayload } from '@/hooks/pwa/useForegroundNotifications';

interface NotificationToastProps {
  payload: ForegroundNotificationPayload;
  onDismiss?: () => void;
}

<NotificationToast 
  payload={payload}
  onDismiss={() => toast.dismiss(toastId)}
/>
```

### OfflineIndicator

```typescript
// No props; displays when offline
<OfflineIndicator />
```

---

## 7. Analytics Events Reference

### Event Names & Parameters

```typescript
// Installation
logPwaEvent('pwa_install_prompt_shown', {
  trigger: 'post_auth' | 'third_visit' | 'deep_engagement',
});

logPwaEvent('pwa_install_accepted');

logPwaEvent('pwa_install_dismissed');

logPwaEvent('pwa_install_dismissed_30days');

// Notifications
logPwaEvent('pwa_notification_permission_requested');

logPwaEvent('pwa_notification_permission_granted');

logPwaEvent('pwa_notification_permission_denied');

logPwaEvent('pwa_notification_received', {
  type: 'ORDER' | 'MESSAGE' | 'CALL',
});

logPwaEvent('pwa_notification_clicked', {
  type: 'ORDER' | 'MESSAGE' | 'CALL',
});

// Caching
logPwaEvent('pwa_cache_hit', {
  cacheName: 'api-cache' | 'image-cache' | 'precache',
});

logPwaEvent('pwa_cache_miss');

// Offline
logPwaEvent('pwa_offline_detected');

logPwaEvent('pwa_online_restored');

logPwaEvent('pwa_offline_action_queued', {
  type: 'book' | 'message' | 'payment',
});

logPwaEvent('pwa_offline_action_synced', {
  type: 'book' | 'message' | 'payment',
});

// Updates
logPwaEvent('pwa_update_available');

logPwaEvent('pwa_update_accepted');

logPwaEvent('pwa_update_skipped');
```

---

## 8. Utility Functions

### Deep Link Resolution (Service Worker)

```typescript
// In sw.ts
function resolveDeepLink(data: {
  click_action?: string;
  orderId?: string;
  callId?: string;
  messageId?: string;
}): string {
  const { click_action, orderId, callId, messageId } = data;

  if (click_action === 'OPEN_CONSULTATION_CALL' && orderId) {
    return `/field-experts/consultation-call?orderId=${orderId}`;
  }
  if (click_action === 'OPEN_ORDER' && orderId) {
    return `/orders/${orderId}`;
  }
  if (click_action === 'OPEN_MESSAGES' && messageId) {
    return `/messages/${messageId}`;
  }
  return '/';
}
```

### Update Service Worker

```typescript
// In utils/pwa-update.ts
export async function updateServiceWorkerAndReload() {
  const registration = await navigator.serviceWorker.ready;
  
  if (registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    window.location.reload();
  });

  // Fallback: reload if SW doesn't activate in 2s
  setTimeout(() => {
    window.location.reload();
  }, 2000);
}
```

### Storage Helpers

```typescript
// In utils/storage-helpers.ts
export function getDismissedUntil(): boolean {
  const dismissUntil = localStorage.getItem('pwa-dismiss-until');
  if (!dismissUntil) return false;
  
  const now = Date.now();
  if (now < parseInt(dismissUntil, 10)) {
    return true;
  }
  
  localStorage.removeItem('pwa-dismiss-until');
  return false;
}

export function setDismissFor30Days(): void {
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  localStorage.setItem('pwa-dismiss-until', String(Date.now() + thirtyDaysMs));
}

export function getVisitCount(): number {
  return parseInt(localStorage.getItem('pwa-visit-count') || '0', 10);
}

export function incrementVisitCount(): number {
  const count = getVisitCount() + 1;
  localStorage.setItem('pwa-visit-count', String(count));
  return count;
}
```

---

## 9. Firebase Configuration

### Minimal Setup Required

```typescript
// src/config/firebase.ts
import { initializeApp } from 'firebase/app';
import { getMessaging } from 'firebase/messaging';
import { getAnalytics } from 'firebase/analytics';

const firebaseApp = initializeApp({
  // Your Firebase config
});

export const messaging = getMessaging(firebaseApp);
export const analytics = getAnalytics(firebaseApp);
```

### FCM Token Submission

```typescript
// After permission granted
import { getMessaging, getToken } from 'firebase/messaging';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';

async function submitFCMToken(userId: string) {
  try {
    const messaging = getMessaging();
    const token = await getToken(messaging, {
      vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
    });

    await setDoc(
      doc(db, 'users', userId, 'fcm-tokens', token),
      { createdAt: new Date(), platform: getPlatform() }
    );
  } catch (error) {
    console.error('Failed to submit FCM token:', error);
  }
}
```

---

## 10. Testing Patterns

### Unit Test: `useInstallPrompt`

```typescript
import { renderHook, act } from '@testing-library/react';
import { useInstallPrompt } from '@/hooks/pwa/useInstallPrompt';

describe('useInstallPrompt', () => {
  it('should transition to "ready" on beforeinstallprompt', () => {
    const { result } = renderHook(() => useInstallPrompt());
    
    act(() => {
      const event = new Event('beforeinstallprompt');
      window.dispatchEvent(event);
    });

    expect(result.current.state).toBe('ready');
    expect(result.current.canPrompt).toBe(true);
  });
});
```

### E2E Test: Install Flow

```typescript
import { test, expect } from '@playwright/test';

test('user can install app', async ({ page }) => {
  await page.goto('http://localhost:5173');
  
  // Simulate beforeinstallprompt
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt');
    window.dispatchEvent(event);
  });

  // Click install button
  await page.click('text=Install');

  // Verify installed state
  await expect(page.locator('text=Installed')).toBeVisible();
});
```

---

## 11. Debugging Tips

### Check Install State
```typescript
// In browser console
localStorage.getItem('pwa-installed');
window.matchMedia('(display-mode: standalone)').matches;
```

### Check Notification Permission
```typescript
Notification.permission;
navigator.permissions.query({ name: 'notifications' });
```

### Check Service Worker
```typescript
navigator.serviceWorker.controller; // Current SW
navigator.serviceWorker.ready; // Promise that resolves when active
(await navigator.serviceWorker.getRegistrations())[0].waiting; // Waiting SW
```

### Inspect IndexedDB Queue
```typescript
const db = indexedDB.open('easybuka-sync');
const tx = db.transaction('queued-actions', 'readonly');
const store = tx.objectStore('queued-actions');
const allItems = store.getAll();
```

### Check Manifest
```
DevTools → Application → Manifest
or via API:
navigator.serviceWorker.controller.postMessage({ type: 'GET_MANIFEST' });
```

---

**End of PWA Hooks API Reference**
