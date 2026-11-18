import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FaEnvelope, FaRegUser } from "react-icons/fa6";
import { Eye, EyeOff, Lock, Sparkles, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { returnPathFrom, SIGN_IN_PATH } from "@/lib/return-to";
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormMessage,
    FormLabel,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useState, useEffect, useRef } from "react";
import { auth, functions } from "@/config/firebase";
import { signInWithEmailAndPassword, setPersistence, browserLocalPersistence, type User } from "firebase/auth";
import { httpsCallable } from "@/lib/callable";
import { getVisitorId } from "@/lib/fingerprint";
import { peekGoogleReturnTo, signInWithGoogle, takeGoogleRedirectPending, takeGoogleRedirectResult } from "@/lib/google-auth";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { AccountAccessError, finishGoogleSignIn, referralFromUrl } from "@/lib/account-setup";
import { useAuth } from "@/context/auth-context";
import { BrandLogo } from "@/components/auth/BrandLogo";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { AuthVisualShowcase } from "@/components/auth/AuthVisualShowcase";
import { OtpVerificationScreen } from "@/components/auth/OtpVerificationScreen";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { GoogleIcon } from "@/components/auth/GoogleIcon";

const formSchema = z.object({
    first_name: z.string().trim().min(1, { message: "Enter your first name." }).max(60),
    last_name: z.string().trim().min(1, { message: "Enter your last name." }).max(60),
    email: z.string().trim().email({ message: "Please enter a valid email address." }),
    password: z.string()
        .min(8, { message: "Use at least 8 characters." })
        .regex(/[A-Za-z]/, { message: "Include at least one letter." })
        .regex(/[0-9]/, { message: "Include at least one number." }),
    referral_code: z.string().trim().max(40).optional(),
});

type SignUpValues = z.infer<typeof formSchema>;

// Callable errors that mean "no reliable reply", not "the server said no".
const NETWORK_ERROR_CODES = new Set([
    "functions/internal",
    "functions/unavailable",
    "functions/deadline-exceeded",
    "functions/unknown",
    "functions/cancelled",
]);

/** The error code and message of a Firebase callable error. */
function callableError(e: unknown): { code: string; message: string } {
    const err = e as { code?: string; message?: string };
    return { code: err?.code || "", message: err?.message || "" };
}

