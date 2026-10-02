import { Bell, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface NotificationPermissionCardProps {
  visible: boolean;
  onAllow: () => void;
  onDismiss: () => void;
  onDismissPermanently: () => void;
}

export function NotificationPermissionCard({
  visible,
  onAllow,
  onDismiss,
  onDismissPermanently,
}: NotificationPermissionCardProps) {
  if (!visible) return null;

  return (
    <div className="fixed inset-x-4 top-4 z-40 md:max-w-md md:inset-auto md:right-4 md:top-4">
      <Card className="border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 shadow-lg">
        <CardHeader className="pb-3 flex flex-row items-start justify-between">
          <div className="flex-1 space-y-1">
            <CardTitle className="flex items-center gap-2 text-amber-900 dark:text-amber-100">
              <Bell className="h-4 w-4" />
              Enable Notifications?
            </CardTitle>
            <CardDescription className="text-amber-800 dark:text-amber-200">
              Get updates on your bookings and service requests
            </CardDescription>
          </div>
          <button
            onClick={onDismiss}
            className="rounded-lg p-1 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </button>
        </CardHeader>

        <CardContent className="space-y-3">
          <div className="text-xs text-amber-700 dark:text-amber-300 space-y-2">
            <p>You will receive notifications about:</p>
            <ul className="list-disc list-inside space-y-1">
              <li>Service provider responses</li>
              <li>Booking confirmations</li>
              <li>Upcoming appointments</li>
              <li>Important account alerts</li>
            </ul>
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              onClick={onAllow}
              className="flex-1 bg-amber-500 hover:bg-amber-600 text-white text-sm"
              size="sm"
            >
              Allow Notifications
            </Button>
            <Button
              onClick={onDismiss}
              variant="outline"
              className="px-3 text-sm border-amber-300 dark:border-amber-700"
              size="sm"
            >
              Not Now
            </Button>
          </div>

          <button
            onClick={onDismissPermanently}
            className="w-full text-xs text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 font-medium py-2"
          >
            Don't ask again
          </button>
        </CardContent>
      </Card>
    </div>
  );
}
