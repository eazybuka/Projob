import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FaEnvelope } from "react-icons/fa6";
import { Eye, EyeOff, Lock, Sparkles, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { returnPathFrom } from "@/lib/return-to";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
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
import { auth } from "@/config/firebase";
import {
    signInWithEmailAndPassword,
    setPersistence,
    browserLocalPersistence,
    browserSessionPersistence,
    type User,
} from "firebase/auth";
import { peekGoogleReturnTo, signInWithGoogle, takeGoogleRedirectPending, takeGoogleRedirectResult } from "@/lib/google-auth";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { AccountAccessError, finishGoogleSignIn, requireClientProfile } from "@/lib/account-setup";
import { useAuth } from "@/context/auth-context";
import { BrandLogo } from "@/components/auth/BrandLogo";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { AuthVisualShowcase } from "@/components/auth/AuthVisualShowcase";
import { GoogleIcon } from "@/components/auth/GoogleIcon";

type AuthError = { code?: string; message?: string };

const emailSchema = z.object({
    email: z.string().trim().email({
        message: "Please enter a valid email address.",
    }),
    password: z.string().min(6, {
        message: "Password must be at least 6 characters.",
    }),
});

export function SignInPage() {
    const navigate = useNavigate();
    const location = useLocation();
    const { refreshProfile } = useAuth();
    // Read once: after a Google redirect the router state is gone, so the
    // destination comes from what signInWithGoogle saved before leaving.
    const [from] = useState(() =>
        returnPathFrom(location.state) || peekGoogleReturnTo() || "/dashboard");
    const handledRedirect = useRef(false);

    const [loading, setLoading] = useState(false);
    // A problem that must stay visible (wrong app, Google blocked), unlike a toast.
    const [notice, setNotice] = useState<string | null>(null);
    const [loadingMessage, setLoadingMessage] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [keepSignedIn, setKeepSignedIn] = useState(true);

    const emailForm = useForm<z.infer<typeof emailSchema>>({
        resolver: zodResolver(emailSchema),
        defaultValues: {
            email: "",
            password: "",
        },
    });

    const welcome = (message = "Welcome back! 🎉") => {
        toast.success(message);
        navigate(from, { replace: true });
    };

    const showAccessError = (e: unknown, fallback: string) => {
        if (e instanceof AccountAccessError) {
            setNotice(e.message);
            return true;
        }
        const code = (e as { code?: string })?.code;
        if (code === "auth/account-exists-with-different-credential") {
            setNotice("This email already has an account. Sign in with your email and password instead.");
            return true;
        }
        if (code === "auth/popup-blocked") {
            setNotice("Your browser blocked the Google window. Allow pop-ups for this site, then tap Continue with Google again.");
            return true;
        }
        if (fallback) toast.error((e as { message?: string })?.message || fallback);
        return false;
    };

    // Google: signs in, or creates the account on a first visit.
    const completeGoogle = async (user: User) => {
        setLoading(true);
        setLoadingMessage("Signing you in...");
        const outcome = await finishGoogleSignIn(user);
        await refreshProfile();
        welcome(outcome === "created" ? "Welcome to EazyBuka! Your account is ready 🎉" : undefined);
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
                if (user) await completeGoogle(user);
                else if (pending) console.warn("Google redirect returned no user", { authDomain: auth.config.authDomain, host: window.location.host });
            } catch (e) {
                if ((e as { code?: string }).code !== "auth/no-current-user") {
                    console.error("Redirect result error:", e);
                    showAccessError(e, "Google sign in failed.");
                }
            } finally {
                setLoading(false);
                setLoadingMessage("");
            }
        })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 1. Email + Password
    async function onEmailSubmit(values: z.infer<typeof emailSchema>) {
        setNotice(null);
        try {
            setLoading(true);
            setLoadingMessage("Signing you in...");

            await setPersistence(
                auth,
                keepSignedIn ? browserLocalPersistence : browserSessionPersistence
            );

            const userCredential = await signInWithEmailAndPassword(
                auth,
                values.email.trim(),
                values.password
            );
            await requireClientProfile(userCredential.user);
            welcome();
        } catch (caught) {
            const e = caught as AuthError;
            console.error("Sign in error:", e);
            // "user-not-found" and "wrong-password"/"invalid-credential" share
            // one message on purpose: telling them apart would let anyone check
            // which emails have accounts.
            if (
                e.code === "auth/user-not-found" ||
                e.code === "auth/wrong-password" ||
                e.code === "auth/invalid-credential"
            ) {
                toast.error("Incorrect email or password.");
            } else if (e.code === "auth/invalid-email") {
                toast.error("Invalid email address format.");
            } else if (e.code === "auth/user-disabled") {
                toast.error("This account has been disabled. Please contact support.");
            } else if (e.code === "auth/too-many-requests") {
                toast.error("Too many failed attempts. Please try again in a few minutes.");
            } else {
                showAccessError(e, "Failed to sign in. Please try again.");
            }
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    }

    // 2. Google
    const handleGoogleSignIn = async () => {
        setNotice(null);
        try {
            setLoading(true);
            setLoadingMessage("Connecting with Google...");

            // Popup on desktop, redirect on phones and tablets. Nothing may be
            // awaited before this call, or Safari blocks the popup.
            const user = await signInWithGoogle(from, keepSignedIn);
            if (!user) {
                // Leaving for Google; the effect above finishes on the way back.
                setLoadingMessage("Redirecting to Google...");
                return;
            }
            await completeGoogle(user);
        } catch (caught) {
            const e = caught as AuthError;
            if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") {
                console.error("Google sign in error:", e);
                showAccessError(e, "Failed to sign in with Google.");
            }
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    };

    return (
        <div className="min-h-screen w-full flex bg-[#FAFAFA]">
            <div className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14 overflow-y-auto">
                <div className="flex items-center justify-between w-full max-w-md mx-auto">
                    <BrandLogo variant="portal" size="md" onClick={() => navigate("/dashboard")} />
                    <Link
                        to="/sign-up"
                        state={location.state}
                        className="text-xs sm:text-sm font-semibold text-amber-700 hover:text-amber-900 transition-colors"
                    >
                        Create an account
                    </Link>
                </div>

                <div className="w-full max-w-md mx-auto my-auto py-8">
                    <div className="space-y-6">
                        <div className="space-y-1.5">
                            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
                                Welcome back
                            </h1>
                            <p className="text-sm text-gray-500">
                                Sign in to manage your bookings, expert chats, and orders.
                            </p>
                        </div>

                        <div className="space-y-3">
                            {notice && <AuthNotice message={notice} onDismiss={() => setNotice(null)} />}
                            <Button
                                type="button"
                                variant="outline"
                                onClick={handleGoogleSignIn}
                                disabled={loading}
                                className="w-full h-11 border-gray-200 hover:bg-gray-50 text-gray-700 font-semibold rounded-xl flex items-center justify-center gap-2.5 transition-all cursor-pointer"
                            >
                                <GoogleIcon />
                                <span>Continue with Google</span>
                            </Button>

                            <div className="relative flex items-center justify-center">
                                <div className="border-t border-gray-200 w-full" />
                                <span className="bg-[#FAFAFA] px-3 text-[11px] uppercase tracking-wider text-gray-400 font-bold shrink-0">
                                    Or sign in with email
                                </span>
                                <div className="border-t border-gray-200 w-full" />
                            </div>
                        </div>

                        <Form {...emailForm}>
                            <form onSubmit={emailForm.handleSubmit(onEmailSubmit)} className="space-y-4" noValidate>
                                <FormField
                                    control={emailForm.control}
                                    name="email"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel className="text-xs font-bold text-gray-700">Email</FormLabel>
                                            <FormControl>
                                                <Input
                                                    placeholder="name@example.com"
                                                    type="email"
                                                    inputMode="email"
                                                    autoComplete="username"
                                                    autoCapitalize="none"
                                                    spellCheck={false}
                                                    disabled={loading}
                                                    leftIcon={<FaEnvelope className="w-4 h-4 text-gray-400" />}
                                                    className="h-11 rounded-xl border-gray-200 focus:border-amber-400 focus:ring-amber-300"
                                                    {...field}
                                                />
                                            </FormControl>
                                            <FormMessage className="text-xs" />
                                        </FormItem>
                                    )}
                                />

                                <FormField
                                    control={emailForm.control}
                                    name="password"
                                    render={({ field }) => (
                                        <FormItem>
                                            <div className="flex items-center justify-between">
                                                <FormLabel className="text-xs font-bold text-gray-700">Password</FormLabel>
                                                <Link
                                                    to="/forgot-password"
                                                    className="text-xs text-amber-700 hover:text-amber-900 font-semibold"
                                                >
                                                    Forgot password?
                                                </Link>
                                            </div>
                                            <FormControl>
                                                <div className="relative">
                                                    <Input
                                                        placeholder="Enter your password"
                                                        type={showPassword ? "text" : "password"}
                                                        autoComplete="current-password"
                                                        disabled={loading}
                                                        leftIcon={<Lock className="w-4 h-4 text-gray-400" />}
                                                        className="h-11 rounded-xl border-gray-200 pr-10 focus:border-amber-400 focus:ring-amber-300"
                                                        {...field}
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowPassword(!showPassword)}
                                                        aria-label={showPassword ? "Hide password" : "Show password"}
                                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors cursor-pointer"
                                                    >
                                                        {showPassword ? (
                                                            <EyeOff className="w-4 h-4" />
                                                        ) : (
                                                            <Eye className="w-4 h-4" />
                                                        )}
                                                    </button>
                                                </div>
                                            </FormControl>
                                            <FormMessage className="text-xs" />
                                        </FormItem>
                                    )}
                                />

                                <div className="flex items-center gap-2 pt-1">
                                    <Checkbox
                                        id="keep-signed-in"
                                        checked={keepSignedIn}
                                        onCheckedChange={(checked) => setKeepSignedIn(checked === true)}
                                        className="border-gray-300 rounded data-[state=checked]:bg-amber-500 data-[state=checked]:border-amber-500"
                                    />
                                    <Label htmlFor="keep-signed-in" className="text-xs text-gray-600 cursor-pointer select-none">
                                        Keep me signed in
                                    </Label>
                                </div>

                                <Button
                                    type="submit"
                                    disabled={loading}
                                    className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2"
                                >
                                    {loading ? (
                                        <BrandLoader size="sm" />
                                    ) : (
                                        <>
                                            <span>Sign In</span>
                                            <ArrowRight className="w-4 h-4" />
                                        </>
                                    )}
                                </Button>
                            </form>
                        </Form>

                        <div className="text-center pt-2">
                            <p className="text-xs sm:text-sm text-gray-500">
                                Don't have an account?{" "}
                                <Link to="/sign-up" state={location.state} className="text-amber-800 hover:text-amber-950 font-bold underline">
                                    Sign up now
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
                </div>

                <div className="w-full max-w-md mx-auto flex items-center justify-between text-[11px] text-gray-400 border-t border-gray-100 pt-4">
                    <span>© {new Date().getFullYear()} EazyBuka Technologies</span>
                    <span className="flex items-center gap-1 text-gray-500">
                        <Sparkles className="w-3 h-3 text-amber-500" />
                        Guaranteed Satisfaction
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

export default SignInPage;
