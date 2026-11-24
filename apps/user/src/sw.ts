/// <reference lib="webworker" />
//
// Combined service worker for EazyBuka.
//
// This single worker replaces the old `public/firebase-messaging-sw.js` and
// does two jobs:
//   1. Workbox precaching of the app shell / static assets (PWA installability
//      + faster repeat loads).
//   2. Firebase Cloud Messaging background push (the exact behaviour that used
//      to live in firebase-messaging-sw.js).
//
// It is compiled by vite-plugin-pwa (injectManifest strategy), which replaces
// `self.__WB_MANIFEST` with the list of precached files.

import { precacheAndRoute, cleanupOutdatedCaches, PrecacheFallbackPlugin } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { StaleWhileRevalidate, CacheFirst, NetworkOnly } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { initializeApp } from "firebase/app";
import { getMessaging, onBackgroundMessage } from "firebase/messaging/sw";

declare const self: ServiceWorkerGlobalScope & {
    __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

// In prompt mode, updates wait until user accepts in UpdatePrompt.
self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim());
});

// --- Workbox: precache the app shell ---
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// --- Workbox: page loads go to the network, the cached shell when offline ---
// Without this, coming back from Paystack with no data shows the browser's
// offline page. The precached index.html matches the precached JS, so the app
// opens and the callback page says it's offline and retries on reconnect.
// Network first keeps new deploys arriving on the next reload. /__/ is the
// Firebase auth handler (proxied by Vercel) and must always hit the network.
registerRoute(
    new NavigationRoute(
        new NetworkOnly({
            networkTimeoutSeconds: 5,
            plugins: [new PrecacheFallbackPlugin({ fallbackURL: "index.html" })],
        }),
        { denylist: [/^\/__\//] }
    )
);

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
        // Video and audio stay out: iOS asks for them in byte ranges and needs a 206
        // partial response back. Answering from this cache (a full 200) leaves the iPhone
        // PWA's player spinning forever, and whole videos would flood the image cache.
        request.destination !== "video" &&
        request.destination !== "audio" &&
        !request.headers.has("range") &&
        (request.destination === "image" ||
            url.hostname.includes("unsplash.com") ||
            url.hostname.includes("firebasestorage.googleapis.com")),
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
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDRS7voZsZ8BlR-trdDtY2OGIVERS6kitI",
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "eazybuka-v2.firebaseapp.com",
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "eazybuka-v2",
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "eazybuka-v2.firebasestorage.app",
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "379283063792",
    appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:379283063792:web:6338fb0d0433ef2c141335",
    // Production analytics only for the production project: a staging build (another
    // VITE_FIREBASE_PROJECT_ID) without its own measurement id sends none.
    measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || (import.meta.env.VITE_FIREBASE_PROJECT_ID ? undefined : "G-H5KT4854XK"),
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
// Consultation-call rings carry { orderId, mode, click_action: "OPEN_CONSULTATION_CALL" }
// so we can deep-link straight into the call instead of dumping on the root.
/**
 * A notification link reduced to a path on this app's origin, or undefined: tapping a
 * notification must never open another site (or a javascript: URL).
 */
function internalPath(link: unknown): string | undefined {
    if (typeof link !== "string" || !link.trim()) return undefined;
    try {
        const url = new URL(link.trim(), self.location.origin);
        if (url.origin !== self.location.origin || !/^https?:$/.test(url.protocol)) return undefined;
        return `${url.pathname}${url.search}${url.hash}`;
    } catch {
        return undefined;
    }
}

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
        requestId?: string;
        click_action?: string;
        mode?: string;
        actionUrl?: string;
        link?: string;
        category?: string;
        type?: string;
    };

    let target = "/";
    if (data.click_action === "OPEN_CONSULTATION_CALL" && data.orderId) {
        target = `/field-experts/consultation-call?orderId=${data.orderId}&mode=${data.mode === "audio" ? "audio" : "video"}`;
    } else if (data.click_action === "OPEN_ORDER_DETAILS" && data.orderId) {
        target = `/order/${data.orderId}`;
    } else if (data.click_action === "OPEN_WALLET") {
        target = `/wallet`;
    } else if (internalPath(data.actionUrl)) {
        target = internalPath(data.actionUrl) as string;
    } else if (internalPath(data.link)) {
        target = internalPath(data.link) as string;
    } else if (data.orderId) {
        target = `/order/${data.orderId}`;
    } else if (data.requestId) {
        target = `/services/match-result/${data.requestId}`;
    }

    // Normalizations for user app routes:
    if (target.startsWith("/bookings/services/")) {
        const id = target.split("/")[3];
        target = id ? `/order/${id}` : "/order";
    } else if (target.startsWith("/orders/")) {
        const id = target.split("/")[2];
        target = id ? `/order/${id}` : "/order";
    } else if (target.startsWith("/services/payment-summary/")) {
        const id = target.split("/")[3];
        target = id ? `/services/payment-summary?requestId=${id}` : "/services/payment-summary";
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

// --- Offline sync queue for Cloud Functions callables ---
const QUEUE_DB_NAME = 'easybuka_cache';
const QUEUE_DB_VERSION = 2;
const QUEUE_STORE_NAME = 'sync_queue';

interface SyncQueueItem {
    id: string;
    callable: string;
    payload: any;
    sync_queue_id: string;
    userId: string;
    timestamp: number;
    status: 'pending' | 'syncing' | 'error';
    error?: string;
    errorCode?: string;
    retries: number;
    lastAttempt?: number;
    result?: any;
}

let currentUserId: string | null = null;

// Open or create the sync queue IndexedDB
async function openQueue(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(QUEUE_DB_NAME, QUEUE_DB_VERSION);
        request.onupgradeneeded = (event) => {
            const db = (event.target as IDBOpenDBRequest).result;
            if (!db.objectStoreNames.contains(QUEUE_STORE_NAME)) {
                db.createObjectStore(QUEUE_STORE_NAME, { keyPath: 'id' });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// Store a callable in the sync queue
async function storeCallable(item: SyncQueueItem): Promise<void> {
    const db = await openQueue();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(QUEUE_STORE_NAME);
        const request = store.put(item);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

// Get all queue items for the current user
async function getQueue(): Promise<SyncQueueItem[]> {
    if (!currentUserId) return [];
    const db = await openQueue();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE_NAME, 'readonly');
        const store = tx.objectStore(QUEUE_STORE_NAME);
        const request = store.getAll();
        request.onsuccess = () => {
            const items = (request.result as SyncQueueItem[]).filter(
                (item) => item.userId === currentUserId
            );
            resolve(items);
        };
        request.onerror = () => reject(request.error);
    });
}

// Update an item's status
async function updateStatus(
    id: string,
    status: 'pending' | 'syncing' | 'error',
    error?: string,
    errorCode?: string,
    retries?: number,
    lastAttempt?: number
): Promise<void> {
    const db = await openQueue();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(QUEUE_STORE_NAME);
        const getRequest = store.get(id);
        getRequest.onsuccess = () => {
            const item = getRequest.result as SyncQueueItem | undefined;
            if (item) {
                item.status = status;
                if (error !== undefined) item.error = error;
                if (errorCode !== undefined) item.errorCode = errorCode;
                if (retries !== undefined) item.retries = retries;
                if (lastAttempt !== undefined) item.lastAttempt = lastAttempt;
                const updateRequest = store.put(item);
                updateRequest.onsuccess = () => resolve();
                updateRequest.onerror = () => reject(updateRequest.error);
            } else {
                resolve();
            }
        };
        getRequest.onerror = () => reject(getRequest.error);
    });
}

// Remove an item from the queue
async function removeItem(id: string): Promise<void> {
    const db = await openQueue();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(QUEUE_STORE_NAME);
        const request = store.delete(id);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

// Clear all queue items
async function clearQueue(): Promise<void> {
    const db = await openQueue();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(QUEUE_STORE_NAME);
        const request = store.clear();
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

// Listen for messages from the app
self.addEventListener('message', async (event) => {
    if (event.data?.type === 'SKIP_WAITING') {
        self.skipWaiting();
        return;
    }

    const { type, callable, payload, sync_queue_id, userId, uid } = event.data || {};

    if (type === 'queueCallable') {
        // Queue a Cloud Functions callable
        const item: SyncQueueItem = {
            id: sync_queue_id,
            callable,
            payload,
            sync_queue_id,
            userId,
            timestamp: Date.now(),
            status: 'pending',
            retries: 0,
        };
        try {
            await storeCallable(item);
            event.ports[0]?.postMessage({ success: true, id: sync_queue_id });
        } catch (error) {
            console.error('[sw] Failed to queue callable:', error);
            event.ports[0]?.postMessage({ success: false, error: String(error) });
        }
    } else if (type === 'authStateChanged') {
        // Update current user ID from auth state
        currentUserId = uid;
        if (!uid) {
            // Sign out: clear all queue items
            await clearQueue();
        }
        event.ports[0]?.postMessage({ acknowledged: true });
    } else if (type === 'triggerSync') {
        // Trigger sync manually (not used yet; for future optimization)
        event.ports[0]?.postMessage({ acknowledged: true });
    }
});

// Register background sync event
self.addEventListener('sync', (event) => {
    if (event.tag === 'offline-sync') {
        event.waitUntil(syncQueue());
    }
});

// Sync the queue: notify all clients to sync (they have auth context)
async function syncQueue(): Promise<void> {
    const items = await getQueue();
    const pendingItems = items.filter((item) => item.status === 'pending');

    if (pendingItems.length === 0) {
        console.log('[sw] Background sync triggered, but no pending items.');
        return;
    }

    console.log(
        `[sw] Background sync triggered. ${pendingItems.length} items to sync.`
    );

    // Post message to all clients to trigger sync
    // The app (which has Firebase Auth) will handle the actual sync
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const client of clients) {
        client.postMessage({
            type: 'triggerOfflineSync',
            count: pendingItems.length,
        });
    }

    // Mark all pending items as syncing
    for (const item of pendingItems) {
        await updateStatus(item.id, 'syncing');
    }
}
