import { WifiOff } from 'lucide-react';

interface OfflineIndicatorProps {
  isOnline: boolean;
}

export function OfflineIndicator({ isOnline }: OfflineIndicatorProps) {
  if (isOnline) return null;

  return (
    <div className="fixed inset-x-0 top-0 z-50 bg-red-500 dark:bg-red-900 text-white px-4 py-2 flex items-center gap-2 justify-center text-sm font-medium animate-in slide-in-from-top-2 duration-300">
      <WifiOff className="h-4 w-4" />
      <span>You are offline. Some features are unavailable.</span>
    </div>
  );
}
