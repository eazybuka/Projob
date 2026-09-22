import React, { useState, useEffect } from "react";
import { Zap, Lock, Sparkles, CheckCircle2 } from "lucide-react";
import { RiSparklingFill } from "react-icons/ri";

interface Slide {
    tag: string;
    title: string;
    description: string;
    badge: string;
    image: string;
    icon: React.ReactNode;
}

interface AuthVisualShowcaseProps {
    portalType?: "user" | "provider";
    className?: string;
}

export const AuthVisualShowcase: React.FC<AuthVisualShowcaseProps> = ({
    portalType = "provider",
    className = "",
}) => {
    const providerSlides: Slide[] = [
        {
            tag: "Expand Your Reach",
            title: "Get booked by clients actively seeking your skills",
            description:
                "Receive high-value service requests in your area, build a verified reputation, and scale your independent business.",
            badge: "Top-Tier Booking Rates",
            image: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=1400&q=80",
            icon: <Sparkles className="w-5 h-5 text-amber-400" />,
        },
        {
            tag: "Guaranteed Payouts",
            title: "Direct and instant bank payouts without delays",
            description:
                "Zero chasing clients for payments. Escrow funds unlock automatically upon job confirmation straight into your wallet.",
            badge: "Instant Direct Settlement",
            image: "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1400&q=80",
            icon: <Lock className="w-5 h-5 text-emerald-400" />,
        },
        {
            tag: "Smart Business Hub",
            title: "Manage orders, HD video consultations, and clients",
            description:
                "All-in-one suite with integrated video calls, live order chats, scheduled appointments, and verified customer reviews.",
            badge: "Built-In Consultation Calls",
            image: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=1400&q=80",
            icon: <Zap className="w-5 h-5 text-yellow-400" />,
        },
    ];

    const [currentIdx, setCurrentIdx] = useState(0);

    useEffect(() => {
        const timer = setInterval(() => {
            setCurrentIdx((prev) => (prev + 1) % providerSlides.length);
        }, 5500);
        return () => clearInterval(timer);
    }, [providerSlides.length]);

    const activeSlide = providerSlides[currentIdx];

    return (
        <div
            className={`relative hidden lg:flex flex-col justify-between overflow-hidden bg-slate-950 text-white p-10 xl:p-14 select-none ${className}`}
        >
            {/* Background photographic scene with multi-layer darkening scrims */}
            <div className="absolute inset-0 z-0 overflow-hidden">
                <img
                    key={activeSlide.image}
                    src={activeSlide.image}
                    alt={activeSlide.title}
                    className="w-full h-full object-cover animate-in fade-in zoom-in-105 duration-1000 ease-out"
                />

                {/* Layer 1: Base darkening tint */}
                <div className="absolute inset-0 bg-slate-950/70 mix-blend-multiply" />

                {/* Layer 2: Heavy vertical gradient for bottom text legibility */}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/30" />

                {/* Layer 3: Left-to-right gradient for read flow */}
                <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/50 to-transparent" />

                {/* Subtle amber brand glow */}
                <div className="absolute top-1/4 right-1/4 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
            </div>

            {/* Top Bar: Brand Pill */}
            <div className="relative z-10 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shadow-md shadow-amber-500/20">
                        <RiSparklingFill className="w-5 h-5 text-gray-950" />
                    </div>
                    <div>
                        <span className="text-lg font-black tracking-tight text-white">Projob</span>
                        <span className="text-xs text-amber-300 font-medium ml-1.5 uppercase tracking-wider">
                            {portalType === "user" ? "Client Portal" : "Provider Portal"}
                        </span>
                    </div>
                </div>
            </div>

            {/* Middle Content: Glass Card */}
            <div className="relative z-10 my-auto py-12 max-w-lg">
                <div className="p-6 sm:p-7 rounded-3xl bg-slate-950/60 backdrop-blur-md border border-white/10 shadow-2xl shadow-black/60 space-y-4">
                    {/* Floating Badge */}
                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-300 text-xs font-semibold backdrop-blur-md shadow-sm">
                        {activeSlide.icon}
                        <span>{activeSlide.badge}</span>
                    </div>

                    {/* Animated Text Content */}
                    <div key={currentIdx} className="space-y-4 animate-in fade-in slide-in-from-right-4 duration-500">
                        <span className="text-xs uppercase tracking-widest font-bold text-amber-400/90 block">
                            {activeSlide.tag}
                        </span>
                        <h2 className="text-3xl xl:text-4xl font-extrabold tracking-tight leading-tight text-white">
                            {activeSlide.title}
                        </h2>
                        <p className="text-base text-gray-200 leading-relaxed">
                            {activeSlide.description}
                        </p>
                    </div>
                </div>
            </div>

            {/* Bottom Bar: Slide Progress */}
            <div className="relative z-10 flex items-center justify-between pt-6 border-t border-white/10">
                <div className="flex items-center gap-2">
                    {providerSlides.map((_, idx) => (
                        <button
                            key={idx}
                            onClick={() => setCurrentIdx(idx)}
                            className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                                idx === currentIdx ? "w-8 bg-amber-400" : "w-2 bg-white/30 hover:bg-white/50"
                            }`}
                            aria-label={`Go to slide ${idx + 1}`}
                        />
                    ))}
                </div>

                <div className="text-xs text-gray-300">
                    Empowering skilled independent professionals
                </div>
            </div>
        </div>
    );
};

export default AuthVisualShowcase;
