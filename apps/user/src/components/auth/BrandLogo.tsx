import React from "react";
import { RiShoppingBag3Fill } from "react-icons/ri";

interface BrandLogoProps {
    variant?: "portal" | "provider";
    size?: "sm" | "md" | "lg";
    className?: string;
    onClick?: () => void;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
    variant = "portal",
    size = "md",
    className = "",
    onClick,
}) => {
    const sizeConfig = {
        sm: {
            iconBox: "w-7 h-7 rounded-lg",
            icon: "w-3.5 h-3.5",
            title: "text-base",
            badge: "text-[9px] px-1.5 py-0.5",
        },
        md: {
            iconBox: "w-9 h-9 sm:w-10 sm:h-10 rounded-xl",
            icon: "w-4.5 h-4.5 sm:w-5 sm:h-5",
            title: "text-lg sm:text-xl",
            badge: "text-[10px] px-2 py-0.5",
        },
        lg: {
            iconBox: "w-12 h-12 sm:w-14 sm:h-14 rounded-2xl shadow-md",
            icon: "w-6 h-6 sm:w-7 sm:h-7",
            title: "text-2xl sm:text-3xl",
            badge: "text-xs px-2.5 py-1",
        },
    };

    const cfg = sizeConfig[size];
    const isProvider = variant === "provider";

    return (
        <div
            onClick={onClick}
            className={`inline-flex items-center gap-2.5 select-none ${onClick ? "cursor-pointer group" : ""} ${className}`}
        >
            <div
                className={`${cfg.iconBox} bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform duration-200 shrink-0 relative overflow-hidden`}
            >
                {/* Subtle sheen highlight */}
                <div className="absolute inset-0 bg-gradient-to-t from-transparent to-white/30 pointer-events-none" />
                <RiShoppingBag3Fill className={`${cfg.icon} text-gray-950 relative z-10`} />
            </div>

            <div className="flex items-center gap-2">
                <span className="font-black tracking-tight text-gray-900 group-hover:text-amber-600 transition-colors">
                    <span className={cfg.title}>EazyBuka</span>
                </span>
                <span
                    className={`font-bold uppercase tracking-wider rounded-full border ${cfg.badge} ${
                        isProvider
                            ? "bg-amber-100/90 text-amber-900 border-amber-300"
                            : "bg-amber-100/80 text-amber-900 border-amber-200"
                    }`}
                >
                    {isProvider ? "Provider" : "Portal"}
                </span>
            </div>
        </div>
    );
};

export default BrandLogo;
