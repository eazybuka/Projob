# PWA Quick Reference — Cheat Sheet

**Bookmark this for quick lookup while implementing.**

---

## File Locations

```
HOOKS:
src/hooks/pwa/useInstallPrompt.ts
src/hooks/pwa/usePwaUpdate.ts
src/hooks/pwa/useNotificationPermission.ts
src/hooks/pwa/useForegroundNotifications.ts
src/hooks/pwa/useBackgroundSync.ts

COMPONENTS:
src/components/pwa/InstallPromptSheet.tsx
src/components/pwa/InstallBanner.tsx
src/components/pwa/UpdatePrompt.tsx
src/components/pwa/NotificationPermissionCard.tsx
src/components/pwa/NotificationToast.tsx
src/components/pwa/OfflineIndicator.tsx

SERVICES:
src/services/pwa-analytics.ts

STRATEGIES:
src/sw-strategies/api-cache.ts
src/sw-strategies/image-cache.ts
src/sw-strategies/index.ts

TESTS:
tests/pwa/useInstallPrompt.test.ts
tests/pwa/usePwaUpdate.test.ts
tests/pwa/useNotificationPermission.test.ts
tests/pwa/useBackgroundSync.test.ts
tests/pwa/pwa.e2e.spec.ts

MODIFIED FILES:
src/sw.ts                (Service Worker)
src/vite.config.ts       (Manifest & PWA config)
src/main.tsx             (PWA registration)
src/App.tsx              (Component wiring)
```

---

## Hook Quick API

### `useInstallPrompt()`
```typescript
const { 
  canPrompt,      // bool: can show prompt?
  prompt,         // fn: trigger install
  dismiss30Days,  // fn: hide for 30 days
  isIOS,          // bool: iOS device?
  visitCount,     // num: page loads
  state           // 'idle'|'ready'|'installing'|'installed'
} = useInstallPrompt();
```

### `usePwaUpdate()`
```typescript
const {
  isUpdateAvailable,  // bool: new version?
  isUpdating,         // bool: updating now?
  acceptUpdate,       // fn: do update
  dismissUpdate       // fn: skip for 6h
} = usePwaUpdate();
```

### `useNotificationPermission()`
```typescript
const {
  permission,         // 'default'|'granted'|'denied'
  canRequest,         // bool: show request UI?
  requestPermission,  // fn: ask user
  isPending,          // bool: waiting for response?
  lastDenialTime      // num: timestamp
} = useNotificationPermission();
```

### `useForegroundNotifications()`
```typescript
useForegroundNotifications({
  onMessage: (payload) => {
    console.log(payload.title, payload.body);
  }
});
```

### `useBackgroundSync()`
```typescript
const {
  isOnline,         // bool: connected?
  queuedCount,      // num: actions queued
  queueAction,      // fn: queue action
  syncQueue         // fn: sync now
} = useBackgroundSync();
```

---

## Component Quick Use

### Install Prompt Sheet
```typescript
import InstallPromptSheet from '@/components/pwa/InstallPromptSheet';

<InstallPromptSheet />
```

### Update Prompt
```typescript
import UpdatePrompt from '@/components/pwa/UpdatePrompt';

<UpdatePrompt />
```

### Notification Permission Card
```typescript
import NotificationPermissionCard from '@/components/pwa/NotificationPermissionCard';

<NotificationPermissionCard 
  onGranted={() => {
    // Get FCM token & submit to Firestore
  }}
/>
```

### Offline Indicator
```typescript
import OfflineIndicator from '@/components/pwa/OfflineIndicator';

<OfflineIndicator />
```

---

## Analytics Events (Copy-Paste)

