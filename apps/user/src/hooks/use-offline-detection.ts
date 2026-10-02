import { useEffect, useState, useCallback } from 'react';

export interface UseOfflineDetectionReturn {
    isOnline: boolean;
    onSyncReady?: () => void;
}

export function useOfflineDetection(
    onSyncReady?: () => void
): UseOfflineDetectionReturn {
    const [isOnline, setIsOnline] = useState(
        typeof navigator !== 'undefined' ? navigator.onLine : true
    );

    // Handle online/offline events
    useEffect(() => {
        const handleOnline = () => {
            console.log('[useOfflineDetection] Connection restored');
            setIsOnline(true);
            // Trigger sync when reconnected
            if (onSyncReady) {
                onSyncReady();
            }
        };

        const handleOffline = () => {
            console.log('[useOfflineDetection] Connection lost');
            setIsOnline(false);
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, [onSyncReady]);

    // Handle page visibility (sync when tab becomes visible)
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (!document.hidden && navigator.onLine) {
                console.log('[useOfflineDetection] Page became visible, triggering sync');
                if (onSyncReady) {
                    onSyncReady();
                }
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [onSyncReady]);

    return {
        isOnline,
        onSyncReady,
    };
}
