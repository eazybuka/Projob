import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import {FaEnvelope, FaEyeSlash, FaRegUser} from "react-icons/fa6";
import { Button } from "../../components/ui/button.tsx"
import { Link, useNavigate } from "react-router-dom";
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormMessage,
    FormLabel
} from "../../components/ui/form"
import { Input } from "../../components/ui/input"
import PhoneInput from "react-phone-number-input"
import { isValidPhoneNumber } from "libphonenumber-js"
import "react-phone-number-input/style.css"
import { toast } from "sonner";
import { useState, useEffect, useRef } from "react";
import { auth, functions } from "@/config/firebase.ts";
import {
    RecaptchaVerifier,
    signInWithPhoneNumber,
    updateProfile,
    EmailAuthProvider,
    linkWithCredential
} from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { getAccuratePosition } from "@/lib/geolocation.ts";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { MapPin, Bell, AlertCircle } from "lucide-react";
import type {LocationData} from "../../../interfaces/interfaces.ts";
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
    password: z.string().min(6, {
        message: "Password must be at least 6 characters.",
    }),
    confirm_password: z.string().min(6, {
        message: "Password must be at least 6 characters.",
    }),
    referral_code: z.string().optional(),
}).refine((data) => data.password === data.confirm_password, {
    message: "Passwords don't match",
    path: ["confirm_password"],
});

