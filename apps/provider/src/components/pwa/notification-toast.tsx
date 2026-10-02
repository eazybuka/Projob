import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { NotificationData } from '@/hooks/use-foreground-notifications';
import { resolveProviderNotificationRoute } from '@/lib/notification-routes';

interface NotificationToastProps {
  notification: NotificationData;
  onDismiss: () => void;
}

export function NotificationToast({
  notification,
  onDismiss,
}: NotificationToastProps) {
  return (
    <Card className="bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-800 shadow-lg rounded-lg overflow-hidden animate-in slide-in-from-top-4 duration-300">
      <div className="p-4 flex gap-3">
        {notification.icon && (
          <img
            src={notification.icon}
            alt=""
            className="h-12 w-12 rounded-lg object-cover flex-shrink-0"
          />
        )}

        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-sm text-gray-900 dark:text-white truncate">
            {notification.title}
          </h3>
          <p className="text-sm text-gray-600 dark:text-gray-400 line-clamp-2 mt-1">
            {notification.body}
          </p>

          {(() => {
            const targetUrl = resolveProviderNotificationRoute({
              link: notification.data?.actionUrl || notification.data?.link,
              category: notification.data?.category,
              type: notification.data?.type || notification.tag,
              data: notification.data,
            });
            const hasAction = targetUrl && targetUrl !== '/dashboard';
            if (!hasAction) return null;

            const actionLabel = notification.data?.actionLabel || (
              notification.data?.orderId ? 'View Booking' :
              notification.data?.enrollmentId ? 'Grade Candidate' :
              notification.data?.courseId ? 'View Course' :
              notification.data?.conversationId ? 'View Message' :
              notification.data?.category === 'wallet' ? 'View Wallet' : 'View'
            );

            return (
              <Button
                size="sm"
                variant="ghost"
                className="mt-2 h-8 text-amber-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 px-2 text-xs"
                onClick={() => {
                  window.location.href = targetUrl;
                  onDismiss();
                }}
              >
                {actionLabel}
              </Button>
            );
          })()}
        </div>

        <button
          onClick={onDismiss}
          className="rounded-lg p-1 hover:bg-gray-100 dark:hover:bg-gray-800 transition flex-shrink-0"
          aria-label="Dismiss"
        >
          <X className="h-4 w-4 text-gray-500 dark:text-gray-400" />
        </button>
      </div>
    </Card>
  );
}
