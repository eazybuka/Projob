import React, { useState, useEffect } from "react";
import { Zap, Lock, Sparkles, CheckCircle2, ShieldCheck, Ticket, GraduationCap, Video } from "lucide-react";
import { RiShoppingBag3Fill } from "react-icons/ri";
import { SERVICES_ENABLED } from "@/lib/features";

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
    portalType = "user",
    className = "",
}) => {
    // What customers can do at launch. The on-demand services slides below join them when the
    // `services` flag is switched on; while it's off they'd promise something nobody can book (BUG-048).
    const launchSlides: Slide[] = [
        {
            tag: "Marketplace",
            title: "Shop tools, equipment & supplies with escrow protection",
            description:
                "Buy from verified local sellers. Your payment is held safely until you confirm the item has arrived.",
            badge: "Escrow-Protected Checkout",
            image: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1000&q=60",
            icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
        },
        {
            tag: "Field Experts",
            title: "Book a video consultation with a verified expert",
            description:
                "Get matched with a specialist in your field, pay securely, and meet over HD video. Money is released only after your session.",
            badge: "Verified Specialists",
            image: "https://images.unsplash.com/photo-1521791136064-7986c2920216?auto=format&fit=crop&w=1000&q=60",
            icon: <Video className="w-4 h-4 text-amber-400" />,
        },
        {
            tag: "Courses",
            title: "Learn practical skills and earn a verifiable certificate",
            description:
                "Video lessons, quizzes and an exam from working professionals, with a certificate anyone can check online.",
            badge: "Verifiable Certificates",
            image: "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1000&q=60",
            icon: <GraduationCap className="w-4 h-4 text-amber-400" />,
        },
        {
            tag: "Events",
            title: "Discover events near you and get your ticket in seconds",
            description:
                "Pay by card or from your wallet and keep your ticket on your phone, ready to scan at the door.",
            badge: "Instant Digital Tickets",
            image: "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=1000&q=60",
            icon: <Ticket className="w-4 h-4 text-yellow-400" />,
        },
    ];

    const serviceSlides: Slide[] = [
        {
            tag: "Grooming & Personal Care",
            title: "Book certified stylists & barbers straight to your door",
            description:
                "From sharp fades and beard sculpting to professional hair styling and beauty treatments — get served on your schedule.",
            badge: "Vetted & Skilled Specialists",
            image: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=1000&q=60",
            icon: <Sparkles className="w-4 h-4 text-amber-400" />,
        },
        {
            tag: "Catering & Private Chefs",
            title: "Exceptional culinary catering for your home & events",
            description:
                "Delight your guests with bespoke event catering, private meal preparation, and culinary perfection crafted by verified food masters.",
            badge: "Custom Menus & Event Catering",
            image: "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1000&q=60",
            icon: <CheckCircle2 className="w-4 h-4 text-amber-400" />,
        },
        {
            tag: "Repairs & Home Services",
            title: "Expert technicians for electrical, plumbing & maintenance",
            description:
                "Reliable specialists for appliance fixes, wiring, and general repairs. Track their exact arrival live on the map.",
            badge: "Real-Time GPS Arrival",
            image: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=1000&q=60",
            icon: <Zap className="w-4 h-4 text-yellow-400" />,
        },
    ];

    const userSlides: Slide[] = SERVICES_ENABLED ? [...launchSlides, ...serviceSlides] : launchSlides;

    const providerSlides: Slide[] = [
        {
            tag: "Client Acquisition",
            title: "Connect with high-intent clients looking for your craft",
            description:
                "Showcase your service portfolio, accept booking requests in your area, and build a thriving client list.",
            badge: "Direct Local Requests",
            image: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=1000&q=60",
            icon: <Sparkles className="w-4 h-4 text-amber-400" />,
        },
        {
            tag: "Guaranteed Payouts",
            title: "Direct bank settlements with escrow payment protection",
            description:
                "Zero chasing clients for unpaid invoices. Escrow funds unlock automatically upon job confirmation straight into your wallet.",
            badge: "Protected Bank Settlement",
            image: "https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=1000&q=60",
            icon: <Lock className="w-4 h-4 text-emerald-400" />,
        },
        {
            tag: "Smart Business Hub",
            title: "Manage bookings, HD video consultations & schedules",
            description:
                "All-in-one provider suite with integrated video calls, live order chats, scheduled appointments, and verified customer reviews.",
            badge: "Built-In Consultation Tools",
            image: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=1000&q=60",
            icon: <Zap className="w-4 h-4 text-yellow-400" />,
        },
    ];

    const slides = portalType === "provider" ? providerSlides : userSlides;
    const [currentIdx, setCurrentIdx] = useState(0);

    // Auto-advance slides every 6 seconds
    useEffect(() => {
        const timer = setInterval(() => {
            setCurrentIdx((prev) => (prev + 1) % slides.length);
        }, 6000);
        return () => clearInterval(timer);
    }, [slides.length]);

    const activeSlide = slides[currentIdx];

    return (
        <div
            className={`relative hidden lg:flex flex-col justify-between overflow-hidden bg-slate-950 text-white p-10 xl:p-14 select-none ${className}`}
        >
            {/* Background photographic scene with high-contrast darkening scrims */}
            <div className="absolute inset-0 z-0 overflow-hidden">
                <img
                    key={activeSlide.image}
                    src={activeSlide.image}
                    alt={activeSlide.title}
                    // The panel is hidden below laptop width; lazy keeps phones from downloading it.
                    loading="lazy"
                    className="w-full h-full object-cover animate-in fade-in zoom-in-105 duration-1000 ease-out"
                />

                {/* Layer 1: Darkening tint to eliminate bright spots */}
                <div className="absolute inset-0 bg-slate-950/70 mix-blend-multiply" />

                {/* Layer 2: Heavy vertical gradient ensuring text at the bottom & middle is 100% legible */}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/30" />

                {/* Layer 3: Left-to-right gradient for smooth read flow */}
                <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/50 to-transparent" />

                {/* Subtle amber brand accent glow */}
                <div className="absolute top-1/4 right-1/4 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
            </div>

            {/* Top Bar: Brand Pill */}
            <div className="relative z-10 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shadow-md shadow-amber-500/20">
                        <RiShoppingBag3Fill className="w-5 h-5 text-gray-950" />
                    </div>
                    <div>
                        <span className="text-lg font-black tracking-tight text-white drop-shadow-xs">EazyBuka</span>
                        <span className="text-xs text-amber-300 font-medium ml-1.5 uppercase tracking-wider">
                            {portalType === "provider" ? "Provider Portal" : "Client Portal"}
                        </span>
                    </div>
                </div>
            </div>

            {/* Middle Content: Translucent Glass Card with High Text Visibility */}
            <div className="relative z-10 my-auto py-8 max-w-lg">
                <div className="p-6 sm:p-7 rounded-3xl bg-slate-950/60 backdrop-blur-md border border-white/10 shadow-2xl shadow-black/60 space-y-4">
                    {/* Floating Badge */}
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-300 text-xs font-semibold">
                        {activeSlide.icon}
                        <span>{activeSlide.badge}</span>
                    </div>

                    {/* Animated Text Content */}
                    <div key={currentIdx} className="space-y-3 animate-in fade-in slide-in-from-right-4 duration-500">
                        <span className="text-[11px] uppercase tracking-widest font-bold text-amber-400 block">
                            {activeSlide.tag}
                        </span>
                        <h2 className="text-2xl xl:text-3xl font-extrabold tracking-tight leading-snug text-white drop-shadow-sm">
                            {activeSlide.title}
                        </h2>
                        <p className="text-sm text-gray-200 leading-relaxed">
                            {activeSlide.description}
                        </p>
                    </div>
                </div>
            </div>

            {/* Bottom Bar: Slide Progress & Tagline */}
            <div className="relative z-10 flex items-center justify-between pt-6 border-t border-white/10">
                <div className="flex items-center gap-2">
                    {slides.map((_, idx) => (
                        <button
                            key={idx}
                            onClick={() => setCurrentIdx(idx)}
                            className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                                idx === currentIdx ? "w-8 bg-amber-400" : "w-2 bg-white/40 hover:bg-white/60"
                            }`}
                            aria-label={`Go to slide ${idx + 1}`}
                        />
                    ))}
                </div>

                <div className="text-xs text-gray-300">
                    {portalType === "provider"
                        ? "Empowering skilled independent professionals"
                        : SERVICES_ENABLED
                            ? "On-demand services for your home, style & events"
                            : "Shop, learn, book experts and find events in one place"}
                </div>
            </div>
        </div>
    );
};

export default AuthVisualShowcase;