function SignUpPage() {
    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            email: "",
            password: "",
            first_name: '',
            last_name: '',
            confirm_password: '',
            gender: undefined,
            referral_code: '',
            phone_number: ''
        },
    })

    const [loading, setLoading] = useState(false);
    const [showOTPModal, setShowOTPModal] = useState(false);
    const [showPermissionsModal, setShowPermissionsModal] = useState(false);
    const [otp, setOtp] = useState("");
    const [confirmationResult, setConfirmationResult] = useState<any>(null);
    const [formData, setFormData] = useState<any>(null);
    const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
    const [locationGranted, setLocationGranted] = useState(false);
    const [notificationGranted, setNotificationGranted] = useState(false);
    const [permissionError, setPermissionError] = useState("");
    const [isMobile, setIsMobile] = useState(false);
    const [isIOS, setIsIOS] = useState(false);
    const [showManualInstructions, setShowManualInstructions] = useState(false);
    const navigate = useNavigate();

    // Detect device type on mount
    useEffect(() => {
        const userAgent = navigator.userAgent || navigator.vendor || (window as any).opera;
        const mobile = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(userAgent.toLowerCase());
        const ios = /iPad|iPhone|iPod/.test(userAgent) && !(window as any).MSStream;

        setIsMobile(mobile);
        setIsIOS(ios);
    }, []);

    // Initialize reCAPTCHA. Invisible reCAPTCHA tokens are single-use, so a
    // stale verifier reused across attempts (e.g. after correcting the phone
    // number and resubmitting) silently fails to send a second OTP. Always
    // tear down any previous verifier and mint a fresh one per attempt.
    const setupRecaptcha = () => {
        if (recaptchaVerifierRef.current) {
            recaptchaVerifierRef.current.clear();
            recaptchaVerifierRef.current = null;
        }
        const verifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
            size: 'invisible',
            callback: () => {
                console.log("reCAPTCHA solved");
            },
            'expired-callback': () => {
                toast.error("reCAPTCHA expired. Please try again.");
            }
        });
        recaptchaVerifierRef.current = verifier;
        return verifier;
    };

    async function onSubmit(values: z.infer<typeof formSchema>) {
        try {
            setLoading(true);
            setFormData(values);

            const phoneNumber = values.phone_number;

            // Check whether this phone number or email is already registered
            // BEFORE requesting an OTP. signInWithPhoneNumber does not error on
            // an already-registered number (it silently re-authenticates into
            // that account), so without this pre-check a repeat signup would
            // proceed straight through to overwriting the existing profile.
            toast.info("Checking your details...");
            const checkAvailability = httpsCallable<
                { phoneNumber: string; email: string },
                { phoneTaken: boolean; emailTaken: boolean }
            >(functions, 'checkContactAvailability');
            const { data: availability } = await checkAvailability({
                phoneNumber,
                email: values.email,
            });

            if (availability.phoneTaken) {
                toast.error("This phone number is already registered. Please sign in instead.");
                return;
            }
            if (availability.emailTaken) {
                toast.error("This email is already registered. Please sign in instead.");
                return;
            }

            toast.info("Initializing phone verification...");

            // Setup and show reCAPTCHA
            const verifier = setupRecaptcha();

            // Send OTP
            const confirmation = await signInWithPhoneNumber(auth, phoneNumber, verifier);
            setConfirmationResult(confirmation);
            setShowOTPModal(true);

            toast.success("OTP sent to your phone number!");
        } catch (e: any) {
            console.error("Error sending OTP:", e);

            if (e.code === 'auth/invalid-phone-number') {
                toast.error("Invalid phone number format");
            } else if (e.code === 'auth/too-many-requests') {
                toast.error("Too many requests. Please try again later.");
            } else {
                toast.error(e.message || "Failed to send OTP");
            }
        } finally {
            setLoading(false);
        }
    }

    async function verifyOTP() {
        if (!otp || otp.length < 6) {
            toast.error("Please enter a valid 6-digit OTP");
            return;
        }

        try {
            setLoading(true);

            // Verify the OTP
            const result = await confirmationResult.confirm(otp);
            const user = result.user;

            // Update user profile with name
            await updateProfile(user, {
                displayName: `${formData.first_name} ${formData.last_name}`
            });

            toast.success("Phone number verified successfully!");

            // Close OTP modal and open permissions modal
            setShowOTPModal(false);
            setShowPermissionsModal(true);

        } catch (e: any) {
            console.error("Error verifying OTP:", e);

            if (e.code === 'auth/invalid-verification-code') {
                toast.error("Invalid OTP. Please try again.");
            } else if (e.code === 'auth/code-expired') {
                toast.error("OTP expired. Please request a new one.");
                setShowOTPModal(false);
            } else {
                toast.error(e.message || "Failed to verify OTP");
            }
        } finally {
            setLoading(false);
        }
    }

    const requestLocationPermission = async () => {
        try {
            if (!navigator.geolocation) {
                setPermissionError('Geolocation is not supported by your browser');
                return false;
            }

            // Check if permissions API is available (not available on iOS)
            if ('permissions' in navigator) {
                try {
                    const permissionStatus = await navigator.permissions.query({ name: 'geolocation' as PermissionName });

                    if (permissionStatus.state === 'granted') {
                        setLocationGranted(true);
                        setPermissionError('');
                        return true;
                    } else if (permissionStatus.state === 'denied') {
                        setShowManualInstructions(true);
                        setPermissionError('Location permission was denied. Please enable it in your browser/device settings.');
                        return false;
                    }
                } catch (err) {
                    console.log('Permissions API not fully supported, falling back to direct request');
                }
            }

            // Request location directly (works on all platforms)
            return new Promise((resolve) => {
                const timeoutId = setTimeout(() => {
                    console.log('Location request timed out');
                    if (isMobile) {
                        setShowManualInstructions(true);
                        setPermissionError('Location request timed out. Please enable location in your device settings and try again.');
                    }
                    resolve(false);
                }, 10000); // 10 second timeout

                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        clearTimeout(timeoutId);
                        console.log('Location granted:', position.coords);
                        setLocationGranted(true);
                        setPermissionError('');
                        resolve(true);
                    },
                    (error) => {
                        clearTimeout(timeoutId);
                        console.error('Location error:', error);

                        let errorMessage = 'Location permission denied.';

                        switch(error.code) {
                            case error.PERMISSION_DENIED:
                                setShowManualInstructions(true);
                                errorMessage = isMobile
                                    ? 'Location permission denied. Please enable it in your device settings.'
                                    : 'Location permission denied. Please enable it in your browser settings.';
                                break;
                            case error.POSITION_UNAVAILABLE:
                                errorMessage = 'Location information is unavailable. Please check your device settings.';
                                break;
                            case error.TIMEOUT:
                                errorMessage = 'Location request timed out. Please try again.';
                                break;
                        }

                        setPermissionError(errorMessage);
                        resolve(false);
                    },
                    {
                        enableHighAccuracy: true,
                        timeout: 10000,
                        maximumAge: 0
                    }
                );
            });
        } catch (err) {
            console.error('Error requesting location:', err);
            setPermissionError('Failed to request location permission');
            return false;
        }
    };

    const requestNotificationPermission = async () => {
        try {
            if (!('Notification' in window)) {
                setPermissionError('Notifications are not supported by your browser');
                return false;
            }

            // Check current permission state
            const currentPermission = Notification.permission;

            if (currentPermission === 'granted') {
                setNotificationGranted(true);
                setPermissionError('');
                return true;
            }

            if (currentPermission === 'denied') {
                setShowManualInstructions(true);
                setPermissionError(isMobile
                    ? 'Notification permission was denied. Please enable it in your device settings.'
                    : 'Notification permission was denied. Please enable it in your browser settings.');
                return false;
            }

            // Request notification permission
            const permission = await Notification.requestPermission();

            if (permission === 'granted') {
                setNotificationGranted(true);
                setPermissionError('');
                return true;
            } else {
                setShowManualInstructions(true);
                setPermissionError(isMobile
                    ? 'Notification permission denied. Please enable it in your device settings.'
                    : 'Notification permission denied. Please enable it in your browser settings.');
                return false;
            }
        } catch (err) {
            console.error('Error requesting notification:', err);
            setPermissionError('Failed to request notification permission');
            return false;
        }
    };

    const handleEnablePermissions = async () => {
        setLoading(true);
        setPermissionError('');
        setShowManualInstructions(false);

        const locationResult = await requestLocationPermission();
        const notificationResult = await requestNotificationPermission();

        setLoading(false);

        if (!locationResult || !notificationResult) {
            if (!locationResult && !notificationResult) {
                setPermissionError('Both location and notifications must be enabled to continue');
            } else if (!locationResult) {
                setPermissionError('Location must be enabled to continue');
            } else {
                setPermissionError('Notifications must be enabled to continue');
            }
        }
    };



