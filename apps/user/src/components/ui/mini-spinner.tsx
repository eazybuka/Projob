import React from "react";
import { RiShoppingBag3Fill } from "react-icons/ri";

interface MiniSpinnerProps {
    /** Visual size of the spinner */
    size?: "xs" | "sm" | "md";
    /** Extra classes for the wrapper */
    className?: string;
}

/**
 * MiniSpinner — a compact, on-brand animated spinner built for use inside
 * buttons, inline loading indicators, and small UI contexts.
 *
 * Uses the same amber/gold brand palette as BrandLoader but is designed
 * to be visually lightweight and not steal focus from surrounding content.
 */
export const MiniSpinner: React.FC<MiniSpinnerProps> = ({
    size = "sm",
    className = "",
}) => {
    const sizeMap = {
        xs: { wrapper: "w-3.5 h-3.5", icon: "w-1.5 h-1.5", ring: "w-3.5 h-3.5", inner: "w-2 h-2" },
        sm: { wrapper: "w-5 h-5",   icon: "w-2.5 h-2.5", ring: "w-5 h-5",   inner: "w-3 h-3" },
        md: { wrapper: "w-7 h-7",   icon: "w-3.5 h-3.5", ring: "w-7 h-7",   inner: "w-4.5 h-4.5" },
    };

    const cfg = sizeMap[size];

    return (
        <span
            role="status"
            aria-label="Loading"
            className={`relative inline-flex items-center justify-center shrink-0 ${cfg.wrapper} ${className}`}
        >
            {/* Outer spinning ring — amber accent */}
            <span
                className={`absolute ${cfg.ring} rounded-full border-2 border-amber-300/40 border-t-amber-500 border-r-transparent animate-spin`}
                style={{ animationDuration: "0.9s" }}
            />
            {/* Inner counter-rotating ring — faint */}
            <span
                className={`absolute ${cfg.ring} rounded-full border border-amber-200/30 border-b-amber-400/50 border-l-transparent animate-spin`}
                style={{ animationDuration: "1.6s", animationDirection: "reverse" }}
            />
            {/* Brand sparkle center */}
            <span className={`relative z-10 flex items-center justify-center ${cfg.inner} rounded-md bg-gradient-to-br from-amber-400 to-yellow-500 shadow-sm shadow-amber-500/30`}>
                <RiShoppingBag3Fill className={`${cfg.icon} text-gray-900`} />
            </span>
        </span>
    );
};

export default MiniSpinner;
