import { Check, ShieldCheck, Clock, Award, Lock } from "lucide-react";

import type { VerificationStep } from "./steps";

interface VerificationStepperProps {
    currentStep: 1 | 2 | 3;
    title?: string;
    subtitle?: string;
    /** Step labels; defaults to the service-provider flow. */
    steps?: VerificationStep[];
}

export function VerificationStepper({ currentStep, title, subtitle, steps: customSteps }: VerificationStepperProps) {
    const steps = customSteps ?? [
        {
            number: 1,
            title: "Trade & Skills",
            description: "Choose services & offerings",
        },
        {
            number: 2,
            title: "Work Proof & KYC",
            description: "Video portfolio & ID documents",
        },
        {
            number: 3,
            title: "Fast-Track Review",
            description: "Admin verification & badge",
        },
    ];

    const progressPercentage = currentStep === 1 ? 33 : currentStep === 2 ? 66 : 100;

    return (
        <div className="w-full bg-white border border-gray-200/80 rounded-2xl p-5 sm:p-6 mb-6 shadow-xs">
            {/* Header info */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-gray-100">
                <div className="text-start">
                    <div className="flex items-center gap-2 mb-1">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                            <Award className="w-3.5 h-3.5 text-amber-700" />
                            Official Provider Verification
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <Clock className="w-3 h-3" />
                            Est. 3 mins
                        </span>
                    </div>
                    <h1 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">
                        {title || "Service Provider Verification"}
                    </h1>
                    {subtitle && (
                        <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-2xl">
                            {subtitle}
                        </p>
                    )}
                </div>

                {/* Trust Pills */}
                <div className="flex items-center flex-wrap gap-2 text-xs text-gray-600 self-start md:self-center">
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-50 rounded-lg border border-gray-200">
                        <Lock className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="font-medium">256-Bit Encrypted</span>
                    </div>
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-50 rounded-lg border border-gray-200">
                        <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                        <span className="font-medium">NDPR Compliant</span>
                    </div>
                </div>
            </div>

            {/* Stepper Progress Bar */}
            <div className="pt-5">
                {/* Horizontal steps on tablet/desktop */}
                <div className="grid grid-cols-3 gap-2 sm:gap-4 relative mb-3">
                    {steps.map((step) => {
                        const isCompleted = step.number < currentStep;
                        const isCurrent = step.number === currentStep;

                        return (
                            <div key={step.number} className="flex flex-col items-center sm:items-start text-center sm:text-left">
                                <div className="flex items-center gap-2 mb-1.5">
                                    <div
                                        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-200 ${
                                            isCompleted
                                                ? "bg-emerald-600 text-white shadow-xs"
                                                : isCurrent
                                                ? "bg-[#FFDB58] text-gray-950 ring-4 ring-amber-100 font-extrabold"
                                                : "bg-gray-100 text-gray-400 border border-gray-200"
                                        }`}
                                    >
                                        {isCompleted ? <Check className="w-4 h-4 stroke-[3]" /> : step.number}
                                    </div>
                                    <span
                                        className={`hidden sm:inline-block text-xs font-bold tracking-tight ${
                                            isCurrent
                                                ? "text-gray-900"
                                                : isCompleted
                                                ? "text-emerald-700"
                                                : "text-gray-400"
                                        }`}
                                    >
                                        {step.title}
                                    </span>
                                </div>
                                <p className="hidden md:block text-[11px] text-gray-500 pl-0 sm:pl-10">
                                    {step.description}
                                </p>
                            </div>
                        );
                    })}
                </div>

                {/* Progress bar track */}
                <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden">
                    <div
                        className="bg-gradient-to-r from-amber-400 to-[#FFDB58] h-full rounded-full transition-all duration-500 ease-out"
                        style={{ width: `${progressPercentage}%` }}
                    />
                </div>
            </div>
        </div>
    );
}
