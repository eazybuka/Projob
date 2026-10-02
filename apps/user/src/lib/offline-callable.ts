import { functions } from '@/config/firebase';
import { httpsCallable } from 'firebase/functions';

export class OfflineQueuedError extends Error {
    public readonly isOfflineQueued = true;
    public readonly queueId: string;
    constructor(queueId: string, message = 'Action saved offline and queued for automatic sync') {
        super(message);
        this.name = 'OfflineQueuedError';
        this.queueId = queueId;
    }
}

export interface OfflineQueuedResult {
    success: boolean;
    queued: true;
    queueId: string;
    offline: true;
}

export function isOfflineQueuedResult(value: any): value is OfflineQueuedResult {
    return Boolean(value && typeof value === 'object' && value.queued === true && value.offline === true);
}

// Check if we're currently offline using navigator.onLine
export function isOffline(): boolean {
    return typeof navigator !== 'undefined' && !navigator.onLine;
}

// Determine if an error is network-related (should be queued)
export function isNetworkError(error: unknown): boolean {
    if (isOffline()) return true;
    if (!error) return false;

    const err = error as any;
    const code = String(err.code || '').toLowerCase();
    const message = String(err.message || '').toLowerCase();

    // Firebase Functions & network codes that warrant offline queueing
    const networkKeywords = [
        'unavailable',
        'deadline-exceeded',
        'network-request-failed',
        'failed to fetch',
        'network error',
        'load failed',
        'timeout',
        'offline',
        'aborted'
    ];

    // Explicitly reject auth/permission failures from being queued as network errors
    if (code.includes('permission-denied') || code.includes('unauthenticated')) {
        return false;
    }

    return networkKeywords.some(keyword => code.includes(keyword) || message.includes(keyword));
}

export interface OfflineCallableOptions<T> {
    queueCallable?: (callable: string, payload: T) => Promise<string>;
    throwOnQueue?: boolean;
}

// Make a Cloud Functions callable offline-aware
// If it fails with a network error, queues it via useOfflineSync
export async function callOfflineAware<T = any, R = any>(
    functionName: string,
    payload: T,
    optionsOrQueue?: ((callable: string, payload: T) => Promise<string>) | OfflineCallableOptions<T>
): Promise<R | OfflineQueuedResult> {
    const queueCallable = typeof optionsOrQueue === 'function' ? optionsOrQueue : optionsOrQueue?.queueCallable;
    const throwOnQueue = typeof optionsOrQueue === 'object' ? optionsOrQueue.throwOnQueue : false;

    const callable = httpsCallable<T, R>(functions, functionName);

    // If already offline and queueing is available, queue immediately without attempting remote call
    if (isOffline() && queueCallable) {
        console.log(`[offline-callable] Currently offline. Queuing ${functionName} immediately.`);
        const queueId = await queueCallable(functionName, payload);
        if (throwOnQueue) {
            throw new OfflineQueuedError(queueId);
        }
        return {
            success: true,
            queued: true,
            queueId,
            offline: true,
        };
    }

    try {
        const result = await callable(payload);
        return result.data;
    } catch (error) {
        // If network error occurred and queueing is available, queue for sync
        if (isNetworkError(error) && queueCallable) {
            console.log(`[offline-callable] ${functionName} network error, queuing for sync:`, error);
            const queueId = await queueCallable(functionName, payload);
            if (throwOnQueue) {
                throw new OfflineQueuedError(queueId);
            }
            return {
                success: true,
                queued: true,
                queueId,
                offline: true,
            };
        }

        // Not a network error or no queue available; re-throw
        throw error;
    }
}

// Hook helper to create an offline-aware version of any callable
export function useOfflineCallable<T = any, R = any>(
    functionName: string,
    queueCallable?: (callable: string, payload: T) => Promise<string>
): (payload: T) => Promise<R | OfflineQueuedResult> {
    return async (payload: T) => {
        return callOfflineAware<T, R>(functionName, payload, queueCallable);
    };
}