```typescript
import { logPwaEvent, PWA_ANALYTICS_EVENTS } from '@/services/pwa-analytics';

// Install
logPwaEvent(PWA_ANALYTICS_EVENTS.INSTALL_PROMPT_SHOWN);
logPwaEvent(PWA_ANALYTICS_EVENTS.INSTALL_ACCEPTED);
logPwaEvent(PWA_ANALYTICS_EVENTS.INSTALL_DISMISSED);
logPwaEvent(PWA_ANALYTICS_EVENTS.INSTALL_DISMISSED_30DAYS);

// Notifications
logPwaEvent(PWA_ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_REQUESTED);
logPwaEvent(PWA_ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_GRANTED);
logPwaEvent(PWA_ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_DENIED);
logPwaEvent(PWA_ANALYTICS_EVENTS.NOTIFICATION_RECEIVED, { type: 'ORDER' });
logPwaEvent(PWA_ANALYTICS_EVENTS.NOTIFICATION_CLICKED);

// Offline
logPwaEvent(PWA_ANALYTICS_EVENTS.OFFLINE_DETECTED);
logPwaEvent(PWA_ANALYTICS_EVENTS.ONLINE_RESTORED);
logPwaEvent(PWA_ANALYTICS_EVENTS.OFFLINE_ACTION_QUEUED, { type: 'book' });
logPwaEvent(PWA_ANALYTICS_EVENTS.OFFLINE_ACTION_SYNCED, { type: 'book' });

// Updates
logPwaEvent(PWA_ANALYTICS_EVENTS.UPDATE_AVAILABLE);
logPwaEvent(PWA_ANALYTICS_EVENTS.UPDATE_ACCEPTED);
logPwaEvent(PWA_ANALYTICS_EVENTS.UPDATE_SKIPPED);
```

---

## Storage Keys

```typescript
// localStorage keys
localStorage.getItem('pwa-visit-count')        // Number
localStorage.getItem('pwa-dismiss-until')      // Timestamp
localStorage.getItem('pwa-installed')          // Boolean
localStorage.getItem('pwa-last-update-dismiss') // Timestamp
localStorage.getItem('pwa-notification-last-denial') // Timestamp

// IndexedDB
db: 'easybuka-sync'
store: 'queued-actions'
  └─ keys: id, type, payload, timestamp, retries
```

---

## Service Worker (sw.ts) Patterns

### Background Message Handler
```typescript
onBackgroundMessage(messaging, (payload) => {
  self.registration.showNotification(
    payload.notification?.title || 'EazyBuka',
    {
      body: payload.notification?.body || '',
      icon: '/icons/pwa-192x192.png',
      badge: '/icons/notification-badge-72x72.png',
      tag: payload.data?.type || 'default',
      data: payload.data,
      actions: [
        { action: 'open', title: 'Open' },
        { action: 'snooze-1h', title: 'Snooze 1h' },
      ],
    }
  );
});
```

### Notification Click Handler
```typescript
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data.target || '/';
  
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(self.location.origin)) {
          return (client as WindowClient).navigate(target).then(c => c?.focus());
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
```

### Update Message Handler
```typescript
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
```

### Cache Strategies Registration
```typescript
import { registerApiCacheStrategy, registerImageCacheStrategy } from './sw-strategies';

registerApiCacheStrategy();
registerImageCacheStrategy();
```

---

## Vite Config Updates

```typescript
// vite.config.ts
VitePWA({
  strategies: 'injectManifest',
  srcDir: 'src',
  filename: 'sw.ts',
  registerType: 'autoUpdate',
  injectRegister: null,
  manifest: {
    name: 'EazyBuka',
    short_name: 'EazyBuka',
    description: 'Book services & experts near you.',
    theme_color: '#FFDB58',
    background_color: '#ffffff',
    display: 'standalone',
    orientation: 'portrait',
    start_url: '/?utm_source=pwa',
    icons: [
      { src: '/icons/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      {
        name: 'Book a Service',
        url: '/services?utm_source=pwa-shortcut',
        icons: [{ src: '/icons/shortcut-service-192x192.png', sizes: '192x192' }],
      },
    ],
  },
})
```

---

## Testing Snippets

### Mock beforeinstallprompt
```typescript
beforeEach(() => {
  const mockPromptEvent = new Event('beforeinstallprompt');
  mockPromptEvent.prompt = jest.fn();
  mockPromptEvent.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(mockPromptEvent);
});
```

### Mock Notification Permission
```typescript
Object.defineProperty(window.Notification, 'permission', {
  configurable: true,
  value: 'default',
});

Notification.requestPermission = jest.fn(() => Promise.resolve('granted'));
```

### Mock Online/Offline
```typescript
// Go offline
Object.defineProperty(navigator, 'onLine', { value: false, writable: true });
window.dispatchEvent(new Event('offline'));

// Go online
Object.defineProperty(navigator, 'onLine', { value: true, writable: true });
window.dispatchEvent(new Event('online'));
```

---

## Common Issues & Fixes

