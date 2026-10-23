import React from "react";
import { RiShoppingBag3Fill } from "react-icons/ri";

interface BrandLoaderProps {
    message?: string;
    subMessage?: string;
    fullscreen?: boolean;
    size?: "sm" | "md" | "lg";
    className?: string;
}

export const BrandLoader: React.FC<BrandLoaderProps> = ({
    message,
    subMessage,
    fullscreen = false,
    size = "md",
    className = "",
}) => {
    const sizeMap = {
        sm: {
            container: "w-10 h-10",
            icon: "w-5 h-5",
            ring: "w-14 h-14",
            text: "text-xs",
        },
        md: {
            container: "w-14 h-14",
            icon: "w-7 h-7",
            ring: "w-20 h-20",
            text: "text-sm",
        },
        lg: {
            container: "w-20 h-20",
            icon: "w-10 h-10",
            ring: "w-28 h-28",
            text: "text-base",
        },
    };

    const cfg = sizeMap[size];

    const content = (
        <div className={`flex flex-col items-center justify-center gap-4 ${className}`}>
            <div className="relative flex items-center justify-center">
                {/* Outer pulsing glow aura */}
                <div className="absolute inset-0 rounded-full bg-amber-400/25 blur-xl animate-pulse" />

                {/* Rotating accent dashed ring */}
                <div
                    className={`${cfg.ring} absolute rounded-full border-2 border-amber-400/40 border-t-amber-500 border-r-transparent animate-spin`}
                    style={{ animationDuration: "1.8s" }}
                />

                {/* Secondary counter-rotating faint ring */}
                <div
                    className={`${cfg.ring} scale-110 absolute rounded-full border border-amber-200/50 border-b-amber-400/60 border-l-transparent animate-spin`}
                    style={{ animationDuration: "3s", animationDirection: "reverse" }}
                />

                {/* Golden emblem with shopping-bag icon */}
                <div
                    className={`${cfg.container} rounded-2xl bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shadow-lg shadow-amber-500/20 relative z-10 transition-transform duration-300 animate-bounce`}
                    style={{ animationDuration: "2s" }}
                >
                    <div className="absolute inset-0 rounded-2xl bg-white/20 opacity-0 hover:opacity-100 transition-opacity" />
                    <RiShoppingBag3Fill className={`${cfg.icon} text-gray-950 animate-pulse`} />
                </div>
            </div>

            {/* Status messages */}
            {(message || subMessage) && (
                <div className="flex flex-col items-center text-center max-w-xs px-4">
                    {message && (
                        <p className={`font-semibold text-gray-800 ${cfg.text} animate-fade-in`}>
                            {message}
                        </p>
                    )}
                    {subMessage && (
                        <p className="text-xs text-gray-500 mt-0.5">
                            {subMessage}
                        </p>
                    )}
                </div>
            )}
        </div>
    );

    if (fullscreen) {
        return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/35 backdrop-blur-[2px] transition-opacity">
                {content}
            </div>
        );
    }

    return content;
};

export default BrandLoader;
