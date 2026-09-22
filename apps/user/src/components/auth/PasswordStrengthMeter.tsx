import React from "react";
import { Check, X } from "lucide-react";

interface PasswordStrengthMeterProps {
    password?: string;
    showRequirements?: boolean;
}

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({
    password = "",
    showRequirements = true,
}) => {
    const hasMinLength = password.length >= 8;
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    const hasSpecialChar = /[^A-Za-z0-9]/.test(password);

    const score = [
        hasMinLength,
        hasUpperCase,
        hasLowerCase,
        hasNumber,
        hasSpecialChar,
    ].filter(Boolean).length;

    const getStrengthLevel = () => {
        if (!password) return { label: "", color: "bg-gray-200", percent: 0, text: "" };
        if (score <= 2) return { label: "Weak", color: "bg-red-500", percent: 25, text: "text-red-500" };
        if (score === 3) return { label: "Fair", color: "bg-amber-500", percent: 50, text: "text-amber-500" };
        if (score === 4) return { label: "Good", color: "bg-yellow-500", percent: 75, text: "text-yellow-600" };
        return { label: "Strong", color: "bg-emerald-500", percent: 100, text: "text-emerald-600" };
    };

    const strength = getStrengthLevel();

    if (!password) return null;

    return (
        <div className="space-y-2 mt-2 transition-all duration-300">
            {/* Progress bar and label */}
            <div className="flex items-center justify-between gap-2">
                <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden flex gap-1">
                    <div
                        className={`h-full transition-all duration-300 rounded-full ${
                            score >= 1 ? strength.color : "bg-transparent"
                        }`}
                        style={{ width: "25%" }}
                    />
                    <div
                        className={`h-full transition-all duration-300 rounded-full ${
                            score >= 3 ? strength.color : "bg-transparent"
                        }`}
                        style={{ width: "25%" }}
                    />
                    <div
                        className={`h-full transition-all duration-300 rounded-full ${
                            score >= 4 ? strength.color : "bg-transparent"
                        }`}
                        style={{ width: "25%" }}
                    />
                    <div
                        className={`h-full transition-all duration-300 rounded-full ${
                            score >= 5 ? strength.color : "bg-transparent"
                        }`}
                        style={{ width: "25%" }}
                    />
                </div>
                <span className={`text-xs font-semibold ${strength.text}`}>
                    {strength.label}
                </span>
            </div>

            {/* Checklist */}
            {showRequirements && (
                <div className="grid grid-cols-2 gap-1 text-[11px] text-gray-500 pt-1">
                    <div className="flex items-center gap-1.5">
                        {hasMinLength ? (
                            <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : (
                            <X className="w-3 h-3 text-gray-300 shrink-0" />
                        )}
                        <span className={hasMinLength ? "text-gray-700" : ""}>At least 8 chars</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                        {hasNumber ? (
                            <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : (
                            <X className="w-3 h-3 text-gray-300 shrink-0" />
                        )}
                        <span className={hasNumber ? "text-gray-700" : ""}>At least 1 number</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                        {hasUpperCase && hasLowerCase ? (
                            <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : (
                            <X className="w-3 h-3 text-gray-300 shrink-0" />
                        )}
                        <span className={hasUpperCase && hasLowerCase ? "text-gray-700" : ""}>Upper & lowercase</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                        {hasSpecialChar ? (
                            <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : (
                            <X className="w-3 h-3 text-gray-300 shrink-0" />
                        )}
                        <span className={hasSpecialChar ? "text-gray-700" : ""}>1 special char</span>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PasswordStrengthMeter;
