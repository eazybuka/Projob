# PWA Implementation Guide — EazyBuka

**Quick Reference**: Detailed step-by-step instructions for executing the PWA Enhancements spec.

---

## Quick-Start Checklist

Use this to track progress as you implement each phase:

### Phase 1: Install & Update Prompts
- [ ] Create `src/hooks/pwa/useInstallPrompt.ts`
- [ ] Create `src/hooks/pwa/usePwaUpdate.ts`
- [ ] Create `src/components/pwa/InstallPromptSheet.tsx`
- [ ] Create `src/components/pwa/InstallBanner.tsx`
- [ ] Create `src/components/pwa/UpdatePrompt.tsx`
- [ ] Create `src/services/pwa-analytics.ts`
- [ ] Wire up components into `App.tsx`
- [ ] Test: Manual browser install, update detection

### Phase 2: Notifications & Permission
- [ ] Create `src/hooks/pwa/useNotificationPermission.ts`
- [ ] Create `src/hooks/pwa/useForegroundNotifications.ts`
- [ ] Create `src/components/pwa/NotificationPermissionCard.tsx`
- [ ] Create `src/components/pwa/NotificationToast.tsx`
- [ ] Enhance `src/sw.ts` with notification actions
- [ ] Test: Send test FCM messages

### Phase 3: Offline & Caching
- [ ] Create `src/sw-strategies/api-cache.ts`
- [ ] Create `src/sw-strategies/image-cache.ts`
- [ ] Create `src/hooks/pwa/useBackgroundSync.ts`
- [ ] Create `src/components/pwa/OfflineIndicator.tsx`
- [ ] Test: Offline mode, queue actions, sync on reconnect

### Phase 4: Polish & Monitoring
- [ ] Update `vite.config.ts` manifest
- [ ] Create `src/pages/offline.tsx`
- [ ] Set up Firebase Analytics dashboard
- [ ] Write integration tests
- [ ] Verify Lighthouse PWA audit ≥ 90/100

---

## 1. Phase 1: Install & Update Prompts

### 1.1 Create `useInstallPrompt` Hook

**File**: `src/hooks/pwa/useInstallPrompt.ts`

This hook manages the `beforeinstallprompt` event and install state lifecycle.

```typescript
import { useEffect, useState, useCallback } from 'react';

type InstallPromptState = 'idle' | 'ready' | 'installing' | 'installed' | 'dismissed';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface UseInstallPromptReturn {
  state: InstallPromptState;
  canPrompt: boolean;
  prompt: () => Promise<'accepted' | 'dismissed'>;
  dismiss: () => void;
  dismiss30Days: () => void;
  open: boolean;
  isIOS: boolean;
  visitCount: number;
}

const DISMISS_STORAGE_KEY = 'pwa-dismiss-until';
const VISIT_COUNT_KEY = 'pwa-visit-count';
const INSTALL_STORAGE_KEY = 'pwa-installed';

function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isDismissedUntil(): boolean {
  const dismissUntil = localStorage.getItem(DISMISS_STORAGE_KEY);
  if (!dismissUntil) return false;
  const now = Date.now();
  if (now < parseInt(dismissUntil, 10)) {
    return true;
  }
  localStorage.removeItem(DISMISS_STORAGE_KEY);
  return false;
}

export function useInstallPrompt(): UseInstallPromptReturn {
  const [state, setState] = useState<InstallPromptState>('idle');
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const [visitCount, setVisitCount] = useState(0);

  const isInstalled = () => {
    return localStorage.getItem(INSTALL_STORAGE_KEY) === 'true' ||
           window.matchMedia('(display-mode: standalone)').matches;
  };

  const canPrompt = deferredPrompt !== null && !isDismissedUntil() && !isInstalled();

  // Track visit count
  useEffect(() => {
    const stored = parseInt(localStorage.getItem(VISIT_COUNT_KEY) || '0', 10);
    const newCount = stored + 1;
    localStorage.setItem(VISIT_COUNT_KEY, String(newCount));
    setVisitCount(newCount);
  }, []);

  // Listen to beforeinstallprompt event
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setState('ready');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    // Check if already installed
    if (isInstalled()) {
      setState('installed');
    }

    // Listen to app install success
    window.addEventListener('appinstalled', () => {
      setState('installed');
      localStorage.setItem(INSTALL_STORAGE_KEY, 'true');
    });

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed'> => {
    if (!deferredPrompt) {
      return 'dismissed';
    }

    setState('installing');
    try {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      
      if (outcome === 'accepted') {
        setState('installed');
        localStorage.setItem(INSTALL_STORAGE_KEY, 'true');
        return 'accepted';
      } else {
        setState('idle');
        return 'dismissed';
      }
    } catch (error) {
      console.error('[useInstallPrompt] prompt() failed:', error);
      setState('idle');
      return 'dismissed';
    } finally {
      setDeferredPrompt(null);
    }
  }, [deferredPrompt]);

  const dismiss = useCallback(() => {
    setOpen(false);
    setState('dismissed');
  }, []);

  const dismiss30Days = useCallback(() => {
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now() + thirtyDaysMs));
    dismiss();
  }, [dismiss]);

  return {
    state,
    canPrompt,
    prompt: promptInstall,
    dismiss,
    dismiss30Days,
    open,
    isIOS: isIOS(),
    visitCount,
  };
}
```

