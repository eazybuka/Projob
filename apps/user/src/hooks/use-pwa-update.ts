import { useEffect, useState, useCallback, useRef } from 'react';
import { logAnalyticsEvent } from '@/lib/analytics';

interface RegisterSWOptions {
  immediate?: boolean;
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
    const { immediate = false, onNeedRefresh, onOfflineReady, onRegistered, onRegisterError } = options;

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
        type: 'module',
      });

      setRegistration(reg);
      onRegistered?.(reg);

      let refreshing = false;

      const onControllerChange = () => {
        if (!shouldReloadRef.current || refreshing) return;
        refreshing = true;
        logAnalyticsEvent('pwa_update_applied', {
          timestamp: new Date().toISOString(),
        });
        window.location.reload();
      };

      let waitingSW = reg.waiting;

      if (waitingSW) {
        onNeedRefresh?.();
        setNeedsRefresh(true);
        logAnalyticsEvent('pwa_update_available', {
          timestamp: new Date().toISOString(),
        });
        if (showSkipPrompt()) {
          setTimeout(() => {
            setNeedsRefresh(true);
          }, UPDATE_PROMPT_TIMEOUT);
        }
      }

      const onStateChange = () => {
        waitingSW = reg.waiting;
        if (waitingSW) {
          onNeedRefresh?.();
          setNeedsRefresh(true);
          logAnalyticsEvent('pwa_update_available', {
            timestamp: new Date().toISOString(),
          });
        }
      };

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;

        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            onNeedRefresh?.();
            setNeedsRefresh(true);
            logAnalyticsEvent('pwa_update_available', {
              timestamp: new Date().toISOString(),
            });
          }
        });
      });

      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
      reg.addEventListener('updatefound', onStateChange);

      if (reg.active && !waitingSW) {
        onOfflineReady?.();
        setOfflineReady(true);
      }

      return () => {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
        reg.removeEventListener('updatefound', onStateChange);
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
    registerServiceWorker({ immediate: true });
  }, [registerServiceWorker]);

  return {
    needsRefresh,
    offlineReady,
    updateServiceWorker,
    dismissUpdate,
  };
}
