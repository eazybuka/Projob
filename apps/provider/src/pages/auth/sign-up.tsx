import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FaEnvelope, FaRegUser } from "react-icons/fa6";
import { Eye, EyeOff, Lock, Sparkles, ArrowRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import { auth, functions, db, storage } from "@/config/firebase";
import {
    RecaptchaVerifier,
    signInWithPhoneNumber,
    signInWithEmailAndPassword,
    updateProfile,
    EmailAuthProvider,
    linkWithCredential,
} from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { doc, setDoc } from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { getAccuratePosition } from "@/lib/geolocation";
import { getVisitorId } from "@/lib/fingerprint";
import { signInWithGoogle, takeGoogleRedirectResult } from "@/lib/google-auth";
import type { User } from "firebase/auth";
import { BrandLogo } from "@/components/auth/BrandLogo";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { AuthVisualShowcase } from "@/components/auth/AuthVisualShowcase";
import { OtpVerificationScreen } from "@/components/auth/OtpVerificationScreen";
import { PermissionsScreen } from "@/components/auth/PermissionsScreen";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { GoogleOnboardingScreen } from "@/components/auth/GoogleOnboardingScreen";
import { ProfilePhotoUpload } from "@/components/auth/ProfilePhotoUpload";
import type { GoogleOnboardFormValues } from "@/components/auth/GoogleOnboardingScreen";

const formSchema = z.object({
    first_name: z.string().min(2, {
        message: "First name must be at least 2 characters.",
    }),
    last_name: z.string().min(2, {
        message: "Last name must be at least 2 characters.",
    }),
    gender: z.string().optional(),
    email: z.string().email({
        message: "Please enter a valid email address.",
    }),
    phone_number: z.string().refine((val) => isValidPhoneNumber(val || ""), {
        message: "Please enter a valid phone number.",
    }),
    password: z.string()
        .min(8, { message: "Password must be at least 8 characters." })
        .regex(/[A-Za-z]/, { message: "Password must include at least one letter." })
        .regex(/[0-9]/, { message: "Password must include at least one number." }),
    confirm_password: z.string().min(8, {
        message: "Password must be at least 8 characters.",
    }),
    referral_code: z.string().optional(),
}).refine((data) => data.password === data.confirm_password, {
    message: "Passwords do not match.",
    path: ["confirm_password"],
});

export function SignUpPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    // Steps: 1: Provider Details -> 'google-onboard': Google user onboarding -> 2: Phone Verification -> 2.5: Profile Photo (Required) -> 3: Permissions
    const [step, setStep] = useState<1 | 'google-onboard' | 2 | 2.5 | 3>(1);
    const [loading, setLoading] = useState(false);
    const [loadingMessage, setLoadingMessage] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    // Form & Auth state
    const [confirmationResult, setConfirmationResult] = useState<any>(null);
    const [formData, setFormData] = useState<any>(null);
    const [verifiedUser, setVerifiedUser] = useState<any>(null);
    const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

    // Google onboarding state
    const [isGoogleFlow, setIsGoogleFlow] = useState(false);
    const [googleProfile, setGoogleProfile] = useState<{
        firstName: string;
        lastName: string;
        email: string;
        photoURL?: string;
    } | null>(null);

    // Profile photo state (required for providers)
    const [profilePhotoFile, setProfilePhotoFile] = useState<File | null>(null);
    const [uploadingPhoto, setUploadingPhoto] = useState(false);

    // Permissions state
    const [locationGranted, setLocationGranted] = useState(false);
    const [notificationGranted, setNotificationGranted] = useState(false);
    const [cameraGranted, setCameraGranted] = useState(false);
    const [permissionError, setPermissionError] = useState("");
    const [isMobile, setIsMobile] = useState(false);
    const [isIOS, setIsIOS] = useState(false);
    const [showManualInstructions, setShowManualInstructions] = useState(false);

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            first_name: "",
            last_name: "",
            email: "",
            gender: undefined,
            phone_number: "",
            password: "",
            confirm_password: "",
            // Prefilled from a shared referral link (/sign-up?ref=CODE).
            referral_code: searchParams.get("ref")?.trim().slice(0, 32) || "",
        },
    });

    const watchedPassword = form.watch("password");

    useEffect(() => {
        const userAgent = navigator.userAgent || navigator.vendor || (window as any).opera;
        const mobile = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(userAgent.toLowerCase());
        const ios = /iPad|iPhone|iPod/.test(userAgent) && !(window as any).MSStream;
        setIsMobile(mobile);
        setIsIOS(ios);
    }, []);

    const setupRecaptcha = () => {
        if (recaptchaVerifierRef.current) {
            recaptchaVerifierRef.current.clear();
            recaptchaVerifierRef.current = null;
        }
        const container = document.getElementById("recaptcha-container");
        if (!container) {
            // Fail loudly with a clear message instead of letting Firebase throw
            // a cryptic auth/argument-error when it can't find the container.
            throw new Error("reCAPTCHA container not found. Please reload the page and try again.");
        }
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

    const applyGoogleProfile = async (user: User) => {
        const nameParts = (user.displayName || "").split(" ");
        const firstName = nameParts[0] || "";
        const lastName = nameParts.slice(1).join(" ") || "";
        const email = user.email || "";
        const photoURL = user.photoURL || undefined;

        // Store Google profile for the onboarding screen
        setGoogleProfile({ firstName, lastName, email, photoURL });

        // Pre-fill the main form with Google data
        if (firstName) form.setValue("first_name", firstName);
        if (lastName) form.setValue("last_name", lastName);
        if (email) form.setValue("email", email);

        // This sign-in only exists to extract profile info — the real
        // account is created via phone OTP + password below. Delete
        // it so it doesn't collide with checkContactAvailability's
        // email lookup (which would otherwise report the email as
        // already taken and block registration).
        await user.delete();

        // Transition to Google onboarding screen
        setIsGoogleFlow(true);
        setStep('google-onboard');
        toast.success("Google account connected! Complete your profile below.");
    };

    const handleGoogleSignUp = async () => {
        try {
            setLoading(true);
            setLoadingMessage("Connecting with Google...");

            // Popup on desktop, redirect on phones and tablets.
            const user = await signInWithGoogle();
            if (!user) {
                // Leaving for Google; the effect below finishes on the way back.
                setLoadingMessage("Redirecting to Google...");
                return;
            }
            await applyGoogleProfile(user);
        } catch (e: any) {
            console.error("Google sign up error:", e);
            if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") {
                toast.error(e.message || "Could not connect Google account.");
            }
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    };

    // Coming back from a Google redirect (phones and tablets, or a blocked
    // popup). The ref stops StrictMode's second effect run doing it twice.
    const handledRedirect = useRef(false);
    useEffect(() => {
        if (handledRedirect.current) return;
        handledRedirect.current = true;
        (async () => {
            try {
                const user = await takeGoogleRedirectResult();
                if (!user) return;
                setLoading(true);
                setLoadingMessage("Connecting with Google...");
                await applyGoogleProfile(user);
            } catch (e) {
                console.error("Google sign up redirect error:", e);
                toast.error((e as { message?: string }).message || "Could not connect Google account.");
            } finally {
                setLoading(false);
                setLoadingMessage("");
            }
        })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Google Onboarding: Collect remaining info and proceed to phone OTP
    const handleGoogleOnboardSubmit = async (values: GoogleOnboardFormValues) => {
        if (!googleProfile) return;

        // Merge Google profile data with the onboarding form values
        const mergedData = {
            first_name: googleProfile.firstName,
            last_name: googleProfile.lastName,
            email: googleProfile.email,
            phone_number: values.phone_number,
            password: values.password,
            confirm_password: values.confirm_password,
            gender: values.gender,
            referral_code: values.referral_code,
        };

        // Update form values so downstream OTP/registration logic works
        form.setValue("phone_number", values.phone_number);
        form.setValue("password", values.password);
        form.setValue("confirm_password", values.confirm_password);
        if (values.gender) form.setValue("gender", values.gender);
        if (values.referral_code) form.setValue("referral_code", values.referral_code);

        // Use the same onSubmitDetails flow to send OTP
        await onSubmitDetails(mergedData as any);
    };

    // Step 1: Submit Details & Send SMS OTP
    async function onSubmitDetails(values: z.infer<typeof formSchema>) {
        try {
            setLoading(true);
            setFormData(values);
            setLoadingMessage("Verifying provider contact availability...");

            const phoneNumber = values.phone_number;

            const fingerprintId = await getVisitorId();

            const checkAvailability = httpsCallable<
                { phoneNumber: string; email: string; fingerprintId?: string },
                { phoneTaken: boolean; emailTaken: boolean }
            >(functions, "checkContactAvailability");

            const { data: availability } = await checkAvailability({
                phoneNumber,
                email: values.email,
                fingerprintId,
            });

            if (availability.phoneTaken) {
                toast.error("This phone number is already registered. Please sign in instead.");
                return;
            }
            if (availability.emailTaken) {
                toast.error("This email is already registered. Please sign in instead.");
                return;
            }

            const checkPhoneRateLimit = httpsCallable<{ phoneNumber: string; fingerprintId?: string }, { success: boolean }>(
                functions,
                "checkPhoneOtpRateLimit"
            );
            await checkPhoneRateLimit({ phoneNumber, fingerprintId });

            setLoadingMessage("Sending 6-digit SMS verification code...");

            const verifier = setupRecaptcha();
            const confirmation = await signInWithPhoneNumber(auth, phoneNumber, verifier);
            setConfirmationResult(confirmation);

            setStep(2);
            toast.success("SMS verification code sent!");
        } catch (e: any) {
            console.error("Error initiating phone verification:", e);
            if (e.code === "auth/invalid-phone-number") {
                toast.error("Invalid phone number format.");
            } else if (e.code === "auth/too-many-requests") {
                toast.error("Too many requests. Please wait a few minutes and try again.");
            } else if (e.code === "functions/resource-exhausted") {
                toast.error(e.message || "Too many requests. Please try again later.");
            } else {
                toast.error(e.message || "Failed to send verification SMS.");
            }
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    }

    // Step 2: Verify Phone OTP
    async function handleVerifyOtp(otpCode: string) {
        if (!otpCode || otpCode.length !== 6) {
            toast.error("Please enter a valid 6-digit code.");
            return;
        }

        try {
            setLoading(true);
            setLoadingMessage("Confirming phone verification...");

            const result = await confirmationResult.confirm(otpCode);
            const user = result.user;

            await updateProfile(user, {
                displayName: `${formData.first_name} ${formData.last_name}`,
            });

            // Link email + password to the phone-auth account so the provider's
            // credentials are confirmed and merged before anything else.
            setLoadingMessage("Linking your email and password...");
            const credential = EmailAuthProvider.credential(formData.email, formData.password);
            try {
                await linkWithCredential(user, credential);
            } catch (linkErr: any) {
                if (linkErr.code === "auth/provider-already-linked") {
                    // Already linked — fine, carry on
                } else if (linkErr.code === "auth/email-already-in-use") {
                    try {
                        await signInWithEmailAndPassword(auth, formData.email, formData.password);
                    } catch (signInErr: any) {
                        toast.error(
                            "This email is already registered with a different password. Please sign in with that password instead."
                        );
                        setLoading(false);
                        setLoadingMessage("");
                        return;
                    }
                } else {
                    console.error("linkWithCredential failed:", linkErr);
                    toast.error(linkErr.message || "Failed to link credentials to your account.");
                    setLoading(false);
                    setLoadingMessage("");
                    return;
                }
            }

            // Create provider collections in Firestore BEFORE asking for permissions.
            // This guarantees data persistence even if the browser session is interrupted.
            setLoadingMessage("Saving provider profile to database...");
            const createCollections = httpsCallable(functions, "createUserCollections");
            await createCollections({
                firstName: formData.first_name,
                lastName: formData.last_name,
                email: formData.email,
                phoneNumber: formData.phone_number,
                gender: formData.gender || null,
                referralCode: formData.referral_code || null,
                location: null,
                locationEnabled: false,
                notificationsEnabled: false,
                role: "provider",
            });

            // Send confirmation email (best-effort, non-blocking)
            console.log("[email][signup] status: sending phone-verified confirmation email");
            try {
                const sendPhoneVerified = httpsCallable<{ phoneNumber: string; fingerprintId?: string }, { success: boolean }>(
                    functions,
                    "sendPhoneVerifiedEmail"
                );
                const fingerprintId = await getVisitorId();
                await sendPhoneVerified({ phoneNumber: formData.phone_number, fingerprintId });
            } catch (emailErr: any) {
                console.error("[email][signup] status: phone-verified email FAILED (non-blocking)", emailErr);
            }

            setVerifiedUser(user);
            toast.success("Provider account saved successfully! 🎉");

            // Advance to Step 2.5: Profile Photo (Required)
            setStep(2.5);
        } catch (e: any) {
            console.error("Error verifying OTP:", e);
            if (e.code === "auth/invalid-verification-code") {
                toast.error("Invalid code. Please check and retry.");
            } else if (e.code === "auth/code-expired") {
                toast.error("Verification code expired. Please request a new one.");
            } else if (e.code === "functions/already-exists") {
                toast.error("An account already exists for this phone number. Please sign in instead.");
            } else {
                toast.error(e.message || "Failed to verify phone number.");
            }
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    }

    const handleResendOtp = async () => {
        if (!formData?.phone_number) return;
        try {
            setLoading(true);
            setLoadingMessage("Sending fresh verification code...");

            const fingerprintId = await getVisitorId();
            const checkPhoneRateLimit = httpsCallable<{ phoneNumber: string; fingerprintId?: string }, { success: boolean }>(
                functions,
                "checkPhoneOtpRateLimit"
            );
            await checkPhoneRateLimit({ phoneNumber: formData.phone_number, fingerprintId });

            const verifier = setupRecaptcha();
            const confirmation = await signInWithPhoneNumber(auth, formData.phone_number, verifier);
            setConfirmationResult(confirmation);
            toast.success("New 6-digit code sent!");
        } catch (e: any) {
            console.error("Error resending OTP:", e);
            if (e.code === "functions/resource-exhausted") {
                toast.error(e.message || "Too many requests. Please try again later.");
            } else {
                toast.error("Could not resend code. Please try again later.");
            }
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    };

    // Step 3: Permissions
    // Step 2.5: Upload Profile Photo (Required for providers)
    const handleUploadProfilePhoto = async () => {
        if (!profilePhotoFile || !verifiedUser) {
            toast.error("Profile photo is required to continue");
            return;
        }

        try {
            setUploadingPhoto(true);
            setLoadingMessage("Uploading profile photo...");
            const photoRef = ref(storage, `users/${verifiedUser.uid}/profile-photo`);
            await uploadBytes(photoRef, profilePhotoFile);
            const photoURL = await getDownloadURL(photoRef);

            await updateProfile(verifiedUser, {
                photoURL,
            });

            await setDoc(
                doc(db, "users", verifiedUser.uid),
                {
                    photoURL,
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );

            setProfilePhotoFile(null);
            toast.success("Profile photo uploaded successfully!");
            setStep(3);
        } catch (err: any) {
            console.error("Error uploading photo:", err);
            toast.error(err.message || "Failed to upload photo");
        } finally {
            setUploadingPhoto(false);
        }
    };

    const handleSkipProfilePhoto = () => {
        toast.info("You can add a profile photo later in Settings.");
        setStep(3);
    };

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
                    // Stop the stream immediately — we only need the permission grant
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
                setPermissionError("Location and notifications are required for provider dispatches.");
            }
            // Camera is optional — a failed/denied grant here is fine and
            // doesn't block onboarding.
        } catch (err: any) {
            console.error("Permissions error:", err);
            setPermissionError("Error enabling permissions. Please check device settings.");
        } finally {
            setLoading(false);
        }
    };

    // Complete Registration for Provider: Update accurate location & permissions
    const handleCompleteRegistration = async () => {
        if (!locationGranted || !notificationGranted) {
            toast.error("Please grant location and notification permissions to continue.");
            return;
        }

        try {
            setLoading(true);
            setLoadingMessage("Capturing accurate GPS position...");

            let locationData: any = null;
            try {
                const position = await getAccuratePosition({ desiredAccuracyM: 50, timeoutMs: 10000 });
                locationData = {
                    latitude: position.latitude,
                    longitude: position.longitude,
                    accuracy: position.accuracy,
                };
            } catch (posErr) {
                console.warn("Could not achieve desired GPS accuracy, checking standard fix:", posErr);
                if (navigator.geolocation) {
                    try {
                        const standardPos = await new Promise<GeolocationPosition>((res, rej) =>
                            navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 5000 })
                        );
                        locationData = {
                            latitude: standardPos.coords.latitude,
                            longitude: standardPos.coords.longitude,
                            accuracy: standardPos.coords.accuracy,
                        };
                    } catch (stdErr) {
                        console.error("Standard position fallback failed:", stdErr);
                    }
                }
            }

            setLoadingMessage("Updating provider dispatch settings...");
            const updateLocationFn = httpsCallable(functions, "updateUserLocationAndPermissions");
            await updateLocationFn({
                location: locationData,
                locationEnabled: locationGranted,
                notificationsEnabled: notificationGranted,
                cameraEnabled: cameraGranted,
            });

            toast.success("Provider account ready! Welcome to EazyBuka 🎉");
            setTimeout(() => {
                navigate("/dashboard", { replace: true });
            }, 600);
        } catch (e: any) {
            console.error("Error completing setup:", e);
            toast.error(e.message || "Failed to finalize permissions.");
        } finally {
            setLoading(false);
            setLoadingMessage("");
        }
    };

    const handleSkipPermissions = () => {
        toast.info("You can enable location and notifications anytime in Settings.");
        navigate("/dashboard", { replace: true });
    };

    return (
        <div className="min-h-screen w-full flex bg-[#FAFAFA]">
            {/* Left Column: Form & Steps */}
            <div className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14 overflow-y-auto">
                <div className="flex items-center justify-between w-full max-w-md mx-auto">
                    <BrandLogo variant="provider" size="md" onClick={() => navigate("/")} />
                    <Link
                        to="/"
                        className="text-xs sm:text-sm font-semibold text-amber-700 hover:text-amber-900 transition-colors"
                    >
                        Sign in instead
                    </Link>
                </div>

                <div className="w-full max-w-md mx-auto my-auto py-6">
                    {/* Step indicator */}
                    <div className="flex items-center justify-center gap-2 mb-6">
                        {/* Step 1: Details */}
                        <div
                            className={`h-1.5 rounded-full transition-all duration-300 ${
                                step === 1 ? "w-8 bg-amber-500" : "w-4 bg-emerald-500"
                            }`}
                        />
                        {/* Google Onboarding step (only shown in Google flow) */}
                        {isGoogleFlow && (
                            <div
                                className={`h-1.5 rounded-full transition-all duration-300 ${
                                    step === 'google-onboard'
                                        ? "w-8 bg-amber-500"
                                        : step === 2 || step === 3
                                        ? "w-4 bg-emerald-500"
                                        : "w-4 bg-gray-200"
                                }`}
                            />
                        )}
                        {/* Step 2: OTP */}
                        <div
                            className={`h-1.5 rounded-full transition-all duration-300 ${
                                step === 2
                                    ? "w-8 bg-amber-500"
                                    : step === 2.5 || step === 3
                                    ? "w-4 bg-emerald-500"
                                    : "w-4 bg-gray-200"
                            }`}
                        />
                        {/* Step 2.5: Profile Photo */}
                        <div
                            className={`h-1.5 rounded-full transition-all duration-300 ${
                                step === 2.5
                                    ? "w-8 bg-amber-500"
                                    : step === 3
                                    ? "w-4 bg-emerald-500"
                                    : "w-4 bg-gray-200"
                            }`}
                        />
                        {/* Step 3: Permissions */}
                        <div
                            className={`h-1.5 rounded-full transition-all duration-300 ${
                                step === 3 ? "w-8 bg-amber-500" : "w-4 bg-gray-200"
                            }`}
                        />
                    </div>

                    {/* Google Onboarding Screen */}
                    {step === 'google-onboard' && googleProfile ? (
                        <GoogleOnboardingScreen
                            googleFirstName={googleProfile.firstName}
                            googleLastName={googleProfile.lastName}
                            googleEmail={googleProfile.email}
                            googlePhotoURL={googleProfile.photoURL}
                            loading={loading}
                            onSubmit={handleGoogleOnboardSubmit}
                            onCancel={() => {
                                setStep(1);
                                setIsGoogleFlow(false);
                                setGoogleProfile(null);
                                form.reset();
                            }}
                        />
                    ) : step === 2 ? (
                        <OtpVerificationScreen
                            phoneNumber={formData?.phone_number || ""}
                            onVerify={handleVerifyOtp}
                            onResend={handleResendOtp}
                            onChangeNumber={() => setStep(isGoogleFlow ? 'google-onboard' : 1)}
                            loading={loading}
                            title="Confirm Provider Phone"
                            description="We sent a 6-digit verification code to confirm this phone number is active for direct job requests."
                        />
                    ) : step === 2.5 ? (
                        <div className="space-y-6">
                            <div className="space-y-1">
                                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
                                    Add Your Profile Photo
                                </h1>
                                <p className="text-sm text-gray-500">
                                    Providers with photos get more bookings. You can always update this later.
                                </p>
                            </div>

                            <ProfilePhotoUpload
                                onPhotoSelected={setProfilePhotoFile}
                                isLoading={uploadingPhoto}
                                isRequired={true}
                            />

                            <div className="flex flex-col gap-3">
                                <Button
                                    type="button"
                                    onClick={handleUploadProfilePhoto}
                                    disabled={!profilePhotoFile || uploadingPhoto}
                                    className="w-full h-11 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-xl transition-all"
                                >
                                    {uploadingPhoto ? (
                                        <>
                                            <BrandLoader size="sm" className="mr-2" />
                                            Uploading...
                                        </>
                                    ) : (
                                        "Continue with Photo"
                                    )}
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={handleSkipProfilePhoto}
                                    disabled={uploadingPhoto}
                                    className="w-full h-11"
                                >
                                    Skip for Now
                                </Button>
                            </div>
                        </div>
                    ) : step === 3 ? (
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
                            onContinue={handleCompleteRegistration}
                            onSkip={handleSkipPermissions}
                        />
                    ) : (
                        <div className="space-y-6">
                            <div className="space-y-1">
                                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
                                    Join as a Provider
                                </h1>
                                <p className="text-sm text-gray-500">
                                    Start accepting bookings, manage appointments, and get direct bank payouts.
                                </p>
                            </div>

                            <Button
                                type="button"
                                variant="outline"
                                onClick={handleGoogleSignUp}
                                disabled={loading}
                                className="w-full h-11 border-gray-200 hover:bg-gray-50 text-gray-700 font-semibold rounded-xl flex items-center justify-center gap-2.5 transition-all cursor-pointer"
                            >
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
                                <span>Sign up with Google</span>
                            </Button>

                            <div className="relative flex items-center justify-center">
                                <div className="border-t border-gray-200 w-full" />
                                <span className="bg-[#FAFAFA] px-3 text-[11px] uppercase tracking-wider text-gray-400 font-bold shrink-0">
                                    Or fill your details
                                </span>
                                <div className="border-t border-gray-200 w-full" />
                            </div>

                            <Form {...form}>
                                <form onSubmit={form.handleSubmit(onSubmitDetails)} className="space-y-4">
                                    <div className="grid grid-cols-2 gap-3">
                                        <FormField
                                            control={form.control}
                                            name="first_name"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel className="text-xs font-bold text-gray-700">First Name</FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            placeholder="John"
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
                                                    <FormLabel className="text-xs font-bold text-gray-700">Last Name</FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            placeholder="Doe"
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
                                                <FormLabel className="text-xs font-bold text-gray-700">Business / Work Email</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        placeholder="john.expert@example.com"
                                                        type="email"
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
                                        name="phone_number"
                                        render={({ field }) => (
                                            <FormItem>
                                                <div className="flex items-center justify-between">
                                                    <FormLabel className="text-xs font-bold text-gray-700">
                                                        Mobile Phone Number
                                                    </FormLabel>
                                                    <span className="text-[10px] font-bold text-amber-700 flex items-center gap-1">
                                                        <ShieldCheck className="w-3 h-3 text-amber-600" />
                                                        Requires SMS Confirmation
                                                    </span>
                                                </div>
                                                <FormControl>
                                                    <div className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-300/40 transition-all">
                                                        <PhoneInput
                                                            international
                                                            defaultCountry="NG"
                                                            disabled={loading}
                                                            placeholder="Enter mobile number"
                                                            value={field.value}
                                                            onChange={field.onChange}
                                                            className="phone-input flex h-7 w-full bg-transparent text-sm outline-none"
                                                        />
                                                    </div>
                                                </FormControl>
                                                <FormMessage className="text-[11px]" />
                                            </FormItem>
                                        )}
                                    />

                                    <FormField
                                        control={form.control}
                                        name="gender"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel className="text-xs font-bold text-gray-700">Gender (Optional)</FormLabel>
                                                <FormControl>
                                                    <RadioGroup
                                                        onValueChange={field.onChange}
                                                        value={field.value}
                                                        className="grid grid-cols-2 gap-3"
                                                    >
                                                        <label
                                                            htmlFor="male-option-provider"
                                                            className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                                                                field.value === "Male"
                                                                    ? "border-amber-500 bg-amber-50/50 text-gray-900"
                                                                    : "border-gray-200 hover:border-gray-300 text-gray-600"
                                                            }`}
                                                        >
                                                            <RadioGroupItem value="Male" id="male-option-provider" />
                                                            <span>Male</span>
                                                        </label>

                                                        <label
                                                            htmlFor="female-option-provider"
                                                            className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                                                                field.value === "Female"
                                                                    ? "border-amber-500 bg-amber-50/50 text-gray-900"
                                                                    : "border-gray-200 hover:border-gray-300 text-gray-600"
                                                            }`}
                                                        >
                                                            <RadioGroupItem value="Female" id="female-option-provider" />
                                                            <span>Female</span>
                                                        </label>
                                                    </RadioGroup>
                                                </FormControl>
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
                                                            placeholder="Create a strong password"
                                                            type={showPassword ? "text" : "password"}
                                                            disabled={loading}
                                                            leftIcon={<Lock className="w-3.5 h-3.5 text-gray-400" />}
                                                            className="h-10 rounded-xl border-gray-200 pr-10 focus:border-amber-400"
                                                            {...field}
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowPassword(!showPassword)}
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

                                    <FormField
                                        control={form.control}
                                        name="confirm_password"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel className="text-xs font-bold text-gray-700">Confirm Password</FormLabel>
                                                <FormControl>
                                                    <div className="relative">
                                                        <Input
                                                            placeholder="Re-enter password"
                                                            type={showConfirmPassword ? "text" : "password"}
                                                            disabled={loading}
                                                            leftIcon={<Lock className="w-3.5 h-3.5 text-gray-400" />}
                                                            className="h-10 rounded-xl border-gray-200 pr-10 focus:border-amber-400"
                                                            {...field}
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                                                        >
                                                            {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                        </button>
                                                    </div>
                                                </FormControl>
                                                <FormMessage className="text-[11px]" />
                                            </FormItem>
                                        )}
                                    />

                                    <FormField
                                        control={form.control}
                                        name="referral_code"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel className="text-xs font-bold text-gray-700">
                                                    Partner Referral Code <span className="text-gray-400 font-normal">(Optional)</span>
                                                </FormLabel>
                                                <FormControl>
                                                    <Input
                                                        placeholder="e.g. PRO2026"
                                                        disabled={loading}
                                                        className="h-10 rounded-xl border-gray-200 focus:border-amber-400 uppercase"
                                                        {...field}
                                                    />
                                                </FormControl>
                                                <FormMessage className="text-[11px]" />
                                            </FormItem>
                                        )}
                                    />

                                    <Button
                                        type="submit"
                                        disabled={loading}
                                        className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 mt-2"
                                    >
                                        {loading ? (
                                            <BrandLoader size="sm" />
                                        ) : (
                                            <>
                                                <span>Continue to Phone Verification</span>
                                                <ArrowRight className="w-4 h-4" />
                                            </>
                                        )}
                                    </Button>
                                </form>
                            </Form>

                            <div className="text-center pt-2">
                                <p className="text-xs sm:text-sm text-gray-500">
                                    Already have a provider account?{" "}
                                    <Link to="/" className="text-amber-800 hover:text-amber-950 font-bold underline">
                                        Sign in
                                    </Link>
                                </p>
                            </div>
                        </div>
                    )}
                </div>

                <div className="w-full max-w-md mx-auto flex items-center justify-between text-[11px] text-gray-400 border-t border-gray-100 pt-4">
                    <span>© {new Date().getFullYear()} EazyBuka Provider Network</span>
                    <span className="flex items-center gap-1 text-gray-500">
                        <Sparkles className="w-3 h-3 text-amber-500" />
                        Zero Commission Setup
                    </span>
                </div>
            </div>

            <AuthVisualShowcase portalType="provider" className="flex-1" />

            {/* Invisible reCAPTCHA container — must always be in DOM across all steps */}
            <div id="recaptcha-container" style={{ display: "none" }}></div>

            {loading && loadingMessage && (
                <BrandLoader fullscreen message={loadingMessage} />
            )}
        </div>
    );
}

export default SignUpPage;