### 1.2 Create `usePwaUpdate` Hook

**File**: `src/hooks/pwa/usePwaUpdate.ts`

Manages vite-pwa update detection and lifecycle.

```typescript
import { useEffect, useState, useCallback } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const LAST_UPDATE_DISMISS_KEY = 'pwa-last-update-dismiss';

interface UsePwaUpdateReturn {
  isUpdateAvailable: boolean;
  isUpdating: boolean;
  acceptUpdate: () => void;
  dismissUpdate: () => void;
  updateProgress: number;
}

export function usePwaUpdate(): UsePwaUpdateReturn {
  const [isUpdateAvailable, setIsUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [canDismiss, setCanDismiss] = useState(true);

  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
  } = useRegisterSW({
    onRegistered(r) {
      console.log('[usePwaUpdate] SW registered:', r);
    },
    onRegisterError(e) {
      console.error('[usePwaUpdate] SW register error:', e);
    },
  });

  useEffect(() => {
    if (needRefresh[0]) {
      // Check if we've recently dismissed an update
      const lastDismiss = localStorage.getItem(LAST_UPDATE_DISMISS_KEY);
      if (lastDismiss) {
        const now = Date.now();
        const dismissedAt = parseInt(lastDismiss, 10);
        const sixHoursMs = 6 * 60 * 60 * 1000;

        if (now - dismissedAt < sixHoursMs) {
          setCanDismiss(false);
        }
      }

      setIsUpdateAvailable(true);
    }
  }, [needRefresh[0]]);

  const acceptUpdate = useCallback(() => {
    setIsUpdating(true);
    setNeedRefresh([false]);

    // Signal SW to skip waiting
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: 'SKIP_WAITING',
      });
    }

    // Reload when SW is activated
    let reloadTimeout: NodeJS.Timeout;
    const onControllerChange = () => {
      clearTimeout(reloadTimeout);
      window.location.reload();
    };

    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange);

    // Fallback reload if SW doesn't activate in 2s
    reloadTimeout = setTimeout(() => {
      window.location.reload();
    }, 2000);

    return () => {
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange);
    };
  }, [setNeedRefresh]);

  const dismissUpdate = useCallback(() => {
    if (!canDismiss) {
      // Force update after 6 hours of dismissing
      acceptUpdate();
      return;
    }

    localStorage.setItem(LAST_UPDATE_DISMISS_KEY, String(Date.now()));
    setIsUpdateAvailable(false);
    setNeedRefresh([false]);
  }, [canDismiss, acceptUpdate, setNeedRefresh]);

  return {
    isUpdateAvailable,
    isUpdating,
    acceptUpdate,
    dismissUpdate,
    updateProgress: 0, // Placeholder; can be enhanced with progress events
  };
}
```

### 1.3 Create PWA Analytics Service

**File**: `src/services/pwa-analytics.ts`

```typescript
import { analytics } from '@/config/firebase';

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

  // Caching
  CACHE_HIT: 'pwa_cache_hit',
  CACHE_MISS: 'pwa_cache_miss',

  // Offline
  OFFLINE_DETECTED: 'pwa_offline_detected',
  ONLINE_RESTORED: 'pwa_online_restored',

  // Updates
  UPDATE_AVAILABLE: 'pwa_update_available',
  UPDATE_ACCEPTED: 'pwa_update_accepted',
  UPDATE_SKIPPED: 'pwa_update_skipped',
};

export function logPwaEvent(
  event: string,
  params?: Record<string, string | number | boolean>
): void {
  try {
    analytics().logEvent(event, {
      ...params,
      timestamp: Date.now(),
      platform: getPlatform(),
    });
  } catch (error) {
    console.error('[logPwaEvent] Failed to log event:', event, error);
  }
}

function getPlatform(): string {
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) {
    return 'ios';
  } else if (/Android/.test(navigator.userAgent)) {
    return 'android';
  }
  return 'web';
}
```

### 1.4 Create Install Prompt UI Components

