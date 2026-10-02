import { useEffect, useState } from 'react';
import { useOfflineSync } from '@/hooks/use-offline-sync';
import { useOfflineDetection } from '@/hooks/use-offline-detection';
import { X, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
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
        <div className='fixed bottom-4 right-4 z-50 space-y-2 max-w-sm bottom-safe'>
            {/* Pending/Syncing indicator */}
            {pendingCount > 0 && (
                <div className='bg-blue-50/95 dark:bg-slate-900/95 backdrop-blur-md border border-blue-200 dark:border-blue-900/50 shadow-lg rounded-xl p-3 text-sm'>
                    <div className='flex items-center justify-between gap-3'>
                        <div className='flex items-center gap-2'>
                            <div className='animate-spin w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full' />
                            <span className='text-blue-950 dark:text-blue-200 font-medium'>
                                {pendingCount} offline {pendingCount === 1 ? 'action' : 'actions'}
                                {syncStatus === 'syncing' ? ' (syncing...)' : ' saved'}
                            </span>
                        </div>
                        {isOnline && syncStatus !== 'syncing' && (
                            <Button
                                size='sm'
                                variant='ghost'
                                className='text-xs h-7 px-2 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40'
                                onClick={() => performSync()}
                            >
                                <RefreshCw className='w-3 h-3 mr-1' />
                                Sync now
                            </Button>
                        )}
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
                                className='bg-red-50/95 dark:bg-red-950/90 backdrop-blur-md border border-red-200 dark:border-red-900/50 shadow-lg rounded-xl p-3 text-sm'
                            >
                                <div className='flex items-start justify-between gap-2'>
                                    <div className='flex-1'>
                                        <div className='flex items-center gap-1.5'>
                                            <AlertCircle className='w-4 h-4 text-red-600 dark:text-red-400 shrink-0' />
                                            <p className='text-red-900 dark:text-red-200 font-semibold text-xs'>
                                                {item.callable}
                                            </p>
                                        </div>
                                        <p className='text-red-700 dark:text-red-300 text-xs mt-1 line-clamp-2'>
                                            {item.error || 'Failed to sync with server'}
                                        </p>
                                        {item.retries < 3 ? (
                                            <p className='text-red-600/80 dark:text-red-400/80 text-[11px] mt-1'>
                                                Auto-retrying ({item.retries}/3)...
                                            </p>
                                        ) : (
                                            <p className='text-red-700 dark:text-red-300 text-[11px] mt-1 font-semibold'>
                                                Sync paused after max retries
                                            </p>
                                        )}
                                    </div>
                                    <div className='flex items-center gap-1'>
                                        <Button
                                            size='sm'
                                            variant='outline'
                                            className='text-xs h-7 px-2 border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/50'
                                            onClick={() => {
                                                toast.success('Retrying sync...');
                                                performSync();
                                            }}
                                        >
                                            Retry
                                        </Button>
                                        <Button
                                            size='sm'
                                            variant='ghost'
                                            className='text-xs h-7 px-1 text-slate-500 hover:text-slate-900 dark:hover:text-white'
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
        </div>
    );
}
