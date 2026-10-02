import { useEffect, useState, useCallback, useRef } from 'react';
import { getMessaging, getToken } from 'firebase/messaging';
import { logAnalyticsEvent } from '@/lib/analytics';
import { firebaseApp } from '@/config/firebase';

interface UseNotificationPermissionReturn {
  permission: NotificationPermission | 'loading';
  hasToken: boolean;
  requestPermission: () => Promise<boolean>;
  dismissPermissionRequest: () => void;
  showPermissionPrompt: boolean;
  dismissPromptPermanently: () => void;
}

const PERMISSION_REQUEST_BACKOFF = [
  0,
  24 * 60 * 60 * 1000,
  7 * 24 * 60 * 60 * 1000,
];
const LAST_PERMISSION_ATTEMPT_KEY = 'pwa-last-permission-attempt';
const PERMISSION_DISMISSED_KEY = 'pwa-permission-dismissed-permanently';

function getAttemptCount(): number {
  const stored = localStorage.getItem(LAST_PERMISSION_ATTEMPT_KEY);
  return stored ? JSON.parse(stored).count : 0;
}

function recordPermissionAttempt() {
  const count = getAttemptCount();
  localStorage.setItem(
    LAST_PERMISSION_ATTEMPT_KEY,
    JSON.stringify({
      count: count + 1,
      timestamp: Date.now(),
    })
  );
}

function canRequestPermission(): boolean {
  const stored = localStorage.getItem(LAST_PERMISSION_ATTEMPT_KEY);
  if (!stored) return true;

  const { count, timestamp } = JSON.parse(stored);
  if (count >= PERMISSION_REQUEST_BACKOFF.length) return false;

  const nextAllowedTime = timestamp + PERMISSION_REQUEST_BACKOFF[count];
  return Date.now() >= nextAllowedTime;
}

function isDismissedPermanently(): boolean {
  return localStorage.getItem(PERMISSION_DISMISSED_KEY) === 'true';
}

export function useNotificationPermission(): UseNotificationPermissionReturn {
  const [permission, setPermission] = useState<NotificationPermission | 'loading'>('loading');
  const [hasToken, setHasToken] = useState(false);
  const [showPermissionPrompt, setShowPermissionPrompt] = useState(false);
  const tokenCheckRef = useRef(false);

  useEffect(() => {
    if (tokenCheckRef.current) return;
    tokenCheckRef.current = true;

    const checkNotificationSupport = async () => {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        setPermission('denied');
        return;
      }

      setPermission(Notification.permission);

      if (Notification.permission === 'granted') {
        try {
          const messaging = getMessaging(firebaseApp);
          const token = await getToken(messaging, {
            vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
          });
          if (token) {
            setHasToken(true);
            logAnalyticsEvent('pwa_notification_token_obtained', {
              timestamp: new Date().toISOString(),
            });
          }
        } catch (error) {
          console.error('Failed to get notification token:', error);
        }
      } else if (
        Notification.permission === 'default' &&
        canRequestPermission() &&
        !isDismissedPermanently()
      ) {
        setShowPermissionPrompt(true);
        logAnalyticsEvent('pwa_notification_permission_prompt_shown', {
          attemptNumber: getAttemptCount() + 1,
          timestamp: new Date().toISOString(),
        });
      }
    };

    checkNotificationSupport();
  }, []);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (!('Notification' in window)) {
      return false;
    }

    if (Notification.permission !== 'default') {
      return Notification.permission === 'granted';
    }

    recordPermissionAttempt();
    logAnalyticsEvent('pwa_notification_permission_requested', {
      attemptNumber: getAttemptCount(),
      timestamp: new Date().toISOString(),
    });

    try {
      const result = await Notification.requestPermission();
      setPermission(result);

      if (result === 'granted') {
        try {
          const messaging = getMessaging(firebaseApp);
          const token = await getToken(messaging, {
            vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
          });
          if (token) {
            setHasToken(true);
            logAnalyticsEvent('pwa_notification_permission_granted', {
              timestamp: new Date().toISOString(),
            });
          }
        } catch (error) {
          console.error('Failed to get notification token:', error);
        }
      } else if (result === 'denied') {
        logAnalyticsEvent('pwa_notification_permission_denied', {
          timestamp: new Date().toISOString(),
        });
      }

      return result === 'granted';
    } catch (error) {
      console.error('Failed to request notification permission:', error);
      return false;
    } finally {
      setShowPermissionPrompt(false);
    }
  }, []);

  const dismissPermissionRequest = useCallback(() => {
    setShowPermissionPrompt(false);
    logAnalyticsEvent('pwa_notification_permission_dismissed', {
      timestamp: new Date().toISOString(),
    });
  }, []);

  const dismissPromptPermanently = useCallback(() => {
    localStorage.setItem(PERMISSION_DISMISSED_KEY, 'true');
    setShowPermissionPrompt(false);
    logAnalyticsEvent('pwa_notification_permission_dismissed_permanently', {
      timestamp: new Date().toISOString(),
    });
  }, []);

  return {
    permission,
    hasToken,
    requestPermission,
    dismissPermissionRequest,
    showPermissionPrompt,
    dismissPromptPermanently,
  };
}