export function SignUpPage() {
    const navigate = useNavigate();
    const location = useLocation();
    const { refreshProfile } = useAuth();
    // Where to go once sign-up is done, e.g. /promote from the promoter page.
    // Read once: after a Google redirect the router state is gone, so it comes
    // from what signInWithGoogle saved before leaving.
    const [from] = useState(() =>
        returnPathFrom(location.state) || peekGoogleReturnTo() || "/dashboard");
    const handledRedirect = useRef(false);
    const [urlReferral] = useState(() => referralFromUrl(location.search));

    const [step, setStep] = useState<"details" | "code">("details");
    const [loading, setLoading] = useState(false);
    // A problem that must stay visible (wrong app, Google blocked), unlike a toast.
    const [notice, setNotice] = useState<string | null>(null);
    const [loadingMessage, setLoadingMessage] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [showReferral, setShowReferral] = useState(!!urlReferral);
    const [codeError, setCodeError] = useState<string | null>(null);
    const [details, setDetails] = useState<SignUpValues | null>(null);

    const form = useForm<SignUpValues>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            first_name: "",
            last_name: "",
            email: "",
            password: "",
            referral_code: urlReferral,
        },
    });

    const watchedPassword = form.watch("password");

    const goToApp = (message: string) => {
        toast.success(message);
        navigate(from, { replace: true });
    };

    // ── Google: one tap, the account is ready straight away ─────────────────
    const completeGoogle = async (user: User) => {
        setLoading(true);
        setLoadingMessage("Setting up your account...");
        const outcome = await finishGoogleSignIn(user, form.getValues("referral_code") || urlReferral);
        await refreshProfile();
        goToApp(outcome === "created" ? "Welcome to EazyBuka! 🎉" : "Welcome back! You already had an account, so we signed you in.");
    };

    const showGoogleError = (e: unknown) => {
        const { code, message } = callableError(e);
        console.error("Google sign up error:", e);
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
            toast.info("The Google window closed before sign-in finished. Please try again.");
            return;
        }
        if (e instanceof AccountAccessError) {
            setNotice(e.message);
        } else if (code === "auth/popup-blocked") {
            setNotice("Your browser blocked the Google window. Allow pop-ups for this site, then tap Continue with Google again.");
        } else if (code === "auth/account-exists-with-different-credential") {
            setNotice("This email already has an account. Sign in with your email and password instead.");
        } else {
            toast.error(`Could not continue with Google (${code || "unknown error"}). ${message}`);
        }
    };

    const handleGoogleSignUp = async () => {
        setNotice(null);
        try {
            setLoading(true);
            setLoadingMessage("Connecting with Google...");
            // Popup on desktop, redirect on phones and tablets. Nothing may be
            // awaited before this call, or Safari blocks the popup.
            const user = await signInWithGoogle(from);
            if (!user) {
                setLoadingMessage("Redirecting to Google...");
                return;
            }
            await completeGoogle(user);
        } catch (e) {
            showGoogleError(e);
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    };

    // Coming back from a Google redirect (phones and tablets, or a blocked
    // popup). The ref stops StrictMode's second effect run doing it twice.
    useEffect(() => {
        if (handledRedirect.current) return;
        handledRedirect.current = true;
        (async () => {
            try {
                const pending = takeGoogleRedirectPending();
                // A lost result can still leave the session signed in; finish from that.
                const user = (await takeGoogleRedirectResult()) ?? (pending ? auth.currentUser : null);
                if (!user) {
                    if (pending) console.warn("Google redirect returned no user", { authDomain: auth.config.authDomain, host: window.location.host });
                    return;
                }
                await completeGoogle(user);
            } catch (e) {
                showGoogleError(e);
            } finally {
                setLoading(false);
                setLoadingMessage("");
            }
        })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ── Email: send a code, then create the account ─────────────────────────
    const sendCode = async (values: SignUpValues) => {
        const fingerprintId = await getVisitorId().catch(() => undefined);
        const startSignup = httpsCallable<{ email: string; firstName: string; fingerprintId?: string }, { success: boolean }>(
            functions,
            "startEmailSignup"
        );
        await startSignup({ email: values.email.trim(), firstName: values.first_name.trim(), fingerprintId });
    };

    async function onSubmitDetails(values: SignUpValues) {
        setDetails(values);
        setCodeError(null);
        // Open the code screen at once; the email goes out in the background.
        setStep("code");
        try {
            await sendCode(values);
        } catch (e) {
            const { code, message } = callableError(e);
            console.error("[signup] startEmailSignup failed:", e);
            // No clear answer from the server (dropped connection, VPN, timeout):
            // the code may well have been sent, so stay on the code screen.
            if (!code || NETWORK_ERROR_CODES.has(code)) {
                setCodeError("We may not have sent the code. Check your inbox and spam, or tap Send a new code.");
                return;
            }
            setStep("details");
            if (code === "functions/already-exists") {
                form.setError("email", { message: "This email already has an account." });
                toast.error("This email already has an account.", {
                    action: { label: "Sign in", onClick: () => navigate(SIGN_IN_PATH, { state: location.state }) },
                });
            } else if (code === "functions/invalid-argument") {
                form.setError("email", { message: message || "Please enter a valid email address." });
            } else if (code === "functions/resource-exhausted") {
                toast.error(message || "Too many requests. Please try again in a moment.");
            } else {
                // Show the real reason so a failure can be diagnosed from a screenshot.
                toast.error(`We couldn't send the code (${code}). ${message || "Please try again."}`);
            }
        }
    }

    const handleResendCode = async () => {
        if (!details) return;
        try {
            setCodeError(null);
            await sendCode(details);
            toast.success(`New code sent to ${details.email}`);
        } catch (e) {
            const { message } = callableError(e);
            toast.error(message || "Could not send a new code. Please try again.");
            throw e; // tells OtpVerificationScreen the resend failed
        }
    };

    async function handleVerifyCode(code: string) {
        if (!details || loading) return;
        try {
            setLoading(true);
            setCodeError(null);
            setLoadingMessage("Creating your account...");
            const completeSignup = httpsCallable(functions, "completeEmailSignup");
            await completeSignup({
                email: details.email.trim(),
                code,
                password: details.password,
                firstName: details.first_name.trim(),
                lastName: details.last_name.trim(),
                referralCode: details.referral_code?.trim() || null,
                role: "client",
            });

            setLoadingMessage("Signing you in...");
            await setPersistence(auth, browserLocalPersistence);
            await signInWithEmailAndPassword(auth, details.email.trim(), details.password);
            await refreshProfile();
            goToApp("Welcome to EazyBuka! 🎉");
        } catch (e) {
            const { code: errCode, message } = callableError(e);
            console.error("[signup] completeEmailSignup failed:", e);
            if (errCode === "functions/invalid-argument") {
                setCodeError(message || "That code isn't right.");
            } else if (errCode === "functions/deadline-exceeded" || errCode === "functions/resource-exhausted") {
                setCodeError(message || "This code has expired. Send a new one.");
            } else if (errCode === "functions/already-exists") {
                toast.error("This email already has an account. Please sign in.");
                navigate(SIGN_IN_PATH, { state: location.state });
            } else {
                setCodeError(`Something went wrong (${errCode || "unknown error"}). Please try again.`);
            }
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    }

    return (
        <div className="min-h-screen w-full flex bg-[#FAFAFA]">
            <div className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14 overflow-y-auto">
                <div className="flex items-center justify-between w-full max-w-md mx-auto">
                    <BrandLogo variant="portal" size="md" onClick={() => navigate("/dashboard")} />
                    <Link
                        to={SIGN_IN_PATH}
                        state={location.state}
                        className="text-xs sm:text-sm font-semibold text-amber-700 hover:text-amber-900 transition-colors"
                    >
                        Sign in instead
                    </Link>
                </div>

                <div className="w-full max-w-md mx-auto my-auto py-6">
                    {step === "code" && details ? (
                        <OtpVerificationScreen
                            channel="email"
                            destination={details.email}
                            onVerify={handleVerifyCode}
                            onResend={handleResendCode}
                            onChangeDestination={() => {
                                setCodeError(null);
                                setStep("details");
                            }}
                            loading={loading}
                            error={codeError}
                        />
                    ) : (
                        <div className="space-y-6">
                            <div className="space-y-1">
                                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
                                    Create your account
                                </h1>
                                <p className="text-sm text-gray-500">
                                    Book verified local pros and track services live.
                                </p>
                            </div>

                            {notice && <AuthNotice message={notice} onDismiss={() => setNotice(null)} />}
                            <Button
                                type="button"
                                variant="outline"
                                onClick={handleGoogleSignUp}
                                disabled={loading}
                                className="w-full h-11 border-gray-200 hover:bg-gray-50 text-gray-700 font-semibold rounded-xl flex items-center justify-center gap-2.5 transition-all cursor-pointer"
                            >
                                <GoogleIcon />
                                <span>Continue with Google</span>
                            </Button>

                            <div className="relative flex items-center justify-center">
                                <div className="border-t border-gray-200 w-full" />
                                <span className="bg-[#FAFAFA] px-3 text-[11px] uppercase tracking-wider text-gray-400 font-bold shrink-0">
                                    Or use your email
                                </span>
                                <div className="border-t border-gray-200 w-full" />
                            </div>

                            <Form {...form}>
                                <form onSubmit={form.handleSubmit(onSubmitDetails)} className="space-y-4" noValidate>
                                    <div className="grid grid-cols-2 gap-3">
                                        <FormField
                                            control={form.control}
                                            name="first_name"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel className="text-xs font-bold text-gray-700">First name</FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            placeholder="John"
                                                            autoComplete="given-name"
                                                            disabled={loading}
                                                            leftIcon={<FaRegUser className="w-3.5 h-3.5 text-gray-400" />}
                                                            className="h-10 rounded-xl border-gray-200 focus:border-amber-400"
                                                            {...field}
                                                        />
                                                    </FormControl>
                                                    <FormMessage className="text-[11px]" />
                                                </FormItem>
                                            )}
                                        />

                                        <FormField
                                            control={form.control}
                                            name="last_name"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel className="text-xs font-bold text-gray-700">Last name</FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            placeholder="Doe"
                                                            autoComplete="family-name"
                                                            disabled={loading}
                                                            leftIcon={<FaRegUser className="w-3.5 h-3.5 text-gray-400" />}
                                                            className="h-10 rounded-xl border-gray-200 focus:border-amber-400"
                                                            {...field}
                                                        />
                                                    </FormControl>
                                                    <FormMessage className="text-[11px]" />
                                                </FormItem>
                                            )}
                                        />
                                    </div>

                                    <FormField
                                        control={form.control}
                                        name="email"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel className="text-xs font-bold text-gray-700">Email</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        placeholder="john@example.com"
                                                        type="email"
                                                        inputMode="email"
                                                        autoComplete="email"
                                                        autoCapitalize="none"
                                                        spellCheck={false}
                                                        disabled={loading}
                                                        leftIcon={<FaEnvelope className="w-3.5 h-3.5 text-gray-400" />}
                                                        className="h-10 rounded-xl border-gray-200 focus:border-amber-400"
                                                        {...field}
                                                    />
                                                </FormControl>
                                                <FormMessage className="text-[11px]" />
                                            </FormItem>
                                        )}
                                    />

                                    <FormField
                                        control={form.control}
                                        name="password"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel className="text-xs font-bold text-gray-700">Password</FormLabel>
                                                <FormControl>
                                                    <div className="relative">
                                                        <Input
                                                            placeholder="At least 8 characters"
                                                            type={showPassword ? "text" : "password"}
                                                            autoComplete="new-password"
                                                            disabled={loading}
                                                            leftIcon={<Lock className="w-3.5 h-3.5 text-gray-400" />}
                                                            className="h-10 rounded-xl border-gray-200 pr-10 focus:border-amber-400"
                                                            {...field}
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowPassword(!showPassword)}
                                                            aria-label={showPassword ? "Hide password" : "Show password"}
                                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                                                        >
                                                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                        </button>
                                                    </div>
                                                </FormControl>
                                                <PasswordStrengthMeter password={watchedPassword} />
                                                <FormMessage className="text-[11px]" />
                                            </FormItem>
                                        )}
                                    />

                                    {showReferral ? (
                                        <FormField
                                            control={form.control}
                                            name="referral_code"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel className="text-xs font-bold text-gray-700">
                                                        Referral code <span className="text-gray-400 font-normal">(optional)</span>
                                                    </FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            placeholder="e.g. FRIEND20"
                                                            autoComplete="off"
                                                            disabled={loading}
                                                            className="h-10 rounded-xl border-gray-200 focus:border-amber-400 uppercase"
                                                            {...field}
                                                        />
                                                    </FormControl>
                                                    <FormMessage className="text-[11px]" />
                                                </FormItem>
                                            )}
                                        />
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => setShowReferral(true)}
                                            className="text-xs font-semibold text-amber-700 hover:text-amber-900 underline cursor-pointer"
                                        >
                                            Have a referral code?
                                        </button>
                                    )}

                                    <Button
                                        type="submit"
                                        disabled={loading}
                                        className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 mt-2"
                                    >
                                        {loading ? (
                                            <BrandLoader size="sm" />
                                        ) : (
                                            <>
                                                <span>Continue</span>
                                                <ArrowRight className="w-4 h-4" />
                                            </>
                                        )}
                                    </Button>

                                    <p className="text-center text-[11px] text-gray-400">
                                        We'll email you a 6-digit code to confirm it's you.
                                    </p>
                                    <p className="text-center text-[11px] text-gray-500">
                                        By continuing, you agree to EazyBuka's{" "}
                                        <Link to="/terms" target="_blank" className="font-semibold underline">Terms of Service</Link> and{" "}
                                        <Link to="/privacy" target="_blank" className="font-semibold underline">Privacy Policy</Link>.
                                    </p>
                                </form>
                            </Form>

                            <div className="text-center pt-2">
                                <p className="text-xs sm:text-sm text-gray-500">
                                    Already have an account?{" "}
                                    <Link to={SIGN_IN_PATH} state={location.state} className="text-amber-800 hover:text-amber-950 font-bold underline">
                                        Sign in
                                    </Link>
                                </p>
                                <p className="text-xs text-gray-500 mt-2">
                                    Want to earn by sharing products?{" "}
                                    <Link to="/promote/join" className="text-amber-800 hover:text-amber-950 font-bold underline">
                                        Become a promoter
                                    </Link>
                                </p>
                            </div>
                        </div>
                    )}
                </div>

                <div className="w-full max-w-md mx-auto flex items-center justify-between text-[11px] text-gray-400 border-t border-gray-100 pt-4">
                    <span>© {new Date().getFullYear()} EazyBuka Technologies</span>
                    <span className="flex items-center gap-1 text-gray-500">
                        <Sparkles className="w-3 h-3 text-amber-500" />
                        Guaranteed Security
                    </span>
                </div>
            </div>

            <AuthVisualShowcase portalType="user" className="flex-1" />

            {loading && loadingMessage && (
                <BrandLoader fullscreen message={loadingMessage} />
            )}
        </div>
    );
}

export default SignUpPage;
