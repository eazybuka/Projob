import React from "react";
import { MapPin, Bell, Camera, ShieldCheck, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLoader } from "./BrandLoader";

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
}

export const PermissionsScreen: React.FC<PermissionsScreenProps> = ({
    locationGranted,
    notificationGranted,
    cameraGranted,
    loading,
    permissionError,
    showManualInstructions,
    isIOS,
    isMobile,
    onEnablePermissions,
    onContinue,
    onCancel,
}) => {
    // Camera is intentionally not required to proceed — it's only needed later
    // for in-app video consultations, and the backend doesn't persist
    // cameraEnabled as a gating field at signup either. Blocking the entire
    // dashboard on a camera grant was pure friction with no functional payoff.
    const allRequiredGranted = locationGranted && notificationGranted;

    const permissions = [
        {
            key: "location",
            granted: locationGranted,
            icon: MapPin,
            title: "Location Dispatching",
            required: true,
            description:
                "Matches you with clients in your immediate working radius and verifies check-ins.",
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
                "Optional — only needed later for secure in-app video consultations. You can enable this anytime from settings.",
            bgGranted: "bg-emerald-500 text-white",
            bgPending: "bg-amber-100 text-amber-800",
        },
        {
            key: "notification",
            granted: notificationGranted,
            icon: Bell,
            title: "Instant Job Notifications",
            required: true,
            description:
                "Receive urgent booking requests, video consultation calls, customer messages, and payment notices.",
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
                    Enable Provider Permissions
                </h2>
                <p className="text-sm text-gray-500 max-w-sm mx-auto">
                    To receive nearby job requests and instant booking alerts, Projob needs location and notification access. Camera access is optional.
                </p>
            </div>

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
                            <li>Open your device <strong>Settings</strong> app</li>
                            <li>Select <strong>Safari</strong> (or your browser)</li>
                            <li>Tap <strong>Location</strong> → Set to <strong>Allow</strong></li>
                            <li>Ensure <strong>Notifications</strong> are allowed</li>
                            <li>Return here and tap "Grant Permissions"</li>
                        </ol>
                    ) : isMobile ? (
                        <ol className="list-decimal list-inside space-y-1 ml-1 text-blue-800">
                            <li>Open <strong>Settings</strong> → <strong>Apps</strong></li>
                            <li>Select your browser (Chrome/Firefox)</li>
                            <li>Tap <strong>Permissions</strong> → Enable <strong>Location</strong> &amp; <strong>Notifications</strong></li>
                            <li>Return here and tap "Grant Permissions"</li>
                        </ol>
                    ) : (
                        <ol className="list-decimal list-inside space-y-1 ml-1 text-blue-800">
                            <li>Click the lock icon in your browser address bar</li>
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
                        {loading ? <BrandLoader size="sm" /> : "Enter Provider Dashboard 🎉"}
                    </Button>
                )}

                {onCancel && (
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={loading}
                        className="w-full text-center text-xs font-semibold text-gray-400 hover:text-gray-700 py-1 transition-colors cursor-pointer"
                    >
                        Cancel & Sign Out
                    </button>
                )}
            </div>
        </div>
    );
};

export default PermissionsScreen;
