import { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

interface UpdatePromptProps {
  visible: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

export function UpdatePrompt({
  visible,
  onUpdate,
  onDismiss,
}: UpdatePromptProps) {
  const [isUpdating, setIsUpdating] = useState(false);

  if (!visible) return null;

  const handleUpdate = async () => {
    setIsUpdating(true);
    onUpdate();
  };

  return (
    <div className="fixed bottom-4 left-4 right-4 z-50 md:max-w-sm md:left-auto md:right-4">
      <Alert className="bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800 shadow-lg rounded-lg">
        <AlertCircle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
        <AlertTitle className="text-blue-900 dark:text-blue-100">
          Update Available
        </AlertTitle>
        <AlertDescription className="text-blue-800 dark:text-blue-200 mt-2">
          A new version of Projob is ready. Restart to get the latest features and improvements.
        </AlertDescription>

        <div className="flex gap-2 mt-4">
          <Button
            onClick={handleUpdate}
            disabled={isUpdating}
            className="flex-1 bg-blue-600 hover:bg-blue-700 text-white text-sm"
            size="sm"
          >
            {isUpdating ? 'Restarting...' : 'Update Now'}
          </Button>
          <Button
            onClick={onDismiss}
            disabled={isUpdating}
            variant="outline"
            className="px-3 text-sm"
            size="sm"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <p className="text-xs text-blue-700 dark:text-blue-300 mt-2">
          Update will be applied on next load
        </p>
      </Alert>
    </div>
  );
}
