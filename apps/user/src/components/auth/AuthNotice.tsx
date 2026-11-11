import { AlertCircle, X } from "lucide-react";

/** A sign-in problem that stays on screen (unlike a toast) until dismissed or retried. */
export function AuthNotice({ message, onDismiss }: { message: string; onDismiss: () => void }) {
    return (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <p className="flex-1">{message}</p>
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss"
                className="shrink-0 rounded p-0.5 text-red-500 hover:bg-red-100 hover:text-red-700 cursor-pointer"
            >
                <X className="h-4 w-4" />
            </button>
        </div>
    );
}
