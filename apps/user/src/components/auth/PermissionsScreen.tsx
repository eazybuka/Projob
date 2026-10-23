import React, { useState, useEffect } from "react";
import {
    MapPin,
    Bell,
    Camera,
    ShieldCheck,
    CheckCircle2,
    AlertCircle,
    Smartphone,
    Share,
    PlayCircle,
    Info,
    ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLoader } from "./BrandLoader";
import { IosInstallGuideModal } from "./IosInstallGuideModal";

interface PermissionsScreenProps {
    locationGranted: boolean;
    notificationGranted: boolean;
    cameraGranted: boolean;
    loading: boolean;
    permissionError?: string;
    showManualInstructions?: boolean;
    isIOS?: boolean;
    isMobile?: boolean;
    onEnablePermissions: () => Promise<void> | void;
    onContinue: () => Promise<void> | void;
    onCancel?: () => void;
    onSkip?: () => void;
}

export const PermissionsScreen: React.FC<PermissionsScreenProps> = ({
    locationGranted,
    notificationGranted,
    cameraGranted,
    loading,
    permissionError,
    showManualInstructions,
    isIOS: propIsIOS,
    isMobile,
    onEnablePermissions,
    onContinue,
    onCancel,
    onSkip,
}) => {
    const [showIosModal, setShowIosModal] = useState(false);
    const [isStandalone, setIsStandalone] = useState(false);
    const [isIOS, setIsIOS] = useState(false);

    useEffect(() => {
        if (typeof window !== "undefined") {
            const userAgent = navigator.userAgent || navigator.vendor || (window as any).opera;
            const ios = /iPad|iPhone|iPod/.test(userAgent) && !(window as any).MSStream;
            setIsIOS(propIsIOS ?? ios);

            const standalone =
                (window.navigator as any).standalone === true ||
                window.matchMedia("(display-mode: standalone)").matches;
            setIsStandalone(standalone);
        }
    }, [propIsIOS]);

    const allRequiredGranted = locationGranted && notificationGranted;

    const permissions = [
        {
            key: "location",
            granted: locationGranted,
            icon: MapPin,
            title: "Location Services",
            required: true,
            description:
                "Used to find nearby experts, calculate travel time, and verify job arrivals accurately.",
            bgGranted: "bg-emerald-500 text-white",
            bgPending: "bg-amber-100 text-amber-800",
        },
        {
            key: "camera",
            granted: cameraGranted,
            icon: Camera,
            title: "Camera Access",
            required: false,
            description:
                "Optional — only needed later for secure in-app video calls. You can enable this anytime from settings.",
            bgGranted: "bg-emerald-500 text-white",
            bgPending: "bg-amber-100 text-amber-800",
        },
        {
            key: "notification",
            granted: notificationGranted,
            icon: Bell,
            title: "Push Notifications",
            required: true,
            description:
                "Never miss booking confirmations, expert arrival alerts, direct messages, or payment notices.",
            bgGranted: "bg-emerald-500 text-white",
            bgPending: "bg-amber-100 text-amber-800",
        },
    ];

    return (
        <div className="w-full max-w-md mx-auto space-y-6 animate-in fade-in duration-300">
            {/* Header */}
            <div className="text-center space-y-2">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center shadow-xs">
                    <ShieldCheck className="w-7 h-7 text-amber-600" />
                </div>
                <h2 className="text-2xl font-bold tracking-tight text-gray-900">
                    Enable Permissions
                </h2>
                <p className="text-sm text-gray-500 max-w-sm mx-auto">
                    Your account is registered! To find nearby verified experts and receive instant booking alerts, please enable location and notifications.
                </p>
            </div>

            {/* iOS Safari Home Screen Callout Card */}
            {isIOS && !isStandalone && (
                <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/10 via-amber-400/5 to-yellow-500/10 border-2 border-amber-300 shadow-sm space-y-2.5 animate-in slide-in-from-top-2 duration-300">
                    <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-amber-500 text-gray-950 flex items-center justify-center shrink-0 shadow-xs">
                            <Smartphone className="w-5 h-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                                <h4 className="font-bold text-gray-900 text-xs sm:text-sm">
                                    Action Recommended for iPhone / iPad
                                </h4>
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-200 text-amber-950 uppercase tracking-wider">
                                    iOS Safari
                                </span>
                            </div>
                            <p className="text-xs text-gray-600 mt-1 leading-relaxed">
                                Save EazyBuka to your Home Screen before enabling permissions. iOS Safari restricts Web Push alerts in browser tabs and requires Home Screen setup for reliable location access.
                            </p>
                        </div>
                    </div>

                    <div className="pt-1 flex items-center justify-between gap-2 border-t border-amber-200/60">
                        <button
                            type="button"
                            onClick={() => setShowIosModal(true)}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 hover:text-amber-950 transition-colors py-1 cursor-pointer"
                        >
                            <PlayCircle className="w-4 h-4 text-amber-600" />
                            Watch Setup Demo Video
                        </button>
                        <span className="text-[11px] text-gray-500 flex items-center gap-1">
                            <Share className="w-3 h-3 text-blue-600" /> Share ➔ Add to Home Screen
                        </span>
                    </div>
                </div>
            )}

            {/* Permission Cards */}
            <div className="space-y-3">
                {permissions.map((perm, idx) => {
                    const Icon = perm.icon;
                    return (
                        <div
                            key={perm.key}
                            className={`p-4 rounded-2xl border transition-all duration-300 ${
                                perm.granted
                                    ? "bg-emerald-50/70 border-emerald-300 shadow-xs"
                                    : "bg-white border-gray-200 hover:border-amber-300"
                            }`}
                            style={{
                                animationDelay: `${idx * 80}ms`,
                                animationFillMode: "both",
                            }}
                        >
                            <div className="flex items-start gap-3.5">
                                <div
                                    className={`p-2.5 rounded-xl shrink-0 transition-colors duration-300 ${
                                        perm.granted ? perm.bgGranted : perm.bgPending
                                    }`}
                                >
                                    <Icon className="w-5 h-5" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center justify-between">
                                        <h3 className="font-semibold text-gray-900 text-sm">
                                            {perm.title}
                                        </h3>
                                        {perm.granted ? (
                                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600">
                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                Enabled
                                            </span>
                                        ) : (
                                            <span
                                                className={`text-[10px] font-bold uppercase tracking-wide ${
                                                    perm.required ? "text-amber-700" : "text-gray-400"
                                                }`}
                                            >
                                                {perm.required ? "Required" : "Optional"}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                                        {perm.description}
                                    </p>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Error Message */}
            {permissionError && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-600 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{permissionError}</span>
                </div>
            )}

            {/* Manual Instructions if Blocked */}
            {showManualInstructions && (
                <div className="p-4 rounded-2xl bg-blue-50/80 border border-blue-200 text-xs text-blue-900 space-y-2">
                    <p className="font-bold flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4 text-blue-600" />
                        Manual Permissions Setup:
                    </p>
                    {isIOS ? (
                        <ol className="list-decimal list-inside space-y-1 ml-1 text-blue-800">
                            <li>Open your iPhone <strong>Settings</strong> app</li>
                            <li>Select <strong>Privacy &amp; Security</strong> ➜ <strong>Location Services</strong></li>
                            <li>Tap <strong>Safari Websites</strong> ➜ Set to <strong>"While Using the App"</strong></li>
                            <li>Ensure <strong>Precise Location</strong> is toggled <strong>ON</strong></li>
                            <li>Return here and tap "Grant Required Permissions"</li>
                        </ol>
                    ) : isMobile ? (
                        <ol className="list-decimal list-inside space-y-1 ml-1 text-blue-800">
                            <li>Open <strong>Settings</strong> → <strong>Apps</strong></li>
                            <li>Select your browser (Chrome/Firefox)</li>
                            <li>Tap <strong>Permissions</strong> → Enable <strong>Location</strong> &amp; <strong>Notifications</strong></li>
                            <li>Return here and tap "Grant Required Permissions"</li>
                        </ol>
                    ) : (
                        <ol className="list-decimal list-inside space-y-1 ml-1 text-blue-800">
                            <li>Click the lock/tune icon in your browser address bar</li>
                            <li>Set <strong>Location</strong> and <strong>Notifications</strong> to <strong>Allow</strong></li>
                            <li>Refresh the page and continue</li>
                        </ol>
                    )}
                </div>
            )}

            {/* Action Buttons */}
            <div className="space-y-3 pt-2">
                {!allRequiredGranted ? (
                    <Button
                        type="button"
                        onClick={onEnablePermissions}
                        disabled={loading}
                        className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                        {loading ? <BrandLoader size="sm" /> : "Grant Required Permissions"}
                    </Button>
                ) : (
                    <Button
                        type="button"
                        onClick={onContinue}
                        disabled={loading}
                        className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                        {loading ? <BrandLoader size="sm" /> : "Complete Setup & Enter Portal 🎉"}
                    </Button>
                )}

                {/* Secondary Actions: Skip or Sign Out */}
                <div className="flex items-center justify-between px-1">
                    {onCancel && (
                        <button
                            type="button"
                            onClick={onCancel}
                            disabled={loading}
                            className="text-xs font-semibold text-gray-400 hover:text-gray-700 transition-colors cursor-pointer"
                        >
                            Sign out
                        </button>
                    )}

                    {onSkip && (
                        <button
                            type="button"
                            onClick={onSkip}
                            disabled={loading}
                            className="text-xs font-semibold text-amber-700 hover:text-amber-900 transition-colors cursor-pointer ml-auto flex items-center gap-1"
                        >
                            I'll do this later <ArrowRight className="w-3 h-3" />
                        </button>
                    )}
                </div>
            </div>

            {/* Interactive iOS Demo Modal */}
            <IosInstallGuideModal
                isOpen={showIosModal}
                onClose={() => setShowIosModal(false)}
            />
        </div>
    );
};

export default PermissionsScreen;
