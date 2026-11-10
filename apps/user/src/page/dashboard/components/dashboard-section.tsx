import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

interface SectionHeaderProps {
    id?: string;
    title: string;
    actionLabel?: string;
    actionHref?: string;
}

/** Title row shared by every dashboard section: a heading and an optional "See all" link. */
export function SectionHeader({ id, title, actionLabel = "See all", actionHref }: SectionHeaderProps) {
    return (
        <div className="mb-4 flex items-center justify-between gap-4">
            <h2 id={id} className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
            {actionHref && (
                <Link
                    to={actionHref}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                    {actionLabel}
                    <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
            )}
        </div>
    );
}

/** Horizontal, swipeable row that bleeds to the screen edge on mobile. */
export function Rail({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div
            role="list"
            aria-label={label}
            className="-mx-3 flex snap-x snap-mandatory gap-4 overflow-x-auto px-3 pb-2 [scrollbar-width:none] sm:-mx-4 sm:px-4 md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden"
        >
            {children}
        </div>
    );
}

export function RailItem({ children }: { children: ReactNode }) {
    return (
        <div role="listitem" className="w-[210px] shrink-0 snap-start sm:w-[220px] lg:w-[232px]">
            {children}
        </div>
    );
}

/**
 * A swipeable row on phones that becomes a grid from `sm` up. Cards keep a
 * comfortable width on small screens instead of being squeezed into columns.
 * Pass the grid columns via `className`, e.g. "sm:grid-cols-3 lg:grid-cols-5".
 */
export function ScrollGrid({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
    return (
        <div
            role="list"
            aria-label={label}
            className={`-mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 [&::-webkit-scrollbar]:hidden ${className}`}
        >
            {children}
        </div>
    );
}

/** `width` is the card width on phones; from `sm` up the grid decides. */
export function ScrollGridItem({ width = "w-[80%]", children }: { width?: string; children: ReactNode }) {
    return (
        <div role="listitem" className={`${width} shrink-0 snap-start sm:w-auto`}>
            {children}
        </div>
    );
}
