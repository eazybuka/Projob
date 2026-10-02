import { functions } from '@/config/firebase';
import { httpsCallable } from 'firebase/functions';

// Check if we're currently offline using navigator.onLine
// TODO: in production, integrate with Firestore's online state for better detection
function isOffline(): boolean {
    return !navigator.onLine;
}

// Determine if an error is network-related (should be queued)
function isNetworkError(error: unknown): boolean {
    const err = error as any;
    if (!err) return isOffline();

    // Firebase error codes that indicate network issues
    const networkErrorCodes = [
        'PERMISSION_DENIED',
        'RESOURCE_EXHAUSTED',
        'UNAUTHENTICATED',
        'UNKNOWN',
        'INTERNAL',
        'UNAVAILABLE',
        'DEADLINE_EXCEEDED',
    ];

    // Check if it's a network-related error or if we're offline
    return (
        networkErrorCodes.includes(err.code) ||
        err.message?.includes('network') ||
        err.message?.includes('offline') ||
        err.message?.includes('timeout') ||
        isOffline()
    );
}

// Make a Cloud Functions callable offline-aware
// If it fails with a network error, queues it via useOfflineSync
export async function callOfflineAware<T = any, R = any>(
    functionName: string,
    payload: T,
    queueCallable?: (callable: string, payload: T) => Promise<string>
): Promise<R> {
    const callable = httpsCallable<T, R>(functions, functionName);

    try {
        const result = await callable(payload);
        return result.data;
    } catch (error) {
        // If offline or network error, try to queue
        if (isNetworkError(error) && queueCallable) {
            console.log(`[offline-callable] ${functionName} failed, queuing for sync`, error);
            // Queue the callable
            const queueId = await queueCallable(functionName, payload);
            console.log(`[offline-callable] ${functionName} queued with ID: ${queueId}`);

            // Return a promise that never resolves (pending)
            // The sync queue will handle completion
            return new Promise(() => {
                // Deliberately never resolve; the UI will track this via useOfflineSync
            });
        }

        // Not a network error or no queue available; re-throw
        throw error;
    }
}

// Hook to create an offline-aware version of any callable
export function useOfflineCallable<T = any, R = any>(
    functionName: string,
    queueCallable?: (callable: string, payload: T) => Promise<string>
): (payload: T) => Promise<R> {
    return async (payload: T) => {
        return callOfflineAware<T, R>(functionName, payload, queueCallable);
    };
}