#### InstallPromptSheet Component
**File**: `src/components/pwa/InstallPromptSheet.tsx`

```typescript
import { useEffect } from 'react';
import { X, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useInstallPrompt } from '@/hooks/pwa/useInstallPrompt';
import { logPwaEvent, PWA_ANALYTICS_EVENTS } from '@/services/pwa-analytics';

export default function InstallPromptSheet() {
  const { canPrompt, prompt, dismiss30Days, isIOS, visitCount, state } = useInstallPrompt();

  useEffect(() => {
    // Show prompt after first auth (or 3rd visit)
    if (canPrompt && (visitCount === 1 || visitCount === 3)) {
      setTimeout(() => {
        logPwaEvent(PWA_ANALYTICS_EVENTS.INSTALL_PROMPT_SHOWN, {
          trigger: visitCount === 1 ? 'post_auth' : 'third_visit',
        });
      }, 500);
    }
  }, [canPrompt, visitCount]);

  if (!canPrompt || isIOS) {
    return null;
  }

  const handleInstall = async () => {
    const result = await prompt();
    if (result === 'accepted') {
      logPwaEvent(PWA_ANALYTICS_EVENTS.INSTALL_ACCEPTED);
    }
  };

  const handleDismiss = () => {
    dismiss30Days();
    logPwaEvent(PWA_ANALYTICS_EVENTS.INSTALL_DISMISSED_30DAYS);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/20">
      <div className="w-full bg-white rounded-t-lg shadow-lg p-6 animate-in slide-in-from-bottom-4">
        <div className="flex items-start gap-4">
          <Download className="w-6 h-6 text-amber-400 flex-shrink-0 mt-1" />
          <div className="flex-1">
            <h2 className="text-lg font-bold text-gray-900">Install EazyBuka?</h2>
            <p className="text-sm text-gray-600 mt-2">
              Browse faster, get notifications offline, and book from anywhere.
            </p>
          </div>
          <button
            onClick={handleDismiss}
            className="text-gray-400 hover:text-gray-600 flex-shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex gap-3 mt-6">
          <Button
            onClick={handleInstall}
            disabled={state === 'installing'}
            className="flex-1 bg-amber-400 text-gray-900 hover:bg-amber-500"
          >
            {state === 'installing' ? 'Installing...' : 'Install'}
          </Button>
          <Button
            onClick={handleDismiss}
            variant="outline"
            className="flex-1"
          >
            Not now
          </Button>
        </div>
      </div>
    </div>
  );
}
```

#### UpdatePrompt Component
**File**: `src/components/pwa/UpdatePrompt.tsx`

```typescript
import { useEffect } from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePwaUpdate } from '@/hooks/pwa/usePwaUpdate';
import { logPwaEvent, PWA_ANALYTICS_EVENTS } from '@/services/pwa-analytics';

export default function UpdatePrompt() {
  const { isUpdateAvailable, isUpdating, acceptUpdate, dismissUpdate } = usePwaUpdate();

  useEffect(() => {
    if (isUpdateAvailable) {
      logPwaEvent(PWA_ANALYTICS_EVENTS.UPDATE_AVAILABLE);
    }
  }, [isUpdateAvailable]);

  if (!isUpdateAvailable) {
    return null;
  }

  const handleUpdate = () => {
    logPwaEvent(PWA_ANALYTICS_EVENTS.UPDATE_ACCEPTED);
    acceptUpdate();
  };

  const handleDismiss = () => {
    logPwaEvent(PWA_ANALYTICS_EVENTS.UPDATE_SKIPPED);
    dismissUpdate();
  };

  return (
    <div className="fixed top-4 right-4 z-50 max-w-sm bg-white rounded-lg shadow-lg p-4 border-l-4 border-amber-400">
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-1" />
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">EazyBuka Updated</h3>
          <p className="text-sm text-gray-600 mt-1">
            New features & improvements are ready. Reload to get them.
          </p>
          <div className="flex gap-2 mt-4">
            <Button
              onClick={handleUpdate}
              disabled={isUpdating}
              size="sm"
              className="bg-amber-400 text-gray-900 hover:bg-amber-500"
            >
              {isUpdating ? 'Updating...' : 'Update'}
            </Button>
            <Button
              onClick={handleDismiss}
              variant="ghost"
              size="sm"
            >
              Later
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
```

### 1.5 Wire Up into App.tsx

**File**: `src/App.tsx` (add imports and components)

```typescript
// At the top level of your App component
import InstallPromptSheet from '@/components/pwa/InstallPromptSheet';
import UpdatePrompt from '@/components/pwa/UpdatePrompt';

export default function App() {
  return (
    <>
      <InstallPromptSheet />
      <UpdatePrompt />
      {/* rest of your app */}
    </>
  );
}
```

