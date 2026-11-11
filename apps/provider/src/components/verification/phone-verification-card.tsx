import { useEffect, useState } from "react";
import PhoneInput from "react-phone-number-input";
import { isValidPhoneNumber } from "libphonenumber-js";
import "react-phone-number-input/style.css";
import { doc, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { CheckCircle2, MessageCircle, MessageSquare, Phone, PhoneCall } from "lucide-react";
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

type Channel = "sms" | "whatsapp" | "voice";
type CallableError = { code?: string; message?: string };

const CHANNELS: { id: Channel; label: string; sentLabel: string; Icon: typeof MessageSquare }[] = [
    { id: "sms", label: "Text me", sentLabel: "by SMS", Icon: MessageSquare },
    { id: "whatsapp", label: "WhatsApp", sentLabel: "on WhatsApp", Icon: MessageCircle },
    { id: "voice", label: "Call me", sentLabel: "by phone call", Icon: PhoneCall },
];

/**
 * KYC step: prove a phone number with a 6-digit code sent by SMS, WhatsApp or
 * a voice call (delivered by Termii through sendPhoneVerificationCode). The
 * verified number is stored on users/{uid} by confirmPhoneVerificationCode.
 */
export function PhoneVerificationCard({ onVerifiedChange, disabled = false }: PhoneVerificationCardProps) {
    const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
    const [checking, setChecking] = useState(true);
    const [phone, setPhone] = useState("");
    const [phoneError, setPhoneError] = useState("");
    const [sentVia, setSentVia] = useState<Channel | null>(null);
    const [codeError, setCodeError] = useState<string | null>(null);
    const [sending, setSending] = useState<Channel | null>(null);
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

    const sendCode = async (channel: Channel) => {
        if (!phone || !isValidPhoneNumber(phone)) {
            setPhoneError("Enter a valid phone number.");
            throw new Error("invalid phone");
        }
        setPhoneError("");
        try {
            setSending(channel);
            setCodeError(null);
            const fingerprintId = await getVisitorId().catch(() => undefined);
            const send = httpsCallable<
                { phoneNumber: string; channel: Channel; fingerprintId?: string },
                { success: boolean }
            >(functions, "sendPhoneVerificationCode");
            await send({ phoneNumber: phone, channel, fingerprintId });
            setSentVia(channel);
            const label = CHANNELS.find((c) => c.id === channel)?.sentLabel;
            toast.success(channel === "voice" ? "Calling you now with your code" : `Code sent ${label}`);
        } catch (caught) {
            const e = caught as CallableError;
            console.error("[kyc-phone] send failed:", caught);
            if (e.code === "functions/already-exists" || e.code === "functions/invalid-argument") {
                setSentVia(null);
                setPhoneError(e.message || "Enter a valid phone number.");
            } else {
                toast.error(e.message || "Couldn't send the code. Please try again.");
            }
            throw caught;
        } finally {
            setSending(null);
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
            setSentVia(null);
            setVerifiedPhone(data.phoneNumber);
            toast.success("Phone number verified");
        } catch (caught) {
            const e = caught as CallableError;
            console.error("[kyc-phone] confirm failed:", caught);
            if (e.code === "functions/already-exists") {
                setSentVia(null);
                setPhoneError(e.message || "This number is already verified on another account.");
            } else {
                setCodeError(e.message || "Couldn't verify the code. Please try again.");
            }
        } finally {
            setConfirming(false);
        }
    };

    const busy = disabled || !!sending || confirming;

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
            ) : sentVia ? (
                <div className="space-y-4">
                    <OtpVerificationScreen
                        channel="sms"
                        destination={phone}
                        onVerify={confirmCode}
                        onResend={() => sendCode(sentVia)}
                        onChangeDestination={() => {
                            setSentVia(null);
                            setCodeError(null);
                        }}
                        loading={confirming}
                        error={codeError}
                        title="Enter your code"
                        description={sentVia === "voice"
                            ? "We're calling you to read out a 6-digit code for"
                            : `We sent a 6-digit code ${CHANNELS.find((c) => c.id === sentVia)?.sentLabel} to`}
                    />
                    <div className="text-center text-xs text-gray-500">
                        <span>Didn't get it? </span>
                        {CHANNELS.filter((c) => c.id !== sentVia).map((c, i) => (
                            <span key={c.id}>
                                {i > 0 && <span> or </span>}
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                        sendCode(c.id).catch(() => {});
                                    }}
                                    className="font-semibold text-amber-700 hover:text-amber-900 underline cursor-pointer disabled:opacity-50"
                                >
                                    {sending === c.id ? "Sending..." : c.id === "voice" ? "get a call" : `use ${c.label}`}
                                </button>
                            </span>
                        ))}
                    </div>
                </div>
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
                    <p className="text-xs text-gray-500">Get your 6-digit code by:</p>
                    <div className="grid grid-cols-3 gap-2">
                        {CHANNELS.map(({ id, label, Icon }) => (
                            <Button
                                key={id}
                                type="button"
                                variant={id === "sms" ? "default" : "outline"}
                                onClick={() => {
                                    sendCode(id).catch(() => {});
                                }}
                                disabled={busy || !phone}
                                className={`h-10 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer ${
                                    id === "sms" ? "bg-[#FFDB58] hover:bg-amber-400 text-gray-950" : "border-gray-200"
                                }`}
                            >
                                {sending === id ? <BrandLoader size="sm" /> : (
                                    <>
                                        <Icon className="w-4 h-4 shrink-0" />
                                        <span className="truncate">{label}</span>
                                    </>
                                )}
                            </Button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
