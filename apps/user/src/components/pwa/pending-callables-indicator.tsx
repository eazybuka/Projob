import { useEffect, useState } from 'react';
import { useOfflineSync } from '@/hooks/use-offline-sync';
import { useOfflineDetection } from '@/hooks/use-offline-detection';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

export function PendingCallablesIndicator() {
    const { pendingActions, syncStatus, discardAction, performSync } = useOfflineSync();
    const { isOnline } = useOfflineDetection(performSync);
    const [visibleErrors, setVisibleErrors] = useState<Set<string>>(new Set());

    // Auto-dismiss successful syncs
    useEffect(() => {
        const successItems = pendingActions.filter((item) => !item.error);
        if (successItems.length === 0 && visibleErrors.size > 0) {
            setVisibleErrors(new Set());
        }
    }, [pendingActions, visibleErrors]);

    if (pendingActions.length === 0) {
        return null;
    }

    const pendingCount = pendingActions.filter((item) => item.status !== 'error').length;
    const errorCount = pendingActions.filter((item) => item.status === 'error').length;

    return (
        <div className='fixed bottom-4 right-4 z-50 space-y-2 max-w-sm'>
            {/* Pending/Syncing indicator */}
            {pendingCount > 0 && (
                <div className='bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm'>
                    <div className='flex items-center justify-between'>
                        <div className='flex items-center gap-2'>
                            <div className='animate-spin w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full' />
                            <span className='text-blue-900'>
                                {pendingCount} pending
                                {syncStatus === 'syncing' ? ' (syncing...)' : ''}
                            </span>
                        </div>
                    </div>
                </div>
            )}

            {/* Error items */}
            {errorCount > 0 && (
                <div className='space-y-2'>
                    {pendingActions
                        .filter((item) => item.status === 'error')
                        .map((item) => (
                            <div
                                key={item.id}
                                className='bg-red-50 border border-red-200 rounded-lg p-3 text-sm'
                            >
                                <div className='flex items-start justify-between gap-2'>
                                    <div className='flex-1'>
                                        <p className='text-red-900 font-medium'>{item.callable}</p>
                                        <p className='text-red-700 text-xs mt-1'>
                                            {item.error || 'Failed to sync'}
                                        </p>
                                        {item.retries < 3 && (
                                            <p className='text-red-600 text-xs mt-1'>
                                                Retry {item.retries}/3 (will auto-retry)
                                            </p>
                                        )}
                                        {item.retries >= 3 && (
                                            <p className='text-red-700 text-xs mt-1 font-medium'>
                                                Failed after max retries
                                            </p>
                                        )}
                                    </div>
                                    <div className='flex gap-1'>
                                        {item.retries < 3 && (
                                            <Button
                                                size='sm'
                                                variant='outline'
                                                className='text-xs h-7 px-2 border-red-300 hover:bg-red-100'
                                                onClick={() => {
                                                    toast.success('Retrying action...');
                                                    performSync();
                                                }}
                                            >
                                                Retry
                                            </Button>
                                        )}
                                        <Button
                                            size='sm'
                                            variant='ghost'
                                            className='text-xs h-7 px-1'
                                            onClick={() => {
                                                discardAction(item.id);
                                                toast.info('Action discarded');
                                            }}
                                        >
                                            <X className='w-4 h-4' />
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        ))}
                </div>
            )}

            {/* Offline badge */}
            {!isOnline && (
                <div className='bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm'>
                    <p className='text-amber-900'>
                        <span className='font-medium'>Offline</span> · Changes will sync when online
                    </p>
                </div>
            )}
        </div>
    );
}
