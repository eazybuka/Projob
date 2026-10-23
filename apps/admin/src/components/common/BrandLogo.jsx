import React from "react";
import { RiShoppingBag3Fill } from "react-icons/ri";

export const BrandLogo = ({
    variant = "admin",
    size = "md",
    light = false,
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
            iconBox: "w-13 h-13 sm:w-14 sm:h-14 rounded-2xl shadow-xl shadow-amber-500/20",
            icon: "w-7 h-7",
            title: "text-2xl sm:text-3xl",
            badge: "text-xs px-2.5 py-1",
        },
    };

    const cfg = sizeConfig[size] || sizeConfig.md;

    return (
        <div
            onClick={onClick}
            className={`inline-flex items-center gap-2.5 select-none ${onClick ? "cursor-pointer group" : ""} ${className}`}
        >
            {/* EazyBuka shopping-bag emblem */}
            <div
                className={`${cfg.iconBox} bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shrink-0 relative overflow-hidden group-hover:scale-105 transition-transform duration-200`}
            >
                <div className="absolute inset-0 bg-gradient-to-t from-transparent to-white/30 pointer-events-none" />
                <RiShoppingBag3Fill className={`${cfg.icon} text-gray-950 relative z-10`} />
            </div>

            {/* Brand text & badge */}
            <div className="flex items-center gap-2">
                <span className={`font-black tracking-tight ${light ? "text-white" : "text-gray-900"} ${cfg.title}`}>
                    EazyBuka
                </span>
                <span
                    className={`font-black uppercase tracking-wider rounded-full border ${cfg.badge} ${
                        light
                            ? "bg-amber-400 text-gray-950 border-amber-300"
                            : "bg-amber-100 text-amber-900 border-amber-300"
                    }`}
                >
                    {variant === "admin" ? "Admin" : variant === "portal" ? "Portal" : "Pro"}
                </span>
            </div>
        </div>
    );
};

export default BrandLogo;