### 1.6 Update Service Worker for Update Handling

**File**: `src/sw.ts` (add message listener)

Add this to the bottom of your SW:

```typescript
// Handle update message from client
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
```

---

## 2. Testing Phase 1

### Manual Testing Checklist

- [ ] Open app in Chrome Desktop
- [ ] First visit: see install prompt after 500ms delay
- [ ] Click "Install" → native prompt appears → accept
- [ ] Verify app installed (can launch from Chrome Menu → Apps)
- [ ] Reload app, see "installed" state
- [ ] Open DevTools → Application → Manifest, verify all fields
- [ ] Check localStorage: `pwa-installed` should be `true`

### Analytics Verification

- [ ] Visit Firebase Analytics dashboard
- [ ] Check for `pwa_install_prompt_shown` events
- [ ] Check for `pwa_install_accepted` events
- [ ] Verify event parameters (trigger: `post_auth` or `third_visit`)

---

## 3. Phase 2: Notifications & Permission

### 3.1 Create `useNotificationPermission` Hook

**File**: `src/hooks/pwa/useNotificationPermission.ts`

```typescript
import { useEffect, useState, useCallback } from 'react';
import { logPwaEvent, PWA_ANALYTICS_EVENTS } from '@/services/pwa-analytics';

const LAST_DENIAL_KEY = 'pwa-notification-last-denial';

interface UseNotificationPermissionReturn {
  permission: NotificationPermission;
  isPending: boolean;
  requestPermission: () => Promise<NotificationPermission>;
  canRequest: boolean;
  lastDenialTime?: number;
}

export function useNotificationPermission(): UseNotificationPermissionReturn {
  const [permission, setPermission] = useState<NotificationPermission>(
    Notification.permission
  );
  const [isPending, setIsPending] = useState(false);

  useEffect(() => {
    // Update if permission changes (user changed settings)
    const handleVisibilityChange = () => {
      setPermission(Notification.permission);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const canRequest = permission === 'default';

  const lastDenialTime = localStorage.getItem(LAST_DENIAL_KEY)
    ? parseInt(localStorage.getItem(LAST_DENIAL_KEY)!, 10)
    : undefined;

  const requestPermission = useCallback(async (): Promise<NotificationPermission> => {
    if (permission !== 'default') {
      return permission;
    }

    setIsPending(true);
    try {
      logPwaEvent(PWA_ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_REQUESTED);

      const result = await Notification.requestPermission();
      setPermission(result);

      if (result === 'granted') {
        logPwaEvent(PWA_ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_GRANTED);
        // TODO: Get FCM token and send to Firestore
      } else if (result === 'denied') {
        localStorage.setItem(LAST_DENIAL_KEY, String(Date.now()));
        logPwaEvent(PWA_ANALYTICS_EVENTS.NOTIFICATION_PERMISSION_DENIED);
      }

      return result;
    } catch (error) {
      console.error('[useNotificationPermission] requestPermission failed:', error);
      return 'denied';
    } finally {
      setIsPending(false);
    }
  }, [permission]);

  return {
    permission,
    isPending,
    requestPermission,
    canRequest,
    lastDenialTime,
  };
}
```

### 3.2 Create `useForegroundNotifications` Hook

**File**: `src/hooks/pwa/useForegroundNotifications.ts`

```typescript
import { useEffect, useState } from 'react';
import { getMessaging, onMessage } from 'firebase/messaging';
import { logPwaEvent, PWA_ANALYTICS_EVENTS } from '@/services/pwa-analytics';

export interface ForegroundNotificationPayload {
  title?: string;
  body?: string;
  icon?: string;
  data?: Record<string, string>;
}

interface UseForegroundNotificationsOptions {
  onMessage?: (payload: ForegroundNotificationPayload) => void;
}

export function useForegroundNotifications(
  options: UseForegroundNotificationsOptions = {}
) {
  const [isListening, setIsListening] = useState(false);

  useEffect(() => {
    try {
      const messaging = getMessaging();

      const unsubscribe = onMessage(messaging, (message) => {
        console.log('[useForegroundNotifications] Message received:', message);
        logPwaEvent(PWA_ANALYTICS_EVENTS.NOTIFICATION_RECEIVED, {
          type: message.data?.type || 'default',
        });

        const payload: ForegroundNotificationPayload = {
          title: message.notification?.title,
          body: message.notification?.body,
          icon: message.notification?.icon,
          data: message.data,
        };

        if (options.onMessage) {
          options.onMessage(payload);
        }
      });

      setIsListening(true);

      return () => {
        unsubscribe();
        setIsListening(false);
      };
    } catch (error) {
      console.error('[useForegroundNotifications] Failed to setup listener:', error);
    }
  }, [options]);

  return { isListening };
}
```

