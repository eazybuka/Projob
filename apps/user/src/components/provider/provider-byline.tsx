import type { MouseEvent } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { initialsAvatar, providerProfilePath, type ProviderTab } from "@/lib/provider-profile";

interface ProviderBylineProps {
    providerId: string;
    name?: string;
    avatar?: string;
    /** Second line, e.g. "Event organiser". */
    caption?: string;
    verified?: boolean;
    /** Tab to open on the profile. */
    tab?: ProviderTab;
    /** "View profile" call to action on the right. */
    cta?: string;
    size?: "sm" | "md";
    className?: string;
}

/**
 * "By <provider>" link to the provider's public profile. Safe inside a card
 * that is clickable itself: the click doesn't reach the card.
 */
export function ProviderByline({
    providerId,
    name,
    avatar,
    caption,
    verified,
    tab,
    cta,
    size = "md",
    className,
}: ProviderBylineProps) {
    const displayName = name?.trim() || "EazyBuka Provider";
    const stop = (e: MouseEvent) => e.stopPropagation();

    return (
        <Link
            to={providerProfilePath(providerId, tab)}
            onClick={stop}
            aria-label={`View ${displayName}'s profile`}
            className={cn(
                "group/byline flex items-center gap-3 min-w-0 rounded-xl transition-colors",
                size === "md" && "p-3 -m-3 hover:bg-amber-50/60",
                className
            )}
        >
            <img
                src={avatar || initialsAvatar(displayName)}
                alt=""
                className={cn(
                    "rounded-full object-cover shrink-0 border border-slate-200 bg-slate-100",
                    size === "md" ? "w-11 h-11" : "w-6 h-6"
                )}
                onError={(e) => {
                    const img = e.currentTarget;
                    img.onerror = null;
                    img.src = initialsAvatar(displayName);
                }}
            />
            <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 min-w-0">
                    <span
                        className={cn(
                            "truncate font-bold text-gray-900 group-hover/byline:text-amber-800 group-hover/byline:underline",
                            size === "md" ? "text-sm" : "text-xs font-semibold text-gray-700"
                        )}
                    >
                        {displayName}
                    </span>
                    {verified && <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-label="Verified" />}
                </span>
                {caption && size === "md" && <span className="block text-xs text-gray-500 truncate">{caption}</span>}
            </span>
            {cta && size === "md" && (
                <span className="hidden sm:flex items-center gap-0.5 text-xs font-bold text-amber-700 shrink-0">
                    {cta}
                    <ChevronRight className="w-3.5 h-3.5" />
                </span>
            )}
        </Link>
    );
}
