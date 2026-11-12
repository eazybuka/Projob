import { useEffect, useState } from "react";
import PhoneInput from "react-phone-number-input";
import { isValidPhoneNumber } from "libphonenumber-js";
import "react-phone-number-input/style.css";
import { doc, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { CheckCircle2, MessageSquare, Phone } from "lucide-react";
import { toast } from "sonner";
import { auth, db, functions } from "@/config/firebase";
import { getVisitorId } from "@/lib/fingerprint";
import { Button } from "@/components/ui/button";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { OtpVerificationScreen } from "@/components/auth/OtpVerificationScreen";

interface PhoneVerificationCardProps {
    /** Called with the verified number (E.164), or null while unverified. */
    onVerifiedChange: (phoneNumber: string | null) => void;
    disabled?: boolean;
}

type CallableError = { code?: string; message?: string };

/**
 * KYC step: prove a phone number with a 6-digit code sent by SMS (delivered
 * by Termii through sendPhoneVerificationCode). WhatsApp and voice-call codes
 * are switched off for now (PHONE_CODE_CHANNELS in functions/src/shared/termii.ts).
 * The verified number is stored on users/{uid} by confirmPhoneVerificationCode.
 */
export function PhoneVerificationCard({ onVerifiedChange, disabled = false }: PhoneVerificationCardProps) {
    const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
    const [checking, setChecking] = useState(true);
    const [phone, setPhone] = useState("");
    const [phoneError, setPhoneError] = useState("");
    const [codeSent, setCodeSent] = useState(false);
    const [codeError, setCodeError] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const [confirming, setConfirming] = useState(false);

    // Already verified? users/{uid}.phoneVerified, or an account made with the
    // old SMS sign-up (its number is on the Firebase Auth record).
    useEffect(() => {
        const user = auth.currentUser;
        if (!user) {
            setChecking(false);
            return;
        }
        getDoc(doc(db, "users", user.uid))
            .then((snap) => {
                const data = snap.data();
                if (data?.phoneVerified === true && data.phoneNumber) {
                    setVerifiedPhone(data.phoneNumber);
                } else if (user.phoneNumber) {
                    setVerifiedPhone(user.phoneNumber);
                }
            })
            .catch((err) => console.error("[kyc-phone] profile read failed:", err))
            .finally(() => setChecking(false));
    }, []);

    useEffect(() => {
        onVerifiedChange(verifiedPhone);
    }, [verifiedPhone, onVerifiedChange]);

    const sendCode = async () => {
        if (!phone || !isValidPhoneNumber(phone)) {
            setPhoneError("Enter a valid phone number.");
            throw new Error("invalid phone");
        }
        setPhoneError("");
        try {
            setSending(true);
            setCodeError(null);
            const fingerprintId = await getVisitorId().catch(() => undefined);
            const send = httpsCallable<
                { phoneNumber: string; channel: "sms"; fingerprintId?: string },
                { success: boolean }
            >(functions, "sendPhoneVerificationCode");
            await send({ phoneNumber: phone, channel: "sms", fingerprintId });
            setCodeSent(true);
            toast.success("Code sent by SMS");
        } catch (caught) {
            const e = caught as CallableError;
            console.error("[kyc-phone] send failed:", caught);
            if (e.code === "functions/already-exists" || e.code === "functions/invalid-argument") {
                setCodeSent(false);
                setPhoneError(e.message || "Enter a valid phone number.");
            } else {
                toast.error(e.message || "Couldn't send the code. Please try again.");
            }
            throw caught;
        } finally {
            setSending(false);
        }
    };

    const confirmCode = async (code: string) => {
        if (confirming) return;
        try {
            setConfirming(true);
            setCodeError(null);
            const fingerprintId = await getVisitorId().catch(() => undefined);
            const confirm = httpsCallable<{ code: string; fingerprintId?: string }, { success: boolean; phoneNumber: string }>(
                functions,
                "confirmPhoneVerificationCode"
            );
            const { data } = await confirm({ code, fingerprintId });
            setCodeSent(false);
            setVerifiedPhone(data.phoneNumber);
            toast.success("Phone number verified");
        } catch (caught) {
            const e = caught as CallableError;
            console.error("[kyc-phone] confirm failed:", caught);
            if (e.code === "functions/already-exists") {
                setCodeSent(false);
                setPhoneError(e.message || "This number is already verified on another account.");
            } else {
                setCodeError(e.message || "Couldn't verify the code. Please try again.");
            }
        } finally {
            setConfirming(false);
        }
    };

    const busy = disabled || sending || confirming;

    return (
        <div className="bg-white rounded-2xl p-6 sm:p-7 border border-gray-200/90 shadow-xs text-start">
            <div className="flex items-start gap-3 mb-4">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${verifiedPhone ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                    {verifiedPhone ? <CheckCircle2 className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-bold text-gray-900">Verify your phone number</h2>
                    <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                        Clients and our team use it to reach you about jobs.
                    </p>
                </div>
            </div>

            {checking ? (
                <div className="py-4 flex justify-center"><BrandLoader size="sm" /></div>
            ) : verifiedPhone ? (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="font-semibold text-emerald-900 truncate">{verifiedPhone}</span>
                    <span className="text-emerald-700 text-xs ml-auto shrink-0">Verified</span>
                </div>
            ) : codeSent ? (
                <OtpVerificationScreen
                    channel="sms"
                    destination={phone}
                    onVerify={confirmCode}
                    onResend={() => sendCode()}
                    onChangeDestination={() => {
                        setCodeSent(false);
                        setCodeError(null);
                    }}
                    loading={confirming}
                    error={codeError}
                    title="Enter your code"
                    description="We sent a 6-digit code by SMS to"
                />
            ) : (
                <div className="space-y-3">
                    <div className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-300/40 transition-all">
                        <PhoneInput
                            international
                            defaultCountry="NG"
                            autoComplete="tel"
                            disabled={busy}
                            placeholder="Enter your mobile number"
                            value={phone}
                            onChange={(val) => {
                                setPhone(val || "");
                                if (phoneError) setPhoneError("");
                            }}
                            className="phone-input flex h-8 w-full bg-transparent text-sm outline-none"
                        />
                    </div>
                    {phoneError && <p className="text-xs font-semibold text-red-600">{phoneError}</p>}
                    <Button
                        type="button"
                        onClick={() => {
                            sendCode().catch(() => {});
                        }}
                        disabled={busy || !phone}
                        className="w-full h-10 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer bg-[#FFDB58] hover:bg-amber-400 text-gray-950"
                    >
                        {sending ? <BrandLoader size="sm" /> : (
                            <>
                                <MessageSquare className="w-4 h-4 shrink-0" />
                                <span>Text me the code</span>
                            </>
                        )}
                    </Button>
                </div>
            )}
        </div>
    );
}
