/// <reference lib="webworker" />
//
// Combined service worker for the EasyBuka Provider app.
//
// This single worker replaces the old `public/firebase-messaging-sw.js` and
// does two jobs:
//   1. Workbox precaching of the app shell / static assets (PWA installability
//      + faster repeat loads).
//   2. Firebase Cloud Messaging background push (the exact behaviour that used
//      to live in firebase-messaging-sw.js).
//
// Having ONE worker matters: registering a second worker for FCM alongside the
// PWA worker makes the two fight over control of the page.
//
// It is compiled by vite-plugin-pwa (injectManifest strategy), which replaces
// `self.__WB_MANIFEST` with the list of precached files.

import { precacheAndRoute, cleanupOutdatedCaches } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { StaleWhileRevalidate, CacheFirst } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { initializeApp } from "firebase/app";
import { getMessaging, onBackgroundMessage } from "firebase/messaging/sw";

declare const self: ServiceWorkerGlobalScope & {
    __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

// Prompt-based update: wait for user confirmation before activating new version.
self.addEventListener("message", (event) => {
    if (event.data?.type === "SKIP_WAITING") {
        self.skipWaiting();
    }
});

self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim());
});

// --- Workbox: precache the app shell ---
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// --- Workbox: Runtime caching for Google Fonts ---
registerRoute(
    ({ url }) => url.origin === "https://fonts.googleapis.com",
    new StaleWhileRevalidate({
        cacheName: "google-fonts-stylesheets",
    })
);

registerRoute(
    ({ url }) => url.origin === "https://fonts.gstatic.com",
    new CacheFirst({
        cacheName: "google-fonts-webfonts",
        plugins: [
            new CacheableResponsePlugin({
                statuses: [0, 200],
            }),
            new ExpirationPlugin({
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                maxEntries: 30,
            }),
        ],
    })
);

// --- Workbox: Runtime caching for remote images (Unsplash, Firebase Storage, etc.) ---
registerRoute(
    ({ request, url }) =>
        request.destination === "image" ||
        url.hostname.includes("unsplash.com") ||
        url.hostname.includes("firebasestorage.googleapis.com"),
    new StaleWhileRevalidate({
        cacheName: "remote-images-cache",
        plugins: [
            new CacheableResponsePlugin({
                statuses: [0, 200],
            }),
            new ExpirationPlugin({
                maxEntries: 100,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
                purgeOnQuotaError: true,
            }),
        ],
    })
);

// --- Firebase Cloud Messaging: background notifications ---
const firebaseApp = initializeApp({
    apiKey: "AIzaSyDRS7voZsZ8BlR-trdDtY2OGIVERS6kitI",
    authDomain: "eazybuka-v2.firebaseapp.com",
    projectId: "eazybuka-v2",
    storageBucket: "eazybuka-v2.firebasestorage.app",
    messagingSenderId: "379283063792",
    appId: "1:379283063792:web:6338fb0d0433ef2c141335",
    measurementId: "G-H5KT4854XK",
});

const messaging = getMessaging(firebaseApp);

onBackgroundMessage(messaging, (payload) => {
    console.log("[sw] Received background message:", payload);

    // Update app icon badge if supported
    if ("setAppBadge" in self.navigator) {
        (self.navigator as any).setAppBadge().catch(() => {});
    }

    const notificationTitle = payload.notification?.title || "New Notification";
    const notificationOptions: NotificationOptions = {
        body: payload.notification?.body || "",
        icon: "/icons/pwa-192x192.png",
        badge: "/icons/pwa-192x192.png",
        tag: payload.data?.type || "default",
        data: payload.data,
        vibrate: [100, 50, 100] as any,
    };

    self.registration.showNotification(notificationTitle, notificationOptions);
});

// Handle notification clicks with support for deep linking and action buttons
// Order pushes carry { orderId, click_action: "OPEN_ORDER_DETAILS" } so we can deep link
// straight to the order the notification is about instead of dumping on the root.
// Consultation-call rings carry { orderId, mode, click_action: "OPEN_CONSULTATION_CALL" }
// and deep link straight into the call instead of the order details.
self.addEventListener("notificationclick", (event) => {
    if (event.action === "close") {
        event.notification.close();
        return;
    }

    if (event.action === "snooze") {
        event.notification.close();
        const snoozeDuration = 5 * 60 * 1000;
        event.waitUntil(
            new Promise(resolve => {
                setTimeout(() => {
                    self.registration.showNotification(event.notification.title, {
                        body: event.notification.body,
                        icon: event.notification.icon,
                        badge: event.notification.badge,
                        tag: event.notification.tag,
                        data: event.notification.data,
                    });
                    resolve(undefined);
                }, snoozeDuration);
            })
        );
        return;
    }

    event.notification.close();

    if ("clearAppBadge" in self.navigator) {
        (self.navigator as any).clearAppBadge().catch(() => {});
    }

    const data = (event.notification.data || {}) as {
        orderId?: string;
        click_action?: string;
        mode?: string;
        actionUrl?: string;
    };
    let target = "/";
    if (data.click_action === "OPEN_CONSULTATION_CALL" && data.orderId) {
        target = `/bookings/consultation-call?orderId=${data.orderId}&mode=${data.mode === "audio" ? "audio" : "video"}`;
    } else if (data.click_action === "OPEN_ORDER_DETAILS" && data.orderId) {
        target = `/bookings/services/${data.orderId}`;
    } else if (data.actionUrl) {
        target = data.actionUrl;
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
