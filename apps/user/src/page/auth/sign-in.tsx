import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { FaEnvelope, FaEye } from "react-icons/fa6";
import { Button } from "../../components/ui/button.tsx"
import { useNavigate, useLocation, Link } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import {calculateDistance} from "@/lib/utils.ts";
import {getAccuratePosition} from "@/lib/geolocation.ts";
import type {UserProps , User} from "../../../interfaces/interfaces.ts";
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormMessage,
    FormLabel
} from "../../components/ui/form"
import { Input } from "../../components/ui/input"
import { toast } from "sonner";
import { useState, useEffect } from "react";
import { auth, db } from "@/config/firebase.ts";
import {
    signInWithEmailAndPassword,
    signOut,
    setPersistence,
    browserLocalPersistence,
    browserSessionPersistence,
} from "firebase/auth";
import { doc, getDoc, updateDoc , GeoPoint } from "firebase/firestore";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { MapPin, Bell, AlertCircle } from "lucide-react";

const formSchema = z.object({
    email: z.string().email({
        message: "Please enter a valid email address.",
    }),
    password: z.string().min(6, {
        message: "Password must be at least 6 characters.",
    }),
})

 function SignInPage() {
    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            email: "",
            password: ""
        },
    })

    const [loading, setLoading] = useState(false);
    const [showPermissionsModal, setShowPermissionsModal] = useState(false);
    const [locationGranted, setLocationGranted] = useState(false);
    const [notificationGranted, setNotificationGranted] = useState(false);
    const [permissionError, setPermissionError] = useState("");
    const [isMobile, setIsMobile] = useState(false);
    const [isIOS, setIsIOS] = useState(false);
    const [showManualInstructions, setShowManualInstructions] = useState(false);
    const [, setUserEmail] = useState("");
    // Firebase defaults to local persistence, so unchecking this is the only
    // way "keep me signed in" actually does anything: it downgrades to
    // session-only persistence (signed out when the browser closes).
    const [keepSignedIn, setKeepSignedIn] = useState(true);
    const navigate = useNavigate();
    const location = useLocation();

    // If a protected route bounced the user here, send them back afterwards.
    const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || "/dashboard";

    // Detect device type on mount
    useEffect(() => {
        const userAgent = navigator.userAgent || navigator.vendor || (window as any).opera;
        const mobile = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(userAgent.toLowerCase());
        const ios = /iPad|iPhone|iPod/.test(userAgent) && !(window as any).MSStream;

        setIsMobile(mobile);
        setIsIOS(ios);
    }, []);

    // Check current browser permissions status
    const checkCurrentPermissions = async () => {
        let hasLocation = false;
        let hasNotification = false;

        // Check location permission
        try {
            if (navigator.geolocation) {
                // Try Permissions API first (not available on iOS)
                if ('permissions' in navigator) {
                    try {
                        const locationPermission = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
                        hasLocation = locationPermission.state === 'granted';
                    } catch (err: any) {
                        console.log('Permissions API not supported, will check via getCurrentPosition');
                    }
                }

                // For iOS or if Permissions API not available, try to get position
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
            console.error('Error checking location permission:', err);
        }

        // Check notification permission
        try {
            if ('Notification' in window) {
                hasNotification = Notification.permission === 'granted';
                setNotificationGranted(hasNotification);
            }
        } catch (err) {
            console.error('Error checking notification permission:', err);
        }

        return { hasLocation, hasNotification };
    };

    async function onSubmit(values: z.infer<typeof formSchema>) {
        try {
            setLoading(true);
            toast.info("Signing in...");

            // Must be set before signInWithEmailAndPassword — it governs how
            // the resulting session is persisted, not the sign-in call itself.
            await setPersistence(
                auth,
                keepSignedIn ? browserLocalPersistence : browserSessionPersistence
            );

            // Sign in with email and password
            const userCredential: UserProps = await signInWithEmailAndPassword(
                auth,
                values.email,
                values.password
            );

            const user: User = userCredential.user;

            // Check if user exists and has uid
            if (!user || !user.uid) {
                toast.error("Authentication failed. Please try again.");
                await signOut(auth);
                return;
            }

            // Fetch user document from Firestore to check role
            const userDocRef = doc(db, "users", user.uid);
            const userDocSnap = await getDoc(userDocRef);

            if (!userDocSnap.exists()) {
                toast.error("You are not a service provider.");
                await signOut(auth);
                return;
            }

            const userData = userDocSnap.data();

            // Check if user role is provider
            if (userData?.role !== 'client') {
                toast.error("You are not a service provider.");
                await signOut(auth);
                return;
            }

            setUserEmail(values.email);

            // Check ACTUAL current browser permissions
            const { hasLocation, hasNotification } = await checkCurrentPermissions();

            if (hasLocation && hasNotification) {
                // User has both permissions enabled in browser right now
                // Update database to reflect current status
                await updateDoc(doc(db, "users", user.uid), {
                    locationEnabled: true,
                    notificationsEnabled: true,
                    lastSignIn: new Date().toISOString()
                });

                toast.success("Signed in successfully!");
                setTimeout(() => {
                    navigate(from, { replace: true });
                }, 1000);
            } else {
                // User needs to enable permissions NOW
                toast.warning("Please enable location and notifications to continue");
                setShowPermissionsModal(true);
            }

        } catch (e: any) {
            console.error("Sign in error:", e);

            // Handle specific errors
            if (e.code === 'auth/user-not-found') {
                toast.error("No account found with this email. Please sign up first.");
            } else if (e.code === 'auth/wrong-password') {
                toast.error("Incorrect password. Please try again.");
            } else if (e.code === 'auth/invalid-email') {
                toast.error("Invalid email address format.");
            } else if (e.code === 'auth/user-disabled') {
                toast.error("This account has been disabled. Please contact support.");
            } else if (e.code === 'auth/too-many-requests') {
                toast.error("Too many failed attempts. Please try again later.");
            } else if (e.code === 'auth/invalid-credential') {
                toast.error("Invalid email or password. Please check your credentials.");
            } else {
                toast.error(e.message || "Failed to sign in. Please try again.");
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
                } catch (err:any) {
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



    const handleContinueToDashboard = async () => {
        if (!locationGranted || !notificationGranted) {
            toast.error("Both location and notifications must be enabled to continue");
            setPermissionError("Both location and notifications must be enabled to continue");
            return;
        }

        try {
            setLoading(true);

            const user = auth.currentUser;
            if (!user) {
                throw new Error("No authenticated user found");
            }

            // Get current location.
            // Let the GPS converge and keep the most accurate reading, so we
            // don't store an early coarse Wi-Fi/IP fix that can be km off.
            toast.info("Checking your location...");
            // Reject a fix worse than 5km — that's a Wi-Fi/cell/IP estimate that
            // can be many km off, which would break nearby-provider matching. The
            // user is asked to retry (move to an open area) rather than silently
            // storing a wildly wrong coordinate.
            const best = await getAccuratePosition({ desiredAccuracyM: 50, timeoutMs: 15000, maxAcceptableM: 5000 });

            const currentLat = best.latitude;
            const currentLng = best.longitude;
            const accuracy = best.accuracy;

            // Fetch user's stored location
            const userDocRef = doc(db, "users", user.uid);
            const userDocSnap = await getDoc(userDocRef);

            if (!userDocSnap.exists()) {
                throw new Error("User document not found");
            }

            const userData = userDocSnap.data();
            const storedLocation = userData?.location;

            let shouldUpdate = false;
            const SIGNIFICANT_DISTANCE = 100;

            if (!storedLocation) {
                // No stored location, definitely update
                shouldUpdate = true;
                console.log("No stored location found, will update");
            } else {
                // Calculate distance from stored location
                const storedLat = storedLocation.latitude;
                const storedLng = storedLocation.longitude;
                const distance = calculateDistance(currentLat, currentLng, storedLat, storedLng);

                console.log(`Distance from stored location: ${distance.toFixed(2)} meters`);

                if (distance > SIGNIFICANT_DISTANCE) {
                    shouldUpdate = true;
                    toast.info(`Location changed by ${Math.round(distance)}m, updating...`);
                } else {
                    console.log("Location hasn't changed significantly, skipping update");
                }
            }

            // Update if needed
            if (shouldUpdate) {
                await updateDoc(userDocRef, {
                    location: new GeoPoint(currentLat, currentLng),
                    locationAccuracy: accuracy,
                    locationUpdatedAt: new Date().toISOString(),
                    locationEnabled: locationGranted,
                    notificationsEnabled: notificationGranted,
                    lastSignIn: new Date().toISOString()
                });

                // Update activeProviders if provider
                if (userData?.role === 'provider') {
                    await updateDoc(doc(db, "activeProviders", user.uid), {
                        location: new GeoPoint(currentLat, currentLng),
                        isOnline: true,
                        locationUpdatedAt: new Date().toISOString(),
                        lastSignIn: new Date().toISOString()
                    });
                }

                toast.success("Location updated! Welcome back 🎉");
            } else {
                await updateDoc(userDocRef, {
                    locationEnabled: locationGranted,
                    notificationsEnabled: notificationGranted,
                    lastSignIn: new Date().toISOString()
                });

                if (userData?.role === 'provider') {
                    await updateDoc(doc(db, "activeProviders", user.uid), {
                        isOnline: true,
                        lastSignIn: new Date().toISOString()
                    });
                }

                toast.success("Welcome back! 🎉");
            }

            setShowPermissionsModal(false);

            setTimeout(() => {
                navigate(from, { replace: true });
            }, 1000);

        } catch (e: any) {
            console.error("Error updating location:", e);

            if (e instanceof GeolocationPositionError) {
                toast.error("Failed to get your current location. Please ensure location services are enabled.");
                setPermissionError("Failed to get location. Please try again.");
                return;
            }

            toast.error(e.message || "Failed to update location");
        } finally {
            setLoading(false);
        }
    };

    const handleCancelPermissions = async () => {
        try {
            // Sign out the user if they refuse to grant permissions
            await signOut(auth);
            setShowPermissionsModal(false);
            setLocationGranted(false);
            setNotificationGranted(false);
            setPermissionError("");
            setShowManualInstructions(false);
            toast.info("You must enable location and notifications to use the app");
        } catch (e: any) {
            console.error("Error signing out:", e);
        }
    };

    return (
        <>
            <div className={'h-screen flex-row flex p-2 w-full relative'}>
                <div className={'flex-col flex gap-2 flex-1'}>
                    <Form {...form}>
                        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-10 rounded-lg w-full lg:w-[400px]">
                            <h1 className={'font-semibold text-gray-700 text-start text-2xl mb-20'}>Sign in</h1>

                            <FormField
                                disabled={loading}
                                control={form.control}
                                name={'email'}
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Email</FormLabel>
                                        <FormControl>
                                            <Input
                                                placeholder="Email"
                                                {...field}
                                                icon={<FaEnvelope />}
                                                type={'email'}
                                            />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <FormField
                                disabled={loading}
                                control={form.control}
                                name="password"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Password</FormLabel>
                                        <FormControl>
                                            <Input
                                                placeholder="*****"
                                                {...field}
                                                icon={<FaEye />}
                                                type={'password'}
                                            />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <div className="flex justify-end">
                                <Button
                                    variant={'link'}
                                    className={'cursor-pointer'}
                                    onClick={() => navigate('/forgot-password')}
                                    type="button"
                                >
                                    forgot password?
                                </Button>
                            </div>

                            <Button
                                type="submit"
                                variant={'default'}
                                className={'bg-[#FFDB58] w-full cursor-pointer hover:bg-[#ffd13d]'}
                                disabled={loading}
                            >
                                {loading ? 'loading...' : "Login"}
                            </Button>
                        </form>
                    </Form>

                    <div className="flex items-center gap-3">
                        <Checkbox
                            id="keep-signed-in"
                            className={'border-gray-300'}
                            checked={keepSignedIn}
                            onCheckedChange={(checked) => setKeepSignedIn(checked === true)}
                        />
                        <Label htmlFor="keep-signed-in">Keep me signed in?</Label>
                    </div>

                    <div className={'absolute bottom-10'}>
                        <h2>
                            Don't have an account{' '}
                            <Link to={'/sign-up'} className={'text-[#FFDB58] font-bold cursor-pointer'}>
                                Sign up
                            </Link>
                        </h2>
                    </div>
                </div>

                {/* Picture */}
                <div className={'h-screen overflow-hidden hidden lg:block'}>
                    <img
                        src={'https://placehold.co/600x700'}
                        alt={'img'}
                        className={'object-fit'}
                    />
                </div>
            </div>

            {/* Permissions Modal */}
            <Dialog
                open={showPermissionsModal}
                onOpenChange={(open) => {
                    if (!open && !loading) {
                        handleCancelPermissions();
                    }
                }}
            >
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
                        <Button
                            type="button"
                            variant="outline"
                            onClick={handleCancelPermissions}
                            disabled={loading}
                        >
                            Cancel
                        </Button>

                        {(!locationGranted || !notificationGranted) && (
                            <Button
                                type="button"
                                onClick={handleEnablePermissions}
                                disabled={loading}
                                className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-800"
                            >
                                {loading ? 'Requesting Permissions...' : 'Enable Permissions'}
                            </Button>
                        )}

                        {locationGranted && notificationGranted && (
                            <Button
                                type="button"
                                onClick={handleContinueToDashboard}
                                disabled={loading}
                                className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-800"
                            >
                                {loading ? 'Updating...' : 'Continue to Dashboard'}
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}

export default SignInPage;