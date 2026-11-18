import { MiniSpinner } from "@/components/ui/mini-spinner";

/** "Updating…" next to figures that may still change as the newest data arrives (UI-05). */
export function SyncingBadge({ show, className = "" }: { show: boolean; className?: string }) {
    if (!show) return null;
    return (
        <span role="status" className={`inline-flex items-center gap-1 text-[11px] font-semibold text-gray-500 ${className}`}>
            <MiniSpinner size="sm" />
            Updating…
        </span>
    );
}
