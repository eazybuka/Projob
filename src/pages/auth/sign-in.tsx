import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { FaEnvelope, FaEye } from "react-icons/fa6";
import { Button } from "../../components/ui/button.tsx"
import { useNavigate, Link } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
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
import { useState } from "react";
import { auth, db } from "@/config/firebase.ts";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, updateDoc } from "firebase/firestore";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { MapPin, Bell } from "lucide-react";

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
    const [, setUserEmail] = useState("");
    const navigate = useNavigate();

    // Check current browser permissions status
    const checkCurrentPermissions = async () => {
        let hasLocation = false;
        let hasNotification = false;

        // Check location permission
        try {
            if (navigator.geolocation && navigator.permissions) {
                const locationPermission = await navigator.permissions.query({ name: 'geolocation' });
                hasLocation = locationPermission.state === 'granted';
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

            // Sign in with email and password
            const userCredential = await signInWithEmailAndPassword(
                auth,
                values.email,
                values.password
            );

            const user = userCredential.user;
            setUserEmail(values.email);

            // Check ACTUAL current browser permissions (not database)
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
                    navigate("/dashboard", { replace: true });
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

            return new Promise((resolve) => {
                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        console.log('Location granted:', position.coords);
                        setLocationGranted(true);
                        setPermissionError('');
                        resolve(true);
                    },
                    (error) => {
                        console.error('Location error:', error);
                        setPermissionError('Location permission denied. Please enable it in your browser settings.');
                        resolve(false);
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

            const permission = await Notification.requestPermission();

            if (permission === 'granted') {
                setNotificationGranted(true);
                setPermissionError('');
                return true;
            } else {
                setPermissionError('Notification permission denied. Please enable it in your browser settings.');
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

        const locationResult = await requestLocationPermission();
        const notificationResult = await requestNotificationPermission();

        setLoading(false);

        if (!locationResult || !notificationResult) {
            setPermissionError('Both location and notifications must be enabled to continue');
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

            // Update user document with current permission status
            await updateDoc(doc(db, "users", user.uid), {
                locationEnabled: locationGranted,
                notificationsEnabled: notificationGranted,
                lastSignIn: new Date().toISOString()
            });

            toast.success("Permissions updated! Welcome back 🎉");

            // Close permissions modal
            setShowPermissionsModal(false);

            // Navigate to dashboard
            setTimeout(() => {
                navigate("/dashboard", { replace: true });
            }, 1000);

        } catch (e: any) {
            console.error("Error updating permissions:", e);
            toast.error(e.message || "Failed to update permissions");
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
                        <Checkbox className={'border-gray-300'} />
                        <Label htmlFor="terms">Keep me signed in?</Label>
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