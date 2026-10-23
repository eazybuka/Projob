import { useState } from 'react';
import { X, Download } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';

interface InstallPromptSheetProps {
  open: boolean;
  onDismiss: () => void;
  onDismiss30Days: () => void;
  onInstall: () => Promise<'accepted' | 'dismissed'>;
  isIOS?: boolean;
}

export function InstallPromptSheet({
  open,
  onDismiss,
  onDismiss30Days,
  onInstall,
  isIOS = false,
}: InstallPromptSheetProps) {
  const [isLoading, setIsLoading] = useState(false);

  const handleInstallClick = async () => {
    setIsLoading(true);
    try {
      await onInstall();
    } finally {
      setIsLoading(false);
    }
  };

  if (isIOS) {
    return (
      <Sheet open={open} onOpenChange={onDismiss30Days}>
        <SheetContent side="bottom" className="max-h-96 rounded-t-xl">
          <SheetHeader className="mb-6">
            <SheetTitle>Add EazyBuka to Home Screen</SheetTitle>
            <SheetDescription>
              Get instant access to book services and receive notifications
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4">
            <div className="bg-gray-50 dark:bg-gray-900 p-4 rounded-lg">
              <p className="text-sm font-medium mb-2">Follow these steps:</p>
              <ol className="text-xs space-y-2 text-gray-600 dark:text-gray-400">
                <li>
                  1. Tap the Share button <span className="font-bold">at the bottom</span>
                </li>
                <li>
                  2. Scroll down and select{' '}
                  <span className="font-bold">Add to Home Screen</span>
                </li>
                <li>
                  3. Tap <span className="font-bold">Add</span> in the top right
                </li>
              </ol>
            </div>

            <Button
              variant="outline"
              className="w-full"
              onClick={onDismiss30Days}
            >
              Got it
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onDismiss}>
      <SheetContent side="bottom" className="max-h-96 rounded-t-xl">
        <SheetHeader className="mb-6 flex flex-row items-start justify-between">
          <div className="flex-1">
            <SheetTitle className="flex items-center gap-2">
              <Download className="h-5 w-5 text-amber-400" />
              Install EazyBuka?
            </SheetTitle>
            <SheetDescription className="mt-2">
              Browse faster, get notifications offline, and book from anywhere
            </SheetDescription>
          </div>
          <button
            onClick={onDismiss}
            className="rounded-lg p-1 hover:bg-gray-100 dark:hover:bg-gray-800 transition"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </SheetHeader>

        <div className="space-y-3">
          <Button
            onClick={handleInstallClick}
            disabled={isLoading}
            className="w-full bg-amber-400 hover:bg-amber-500 text-gray-900 font-semibold"
          >
            {isLoading ? 'Installing...' : 'Install Now'}
          </Button>

          <Button
            variant="outline"
            className="w-full"
            onClick={onDismiss30Days}
            disabled={isLoading}
          >
            Not Now
          </Button>
        </div>

        <p className="text-xs text-gray-500 dark:text-gray-400 text-center mt-4">
          You won't see this again for 30 days
        </p>
      </SheetContent>
    </Sheet>
  );
}
