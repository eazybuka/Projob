import { getToken, onMessage } from 'firebase/messaging';
import { messaging } from '@/config/firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { toast } from 'sonner';

const VAPID_KEY = 'BM_QMhl5_vrU_0Mu2gIU-eHhfxOuPJ6XpoDsni7R8m_1AYvJPPL0LTQ0QTqgMLQAtC5O3C94tsdtXRcPqVrAJzo';

// The PWA plugin (vite-plugin-pwa) registers our combined service worker
// (/sw.js) which ALSO handles Firebase background messages. Rather than
// register a second worker, we reuse that one for FCM.
const getServiceWorkerRegistration = async () => {
    if (!('serviceWorker' in navigator)) {
        throw new Error('Service Worker not supported');
    }
    try {
        // Resolves once the PWA service worker is active and controlling.
        const registration = await navigator.serviceWorker.ready;
        console.log('✅ Using PWA service worker for FCM:', registration);
        return registration;
    } catch (error) {
        console.error('❌ Service Worker not ready:', error);
        throw error;
    }
};

export const requestNotificationPermission = async (userId: string) => {
    try {
        // Reuse the PWA service worker (which also handles FCM background push)
        const registration = await getServiceWorkerRegistration();

        const permission = await Notification.requestPermission();

        if (permission === 'granted') {
            // Pass the service worker registration to getToken
            const token = await getToken(messaging, {
                vapidKey: VAPID_KEY,
                serviceWorkerRegistration: registration
            });

            // Save token to user's document
            await updateDoc(doc(db, 'users', userId), {
                fcmToken: token,
                notificationsEnabled: true
            });

            console.log('✅ FCM Token:', token);
            return token;
        } else {
            console.log('⚠️ Notification permission denied');
            return null;
        }
    } catch (error) {
        console.error('❌ Error getting FCM token:', error);
        return null;
    }
};

export const listenToForegroundMessages = () => {
    onMessage(messaging, (payload) => {
        console.log('📬 Foreground message:', payload);

        toast.success(payload.notification?.title || 'New Notification', {
            description: payload.notification?.body,
            duration: 5000,
        });

        // Show browser notification
        if (Notification.permission === 'granted') {
            new Notification(payload.notification?.title || 'Notification', {
                body: payload.notification?.body,
                icon: '/icons/pwa-192x192.png'
            });
        }
    });
};