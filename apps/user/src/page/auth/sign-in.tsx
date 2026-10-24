import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FaEnvelope } from "react-icons/fa6";
import { Eye, EyeOff, Phone, Lock, Sparkles, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import PhoneInput from "react-phone-number-input";
import { isValidPhoneNumber } from "libphonenumber-js";
import "react-phone-number-input/style.css";
import { toast } from "sonner";
import { useState, useEffect, useRef } from "react";
import { auth, db, functions } from "@/config/firebase";
import {
    signInWithEmailAndPassword,
    signInWithPhoneNumber,
    GoogleAuthProvider,
    signInWithPopup,
    signInWithRedirect,
    getRedirectResult,
    signOut,
    setPersistence,
    browserLocalPersistence,
    browserSessionPersistence,
    RecaptchaVerifier,
} from "firebase/auth";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { getVisitorId } from "@/lib/fingerprint";
import { BrandLogo } from "@/components/auth/BrandLogo";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { AuthVisualShowcase } from "@/components/auth/AuthVisualShowcase";
import { OtpVerificationScreen } from "@/components/auth/OtpVerificationScreen";
import { PermissionsScreen } from "@/components/auth/PermissionsScreen";
import { syncClientLocation } from "@/lib/location-sync";

const emailSchema = z.object({
    email: z.string().email({
        message: "Please enter a valid email address.",
    }),
    password: z.string().min(6, {
        message: "Password must be at least 6 characters.",
    }),
});

export function SignInPage() {
    const navigate = useNavigate();
    const location = useLocation();
    const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || "/dashboard";

    const [authMode, setAuthMode] = useState<"email" | "phone">("email");
    const [loading, setLoading] = useState(false);
    const [loadingMessage, setLoadingMessage] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [keepSignedIn, setKeepSignedIn] = useState(true);

    // Phone OTP login state
    const [phoneVal, setPhoneVal] = useState<string>("");
    const [phoneError, setPhoneError] = useState("");
    const [confirmationResult, setConfirmationResult] = useState<any>(null);
    const [isOtpStep, setIsOtpStep] = useState(false);
    const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

    // Permissions step
    const [isPermissionsStep, setIsPermissionsStep] = useState(false);
    const [pendingUser, setPendingUser] = useState<any>(null);
    const [locationGranted, setLocationGranted] = useState(false);
    const [notificationGranted, setNotificationGranted] = useState(false);
    const [cameraGranted, setCameraGranted] = useState(false);
    const [permissionError, setPermissionError] = useState("");
    const [isMobile, setIsMobile] = useState(false);
    const [isIOS, setIsIOS] = useState(false);
    const [showManualInstructions, setShowManualInstructions] = useState(false);

    const emailForm = useForm<z.infer<typeof emailSchema>>({
        resolver: zodResolver(emailSchema),
        defaultValues: {
            email: "",
            password: "",
        },
    });

    useEffect(() => {
        const userAgent = navigator.userAgent || navigator.vendor || (window as any).opera;
        const mobile = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(userAgent.toLowerCase());
        const ios = /iPad|iPhone|iPod/.test(userAgent) && !(window as any).MSStream;
        setIsMobile(mobile);
        setIsIOS(ios);
    }, []);

    // Handle Google redirect result on page load (fallback from popup-blocked)
    useEffect(() => {
        const handleRedirectResult = async () => {
            try {
                const result = await getRedirectResult(auth);
                if (result?.user) {
                    setLoading(true);
                    setLoadingMessage("Finishing Google sign in...");
                    await processUserPostLogin(result.user);
                }
            } catch (e: any) {
                if (e.code !== "auth/no-current-user") {
                    console.error("Redirect result error:", e);
                    toast.error(e.message || "Google sign in failed.");
                }
            } finally {
                setLoading(false);
                setLoadingMessage("");
            }
        };
        handleRedirectResult();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const setupRecaptcha = () => {
        if (recaptchaVerifierRef.current) {
            try {
                recaptchaVerifierRef.current.clear();
            } catch (_) {}
            recaptchaVerifierRef.current = null;
        }
        // Clear any reCAPTCHA v2 widget markup left from a previous call
        const container = document.getElementById("recaptcha-container");
        if (container) container.innerHTML = "";

        const verifier = new RecaptchaVerifier(auth, "recaptcha-container", {
            size: "invisible",
            callback: () => {
                console.log("reCAPTCHA solved");
            },
            "expired-callback": () => {
                toast.error("reCAPTCHA expired. Please try again.");
            },
        });
        recaptchaVerifierRef.current = verifier;
        return verifier;
    };

    const checkCurrentPermissions = async () => {
        let hasLocation = false;
        let hasNotification = false;
        let hasCamera = false;

        try {
            if (navigator.geolocation) {
                if ("permissions" in navigator) {
                    try {
                        const locationPermission = await navigator.permissions.query({
                            name: "geolocation" as PermissionName,
                        });
                        hasLocation = locationPermission.state === "granted";
                    } catch (err: any) {
                        console.log("Permissions API not supported, fallback to getCurrentPosition");
                    }
                }
                if (!hasLocation) {
                    hasLocation = await new Promise((resolve) => {
                        navigator.geolocation.getCurrentPosition(
                            () => resolve(true),
                            () => resolve(false),
                            { timeout: 3000, maximumAge: Infinity }
                        );
                    });
                }
                setLocationGranted(hasLocation);
            }
        } catch (err) {
            console.error("Error checking location permission:", err);
        }

        // Check camera permission
        try {
            if ("permissions" in navigator) {
                try {
                    const cameraPermission = await navigator.permissions.query({
                        name: "camera" as PermissionName,
                    });
                    hasCamera = cameraPermission.state === "granted";
                } catch {
                    // Permissions API may not support 'camera' on all browsers
                    // Fallback: try getUserMedia briefly
                    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
                        try {
                            const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                            stream.getTracks().forEach((track) => track.stop());
                            hasCamera = true;
                        } catch {
                            hasCamera = false;
                        }
                    }
                }
            }
            setCameraGranted(hasCamera);
        } catch (err) {
            console.error("Error checking camera permission:", err);
        }

        try {
            if ("Notification" in window) {
                hasNotification = Notification.permission === "granted";
                setNotificationGranted(hasNotification);
            }
        } catch (err) {
            console.error("Error checking notification permission:", err);
        }

        return { hasLocation, hasNotification, hasCamera };
    };

    // Validates the signed-in user against firestore
    const processUserPostLogin = async (user: any) => {
        const userDocRef = doc(db, "users", user.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (!userDocSnap.exists()) {
            toast.error("No client account found for this user. Please sign up first.");
            await signOut(auth);
            return;
        }

        const userData = userDocSnap.data();

        if (userData?.role !== "client") {
            toast.error("This account is registered as a Service Provider. Please sign in via the Provider Portal.");
            await signOut(auth);
            return;
        }

        setPendingUser(user);

        const { hasLocation, hasNotification, hasCamera } = await checkCurrentPermissions();

        // Camera is optional — only location and notifications gate entry.
        if (hasLocation && hasNotification) {
            await updateDoc(userDocRef, {
                locationEnabled: true,
                cameraEnabled: hasCamera,
                notificationsEnabled: true,
                lastSignIn: new Date().toISOString(),
            });

            // Synchronize accurate GPS location non-blockingly in background
            syncClientLocation({ userId: user.uid }).catch(() => {});

            toast.success("Welcome back! Signed in successfully 🎉");
            setTimeout(() => {
                navigate(from, { replace: true });
            }, 600);
        } else {
            setIsPermissionsStep(true);
        }
    };

    // 1. Email + Password Sign In
    async function onEmailSubmit(values: z.infer<typeof emailSchema>) {
        try {
            setLoading(true);
            setLoadingMessage("Authenticating your credentials...");

            await setPersistence(
                auth,
                keepSignedIn ? browserLocalPersistence : browserSessionPersistence
            );

            const userCredential = await signInWithEmailAndPassword(
                auth,
                values.email,
                values.password
            );

            if (!userCredential.user?.uid) {
                toast.error("Authentication failed. Please try again.");
                await signOut(auth);
                return;
            }

            await processUserPostLogin(userCredential.user);
        } catch (e: any) {
            console.error("Sign in error:", e);
            // "user-not-found" and "wrong-password"/"invalid-credential" are
            // deliberately given the same generic message — distinguishing
            // them lets an attacker enumerate which emails have accounts,
            // which is exactly what forgot-password.tsx and
            // sendPasswordResetLink avoid by always returning success.
            if (
                e.code === "auth/user-not-found" ||
                e.code === "auth/wrong-password" ||
                e.code === "auth/invalid-credential"
            ) {
                toast.error("Invalid email or password. Please check your credentials.");
            } else if (e.code === "auth/invalid-email") {
                toast.error("Invalid email address format.");
            } else if (e.code === "auth/user-disabled") {
                toast.error("This account has been disabled. Please contact support.");
            } else if (e.code === "auth/too-many-requests") {
                toast.error("Too many failed attempts. Please try again in a few minutes.");
            } else {
                toast.error(e.message || "Failed to sign in. Please try again.");
            }
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    }

    // 2. Phone OTP Sign In: Request OTP
    const handleSendPhoneOtp = async () => {
        if (!phoneVal || !isValidPhoneNumber(phoneVal)) {
            setPhoneError("Please enter a valid phone number.");
            return;
        }
        setPhoneError("");

        try {
            setLoading(true);
            setLoadingMessage("Sending 6-digit verification code...");

            const fingerprintId = await getVisitorId();
            const checkPhoneRateLimit = httpsCallable<{ phoneNumber: string; fingerprintId?: string }, { success: boolean }>(
                functions,
                "checkPhoneOtpRateLimit"
            );
            await checkPhoneRateLimit({ phoneNumber: phoneVal, fingerprintId });

            const verifier = setupRecaptcha();
            const confirmation = await signInWithPhoneNumber(auth, phoneVal, verifier);
            setConfirmationResult(confirmation);
            setIsOtpStep(true);
            toast.success("Security code sent via SMS!");
        } catch (e: any) {
            console.error("Error sending OTP:", e);
            if (e.code === "auth/invalid-phone-number") {
                toast.error("Invalid phone number format.");
            } else if (e.code === "auth/too-many-requests") {
                toast.error("Too many requests. Please try again in a few minutes.");
            } else if (e.code === "functions/resource-exhausted") {
                toast.error(e.message || "Too many requests. Please try again later.");
            } else {
                toast.error(e.message || "Failed to send verification SMS.");
            }
            throw e; // let OtpVerificationScreen know the send/resend did not succeed
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    };

    // 3. Verify Phone OTP
    const handleVerifyPhoneOtp = async (code: string) => {
        if (!code || code.length !== 6) {
            toast.error("Please enter the complete 6-digit code.");
            return;
        }

        try {
            setLoading(true);
            setLoadingMessage("Verifying security code...");

            const result = await confirmationResult.confirm(code);
            const user = result.user;

            await processUserPostLogin(user);
        } catch (e: any) {
            console.error("Error verifying OTP:", e);
            if (e.code === "auth/invalid-verification-code") {
                toast.error("Incorrect verification code. Please check and retry.");
            } else if (e.code === "auth/code-expired") {
                toast.error("Verification code expired. Please request a new one.");
                setIsOtpStep(false);
            } else {
                toast.error(e.message || "Failed to verify code.");
            }
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    };

    // 4. Google Sign In
    const handleGoogleSignIn = async () => {
        try {
            setLoading(true);
            setLoadingMessage("Connecting with Google...");

            await setPersistence(
                auth,
                keepSignedIn ? browserLocalPersistence : browserSessionPersistence
            );

            const provider = new GoogleAuthProvider();

            try {
                // Try popup first
                const result = await signInWithPopup(auth, provider);
                if (!result.user) {
                    toast.error("Google sign in was cancelled.");
                    return;
                }
                await processUserPostLogin(result.user);
            } catch (popupError: any) {
                if (
                    popupError.code === "auth/popup-blocked" ||
                    popupError.code === "auth/popup-closed-by-user"
                ) {
                    if (popupError.code === "auth/popup-blocked") {
                        toast.info("Popup was blocked — redirecting to Google sign in...");
                    }
                    // Fall back to redirect
                    await signInWithRedirect(auth, provider);
                    // Page will reload; result is handled in the useEffect above
                } else {
                    throw popupError;
                }
            }
        } catch (e: any) {
            console.error("Google sign in error:", e);
            toast.error(e.message || "Failed to sign in with Google.");
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    };

    // Permissions handlers
    const handleEnablePermissions = async () => {
        try {
            setLoading(true);
            setPermissionError("");

            let locSuccess = false;
            if (navigator.geolocation) {
                locSuccess = await new Promise((resolve) => {
                    navigator.geolocation.getCurrentPosition(
                        () => resolve(true),
                        () => resolve(false),
                        { enableHighAccuracy: true, timeout: 8000 }
                    );
                });
            }
            setLocationGranted(locSuccess);

            // Camera permission via MediaDevices API
            let camSuccess = false;
            if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
                try {
                    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                    stream.getTracks().forEach((track) => track.stop());
                    camSuccess = true;
                } catch {
                    camSuccess = false;
                }
            }
            setCameraGranted(camSuccess);

            let notifSuccess = false;
            if ("Notification" in window) {
                const permission = await Notification.requestPermission();
                notifSuccess = permission === "granted";
            }
            setNotificationGranted(notifSuccess);

            if (!locSuccess || !notifSuccess) {
                setShowManualInstructions(true);
                setPermissionError("Location and notifications are required to use the portal.");
            }
            // Camera is optional — a failed/denied grant here is fine and
            // doesn't block sign-in.
        } catch (err: any) {
            console.error("Permissions error:", err);
            setPermissionError("Error enabling permissions. Please check device settings.");
        } finally {
            setLoading(false);
        }
    };

    const handleContinueAfterPermissions = async () => {
        if (!pendingUser) return;
        try {
            setLoading(true);
            const userDocRef = doc(db, "users", pendingUser.uid);
            await updateDoc(userDocRef, {
                locationEnabled: true,
                cameraEnabled: cameraGranted,
                notificationsEnabled: true,
                lastSignIn: new Date().toISOString(),
            });

            // Synchronize accurate GPS location non-blockingly in background
            syncClientLocation({ userId: pendingUser.uid, force: true }).catch(() => {});

            toast.success("All set! Welcome to EazyBuka 🎉");
            navigate(from, { replace: true });
        } catch (e: any) {
            console.error("Error finalizing login:", e);
            toast.error("Failed to update status. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    const handleCancelPermissions = async () => {
        await signOut(auth);
        setIsPermissionsStep(false);
        setPendingUser(null);
    };

    const handleSkipPermissions = () => {
        toast.info("You can enable location and notifications anytime from Settings.");
        navigate(from, { replace: true });
    };

    return (
        <div className="min-h-screen w-full flex bg-[#FAFAFA]">
            {/* Left Column: Form & Interaction Area */}
            <div className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14 overflow-y-auto">
                {/* Brand Header */}
                <div className="flex items-center justify-between w-full max-w-md mx-auto">
                    <BrandLogo variant="portal" size="md" onClick={() => navigate("/")} />
                    <Link
                        to="/sign-up"
                        state={location.state}
                        className="text-xs sm:text-sm font-semibold text-amber-700 hover:text-amber-900 transition-colors"
                    >
                        Create an account
                    </Link>
                </div>

                {/* Center Form Box */}
                <div className="w-full max-w-md mx-auto my-auto py-8">
                    {/* View 1: Permissions Step */}
                    {isPermissionsStep ? (
                        <PermissionsScreen
                            locationGranted={locationGranted}
                            notificationGranted={notificationGranted}
                            cameraGranted={cameraGranted}
                            loading={loading}
                            permissionError={permissionError}
                            showManualInstructions={showManualInstructions}
                            isIOS={isIOS}
                            isMobile={isMobile}
                            onEnablePermissions={handleEnablePermissions}
                            onContinue={handleContinueAfterPermissions}
                            onCancel={handleCancelPermissions}
                            onSkip={handleSkipPermissions}
                        />
                    ) : isOtpStep ? (
                        /* View 2: Dedicated OTP Verification Screen */
                        <OtpVerificationScreen
                            phoneNumber={phoneVal}
                            onVerify={handleVerifyPhoneOtp}
                            onResend={handleSendPhoneOtp}
                            onChangeNumber={() => setIsOtpStep(false)}
                            loading={loading}
                            title="Sign in with Phone"
                            description="Enter the 6-digit security code sent to your phone to access your account."
                        />
                    ) : (
                        /* View 3: Primary Sign In */
                        <div className="space-y-6">
                            <div className="space-y-1.5">
                                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
                                    Welcome back
                                </h1>
                                <p className="text-sm text-gray-500">
                                    Sign in to manage your bookings, expert chats, and orders.
                                </p>
                            </div>

                            {/* Authentication Method Selector Tabs */}
                            <div className="flex p-1 rounded-xl bg-gray-100/90 border border-gray-200/80">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setAuthMode("email");
                                        setPhoneError("");
                                    }}
                                    className={`flex-1 py-2 text-xs sm:text-sm font-bold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                                        authMode === "email"
                                            ? "bg-white text-gray-900 shadow-xs"
                                            : "text-gray-500 hover:text-gray-900"
                                    }`}
                                >
                                    <FaEnvelope className="w-3.5 h-3.5" />
                                    <span>Email & Password</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setAuthMode("phone")}
                                    className={`flex-1 py-2 text-xs sm:text-sm font-bold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                                        authMode === "phone"
                                            ? "bg-white text-gray-900 shadow-xs"
                                            : "text-gray-500 hover:text-gray-900"
                                    }`}
                                >
                                    <Phone className="w-3.5 h-3.5" />
                                    <span>Phone & OTP</span>
                                </button>
                            </div>

                            {/* Social Logins */}
                            <div className="space-y-3">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={handleGoogleSignIn}
                                    disabled={loading}
                                    className="w-full h-11 border-gray-200 hover:bg-gray-50 text-gray-700 font-semibold rounded-xl flex items-center justify-center gap-2.5 transition-all cursor-pointer"
                                >
                                    {/* Google G SVG */}
                                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                                        <path
                                            fill="#4285F4"
                                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                                        />
                                        <path
                                            fill="#34A853"
                                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                                        />
                                        <path
                                            fill="#FBBC05"
                                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                                        />
                                        <path
                                            fill="#EA4335"
                                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                                        />
                                    </svg>
                                    <span>Continue with Google</span>
                                </Button>

                                <div className="relative flex items-center justify-center">
                                    <div className="border-t border-gray-200 w-full" />
                                    <span className="bg-[#FAFAFA] px-3 text-[11px] uppercase tracking-wider text-gray-400 font-bold shrink-0">
                                        Or sign in with {authMode === "email" ? "email" : "phone"}
                                    </span>
                                    <div className="border-t border-gray-200 w-full" />
                                </div>
                            </div>

                            {/* Mode 1: Email + Password Form */}
                            {authMode === "email" && (
                                <Form {...emailForm}>
                                    <form onSubmit={emailForm.handleSubmit(onEmailSubmit)} className="space-y-4">
                                        <FormField
                                            control={emailForm.control}
                                            name="email"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel className="text-xs font-bold text-gray-700">Email Address</FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            placeholder="name@example.com"
                                                            type="email"
                                                            autoComplete="email"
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

                                        <div className="flex items-center justify-between pt-1">
                                            <div className="flex items-center gap-2">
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
                            )}

                            {/* Mode 2: Phone Number OTP Form */}
                            {authMode === "phone" && (
                                <div className="space-y-4">
                                    <div className="space-y-1.5">
                                        <Label className="text-xs font-bold text-gray-700">Phone Number</Label>
                                        <div className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-300/40 transition-all">
                                            <PhoneInput
                                                international
                                                defaultCountry="NG"
                                                disabled={loading}
                                                placeholder="Enter phone number"
                                                value={phoneVal}
                                                onChange={(val) => {
                                                    setPhoneVal(val || "");
                                                    if (phoneError) setPhoneError("");
                                                }}
                                                className="phone-input flex h-8 w-full bg-transparent text-sm outline-none"
                                            />
                                        </div>
                                        {phoneError ? (
                                            <p className="text-xs text-red-500 mt-1">{phoneError}</p>
                                        ) : (
                                            <p className="text-[11px] text-gray-400">
                                                We'll send a 6-digit confirmation code via SMS.
                                            </p>
                                        )}
                                    </div>

                                    <Button
                                        type="button"
                                        onClick={() => {
                                            handleSendPhoneOtp().catch(() => {});
                                        }}
                                        disabled={loading || !phoneVal}
                                        className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2"
                                    >
                                        {loading ? (
                                            <BrandLoader size="sm" />
                                        ) : (
                                            <>
                                                <span>Send Verification Code</span>
                                                <ArrowRight className="w-4 h-4" />
                                            </>
                                        )}
                                    </Button>
                                </div>
                            )}

                            {/* Bottom Signup Switch */}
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
                    )}
                </div>

                {/* Bottom Trust & Footer */}
                <div className="w-full max-w-md mx-auto flex items-center justify-between text-[11px] text-gray-400 border-t border-gray-100 pt-4">
                    <span>© {new Date().getFullYear()} EazyBuka Technologies</span>
                    <span className="flex items-center gap-1 text-gray-500">
                        <Sparkles className="w-3 h-3 text-amber-500" />
                        Guaranteed Satisfaction
                    </span>
                </div>
            </div>

            {/* Right Column: Visual Showcase */}
            <AuthVisualShowcase portalType="user" className="flex-1" />

            {/* Invisible reCAPTCHA container — must always be in the DOM for resend to work */}
            <div id="recaptcha-container" style={{ display: "none" }}></div>

            {/* Global Brand Loading Overlay */}
            {loading && loadingMessage && (
                <BrandLoader fullscreen message={loadingMessage} />
            )}
        </div>
    );
}

export default SignInPage;