// Update the handleCompleteSignup function
    async function handleCompleteSignup() {
        if (!locationGranted || !notificationGranted) {
            toast.error("Both location and notifications must be enabled to continue");
            setPermissionError("Both location and notifications must be enabled to continue");
            return;
        }

        try {
            setLoading(true);

            // Capture current location coordinates.
            // Let the GPS converge and keep the most accurate reading, so we
            // don't store an early coarse Wi-Fi/IP fix that can be km off.
            toast.info("Getting your location...");
            // Reject a fix worse than 5km — that's a Wi-Fi/cell/IP estimate that
            // can be many km off, which would break nearby-provider matching. The
            // user is asked to retry (move to an open area) rather than silently
            // storing a wildly wrong coordinate.
            const best = await getAccuratePosition({ desiredAccuracyM: 50, timeoutMs: 15000, maxAcceptableM: 5000 });

            const locationData: LocationData = {
                latitude: best.latitude,
                longitude: best.longitude,
                accuracy: best.accuracy
            };

            // Get the current user (already authenticated via phone)
            const user = auth.currentUser;
            if (!user) {
                throw new Error("No authenticated user found");
            }

            // Link email/password credentials to the phone account
            toast.info("Linking email and password to your account...");
            const credential = EmailAuthProvider.credential(
                formData.email,
                formData.password
            );

            await linkWithCredential(user, credential);

            // phone_number is already a validated E.164 string from PhoneInput
            const phoneNumber = formData.phone_number;

            // Create user collections in Firestore with location
            toast.info("Setting up your account...");
            const createCollections = httpsCallable(functions, 'createUserCollections');
            await createCollections({
                firstName: formData.first_name,
                lastName: formData.last_name,
                email: formData.email,
                phoneNumber: phoneNumber,
                gender: formData.gender || null,
                referralCode: formData.referral_code || null,
                location: locationData,
                locationEnabled: locationGranted,
                notificationsEnabled: notificationGranted,
                role: "client"
            });

            toast.success("Account created successfully! Welcome to Easy Buka 🎉");

            // Close permissions modal
            setShowPermissionsModal(false);

            // Navigate to dashboard
            setTimeout(() => {
                navigate("/dashboard", { replace: true });
            }, 1500);

        } catch (e: any) {
            console.error("Error completing signup:", e);

            // Handle location-specific errors
            if (e instanceof GeolocationPositionError) {
                toast.error("Failed to get your location. Please ensure location services are enabled.");
                setPermissionError("Failed to get your location. Please try again.");
                return;
            }

            // Handle specific auth errors
            if (e.code === 'auth/email-already-in-use') {
                toast.error("This email is already registered. Please use a different email or sign in.");
            } else if (e.code === 'auth/weak-password') {
                toast.error("Password is too weak. Please use a stronger password.");
            } else if (e.code === 'auth/invalid-email') {
                toast.error("Invalid email address.");
            } else if (e.code === 'auth/provider-already-linked') {
                toast.error("This email is already linked to another account.");
            } else if (e.code === 'functions/unauthenticated') {
                toast.error("Authentication error. Please try signing up again.");
            } else if (e.code === 'functions/already-exists') {
                toast.error("An account already exists for this phone number. Please sign in instead.");
            } else if (e.code === 'functions/failed-precondition') {
                toast.error("Please ensure location and notifications are enabled.");
            } else if (e.code === 'functions/invalid-argument') {
                toast.error("Invalid location data. Please try again.");
            } else {
                toast.error(e.message || "Failed to complete registration");
            }
        } finally {
            setLoading(false);
        }
    }
    return (
        <>
            <div className={'h-screen flex-row flex w-full relative overflow-hidden px-2'}>
                <div className={'flex-col flex flex-1 h-full overflow-y-auto scrollbar-hide py-4 px-4 justify-between'}>
                    <div className={'flex-1 flex flex-col justify-center'}>
                        <Form {...form}>
                            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 rounded-lg w-full lg:w-[400px]">
                                <h1 className={'font-semibold text-gray-700 text-start text-2xl'}>Sign up</h1>
                                <h2 className={'mb-10 text-start'}>Sign up to provide your services.</h2>

                                {/* First Name */}
                                <FormField
                                    disabled={loading}
                                    control={form.control}
                                    name={'first_name'}
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>First Name</FormLabel>
                                            <FormControl>
                                                <Input placeholder="Input first name" {...field}
                                                       icon={<FaRegUser />} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />

                                {/* Last Name */}
                                <FormField
                                    disabled={loading}
                                    control={form.control}
                                    name={'last_name'}
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Last Name</FormLabel>
                                            <FormControl>
                                                <Input placeholder="Input last name" {...field}
                                                       icon={<FaRegUser />} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />

                                {/* Email */}
                                <FormField
                                    disabled={loading}
                                    control={form.control}
                                    name={'email'}
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Email</FormLabel>
                                            <FormControl>
                                                <Input placeholder="Input email" {...field}
                                                       icon={<FaEnvelope />}
                                                       type={'email'} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />

                                {/* Gender */}
                                <FormField
                                    disabled={loading}
                                    control={form.control}
                                    name={'gender'}
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormControl>
                                                <>
                                                    <Label className={'mb-4'}>Gender</Label>
                                                    <RadioGroup defaultValue=" " className={'flex'}
                                                                onValueChange={field.onChange}
                                                                value={field.value}>
                                                        <div className="flex items-center space-x-2">
                                                            <RadioGroupItem value="Male" id="Male" />
                                                            <Label>Male</Label>
                                                        </div>
                                                        <div className="flex items-center space-x-2">
                                                            <RadioGroupItem value="Female" id="Female" />
                                                            <Label>Female</Label>
                                                        </div>
                                                    </RadioGroup>
                                                </>
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />

                                {/* Phone Number */}
                                <FormField
                                    disabled={loading}
                                    control={form.control}
                                    name={'phone_number'}
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Phone Number</FormLabel>
                                            <FormControl>
                                                <PhoneInput
                                                    international
                                                    defaultCountry="NG"
                                                    disabled={loading}
                                                    placeholder="Enter phone number"
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                    className="phone-input flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs outline-none"
                                                />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />

                                {/* Password */}
                                <FormField
                                    disabled={loading}
                                    control={form.control}
                                    name="password"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Password</FormLabel>
                                            <FormControl>
                                                <Input placeholder="******" {...field}
                                                       icon={<FaEyeSlash />}
                                                       type={'password'} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />

                                {/* Confirm Password */}
                                <FormField
                                    disabled={loading}
                                    control={form.control}
                                    name="confirm_password"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Confirm Password</FormLabel>
                                            <FormControl>
                                                <Input placeholder="*****" {...field}
                                                       icon={<FaEyeSlash />}
                                                       type={'password'} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />

                                {/* Referral Code */}
                                <FormField
                                    disabled={loading}
                                    control={form.control}
                                    name="referral_code"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Referral Code (Optional)</FormLabel>
                                            <FormControl>
                                                <Input placeholder="Input referral code" {...field} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />

                                {/* Invisible reCAPTCHA Container */}
                                <div id="recaptcha-container"></div>

                                <Button type="submit"
                                        variant={'default'}
                                        className={'bg-[#FFDB58] w-full cursor-pointer hover:bg-[#ffd13d]'}
                                        disabled={loading}>
                                    {loading ? 'Sending OTP...' : "Sign up"}
                                </Button>
                            </form>
                        </Form>
                    </div>

                    <div className={'flex justify-start mt-4'}>
                        <h2>Already have an account? <Link to={'/'} className={'text-[#FFDB58] font-bold cursor-pointer'}>Login</Link></h2>
                    </div>
                </div>

                {/* Picture */}
                <div className={'h-full overflow-hidden hidden lg:block flex-1'}>
                    <img src={'https://placehold.co/600x900'} alt={'img'}
                         className={'object-cover w-full h-full'} />
                </div>
            </div>

            {/* OTP Verification Modal */}
            <Dialog open={showOTPModal} onOpenChange={setShowOTPModal}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>Verify OTP</DialogTitle>
                        <DialogDescription>
                            Enter the 6-digit code sent to your phone number
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="space-y-2">
                            <Label htmlFor="otp">OTP Code</Label>
                            <Input
                                id="otp"
                                placeholder="Enter 6-digit OTP"
                                value={otp}
                                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                maxLength={6}
                                disabled={loading}
                                className="text-center text-2xl tracking-widest"
                            />
                        </div>
                    </div>
                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                                setShowOTPModal(false);
                                setOtp("");
                            }}
                            disabled={loading}
                        >
                            Close
                        </Button>
                        <Button
                            type="button"
                            onClick={verifyOTP}
                            className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-800"
                            disabled={loading || otp.length < 6}
                        >
                            {loading ? 'Verifying...' : 'Verify'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Permissions Modal */}
            <Dialog open={showPermissionsModal} onOpenChange={() => {
                if (!loading) {
                    toast.error("You must enable location and notifications to continue");
                }
            }}>
                <DialogContent className="sm:max-w-[500px]" onInteractOutside={(e) => e.preventDefault()}>
                    <DialogHeader>
                        <DialogTitle className="text-2xl">Enable Required Permissions</DialogTitle>
                        <DialogDescription>
                            To use Easy Buka, you must enable location and notifications
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-4">
                        {/* Location Permission */}
                        <div className={`border rounded-lg p-4 transition-all ${locationGranted ? 'border-green-500 bg-green-50' : 'border-gray-200'}`}>
                            <div className="flex items-start gap-3">
                                <div className={`p-2 rounded-full ${locationGranted ? 'bg-green-500' : 'bg-[#FFDB58]'}`}>
                                    <MapPin className={`w-6 h-6 ${locationGranted ? 'text-white' : 'text-gray-700'}`} />
                                </div>
                                <div className="flex-1">
                                    <h3 className="font-semibold text-gray-800 mb-1">Location Services</h3>
                                    <p className="text-sm text-gray-600">
                                        We need your location to show you nearby services and field experts
                                    </p>
                                    {locationGranted && (
                                        <p className="text-sm text-green-600 mt-2 font-medium">✓ Enabled</p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Notification Permission */}
                        <div className={`border rounded-lg p-4 transition-all ${notificationGranted ? 'border-green-500 bg-green-50' : 'border-gray-200'}`}>
                            <div className="flex items-start gap-3">
                                <div className={`p-2 rounded-full ${notificationGranted ? 'bg-green-500' : 'bg-[#FFDB58]'}`}>
                                    <Bell className={`w-6 h-6 ${notificationGranted ? 'text-white' : 'text-gray-700'}`} />
                                </div>
                                <div className="flex-1">
                                    <h3 className="font-semibold text-gray-800 mb-1">Notifications</h3>
                                    <p className="text-sm text-gray-600">
                                        Stay updated with booking confirmations, messages, and important updates
                                    </p>
                                    {notificationGranted && (
                                        <p className="text-sm text-green-600 mt-2 font-medium">✓ Enabled</p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Manual Instructions for Mobile */}
                        {showManualInstructions && (
                            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                                <div className="flex items-start gap-2">
                                    <AlertCircle className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0" />
                                    <div className="flex-1">
                                        <h4 className="font-semibold text-blue-900 mb-2">Manual Permission Settings</h4>

                                        {isIOS ? (
                                            <div className="text-sm text-blue-800 space-y-2">
                                                <p className="font-medium">For iPhone/iPad:</p>
                                                <ol className="list-decimal list-inside space-y-1 ml-2">
                                                    <li>Open <strong>Settings</strong> app</li>
                                                    <li>Scroll down and tap <strong>Safari</strong> (or your browser)</li>
                                                    <li>Tap <strong>Location</strong> → Select <strong>Allow</strong></li>
                                                    <li>Go back and ensure <strong>Notifications</strong> are enabled</li>
                                                    <li>Return to this page and tap "Enable Permissions" again</li>
                                                </ol>
                                            </div>
                                        ) : isMobile ? (
                                            <div className="text-sm text-blue-800 space-y-2">
                                                <p className="font-medium">For Android:</p>
                                                <ol className="list-decimal list-inside space-y-1 ml-2">
                                                    <li>Open <strong>Settings</strong> → <strong>Apps</strong></li>
                                                    <li>Find your browser (Chrome, Firefox, etc.)</li>
                                                    <li>Tap <strong>Permissions</strong></li>
                                                    <li>Enable <strong>Location</strong> and <strong>Notifications</strong></li>
                                                    <li>Return to this page and tap "Enable Permissions" again</li>
                                                </ol>
                                            </div>
                                        ) : (
                                            <div className="text-sm text-blue-800 space-y-2">
                                                <p className="font-medium">For Desktop Browser:</p>
                                                <ol className="list-decimal list-inside space-y-1 ml-2">
                                                    <li>Click the lock/info icon in the address bar</li>
                                                    <li>Select <strong>Site settings</strong> or <strong>Permissions</strong></li>
                                                    <li>Enable <strong>Location</strong> and <strong>Notifications</strong></li>
                                                    <li>Refresh the page and try again</li>
                                                </ol>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {permissionError && (
                            <div className="bg-red-50 border border-red-200 rounded-lg p-3">
                                <p className="text-sm text-red-600">{permissionError}</p>
                            </div>
                        )}
                    </div>

                    <DialogFooter className="gap-2 sm:gap-0">
                        {(!locationGranted || !notificationGranted) && (
                            <Button
                                type="button"
                                onClick={handleEnablePermissions}
                                disabled={loading}
                                className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-800"
                            >
                                {loading ? 'Requesting Permissions...' : 'Enable Permissions'}
                            </Button>
                        )}

                        {locationGranted && notificationGranted && (
                            <Button
                                type="button"
                                onClick={handleCompleteSignup}
                                disabled={loading}
                                className="w-full bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-800"
                            >
                                {loading ? 'Creating Account...' : 'Continue to Dashboard'}
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}

export default SignUpPage;