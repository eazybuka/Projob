import React, { useState } from "react";
import {
    Share,
    PlusSquare,
    CheckCircle2,
    X,
    Play,
    Pause,
    RotateCcw,
    Smartphone,
    Compass,
    Sparkles,
    ChevronRight,
    ArrowUpRight,
    SlidersHorizontal,
    ExternalLink
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface IosInstallGuideModalProps {
    isOpen: boolean;
    onClose: () => void;
    videoUrl?: string; // Optional custom video source
}

export const IosInstallGuideModal: React.FC<IosInstallGuideModalProps> = ({
    isOpen,
    onClose,
    videoUrl,
}) => {
    const [activeTab, setActiveTab] = useState<"walkthrough" | "settings">("walkthrough");
    const [simStep, setSimStep] = useState<1 | 2 | 3 | 4>(1);
    const [isPlaying, setIsPlaying] = useState<boolean>(true);

    // Auto-advance walkthrough simulation if user is playing
    React.useEffect(() => {
        if (!isOpen || !isPlaying || activeTab !== "walkthrough") return;
        const timer = setInterval(() => {
            setSimStep((prev) => (prev < 4 ? ((prev + 1) as 1 | 2 | 3 | 4) : 1));
        }, 3200);
        return () => clearInterval(timer);
    }, [isOpen, isPlaying, activeTab]);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
            <div
                className="bg-white rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border border-gray-100 flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header Bar */}
                <div className="bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-500 p-5 text-gray-950 relative flex items-center justify-between shadow-xs">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-black/10 flex items-center justify-center backdrop-blur-xs">
                            <Smartphone className="w-5 h-5 text-gray-950" />
                        </div>
                        <div>
                            <h3 className="font-bold text-base leading-tight">iOS Setup &amp; Home Screen</h3>
                            <p className="text-xs text-amber-950/80 font-medium">
                                Enable Safari Location &amp; Push Notifications
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        className="w-8 h-8 rounded-full bg-black/10 hover:bg-black/20 flex items-center justify-center transition-colors cursor-pointer text-gray-950"
                        aria-label="Close"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-gray-100 bg-gray-50/80 px-4 pt-2 gap-2 text-xs font-semibold">
                    <button
                        onClick={() => setActiveTab("walkthrough")}
                        className={`pb-2.5 px-3 border-b-2 transition-all cursor-pointer flex items-center gap-1.5 ${
                            activeTab === "walkthrough"
                                ? "border-amber-600 text-amber-900 font-bold"
                                : "border-transparent text-gray-500 hover:text-gray-800"
                        }`}
                    >
                        <Share className="w-3.5 h-3.5" />
                        Save to Home Screen
                    </button>
                    <button
                        onClick={() => setActiveTab("settings")}
                        className={`pb-2.5 px-3 border-b-2 transition-all cursor-pointer flex items-center gap-1.5 ${
                            activeTab === "settings"
                                ? "border-amber-600 text-amber-900 font-bold"
                                : "border-transparent text-gray-500 hover:text-gray-800"
                        }`}
                    >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        Precise Location Settings
                    </button>
                </div>

                {/* Content Body */}
                <div className="p-5 overflow-y-auto space-y-4 text-sm text-gray-700">
                    {activeTab === "walkthrough" ? (
                        <>
                            {/* Why this is required note */}
                            <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-950 flex items-start gap-2.5 leading-relaxed">
                                <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                <div>
                                    <p className="font-semibold text-amber-900">Why save to Home Screen on iOS?</p>
                                    <p className="text-amber-800/90 mt-0.5">
                                        Apple restricts Web Push Notifications in regular Safari tabs. Adding EazyBuka to your Home Screen unlocks instant dispatch notifications, avoids permission reprompting, and runs full-screen like a native app.
                                    </p>
                                </div>
                            </div>

                            {/* Demo Video / Animated Walkthrough Mockup */}
                            {videoUrl ? (
                                <div className="rounded-2xl overflow-hidden border border-gray-200 shadow-inner bg-black">
                                    <video
                                        src={videoUrl}
                                        controls
                                        autoPlay
                                        muted
                                        loop
                                        playsInline
                                        className="w-full max-h-56 object-cover"
                                    />
                                </div>
                            ) : (
                                <div className="rounded-2xl border border-gray-200/90 bg-gradient-to-b from-gray-900 to-gray-950 p-4 text-white shadow-md relative overflow-hidden">
                                    {/* Simulation Toolbar / Step Header */}
                                    <div className="flex items-center justify-between pb-3 border-b border-gray-800 text-xs">
                                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400">
                                            Step {simStep} of 4:
                                            <span className="text-gray-300 font-normal ml-1">
                                                {simStep === 1 && "Tap Safari Share button at bottom"}
                                                {simStep === 2 && "Scroll down & tap 'Add to Home Screen'"}
                                                {simStep === 3 && "Tap 'Add' in top-right corner"}
                                                {simStep === 4 && "Open EazyBuka from Home Screen"}
                                            </span>
                                        </span>
                                        <button
                                            onClick={() => setIsPlaying(!isPlaying)}
                                            className="p-1 rounded-md bg-gray-800 hover:bg-gray-700 text-gray-300 transition-colors"
                                            title={isPlaying ? "Pause simulation" : "Play simulation"}
                                        >
                                            {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                                        </button>
                                    </div>

                                    {/* Animated Safari Interface Simulator */}
                                    <div className="py-5 px-3 flex flex-col items-center justify-center min-h-[160px] text-center">
                                        {simStep === 1 && (
                                            <div className="space-y-3 animate-in fade-in duration-300">
                                                <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border-2 border-amber-400 flex items-center justify-center mx-auto shadow-lg shadow-amber-500/20 animate-pulse">
                                                    <Share className="w-8 h-8 text-amber-400" />
                                                </div>
                                                <div className="space-y-1">
                                                    <p className="font-bold text-sm text-white">1. Tap Safari's Share Icon</p>
                                                    <p className="text-xs text-gray-400 max-w-xs mx-auto">
                                                        Look at the bottom navigation bar in Safari and tap the square icon with the arrow pointing up.
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                        {simStep === 2 && (
                                            <div className="space-y-3 animate-in fade-in duration-300">
                                                <div className="w-16 h-16 rounded-2xl bg-blue-500/20 border-2 border-blue-400 flex items-center justify-center mx-auto shadow-lg shadow-blue-500/20">
                                                    <PlusSquare className="w-8 h-8 text-blue-400" />
                                                </div>
                                                <div className="space-y-1">
                                                    <p className="font-bold text-sm text-white">2. Tap "Add to Home Screen"</p>
                                                    <p className="text-xs text-gray-400 max-w-xs mx-auto">
                                                        Scroll through the share options until you see <strong>"Add to Home Screen"</strong> with a plus icon.
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                        {simStep === 3 && (
                                            <div className="space-y-3 animate-in fade-in duration-300">
                                                <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20">
                                                    <span className="font-extrabold text-lg text-emerald-400">Add</span>
                                                </div>
                                                <div className="space-y-1">
                                                    <p className="font-bold text-sm text-white">3. Confirm by Tapping "Add"</p>
                                                    <p className="text-xs text-gray-400 max-w-xs mx-auto">
                                                        Tap <strong>"Add"</strong> in the top-right corner of the confirmation dialog.
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                        {simStep === 4 && (
                                            <div className="space-y-3 animate-in fade-in duration-300">
                                                <div className="w-16 h-16 rounded-2xl bg-amber-400 text-gray-950 flex items-center justify-center mx-auto font-black text-2xl shadow-xl shadow-amber-400/30">
                                                    P
                                                </div>
                                                <div className="space-y-1">
                                                    <p className="font-bold text-sm text-white">4. Open EazyBuka App</p>
                                                    <p className="text-xs text-gray-400 max-w-xs mx-auto">
                                                        Find the EazyBuka icon on your iPhone home screen, tap to open, and grant location &amp; notifications!
                                                    </p>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Step Dots Selector */}
                                    <div className="flex items-center justify-center gap-1.5 pt-2">
                                        {[1, 2, 3, 4].map((stepNum) => (
                                            <button
                                                key={stepNum}
                                                onClick={() => {
                                                    setSimStep(stepNum as 1 | 2 | 3 | 4);
                                                    setIsPlaying(false);
                                                }}
                                                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                                                    simStep === stepNum ? "w-6 bg-amber-400" : "w-2 bg-gray-700"
                                                }`}
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Step Checklist */}
                            <div className="space-y-2 pt-1">
                                <div className="flex items-start gap-2.5 p-2 rounded-xl bg-gray-50 border border-gray-100 text-xs">
                                    <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-900 font-bold flex items-center justify-center shrink-0">1</span>
                                    <span>Tap the <strong>Share button</strong> <Share className="inline w-3.5 h-3.5 mx-0.5 text-blue-600" /> at the bottom of Safari.</span>
                                </div>
                                <div className="flex items-start gap-2.5 p-2 rounded-xl bg-gray-50 border border-gray-100 text-xs">
                                    <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-900 font-bold flex items-center justify-center shrink-0">2</span>
                                    <span>Scroll down and tap <strong>Add to Home Screen</strong>.</span>
                                </div>
                                <div className="flex items-start gap-2.5 p-2 rounded-xl bg-gray-50 border border-gray-100 text-xs">
                                    <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-900 font-bold flex items-center justify-center shrink-0">3</span>
                                    <span>Tap <strong>Add</strong> in the top-right corner to save.</span>
                                </div>
                                <div className="flex items-start gap-2.5 p-2 rounded-xl bg-gray-50 border border-gray-100 text-xs">
                                    <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-900 font-bold flex items-center justify-center shrink-0">4</span>
                                    <span>Open <strong>EazyBuka</strong> from your Home Screen &amp; enable permissions.</span>
                                </div>
                            </div>
                        </>
                    ) : (
                        /* Settings Tab: How to enable Safari location & Precise Location in iOS Settings */
                        <div className="space-y-3.5">
                            <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-2.5 leading-relaxed">
                                <Compass className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                                <div>
                                    <p className="font-semibold text-blue-950">Can't enable Location in Safari?</p>
                                    <p className="text-blue-800/90 mt-0.5">
                                        On iOS, Safari requires location to be enabled in your phone's system settings. Follow these quick steps:
                                    </p>
                                </div>
                            </div>

                            <ol className="list-decimal list-inside space-y-2 text-xs text-gray-700 bg-gray-50 p-4 rounded-2xl border border-gray-200/70">
                                <li className="pl-1">
                                    Open your iPhone's <strong>Settings</strong> app.
                                </li>
                                <li className="pl-1">
                                    Scroll down and tap <strong>Privacy &amp; Security</strong> ➜ <strong>Location Services</strong>.
                                </li>
                                <li className="pl-1">
                                    Ensure <strong>Location Services</strong> is switched <strong>ON</strong>.
                                </li>
                                <li className="pl-1">
                                    Scroll down and tap <strong>Safari Websites</strong>.
                                </li>
                                <li className="pl-1">
                                    Select <strong>"While Using the App"</strong> or <strong>"Ask Next Time Or When I Share"</strong>.
                                </li>
                                <li className="pl-1">
                                    Toggle <strong>Precise Location: ON</strong> (vital for finding nearby experts and accurate dispatch).
                                </li>
                            </ol>

                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span>Once enabled, return to this tab and tap <strong>"Grant Required Permissions"</strong>.</span>
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-between gap-3">
                    <button
                        onClick={() => setActiveTab(activeTab === "walkthrough" ? "settings" : "walkthrough")}
                        className="text-xs font-semibold text-amber-700 hover:text-amber-900 transition-colors cursor-pointer"
                    >
                        {activeTab === "walkthrough" ? "Location blocked in Settings? ➔" : "❮ Back to Home Screen Guide"}
                    </button>
                    <Button
                        type="button"
                        onClick={onClose}
                        className="h-9 px-5 bg-gradient-to-r from-amber-500 to-yellow-500 hover:brightness-105 text-gray-950 font-bold rounded-xl text-xs shadow-xs cursor-pointer"
                    >
                        Got It, Continue
                    </Button>
                </div>
            </div>
        </div>
    );
};