### 3.3 Create NotificationPermissionCard Component

**File**: `src/components/pwa/NotificationPermissionCard.tsx`

```typescript
import { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNotificationPermission } from '@/hooks/pwa/useNotificationPermission';

interface NotificationPermissionCardProps {
  onGranted?: () => void;
  onDismissed?: () => void;
}

export default function NotificationPermissionCard({
  onGranted,
  onDismissed,
}: NotificationPermissionCardProps) {
  const { permission, isPending, requestPermission, canRequest } =
    useNotificationPermission();
  const [show, setShow] = useState(false);

  useEffect(() => {
    // Show after user engages (e.g., 5 seconds in app)
    const timeout = setTimeout(() => {
      if (canRequest) {
        setShow(true);
      }
    }, 5000);

    return () => clearTimeout(timeout);
  }, [canRequest]);

  if (!show || !canRequest) {
    return null;
  }

  const handleEnable = async () => {
    const result = await requestPermission();
    if (result === 'granted') {
      setShow(false);
      onGranted?.();
    }
  };

  const handleDismiss = () => {
    setShow(false);
    onDismissed?.();
  };

  return (
    <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-4">
      <div className="flex items-start gap-3">
        <Bell className="w-5 h-5 text-amber-600 flex-shrink-0 mt-1" />
        <div className="flex-1">
          <h3 className="font-semibold text-amber-900">Never Miss an Update</h3>
          <p className="text-sm text-amber-800 mt-1">
            Get instant notifications about new matching requests, booking confirmations,
            and service updates.
          </p>
          <div className="flex gap-2 mt-4">
            <Button
              onClick={handleEnable}
              disabled={isPending}
              size="sm"
              className="bg-amber-600 text-white hover:bg-amber-700"
            >
              {isPending ? 'Enabling...' : 'Enable Notifications'}
            </Button>
            <Button
              onClick={handleDismiss}
              variant="ghost"
              size="sm"
            >
              Skip
            </Button>
          </div>
        </div>
        <button
          onClick={handleDismiss}
          className="text-amber-600 hover:text-amber-700 flex-shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
```

### 3.4 Create NotificationToast Component

**File**: `src/components/pwa/NotificationToast.tsx`

```typescript
import { MessageCircle, AlertCircle, CheckCircle } from 'lucide-react';
import { ForegroundNotificationPayload } from '@/hooks/pwa/useForegroundNotifications';

interface NotificationToastProps {
  payload: ForegroundNotificationPayload;
  onDismiss?: () => void;
}

export default function NotificationToast({
  payload,
  onDismiss,
}: NotificationToastProps) {
  const getIcon = () => {
    const type = payload.data?.type;
    switch (type) {
      case 'ORDER':
        return <CheckCircle className="w-5 h-5 text-green-500" />;
      case 'MESSAGE':
        return <MessageCircle className="w-5 h-5 text-blue-500" />;
      case 'URGENT':
        return <AlertCircle className="w-5 h-5 text-red-500" />;
      default:
        return <MessageCircle className="w-5 h-5 text-gray-500" />;
    }
  };

  return (
    <div className="flex gap-3 p-4 bg-white rounded-lg shadow-lg border-l-4 border-amber-400">
      {getIcon()}
      <div className="flex-1">
        {payload.title && (
          <p className="font-semibold text-gray-900">{payload.title}</p>
        )}
        {payload.body && (
          <p className="text-sm text-gray-600 mt-1">{payload.body}</p>
        )}
      </div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          className="text-gray-400 hover:text-gray-600 flex-shrink-0"
        >
          ✕
        </button>
      )}
    </div>
  );
}
```

### 3.5 Enhance Service Worker Notifications

**File**: `src/sw.ts`

Update the `onBackgroundMessage` handler:

