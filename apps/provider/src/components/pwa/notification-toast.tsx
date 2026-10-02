import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { NotificationData } from '@/hooks/use-foreground-notifications';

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

          {(notification.data?.actionUrl || notification.data?.link || notification.data?.orderId) && (
            <Button
              size="sm"
              variant="ghost"
              className="mt-2 h-8 text-amber-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 px-2 text-xs"
              onClick={() => {
                let target = notification.data?.actionUrl || notification.data?.link;
                if (!target && notification.data?.orderId) {
                  target = `/bookings/services/${notification.data.orderId}`;
                }
                if (target?.startsWith('/order/') || target?.startsWith('/orders/')) {
                  const parts = target.split('/');
                  target = parts[2] ? `/bookings/services/${parts[2]}` : '/bookings';
                }
                if (target) {
                  window.location.href = target;
                  onDismiss();
                }
              }}
            >
              {notification.data?.actionLabel || (notification.data?.orderId ? 'View Order' : 'View')}
            </Button>
          )}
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
