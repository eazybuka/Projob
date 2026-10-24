import React, { useState, useEffect, useRef } from "react";
import { otpCode } from "@/lib/validation";

const signInCode = otpCode(6);
import { ShieldCheck, Phone, ArrowLeft, RefreshCw, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLoader } from "./BrandLoader";

interface OtpVerificationScreenProps {
    phoneNumber: string;
    onVerify: (otpCode: string) => Promise<void> | void;
    onResend: () => Promise<void> | void;
    onChangeNumber?: () => void;
    loading?: boolean;
    title?: string;
    description?: string;
}

// Stays at 600s once exhausted; mirrors the server-side schedule in checkPhoneOtpRateLimit
const RESEND_COOLDOWNS_SEC = [30, 60, 120, 240, 600];

export const OtpVerificationScreen: React.FC<OtpVerificationScreenProps> = ({
    phoneNumber,
    onVerify,
    onResend,
    onChangeNumber,
    loading = false,
    title = "Verify your phone number",
    description = "We sent a 6-digit verification code to confirm your phone number is real and active.",
}) => {
    const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
    const [resendStep, setResendStep] = useState(0);
    const [cooldown, setCooldown] = useState<number>(RESEND_COOLDOWNS_SEC[0]);
    const [resending, setResending] = useState<boolean>(false);
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

    // Countdown timer for resend
    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setInterval(() => {
            setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
    }, [cooldown]);

    // Auto-focus first input on mount
    useEffect(() => {
        inputRefs.current[0]?.focus();
    }, []);

    const handleChange = (index: number, value: string) => {
        // Only allow numbers
        const cleanVal = value.replace(/\D/g, "");
        if (!cleanVal) {
            const next = [...digits];
            next[index] = "";
            setDigits(next);
            return;
        }

        // If multiple digits pasted into a single box
        if (cleanVal.length > 1) {
            handlePaste(cleanVal);
            return;
        }

        const next = [...digits];
        next[index] = cleanVal[0];
        setDigits(next);

        // Move to next box
        if (index < 5 && cleanVal) {
            inputRefs.current[index + 1]?.focus();
        }

        // Check if all filled
        if (index === 5 && cleanVal) {
            const completeCode = next.join("");
            if (signInCode.safeParse(completeCode).success) {
                onVerify(completeCode);
            }
        }
    };

    const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Backspace") {
            if (!digits[index] && index > 0) {
                inputRefs.current[index - 1]?.focus();
            }
        } else if (e.key === "ArrowLeft" && index > 0) {
            inputRefs.current[index - 1]?.focus();
        } else if (e.key === "ArrowRight" && index < 5) {
            inputRefs.current[index + 1]?.focus();
        }
    };

    const handlePaste = (text: string) => {
        const clean = text.replace(/\D/g, "").slice(0, 6);
        if (!clean) return;

        const next = ["", "", "", "", "", ""];
        for (let i = 0; i < clean.length; i++) {
            next[i] = clean[i];
        }
        setDigits(next);

        if (signInCode.safeParse(clean).success) {
            inputRefs.current[5]?.focus();
            onVerify(clean);
        } else {
            inputRefs.current[clean.length]?.focus();
        }
    };

    const handlePasteEvent = (e: React.ClipboardEvent<HTMLInputElement>) => {
        e.preventDefault();
        const text = e.clipboardData.getData("text");
        handlePaste(text);
    };

    const handleResendClick = async () => {
        if (cooldown > 0 || resending) return;
        try {
            setResending(true);
            await onResend();
            // Only advance/reset on confirmed success — onResend rethrows on failure.
            const nextStep = Math.min(resendStep + 1, RESEND_COOLDOWNS_SEC.length - 1);
            setResendStep(nextStep);
            setCooldown(RESEND_COOLDOWNS_SEC[nextStep]);
            setDigits(["", "", "", "", "", ""]);
            inputRefs.current[0]?.focus();
        } catch {
            // onResend already surfaced a toast with the server's exact wait time.
            // Re-arm a guard cooldown so the button isn't immediately clickable again.
            setCooldown(RESEND_COOLDOWNS_SEC[Math.min(resendStep + 1, RESEND_COOLDOWNS_SEC.length - 1)]);
        } finally {
            setResending(false);
        }
    };

    const isComplete = digits.every((d) => d.length === 1);
    const otpValue = digits.join("");

    return (
        <div className="w-full max-w-md mx-auto space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
            {/* Top Back Button */}
            {onChangeNumber && (
                <button
                    type="button"
                    onClick={onChangeNumber}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-gray-500 hover:text-gray-900 transition-colors cursor-pointer group"
                >
                    <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    <span>Change phone number</span>
                </button>
            )}

            {/* Header Icon & Title */}
            <div className="text-center space-y-2">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-100 to-amber-50 border border-amber-200 flex items-center justify-center shadow-xs">
                    <ShieldCheck className="w-7 h-7 text-amber-600" />
                </div>
                <h2 className="text-2xl font-bold tracking-tight text-gray-900">
                    {title}
                </h2>
                <p className="text-sm text-gray-500 max-w-sm mx-auto">
                    {description}
                </p>

                {/* Displayed phone pill */}
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-50/80 border border-amber-200/80 text-amber-900 text-xs font-semibold mt-1">
                    <Phone className="w-3.5 h-3.5 text-amber-600" />
                    <span>{phoneNumber || "your phone"}</span>
                    {onChangeNumber && (
                        <button
                            type="button"
                            onClick={onChangeNumber}
                            className="underline text-amber-700 hover:text-amber-950 font-bold ml-1 cursor-pointer"
                        >
                            Edit
                        </button>
                    )}
                </div>
            </div>

            {/* 6-Digit Code Input Group */}
            <div className="space-y-4">
                <div className="flex items-center justify-center gap-2 sm:gap-3">
                    {digits.map((digit, idx) => (
                        <input
                            key={idx}
                            ref={(el) => {
                                inputRefs.current[idx] = el;
                            }}
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            pattern="[0-9]*"
                            maxLength={1}
                            value={digit}
                            disabled={loading}
                            onChange={(e) => handleChange(idx, e.target.value)}
                            onKeyDown={(e) => handleKeyDown(idx, e)}
                            onPaste={handlePasteEvent}
                            className={`w-11 h-13 sm:w-13 sm:h-14 text-center text-xl sm:text-2xl font-bold rounded-xl border transition-all duration-200 outline-none select-none ${
                                digit
                                    ? "border-amber-500 bg-amber-50/30 text-gray-900 shadow-xs ring-2 ring-amber-400/20"
                                    : "border-gray-200 bg-white hover:border-gray-300 text-gray-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/30"
                            } ${loading ? "opacity-60 cursor-not-allowed" : ""}`}
                        />
                    ))}
                </div>

                <p className="text-center text-xs text-gray-400">
                    Type or paste the 6-digit security code
                </p>
            </div>

            {/* Action Buttons */}
            <div className="space-y-3">
                <Button
                    type="button"
                    onClick={() => onVerify(otpValue)}
                    disabled={loading || !isComplete}
                    className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                    {loading ? (
                        <BrandLoader size="sm" />
                    ) : (
                        <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Verify Code & Continue</span>
                        </>
                    )}
                </Button>

                {/* Resend Cooldown Button */}
                <div className="text-center">
                    <button
                        type="button"
                        onClick={handleResendClick}
                        disabled={cooldown > 0 || resending || loading}
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                            cooldown > 0 || resending || loading
                                ? "text-gray-400 cursor-not-allowed"
                                : "text-amber-700 hover:text-amber-900 cursor-pointer underline"
                        }`}
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${resending ? "animate-spin" : ""}`} />
                        {cooldown > 0 ? (
                            <span>Resend code in {cooldown}s</span>
                        ) : resending ? (
                            <span>Sending new code...</span>
                        ) : (
                            <span>Didn't receive code? Resend via SMS</span>
                        )}
                    </button>
                </div>
            </div>

            {/* Security Trust Note */}
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center gap-2.5 text-xs text-gray-500">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                    Phone verification protects your account from unauthorized access and fraud.
                </span>
            </div>
        </div>
    );
};

export default OtpVerificationScreen;
