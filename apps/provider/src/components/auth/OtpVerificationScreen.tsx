import React, { useState, useEffect, useRef } from "react";
import { ShieldCheck, Phone, Mail, ArrowLeft, RefreshCw, CheckCircle2 } from "lucide-react";
import { otpCode } from "@/lib/validation";
import { Button } from "@/components/ui/button";
import { BrandLoader } from "./BrandLoader";

const sixDigitCode = otpCode(6);

type OtpChannel = "sms" | "email";

interface OtpVerificationScreenProps {
    /** The phone number or email address the code was sent to. */
    destination: string;
    channel?: OtpChannel;
    onVerify: (otpCode: string) => Promise<void> | void;
    onResend: () => Promise<void> | void;
    onChangeDestination?: () => void;
    loading?: boolean;
    /** Inline error for the last attempt. A new value clears the boxes. */
    error?: string | null;
    title?: string;
    description?: string;
}

// SMS mirrors checkPhoneOtpRateLimit; email mirrors startEmailSignup's 30s cooldown.
// Both stay at the last value once exhausted.
const RESEND_COOLDOWNS_SEC: Record<OtpChannel, number[]> = {
    sms: [30, 60, 120, 240, 600],
    email: [30, 30, 60, 120],
};

const EMPTY = ["", "", "", "", "", ""];

