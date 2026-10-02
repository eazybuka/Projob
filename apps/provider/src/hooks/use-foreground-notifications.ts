import { useEffect, useState, useRef } from 'react';
import { getMessaging, onMessage } from 'firebase/messaging';
import { logAnalyticsEvent } from '@/lib/analytics';
import { firebaseApp } from '@/config/firebase';

export interface NotificationData {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: Record<string, any>;
}

interface UseForegroundNotificationsReturn {
  notifications: NotificationData[];
  dismissNotification: (index: number) => void;
  clearAll: () => void;
}

export function useForegroundNotifications(): UseForegroundNotificationsReturn {
  const [notifications, setNotifications] = useState<NotificationData[]>([]);
  const messageListenerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (messageListenerRef.current) return;

    const setupMessageListener = async () => {
      try {
        if (!('serviceWorker' in navigator)) {
          return;
        }

        const messaging = getMessaging(firebaseApp);

        messageListenerRef.current = onMessage(messaging, (payload) => {
          console.log('[App] Foreground message received:', payload);

          const notificationData: NotificationData = {
            title: payload.notification?.title || 'Notification',
            body: payload.notification?.body || '',
            icon: payload.notification?.icon || '/icons/pwa-192x192.png',
            badge: payload.notification?.badge || '/icons/pwa-192x192.png',
            tag: payload.data?.type || 'default',
            data: payload.data,
          };

          setNotifications(prev => [notificationData, ...prev]);

          logAnalyticsEvent('pwa_foreground_notification_received', {
            type: payload.data?.type || 'default',
            title: notificationData.title,
            timestamp: new Date().toISOString(),
          });

          if (payload.data?.autoHideDuration) {
            const duration = parseInt(payload.data.autoHideDuration, 10);
            setTimeout(() => {
              setNotifications(prev => prev.filter(n => n !== notificationData));
            }, duration);
          }
        });
      } catch (error) {
        console.error('Failed to setup message listener:', error);
      }
    };

    setupMessageListener();

    return () => {
      if (messageListenerRef.current) {
        messageListenerRef.current();
        messageListenerRef.current = null;
      }
    };
  }, []);

  const dismissNotification = (index: number) => {
    setNotifications(prev => prev.filter((_, i) => i !== index));
    logAnalyticsEvent('pwa_notification_dismissed', {
      timestamp: new Date().toISOString(),
    });
  };

  const clearAll = () => {
    setNotifications([]);
    logAnalyticsEvent('pwa_notifications_cleared_all', {
      count: notifications.length,
      timestamp: new Date().toISOString(),
    });
  };

  return {
    notifications,
    dismissNotification,
    clearAll,
  };
}