```typescript
onBackgroundMessage(messaging, (payload) => {
  console.log("[sw] Received background message:", payload);

  const notificationTitle = payload.notification?.title || "EazyBuka";
  const notificationOptions: NotificationOptions = {
    body: payload.notification?.body || "",
    icon: "/icons/pwa-192x192.png",
    badge: "/icons/notification-badge-72x72.png",
    tag: payload.data?.type || "default", // Replace old notifications with same tag
    data: payload.data,
    actions: [
      { action: "open", title: "Open" },
      { action: "snooze-1h", title: "Snooze 1h" },
      { action: "dismiss", title: "Dismiss" },
    ],
    requireInteraction: payload.data?.urgent === "true",
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

// Handle notification actions
self.addEventListener("notificationclick", (event) => {
  console.log("[sw] Notification clicked, action:", event.action);

  if (event.action === "snooze-1h") {
    event.notification.close();
    // Schedule re-show in 1 hour (requires additional scheduling logic)
    return;
  }

  if (event.action === "dismiss") {
    event.notification.close();
    return;
  }

  // Default: navigate to target
  event.notification.close();

  const data = (event.notification.data || {}) as {
    orderId?: string;
    callId?: string;
    click_action?: string;
  };

  let target = "/";
  if (data.click_action === "OPEN_CONSULTATION_CALL" && data.orderId) {
    target = `/field-experts/consultation-call?orderId=${data.orderId}`;
  } else if (data.click_action === "OPEN_ORDER" && data.orderId) {
    target = `/orders/${data.orderId}`;
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.includes(self.location.origin) && "focus" in client) {
            return (client as WindowClient).navigate(target).then((c) => c?.focus());
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(target);
        }
      }),
  );
});
```

---

## 4. Phase 3: Offline & Caching

### 4.1 Create Cache Strategy Files

#### api-cache.ts
**File**: `src/sw-strategies/api-cache.ts`

```typescript
import { staleWhileRevalidate } from 'workbox-strategies';
import { registerRoute } from 'workbox-routing';
import { CacheExpiration } from 'workbox-expiration';

// Cache Firestore and REST API calls
export function registerApiCacheStrategy() {
  registerRoute(
    ({ url, request }) => {
      return (
        (url.hostname.includes('firestore') ||
          url.hostname.includes('googleapis.com')) &&
        request.method === 'GET'
      );
    },
    staleWhileRevalidate({
      cacheName: 'api-cache',
      plugins: [
        new CacheExpiration({
          maxAgeSeconds: 5 * 60, // 5 minutes
          maxEntries: 100,
        }),
      ],
    })
  );
}
```

#### image-cache.ts
**File**: `src/sw-strategies/image-cache.ts`

```typescript
import { CacheFirst } from 'workbox-strategies';
import { registerRoute } from 'workbox-routing';
import { CacheExpiration, ExpirationPlugin } from 'workbox-expiration';

export function registerImageCacheStrategy() {
  registerRoute(
    ({ request }) => request.destination === 'image',
    new CacheFirst({
      cacheName: 'image-cache',
      plugins: [
        new ExpirationPlugin({
          maxEntries: 60,
          maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
        }),
      ],
    })
  );
}
```

#### index.ts
**File**: `src/sw-strategies/index.ts`

```typescript
export { registerApiCacheStrategy } from './api-cache';
export { registerImageCacheStrategy } from './image-cache';
```

### 4.2 Update Service Worker to Use Cache Strategies

**File**: `src/sw.ts`

Add at the top after imports:

```typescript
import { registerApiCacheStrategy, registerImageCacheStrategy } from './sw-strategies';

// ... existing code ...

// Register cache strategies
registerApiCacheStrategy();
registerImageCacheStrategy();
```

### 4.3 Create `useBackgroundSync` Hook

**File**: `src/hooks/pwa/useBackgroundSync.ts`

```typescript
import { useEffect, useState, useCallback } from 'react';
import { logPwaEvent, PWA_ANALYTICS_EVENTS } from '@/services/pwa-analytics';

export interface QueuedAction {
  id: string;
  type: 'book' | 'message' | 'payment';
  payload: unknown;
  timestamp: number;
  retries: number;
}

const DB_NAME = 'easybuka-sync';
const STORE_NAME = 'queued-actions';

async function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
  });
}

export function useBackgroundSync() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [queuedCount, setQueuedCount] = useState(0);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      logPwaEvent(PWA_ANALYTICS_EVENTS.ONLINE_RESTORED);
      syncQueue();
    };

    const handleOffline = () => {
      setIsOnline(false);
      logPwaEvent(PWA_ANALYTICS_EVENTS.OFFLINE_DETECTED);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const getQueuedCount = useCallback(async () => {
    try {
      const db = await openDB();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const count = await new Promise<number>((resolve, reject) => {
        const req = store.count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      setQueuedCount(count);
    } catch (error) {
      console.error('[useBackgroundSync] Failed to get queue count:', error);
    }
  }, []);

  useEffect(() => {
    getQueuedCount();
  }, [getQueuedCount]);

  const queueAction = useCallback(
    async (type: QueuedAction['type'], payload: unknown) => {
      try {
        const db = await openDB();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);

        const action: QueuedAction = {
          id: `${type}-${Date.now()}`,
          type,
          payload,
          timestamp: Date.now(),
          retries: 0,
        };

        await new Promise<void>((resolve, reject) => {
          const req = store.add(action);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });

        logPwaEvent(PWA_ANALYTICS_EVENTS.OFFLINE_ACTION_QUEUED, { type });
        await getQueuedCount();
      } catch (error) {
        console.error('[useBackgroundSync] Failed to queue action:', error);
      }
    },
    [getQueuedCount]
  );

  const syncQueue = useCallback(async () => {
    if (!isOnline) return;

    try {
      const db = await openDB();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);

      const actions = await new Promise<QueuedAction[]>((resolve, reject) => {
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });

      for (const action of actions) {
        try {
          // TODO: Send to backend based on action type
          logPwaEvent(PWA_ANALYTICS_EVENTS.OFFLINE_ACTION_SYNCED, {
            type: action.type,
          });

          // Remove from queue
          const deleteTx = db.transaction(STORE_NAME, 'readwrite');
          const deleteStore = deleteTx.objectStore(STORE_NAME);
          await new Promise<void>((resolve, reject) => {
            const req = deleteStore.delete(action.id);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
          });
        } catch (error) {
          console.error('[useBackgroundSync] Failed to sync action:', action.id, error);
        }
      }

      await getQueuedCount();
    } catch (error) {
      console.error('[useBackgroundSync] Failed to sync queue:', error);
    }
  }, [isOnline, getQueuedCount]);

  return {
    isOnline,
    queuedCount,
    queueAction,
    syncQueue,
  };
}
```

