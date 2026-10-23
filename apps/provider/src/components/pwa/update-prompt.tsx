import { useState } from 'react';
import { Sparkles, RefreshCw, X, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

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

  const handleUpdate = () => {
    setIsUpdating(true);
    onUpdate();
  };

  return (
    <aside
      aria-label="Application update available"
      role="status"
      className="fixed bottom-5 right-5 z-50 w-[calc(100%-2.5rem)] sm:w-96 animate-in fade-in slide-in-from-bottom-5 duration-300"
    >
      <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-background/95 p-4 shadow-2xl backdrop-blur-md transition-all">
        {/* Top accent glow line */}
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-400 via-primary to-emerald-500" />

        <div className="flex items-start justify-between gap-3 pt-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-foreground ring-1 ring-primary/30">
              <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Update Ready
                </h3>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  New Version
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                EazyBuka Provider has downloaded the latest release
              </p>
            </div>
          </div>

          <button
            onClick={onDismiss}
            disabled={isUpdating}
            className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            title="Remind me later"
            aria-label="Dismiss update dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          A fresh build with performance enhancements and bug fixes is ready to activate.
        </p>

        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          <span>Your session & offline drafts are safely preserved</span>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <Button
            onClick={onDismiss}
            disabled={isUpdating}
            variant="outline"
            size="sm"
            className="flex-1 text-xs h-9 font-medium"
          >
            Later
          </Button>
          <Button
            onClick={handleUpdate}
            disabled={isUpdating}
            size="sm"
            className="flex-1 text-xs h-9 font-semibold gap-1.5 shadow-sm"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isUpdating ? 'animate-spin' : ''}`} />
            {isUpdating ? 'Updating...' : 'Refresh Now'}
          </Button>
        </div>
      </div>
    </aside>
  );
}
