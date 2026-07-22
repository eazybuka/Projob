import { getToken, onMessage } from 'firebase/messaging';
import { messaging } from '@/config/firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { toast } from 'sonner';

const VAPID_KEY = 'BM_QMhl5_vrU_0Mu2gIU-eHhfxOuPJ6XpoDsni7R8m_1AYvJPPL0LTQ0QTqgMLQAtC5O3C94tsdtXRcPqVrAJzo';

// Register service worker manually
const registerServiceWorker = async () => {
    if ('serviceWorker' in navigator) {
        try {
            const registration = await navigator.serviceWorker.register(
                '/firebase-messaging-sw.js'
                // DO NOT add { type: 'module' } - it breaks importScripts()
            );
            console.log('✅ Service Worker registered:', registration);

            // Wait for service worker to be ready
            await navigator.serviceWorker.ready;
            return registration;
        } catch (error) {
            console.error('❌ Service Worker registration failed:', error);
            throw error;
        }
    }
    throw new Error('Service Worker not supported');
};

export const requestNotificationPermission = async (userId: string) => {
    try {
        // IMPORTANT: Register service worker FIRST
        const registration = await registerServiceWorker();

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
                icon: '/vite.svg'
            });
        }
    });
};