### 4.4 Create OfflineIndicator Component

**File**: `src/components/pwa/OfflineIndicator.tsx`

```typescript
import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export default function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      // Hide after 2 seconds
      setTimeout(() => setShow(false), 2000);
    };

    const handleOffline = () => {
      setIsOnline(false);
      setShow(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!show || isOnline) {
    return null;
  }

  return (
    <div className="fixed top-0 left-0 right-0 z-40 bg-red-500 text-white px-4 py-3 flex items-center gap-2">
      <WifiOff className="w-4 h-4" />
      <span className="text-sm font-medium flex-1">You're offline</span>
      <button
        onClick={() => setShow(false)}
        className="text-white hover:text-red-200 font-bold"
      >
        ✕
      </button>
    </div>
  );
}
```

---

## 5. Phase 4: Polish & Monitoring

### 5.1 Update Vite Config Manifest

**File**: `src/vite.config.ts`

Update the manifest section in the VitePWA plugin:

```typescript
manifest: {
  name: 'EazyBuka – Book Services & Experts Near You',
  short_name: 'EazyBuka',
  description: 'Book verified field experts, services, courses and events. Find, chat, and pay securely.',
  theme_color: '#FFDB58',
  background_color: '#ffffff',
  display: 'standalone',
  orientation: 'portrait',
  scope: '/',
  start_url: '/?utm_source=pwa',
  categories: ['business', 'shopping'],
  
  screenshots: [
    {
      src: '/screenshots/mobile-192x192.png',
      sizes: '192x192',
      form_factor: 'narrow',
    },
    {
      src: '/screenshots/mobile-512x512.png',
      sizes: '512x512',
      form_factor: 'narrow',
    },
  ],

  icons: [
    // ... existing icons ...
    {
      src: '/icons/maskable-192x192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'maskable',
    },
    {
      src: '/icons/maskable-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],

  shortcuts: [
    {
      name: 'Book a Service',
      short_name: 'Book',
      description: 'Quickly find and book a service provider.',
      url: '/services?utm_source=pwa-shortcut',
      icons: [
        {
          src: '/icons/shortcut-service-192x192.png',
          sizes: '192x192',
          type: 'image/png',
        },
      ],
    },
    {
      name: 'My Bookings',
      short_name: 'Bookings',
      description: 'View and manage your orders.',
      url: '/my-orders?utm_source=pwa-shortcut',
      icons: [
        {
          src: '/icons/shortcut-orders-192x192.png',
          sizes: '192x192',
          type: 'image/png',
        },
      ],
    },
  ],
},
```

### 5.2 Create Offline Fallback Page

**File**: `src/pages/offline.tsx`

```typescript
import { Wifi } from 'lucide-react';

export default function OfflinePage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 flex items-center justify-center p-4">
      <div className="text-center max-w-md">
        <div className="mb-6 flex justify-center">
          <div className="p-4 bg-gray-200 rounded-full">
            <Wifi className="w-8 h-8 text-gray-600" strokeWidth={1} />
          </div>
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">
          You're Offline
        </h1>
        <p className="text-gray-600 mb-6">
          Check your internet connection to continue using EazyBuka.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="bg-amber-400 text-gray-900 font-semibold py-2 px-6 rounded-lg hover:bg-amber-500 transition"
        >
          Try Again
        </button>
      </div>
    </div>
  );
}
```

