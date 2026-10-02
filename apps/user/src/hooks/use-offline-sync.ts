import { useEffect, useState, useCallback, useRef } from 'react';
import { useAuth } from '@/context/auth-context';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { logAnalyticsEvent } from '@/lib/analytics';
import { v4 as uuidv4 } from 'uuid';

export interface QueuedCallable {
    id: string;
    callable: string;
    status: 'pending' | 'syncing' | 'error';
    error?: string;
    errorCode?: string;
    retries: number;
    result?: any;
}

export interface UseOfflineSyncReturn {
    queueCallable: (callable: string, payload: any) => Promise<string>;
    pendingActions: QueuedCallable[];
    syncStatus: 'idle' | 'syncing' | 'error';
    discardAction: (id: string) => Promise<void>;
    clearQueue: () => Promise<void>;
    performSync: () => Promise<void>;
}

export function useOfflineSync(): UseOfflineSyncReturn {
    const { user } = useAuth();
    const [pendingActions, setPendingActions] = useState<QueuedCallable[]>([]);
    const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'error'>('idle');

    // Notify Service Worker of auth state changes
    useEffect(() => {
        if (!navigator.serviceWorker) return;

        const controller = navigator.serviceWorker.controller;
        if (!controller) return;

        const uid = user?.uid || null;
        controller.postMessage(
            { type: 'authStateChanged', uid },
            [new MessageChannel().port2]
        );
    }, [user?.uid]);

    // Load queue state from IndexedDB
    const loadQueueState = useCallback(async () => {
        if (!user?.uid || !window.indexedDB) return;

        try {
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open('easybuka_cache', 1);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });

            const items = await new Promise<any[]>((resolve, reject) => {
                const tx = db.transaction('sync_queue', 'readonly');
                const store = tx.objectStore('sync_queue');
                const request = store.getAll();
                request.onsuccess = () => {
                    const allItems = request.result;
                    const userItems = allItems.filter((item) => item.userId === user.uid);
                    resolve(userItems);
                };
                request.onerror = () => reject(request.error);
            });

            setPendingActions(items as QueuedCallable[]);
        } catch (error) {
            console.error('[useOfflineSync] Failed to load queue state:', error);
        }
    }, [user?.uid]);

    // Load queue state on mount and when user changes
    useEffect(() => {
        loadQueueState();
    }, [loadQueueState]);

    // Sync the queue (execute all pending callables)
    const performSync = useCallback(async () => {
        if (!user?.uid) return;

        setSyncStatus('syncing');
        const queue = await getQueueFromDB(user.uid);

        if (queue.length === 0) {
            setSyncStatus('idle');
            return;
        }

        let hasErrors = false;

        // Process items in order (FIFO by timestamp)
        const sortedQueue = [...queue].sort((a, b) => a.timestamp - b.timestamp);

        for (const item of sortedQueue) {
            if (item.status !== 'pending' && item.status !== 'syncing') {
                continue;
            }

            try {
                // Update to syncing status
                await updateItemInDB(item.id, 'syncing');

                // Execute the callable
                const callable = httpsCallable<any, any>(functions, item.callable);
                const result = await callable({
                    ...item.payload,
                    idempotency_key: item.sync_queue_id,
                });

                // Success: remove from queue
                await removeItemFromDB(item.id);
                console.log(`[useOfflineSync] ${item.callable} synced successfully`);
                logAnalyticsEvent('offline_callable_synced', {
                    callable: item.callable,
                    userId: user?.uid,
                    attempts: item.retries + 1,
                });
            } catch (error) {
                hasErrors = true;
                const err = error as any;
                const errorCode = err.code || err.message || 'UNKNOWN_ERROR';
                const errorMessage =
                    err.message || 'Failed to sync callable';

                // Check if we should retry
                if (item.retries < 3) {
                    const nextRetries = item.retries + 1;
                    const delay = 1000 * Math.pow(2, item.retries); // 1s, 2s, 4s

                    // Update to error with retry info
                    await updateItemInDB(
                        item.id,
                        'error',
                        errorMessage,
                        errorCode,
                        nextRetries,
                        Date.now() + delay
                    );

                    console.log(
                        `[useOfflineSync] ${item.callable} failed, will retry in ${delay}ms`
                    );
                    logAnalyticsEvent('offline_callable_sync_error', {
                        callable: item.callable,
                        userId: user?.uid,
                        error: errorMessage,
                        errorCode,
                        attempt: nextRetries,
                    });
                } else {
                    // Max retries exceeded
                    await updateItemInDB(
                        item.id,
                        'error',
                        `Failed after 3 retries: ${errorMessage}`,
                        errorCode,
                        item.retries
                    );

                    console.error(
                        `[useOfflineSync] ${item.callable} failed after max retries`
                    );
                    logAnalyticsEvent('offline_callable_sync_failed', {
                        callable: item.callable,
                        userId: user?.uid,
                        error: errorMessage,
                        errorCode,
                        maxAttempts: 3,
                    });
                }
            }
        }

        await loadQueueState();
        setSyncStatus(hasErrors ? 'error' : 'idle');
    }, [user?.uid, loadQueueState]);

    // Helper: get queue items from IndexedDB for a specific user
    const getQueueFromDB = useCallback(
        async (userId: string): Promise<any[]> => {
            if (!window.indexedDB) return [];

            const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open('easybuka_cache', 1);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });

            return new Promise((resolve, reject) => {
                const tx = db.transaction('sync_queue', 'readonly');
                const store = tx.objectStore('sync_queue');
                const request = store.getAll();
                request.onsuccess = () => {
                    const items = request.result.filter(
                        (item) => item.userId === userId
                    );
                    resolve(items);
                };
                request.onerror = () => reject(request.error);
            });
        },
        []
    );

    // Helper: update item in IndexedDB
    const updateItemInDB = useCallback(
        async (
            id: string,
            status: 'pending' | 'syncing' | 'error',
            error?: string,
            errorCode?: string,
            retries?: number,
            lastAttempt?: number
        ): Promise<void> => {
            if (!window.indexedDB) return;

            const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open('easybuka_cache', 1);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });

            return new Promise((resolve, reject) => {
                const tx = db.transaction('sync_queue', 'readwrite');
                const store = tx.objectStore('sync_queue');
                const getRequest = store.get(id);

                getRequest.onsuccess = () => {
                    const item = getRequest.result;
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
        },
        []
    );

    // Helper: remove item from IndexedDB
    const removeItemFromDB = useCallback(async (id: string): Promise<void> => {
        if (!window.indexedDB) return;

        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('easybuka_cache', 1);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });

        return new Promise((resolve, reject) => {
            const tx = db.transaction('sync_queue', 'readwrite');
            const store = tx.objectStore('sync_queue');
            const request = store.delete(id);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }, []);

    // Listen for sync events from Service Worker
    useEffect(() => {
        if (!navigator.serviceWorker) return;

        const handleMessage = (event: MessageEvent) => {
            const { type } = event.data;

            if (type === 'triggerOfflineSync') {
                performSync();
            } else if (type === 'syncStatusChanged') {
                setSyncStatus(event.data.data.status);
            }
        };

        navigator.serviceWorker.addEventListener('message', handleMessage as EventListener);
        return () =>
            navigator.serviceWorker.removeEventListener('message', handleMessage as EventListener);
    }, [performSync]);

    // Queue a Cloud Functions callable
    const queueCallable = useCallback(
        async (callable: string, payload: any): Promise<string> => {
            if (!user?.uid) {
                throw new Error('User is not authenticated');
            }

            const id = uuidv4();

            // Post message to Service Worker, or fallback to IndexedDB directly
            if (!navigator.serviceWorker?.controller) {
                const item = {
                    id,
                    callable,
                    payload,
                    sync_queue_id: id,
                    userId: user.uid,
                    timestamp: Date.now(),
                    status: 'pending',
                    retries: 0,
                };
                const db = await new Promise<IDBDatabase>((resolve, reject) => {
                    const request = indexedDB.open('easybuka_cache', 1);
                    request.onupgradeneeded = (event) => {
                        const d = (event.target as IDBOpenDBRequest).result;
                        if (!d.objectStoreNames.contains('sync_queue')) {
                            d.createObjectStore('sync_queue', { keyPath: 'id' });
                        }
                    };
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error);
                });

                await new Promise<void>((resolve, reject) => {
                    const tx = db.transaction('sync_queue', 'readwrite');
                    const store = tx.objectStore('sync_queue');
                    const putRequest = store.put(item);
                    putRequest.onsuccess = () => resolve();
                    putRequest.onerror = () => reject(putRequest.error);
                });

                loadQueueState();
                return id;
            }

            return new Promise((resolve, reject) => {
                const messageChannel = new MessageChannel();

                messageChannel.port1.onmessage = (event) => {
                    if (event.data.success) {
                        loadQueueState();
                        resolve(event.data.id);
                    } else {
                        reject(new Error(event.data.error || 'Failed to queue callable'));
                    }
                };

                navigator.serviceWorker.controller!.postMessage(
                    {
                        type: 'queueCallable',
                        callable,
                        payload,
                        sync_queue_id: id,
                        userId: user.uid,
                    },
                    [messageChannel.port2]
                );
            });
        },
        [user?.uid, loadQueueState]
    );

    // Discard a queued action
    const discardAction = useCallback(async (id: string): Promise<void> => {
        if (!window.indexedDB) return;

        try {
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open('easybuka_cache', 1);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });

            await new Promise<void>((resolve, reject) => {
                const tx = db.transaction('sync_queue', 'readwrite');
                const store = tx.objectStore('sync_queue');
                const request = store.delete(id);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            });

            loadQueueState();
        } catch (error) {
            console.error('[useOfflineSync] Failed to discard action:', error);
        }
    }, [loadQueueState]);

    // Clear all queued actions
    const clearQueue = useCallback(async (): Promise<void> => {
        if (!window.indexedDB) return;

        try {
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open('easybuka_cache', 1);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });

            await new Promise<void>((resolve, reject) => {
                const tx = db.transaction('sync_queue', 'readwrite');
                const store = tx.objectStore('sync_queue');
                const request = store.clear();
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            });

            setPendingActions([]);
        } catch (error) {
            console.error('[useOfflineSync] Failed to clear queue:', error);
        }
    }, []);

    // Retry failed items periodically (if delay has passed)
    useEffect(() => {
        const interval = setInterval(async () => {
            if (!user?.uid || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

            const queue = await getQueueFromDB(user.uid);
            const errorItems = queue.filter(
                (item) =>
                    item.status === 'error' &&
                    item.retries < 3 &&
                    item.lastAttempt &&
                    Date.now() >= item.lastAttempt
            );

            if (errorItems.length > 0) {
                console.log(
                    `[useOfflineSync] Retrying ${errorItems.length} failed items`
                );
                // Mark them as pending to trigger sync
                for (const item of errorItems) {
                    await updateItemInDB(item.id, 'pending');
                }
                await performSync();
            }
        }, 5000); // Check every 5 seconds

        return () => clearInterval(interval);
    }, [user?.uid, performSync, getQueueFromDB, updateItemInDB]);

    return {
        queueCallable,
        pendingActions,
        syncStatus,
        discardAction,
        clearQueue,
        performSync,
    };
}
