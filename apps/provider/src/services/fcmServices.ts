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

import { ringtoneManager } from '@/lib/audio-ringtone';
import { resolveProviderNotificationRoute } from '@/lib/notification-routes';

export const listenToForegroundMessages = (navigate?: (path: string) => void) => {
    onMessage(messaging, (payload) => {
        console.log('📬 Foreground message:', payload);

        // A consultation call ring: the app is already open (this is a foreground
        // message), so the deep-link the service worker handles for background push
        // never fires. Make the toast itself actionable and ring!
        if (payload.data?.type === 'consultation_call' && payload.data?.orderId && navigate) {
            const orderId = payload.data.orderId;
            const mode = payload.data.mode === 'audio' ? 'audio' : 'video';
            ringtoneManager.playIncomingRingtone();
            toast.success(payload.notification?.title || 'Incoming Consultation Call', {
                description: payload.notification?.body || 'Tap Join to enter the consultation room.',
                duration: 30000,
                onDismiss: () => ringtoneManager.stopAll(),
                onAutoClose: () => ringtoneManager.stopAll(),
                action: {
                    label: 'Join Call',
                    onClick: () => {
                        ringtoneManager.stopAll();
                        navigate(`/bookings/consultation-call?orderId=${orderId}&mode=${mode}`);
                    },
                },
            });
            return;
        }

        const targetUrl = resolveProviderNotificationRoute({
            link: payload.data?.link,
            category: payload.data?.category,
            type: payload.data?.type,
            data: payload.data,
        });

        const isActionable = targetUrl && targetUrl !== '/dashboard' && navigate;

        if (isActionable) {
            const getActionLabel = () => {
                if (payload.data?.orderId) return 'View Booking';
                if (payload.data?.enrollmentId) return 'Grade Candidate';
                if (payload.data?.courseId) return 'View Course';
                if (payload.data?.conversationId) return 'View Message';
                if (payload.data?.category === 'wallet') return 'View Wallet';
                return 'View';
            };

            toast.success(payload.notification?.title || 'New Notification', {
                description: payload.notification?.body,
                duration: 8000,
                action: {
                    label: getActionLabel(),
                    onClick: () => {
                        navigate(targetUrl);
                    },
                },
            });
        } else {
            toast.success(payload.notification?.title || 'New Notification', {
                description: payload.notification?.body,
                duration: 5000,
            });
        }

        // Show browser notification
        if (Notification.permission === 'granted') {
            const notif = new Notification(payload.notification?.title || 'Notification', {
                body: payload.notification?.body,
                icon: '/icons/pwa-192x192.png',
                data: payload.data
            });
            if (isActionable) {
                notif.onclick = () => {
                    window.focus();
                    navigate(targetUrl);
                    notif.close();
                };
            }
        }
    });
};