export const OtpVerificationScreen: React.FC<OtpVerificationScreenProps> = ({
    destination,
    channel = "sms",
    onVerify,
    onResend,
    onChangeDestination,
    loading = false,
    error = null,
    title,
    description,
}) => {
    const cooldowns = RESEND_COOLDOWNS_SEC[channel];
    const isEmail = channel === "email";
    const [digits, setDigits] = useState<string[]>(EMPTY);
    const [resendStep, setResendStep] = useState(0);
    const [cooldown, setCooldown] = useState<number>(cooldowns[0]);
    const [resending, setResending] = useState<boolean>(false);
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setInterval(() => {
            setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
    }, [cooldown]);

    useEffect(() => {
        inputRefs.current[0]?.focus();
    }, []);

    // A wrong or expired code: clear the boxes so the next try starts fresh.
    useEffect(() => {
        if (!error) return;
        setDigits(EMPTY);
        inputRefs.current[0]?.focus();
    }, [error]);

    const submitIfComplete = (code: string) => {
        if (sixDigitCode.safeParse(code).success) {
            onVerify(code);
        }
    };

    const handlePaste = (text: string) => {
        const clean = text.replace(/\D/g, "").slice(0, 6);
        if (!clean) return;

        const next = [...EMPTY];
        for (let i = 0; i < clean.length; i++) {
            next[i] = clean[i];
        }
        setDigits(next);
        inputRefs.current[Math.min(clean.length, 5)]?.focus();
        submitIfComplete(clean);
    };

    const handleChange = (index: number, value: string) => {
        const cleanVal = value.replace(/\D/g, "");
        if (!cleanVal) {
            const next = [...digits];
            next[index] = "";
            setDigits(next);
            return;
        }

        // Several digits at once: a paste, or iOS/Android one-time-code autofill.
        if (cleanVal.length > 1) {
            handlePaste(cleanVal);
            return;
        }

        const next = [...digits];
        next[index] = cleanVal[0];
        setDigits(next);

        if (index < 5) {
            inputRefs.current[index + 1]?.focus();
        }
        submitIfComplete(next.join(""));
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

    const handlePasteEvent = (e: React.ClipboardEvent<HTMLInputElement>) => {
        e.preventDefault();
        handlePaste(e.clipboardData.getData("text"));
    };

    const handleResendClick = async () => {
        if (cooldown > 0 || resending) return;
        try {
            setResending(true);
            await onResend();
            // Only advance on confirmed success; onResend rethrows on failure.
            const nextStep = Math.min(resendStep + 1, cooldowns.length - 1);
            setResendStep(nextStep);
            setCooldown(cooldowns[nextStep]);
            setDigits(EMPTY);
            inputRefs.current[0]?.focus();
        } catch {
            // onResend already showed the reason. Re-arm a cooldown so the
            // button isn't immediately clickable again.
            setCooldown(cooldowns[Math.min(resendStep + 1, cooldowns.length - 1)]);
        } finally {
            setResending(false);
        }
    };

    const isComplete = digits.every((d) => d.length === 1);
    const otpValue = digits.join("");
    const DestinationIcon = isEmail ? Mail : Phone;

    return (
        <div className="w-full max-w-md mx-auto space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
            {onChangeDestination && (
                <button
                    type="button"
                    onClick={onChangeDestination}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-gray-500 hover:text-gray-900 transition-colors cursor-pointer group"
                >
                    <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    <span>Back</span>
                </button>
            )}

            <div className="text-center space-y-2">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-100 to-amber-50 border border-amber-200 flex items-center justify-center shadow-xs">
                    {isEmail ? <Mail className="w-7 h-7 text-amber-600" /> : <ShieldCheck className="w-7 h-7 text-amber-600" />}
                </div>
                <h2 className="text-2xl font-bold tracking-tight text-gray-900">
                    {title ?? (isEmail ? "Check your email" : "Verify your phone number")}
                </h2>
                <p className="text-sm text-gray-500 max-w-sm mx-auto">
                    {description ?? (isEmail
                        ? "Enter the 6-digit code we sent to"
                        : "Enter the 6-digit code we texted to")}
                </p>

                <div className="inline-flex max-w-full items-center gap-2 px-3 py-1.5 rounded-full bg-amber-50/80 border border-amber-200/80 text-amber-900 text-xs font-semibold mt-1">
                    <DestinationIcon className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                    <span className="truncate">{destination || (isEmail ? "your email" : "your phone")}</span>
                    {onChangeDestination && (
                        <button
                            type="button"
                            onClick={onChangeDestination}
                            className="underline text-amber-700 hover:text-amber-950 font-bold ml-1 cursor-pointer shrink-0"
                        >
                            Edit
                        </button>
                    )}
                </div>
            </div>

            <div className="space-y-3">
                <div className="flex items-center justify-center gap-2 sm:gap-3">
                    {digits.map((digit, idx) => (
                        <input
                            key={idx}
                            ref={(el) => {
                                inputRefs.current[idx] = el;
                            }}
                            type="text"
                            inputMode="numeric"
                            autoComplete={idx === 0 ? "one-time-code" : "off"}
                            pattern="[0-9]*"
                            maxLength={idx === 0 ? 6 : 1}
                            aria-label={`Digit ${idx + 1}`}
                            aria-invalid={!!error}
                            value={digit}
                            disabled={loading}
                            onChange={(e) => handleChange(idx, e.target.value)}
                            onKeyDown={(e) => handleKeyDown(idx, e)}
                            onPaste={handlePasteEvent}
                            className={`w-11 h-13 sm:w-13 sm:h-14 text-center text-xl sm:text-2xl font-bold rounded-xl border transition-all duration-200 outline-none select-none ${
                                error
                                    ? "border-red-300 bg-white text-gray-900 focus:border-red-400 focus:ring-2 focus:ring-red-300/30"
                                    : digit
                                    ? "border-amber-500 bg-amber-50/30 text-gray-900 shadow-xs ring-2 ring-amber-400/20"
                                    : "border-gray-200 bg-white hover:border-gray-300 text-gray-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-400/30"
                            } ${loading ? "opacity-60 cursor-not-allowed" : ""}`}
                        />
                    ))}
                </div>

                {error ? (
                    <p role="alert" className="text-center text-xs font-semibold text-red-600">{error}</p>
                ) : (
                    <p className="text-center text-xs text-gray-400">
                        {isEmail ? "Can't find it? Check your spam or promotions folder." : "Type or paste the 6-digit code"}
                    </p>
                )}
            </div>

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
                            <span>Verify</span>
                        </>
                    )}
                </Button>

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
                            <span>Sending a new code...</span>
                        ) : (
                            <span>Didn't get it? Send a new code</span>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default OtpVerificationScreen;