### 5.3 Wire Up All Components

**File**: `src/App.tsx`

```typescript
import InstallPromptSheet from '@/components/pwa/InstallPromptSheet';
import UpdatePrompt from '@/components/pwa/UpdatePrompt';
import OfflineIndicator from '@/components/pwa/OfflineIndicator';
import NotificationPermissionCard from '@/components/pwa/NotificationPermissionCard';
import { useForegroundNotifications } from '@/hooks/pwa/useForegroundNotifications';
import { toast } from 'sonner';
import NotificationToast from '@/components/pwa/NotificationToast';

export default function App() {
  useForegroundNotifications({
    onMessage: (payload) => {
      toast.custom((t) => (
        <NotificationToast 
          payload={payload} 
          onDismiss={() => toast.dismiss(t)}
        />
      ));
    },
  });

  return (
    <>
      <OfflineIndicator />
      <InstallPromptSheet />
      <UpdatePrompt />
      <NotificationPermissionCard
        onGranted={() => {
          // Get FCM token and send to Firestore
          // TODO: Implement token submission
        }}
      />
      {/* Rest of your app */}
    </>
  );
}
```

---

## 6. Testing Phase 4

### E2E Testing with Playwright

**File**: `tests/pwa/pwa.e2e.spec.ts`

```typescript
import { test, expect, Page } from '@playwright/test';

test.describe('PWA Features', () => {
  test('install prompt appears on first visit', async ({ page }) => {
    await page.goto('http://localhost:5173');
    
    // Simulate beforeinstallprompt
    await page.evaluate(() => {
      const event = new Event('beforeinstallprompt');
      window.dispatchEvent(event);
    });

    await page.waitForTimeout(500);
    const prompt = page.locator('text=Install EazyBuka');
    await expect(prompt).toBeVisible();
  });

  test('offline mode shows indicator', async ({ page, context }) => {
    await page.goto('http://localhost:5173');
    
    // Go offline
    await context.setOffline(true);
    await page.waitForTimeout(500);

    const indicator = page.locator('text=You\'re offline');
    await expect(indicator).toBeVisible();

    // Come back online
    await context.setOffline(false);
    await page.waitForTimeout(2000);
    await expect(indicator).not.toBeVisible();
  });

  test('update prompt appears when update available', async ({ page }) => {
    await page.goto('http://localhost:5173');

    // Simulate update available event
    await page.evaluate(() => {
      const event = new CustomEvent('vite-pwa:updated');
      window.dispatchEvent(event);
    });

    await page.waitForTimeout(500);
    const prompt = page.locator('text=EazyBuka Updated');
    await expect(prompt).toBeVisible();
  });
});
```

---

## 7. Success Criteria

Before considering the PWA spec complete, verify:

- [ ] Install prompt appears post-auth and 3rd visit
- [ ] Notification permission request shows before native prompt
- [ ] Foreground notifications show as toasts
- [ ] Background notifications showafter install & subscription
- [ ] Update prompt appears when new version available
- [ ] Offline indicator shows when online status changes
- [ ] Cache strategies working (API cache, image cache)
- [ ] Lighthouse PWA audit score ≥ 90/100
- [ ] Manifest validates (manifest-validator tool)
- [ ] Firebase Analytics events firing correctly
- [ ] E2E tests passing
- [ ] No console errors or warnings

---

## 8. Deployment Checklist

Before going to production:

- [ ] All PWA features behind remote config feature flags
- [ ] Gradual rollout: 10% → 50% → 100% of users
- [ ] Crashlytics alerts configured for PWA errors
- [ ] Firebase Analytics dashboard created & monitored
- [ ] Team trained on PWA features & troubleshooting
- [ ] Rollback plan in place (disable feature flags)
- [ ] Documentation updated (README, AGENTS.md, etc.)
- [ ] Support team briefed on common PWA questions (iOS limitations, etc.)

---

## Quick Reference: Common Issues & Fixes

| Issue | Cause | Fix |
|-------|-------|-----|
| Install prompt not showing | Missing `beforeinstallprompt` event | Check browser support, ensure HTTPS |
| Notification permission denied | User previously denied | Can't re-prompt; show "Enable in Settings" link |
| SW not updating | Old version cached | Ensure `registerType: 'autoUpdate'` in Vite config |
| Offline page not showing | Service worker not installed | Check SW registration & HTTPS |
| Cache bloated | Too many large files cached | Adjust `globIgnores` in Vite config |

---

**End of PWA Implementation Guide**