| Issue | Fix |
|-------|-----|
| Install prompt not showing | Check HTTPS, browser support (Chrome 76+), manifest.json |
| Service worker not updating | Ensure `registerType: 'autoUpdate'` in Vite config |
| Notification permission stuck | Clear localStorage: `pwa-notification-last-denial` |
| Cache too large | Adjust `globIgnores` in Vite config, remove large assets |
| IndexedDB not working in Firefox Private Mode | Fallback to localStorage for queue (check `isPrivateMode`) |
| iOS notifications not working | Inform user: "Use native app for full notification support" |
| SW not intercepting requests | Check `scope` and `navigateFallback` in Vite config |

---

## Debugging Commands (Browser Console)

```typescript
// Check install state
localStorage.getItem('pwa-installed')
navigator.serviceWorker.controller
window.matchMedia('(display-mode: standalone)').matches

// Check notification permission
Notification.permission
navigator.permissions.query({ name: 'notifications' })

// Check Service Worker
navigator.serviceWorker.ready
(await navigator.serviceWorker.getRegistrations())[0]
(await navigator.serviceWorker.getRegistrations())[0].waiting

// Check manifest
document.querySelector('link[rel="manifest"]').href
(await fetch('/manifest.json')).json()

// Check cache
(await caches.keys()).forEach(k => console.log(k))
(await caches.open('api-cache')).keys()

// Check IndexedDB
const db = indexedDB.open('easybuka-sync')
db.onsuccess = () => {
  const tx = db.result.transaction('queued-actions', 'readonly')
  tx.objectStore('queued-actions').getAll()
}
```

---

## Environment Variables

```bash
# .env
VITE_FIREBASE_VAPID_KEY=your_firebase_vapid_key
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id
```

---

## Chrome DevTools Tips

1. **Manifest Tab**: Application → Manifest
   - Verify all icons, categories, screenshots
   
2. **Service Worker Tab**: Application → Service Workers
   - Check registration, waiting state, errors
   
3. **Cache Tab**: Application → Cache Storage
   - Inspect cached URLs, storage size
   
4. **Offline Mode**: Network tab → Throttling → Offline
   - Test app behavior without network
   
5. **Simulate Install Prompt**: DevTools → Cmd/Ctrl+Shift+P → "Add to shelf"
   - Test install prompt UI

---

## Performance Budgets

```
Precache Size: < 5 MB
  - App Shell: ~2 MB
  - Images: ~1.5 MB
  - Reserve: ~1.5 MB

Cache Hit Targets:
  - Precache: 95%+
  - API Cache: 60%+
  - Image Cache: 80%+
  - Overall: 70%+

Load Time Targets (P75):
  - First Load: < 3 seconds
  - Cached Load: < 1 second
  - Offline Load: < 200ms (from cache)
```

---

## Rollout Checklist

- [ ] All hooks unit-tested
- [ ] All components rendered correctly (iOS, Android, Desktop)
- [ ] Service worker manifest injection working
- [ ] Firebase FCM tokens stored in Firestore
- [ ] Notification permission UX approved
- [ ] Install prompt analytics firing
- [ ] Cache strategies tested offline
- [ ] Update flow tested (SW skip-waiting, page reload)
- [ ] Manifest validated
- [ ] Lighthouse PWA audit ≥ 90/100
- [ ] Screenshots added (install preview)
- [ ] Remote config flags created
- [ ] E2E tests passing (Chrome, Safari, Firefox)
- [ ] Documentation updated (AGENTS.md, README)
- [ ] Team trained on PWA features
- [ ] Rollout plan approved

---

## Feature Flag Names (Remote Config)

```
pwa_install_prompt_enabled
pwa_notification_permission_enabled
pwa_foreground_notifications_enabled
pwa_background_sync_enabled
pwa_offline_indicator_enabled
pwa_update_prompt_enabled
pwa_cache_api_enabled
pwa_cache_images_enabled
```

---

## Key Stakeholders & Contacts

| Role | Name | Email | Slack |
|------|------|-------|-------|
| Product Lead | — | — | — |
| Engineering Lead | — | — | — |
| Design Lead | — | — | — |
| QA Lead | — | — | — |
| Analytics | — | — | — |

---

**Last Updated**: 2024  
**Version**: 1.0  
**Maintained By**: Architecture Team
