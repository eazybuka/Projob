import { useEffect, useState, useCallback, useRef } from 'react';
import { logAnalyticsEvent } from '@/lib/analytics';

interface RegisterSWOptions {
  onNeedRefresh?: () => void;
  onOfflineReady?: () => void;
  onRegistered?: (registration: ServiceWorkerRegistration) => void;
  onRegisterError?: (error: any) => void;
}

interface UsePwaUpdateReturn {
  needsRefresh: boolean;
  offlineReady: boolean;
  updateServiceWorker: () => void;
  dismissUpdate: () => void;
}

const UPDATE_PROMPT_TIMEOUT = 6 * 60 * 60 * 1000;

export function usePwaUpdate(): UsePwaUpdateReturn {
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [updateDismissedUntil, setUpdateDismissedUntil] = useState<number | null>(null);
  const shouldReloadRef = useRef(false);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        registration?.update().catch(err => {
          console.error('Service worker update check failed:', err);
        });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [registration]);

  const registerServiceWorker = useCallback(async (options: RegisterSWOptions = {}) => {
    const { onNeedRefresh, onOfflineReady, onRegistered, onRegisterError } = options;

    if (!('serviceWorker' in navigator)) {
      return;
    }

    const showSkipPrompt = () => {
      const now = Date.now();
      if (updateDismissedUntil && now < updateDismissedUntil) {
        return false;
      }
      return true;
    };

    try {
      const reg = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        type: import.meta.env.DEV ? 'module' : 'classic',
      });

      setRegistration(reg);
      onRegistered?.(reg);

      let refreshing = false;

      const onControllerChange = () => {
        // Only reload if the user explicitly clicked the update button
        if (!shouldReloadRef.current || refreshing) return;
        refreshing = true;

        // Circuit breaker: max 1 reload every 10 seconds to strictly prevent infinite reload loops
        const RELOAD_KEY = 'pwa_last_reload_time';
        const now = Date.now();
        const lastReload = Number(sessionStorage.getItem(RELOAD_KEY) || '0');
        if (now - lastReload < 10000) {
          console.warn('[PWA] Suppressed reload to prevent infinite loop');
          return;
        }
        sessionStorage.setItem(RELOAD_KEY, String(now));

        logAnalyticsEvent('pwa_update_applied', {
          timestamp: new Date().toISOString(),
        });
        window.location.reload();
      };

      // Check if there is already a waiting worker from a previous background download
      if (reg.waiting && navigator.serviceWorker.controller) {
        if (showSkipPrompt()) {
          setNeedsRefresh(true);
          onNeedRefresh?.();
          logAnalyticsEvent('pwa_update_available', {
            timestamp: new Date().toISOString(),
          });
        }
      }

      // Listen for new workers installing and becoming ready to activate
      const onUpdateFound = () => {
        const newWorker = reg.installing;
        if (!newWorker) return;

        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            if (showSkipPrompt()) {
              setNeedsRefresh(true);
              onNeedRefresh?.();
              logAnalyticsEvent('pwa_update_available', {
                timestamp: new Date().toISOString(),
              });
            }
          }
        });
      };

      reg.addEventListener('updatefound', onUpdateFound);
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

      if (reg.active && !reg.waiting) {
        onOfflineReady?.();
        setOfflineReady(true);
      }

      return () => {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
        reg.removeEventListener('updatefound', onUpdateFound);
      };
    } catch (error) {
      console.error('Service worker registration failed:', error);
      onRegisterError?.(error);
    }
  }, [updateDismissedUntil]);

  const updateServiceWorker = useCallback(() => {
    if (!registration?.waiting) {
      return;
    }

    logAnalyticsEvent('pwa_update_clicked', {
      timestamp: new Date().toISOString(),
    });

    shouldReloadRef.current = true;
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    setNeedsRefresh(false);
  }, [registration]);

  const dismissUpdate = useCallback(() => {
    const until = Date.now() + UPDATE_PROMPT_TIMEOUT;
    setUpdateDismissedUntil(until);
    setNeedsRefresh(false);
    logAnalyticsEvent('pwa_update_dismissed', {
      timestamp: new Date().toISOString(),
    });
  }, []);

  useEffect(() => {
    registerServiceWorker();
  }, [registerServiceWorker]);

  return {
    needsRefresh,
    offlineReady,
    updateServiceWorker,
    dismissUpdate,
  };
}
