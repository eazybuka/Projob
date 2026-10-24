import { useState, useEffect, useMemo } from 'react';
import { Input } from "@/components/ui/input.tsx";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useNavigate, useSearchParams } from "react-router-dom";
import { db, functions } from "@/config/firebase.ts";
import { doc, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
    totalDurationMinutes,
    latestStartMinutes,
    earliestStartMinutes,
    minutesToTimeStr,
    timeStrToMinutes,
    validateBookingTime,
    DAY_START_MIN,
} from "@/lib/curfew.ts";
import { useAuth } from "@/context/auth-context";
import { useOfflineSync } from "@/hooks/use-offline-sync";
import { callOfflineAware, isOfflineQueuedResult } from "@/lib/offline-callable";
import { toast } from "sonner";
import { z } from "zod";
import { fieldErrors, nigerianPhone } from "@/lib/validation";

const bookingSchema = z.object({
    preferredDate: z.string().min(1, "Choose a preferred date"),
    preferredTime: z.string().min(1, "Choose a preferred time"),
    address: z.string().trim().min(5, "Enter the service address (at least 5 characters)").max(200, "Address must be at most 200 characters"),
    phone: nigerianPhone,
    promoCode: z.string().trim().max(30, "Promo codes are at most 30 characters"),
    additionalNotes: z.string().trim().max(1000, "Notes must be at most 1,000 characters"),
});
import { Card, CardContent } from "@/components/ui/card";
import {
    AlertCircle,
    MapPin,
    Calendar,
    Clock,
    Phone,
    FileText,
    Tag,
    ArrowLeft,
    CheckCircle2,
    ShieldCheck,
    Lock,
    Check,
} from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { LocationPicker, type PickedLocation } from "@/components/location-picker.tsx";
import { Badge } from "@/components/ui/badge";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { MiniSpinner } from "@/components/ui/mini-spinner";

interface CartItem {
    id: string;
    serviceId: string;
    serviceName: string;
    subcategoryId: string;
    subcategoryName: string;
    subServiceId: string;
    subServiceName: string;
    price: number;
    duration: string;
    description?: string;
}

interface UserData {
    name?: string;
    fullName?: string;
    email?: string;
    profileImage?: string;
    phoneNumber?: string;
    phone?: string;
    location?: { latitude: number; longitude: number; address?: string };
}

function BookServicePage() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const { queueCallable } = useOfflineSync();

    const [cartItems, setCartItems] = useState<CartItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    // Form data
    const [preferredDate, setPreferredDate] = useState('');
    const [preferredTime, setPreferredTime] = useState('');
    const [address, setAddress] = useState('');
    const [phone, setPhone] = useState('');
    const [additionalNotes, setAdditionalNotes] = useState('');
    const [promoCode, setPromoCode] = useState('');

    // User location and data
    const [userLocation, setUserLocation] = useState<{
        latitude: number;
        longitude: number;
        address?: string;
    } | null>(null);
    const [userData, setUserData] = useState<UserData | null>(null);

    // Fetch user's location and data from Firestore
    useEffect(() => {
        if (user?.uid) {
            fetchUserData();
        }
    }, [user]);

    const fetchUserData = async () => {
        try {
            if (!user?.uid) return;

            const userDoc = await getDoc(doc(db, 'users', user.uid));
            if (userDoc.exists()) {
                const data = userDoc.data();
                setUserData(data);

                // Set user location if available
                if (data.location?.latitude && data.location?.longitude) {
                    setUserLocation({
                        latitude: data.location.latitude,
                        longitude: data.location.longitude,
                        address: data.location.address || ''
                    });

                    // Pre-fill address if available
                    if (data.location.address) {
                        setAddress(data.location.address);
                    }
                }

                // Pre-fill phone if available
                if (data.phoneNumber || data.phone) {
                    setPhone(data.phoneNumber || data.phone);
                }
            }
        } catch (error) {
            console.error('Error fetching user data:', error);
            toast.error('Failed to load user data');
        }
    };

    // Confirmed pin from the map — this feeds provider distance matching
    const handleLocationChange = (loc: PickedLocation) => {
        setUserLocation({
            latitude: loc.latitude,
            longitude: loc.longitude,
            address: loc.address,
        });
        if (loc.address) setAddress(loc.address);
    };

    // Fetch cart items
    useEffect(() => {
        const cartIds = searchParams.get('cartIds')?.split(',') || [];
        if (cartIds.length === 0) {
            toast.error('No services selected');
            navigate('/services');
            return;
        }
        fetchCartItems(cartIds);
    }, [searchParams]);

    const fetchCartItems = async (cartIds: string[]) => {
        try {
            const items: CartItem[] = [];
            for (const id of cartIds) {
                const docRef = doc(db, 'cart', id);
                const docSnap = await getDoc(docRef);
                if (docSnap.exists()) {
                    const data = docSnap.data();

                    // Validate that cart item has required IDs
                    if (!data.serviceId || !data.subcategoryId || !data.subServiceId) {
                        console.warn('Cart item missing IDs:', id, data);
                        toast.warning('Some cart items are outdated. Please re-add them to cart.');
                        continue;
                    }

                    items.push({
                        id: docSnap.id,
                        ...data,
                        serviceId: data.serviceId || '',
                        subcategoryId: data.subcategoryId || '',
                        subServiceId: data.subServiceId || ''
                    } as CartItem);
                }
            }

            if (items.length === 0) {
                toast.error('No valid cart items found. Please add services to cart again.');
                navigate('/services');
                return;
            }

            setCartItems(items);
        } catch (error) {
            console.error('Error fetching cart items:', error);
            toast.error('Failed to load cart items');
            navigate('/services');
        } finally {
            setLoading(false);
        }
    };

    const getTotalAmount = () => {
        return cartItems.reduce((sum, item) => sum + item.price, 0);
    };

    const getTotalDuration = () => {
        const totalMinutes = cartItems.reduce((sum, item) => {
            const duration = item.duration;
            let minutes = 0;

            if (duration.includes('h')) {
                const hours = parseInt(duration.split('h')[0]);
                minutes += hours * 60;
            }
            if (duration.includes('min')) {
                const mins = parseInt(duration.match(/(\d+)min/)?.[1] || '0');
                minutes += mins;
            }

            return sum + minutes;
        }, 0);

        const hours = Math.floor(totalMinutes / 60);
        const mins = totalMinutes % 60;
        return hours > 0 ? `${hours}h ${mins}min` : `${mins}min`;
    };

    // Curfew (10 PM to 6 AM): bookings run 6:00 AM to 10:00 PM, and the provider must
    // finish by 10:00 PM, so the latest allowed start is 22:00 minus total basket duration.
    const durationMin = useMemo(() => totalDurationMinutes(cartItems), [cartItems]);
    const latestStart = latestStartMinutes(durationMin);
    const fitsWindow = latestStart >= DAY_START_MIN;
    const timeMax = fitsWindow ? minutesToTimeStr(latestStart) : '22:00';
    const timeMin = minutesToTimeStr(earliestStartMinutes(preferredDate || ''));

    // Preset instruction chips helper
    const handleAddPresetNote = (preset: string) => {
        setAdditionalNotes((prev) => {
            if (!prev) return preset;
            if (prev.includes(preset)) return prev;
            return `${prev}, ${preset}`;
        });
    };

    const handleSubmitRequest = async () => {
        // Validation
        const parsed = bookingSchema.safeParse({ preferredDate, preferredTime, address, phone, promoCode, additionalNotes });
        if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            toast.error(parsed.error.issues[0]?.message || 'Please fill in all required fields');
            return;
        }
        setErrors({});

        if (!user?.uid) {
            toast.error('Please login to continue');
            return;
        }

        // Curfew guard (mirrored authoritatively in createServiceRequest Cloud Function)
        const curfew = validateBookingTime({
            dateStr: preferredDate,
            timeStr: preferredTime,
            durationMin,
            mode: 'finish-by',
        });
        if (!curfew.ok) {
            toast.error(curfew.reason);
            return;
        }

        // Location is required to match nearby providers
        if (!userLocation) {
            toast.error('Please set your service location on the map above to continue');
            return;
        }

        // Validate that cart items have service IDs
        const hasInvalidItems = cartItems.some(item =>
            !item.serviceId || !item.subcategoryId || !item.subServiceId
        );

        if (hasInvalidItems) {
            toast.error('Some cart items are missing service information. Please re-add them to cart.');
            return;
        }

        setSubmitting(true);

        try {
            const startMin = timeStrToMinutes(preferredTime);
            const requestPayload = {
                userName: userData?.name || userData?.fullName || user.displayName || 'User',
                userPhone: phone,
                userEmail: userData?.email || user.email || '',
                userProfileImage: userData?.profileImage || user.photoURL || '',
                userLocation: {
                    latitude: userLocation.latitude,
                    longitude: userLocation.longitude,
                    address: address
                },
                userAddress: address,
                cartIds: cartItems.map(item => item.id),
                services: cartItems.map(item => ({
                    serviceId: item.serviceId,
                    serviceName: item.serviceName,
                    subcategoryId: item.subcategoryId,
                    subcategoryName: item.subcategoryName,
                    subServiceId: item.subServiceId,
                    subServiceName: item.subServiceName,
                    price: item.price,
                    duration: item.duration,
                    description: item.description || ''
                })),
                totalAmount: getTotalAmount(),
                preferredDate: preferredDate,
                preferredTime: preferredTime,
                scheduledDurationMinutes: durationMin,
                scheduledEndTime: minutesToTimeStr(startMin + durationMin),
                additionalNotes: additionalNotes,
                promoCode: promoCode,
            };

            const result = await callOfflineAware<
                Record<string, unknown>,
                { success: boolean; requestId: string }
            >('createServiceRequest', requestPayload, queueCallable);

            if (isOfflineQueuedResult(result)) {
                toast.success('Offline Booking Saved!', {
                    description: 'You are currently offline. Your booking has been saved securely on your device and will submit automatically once you reconnect.',
                    duration: 6000,
                });
                setSubmitting(false);
                navigate('/order');
                return;
            }

            // Hand off to dedicated match result page
            navigate(`/services/match-result/${result.requestId}`);
        } catch (error) {
            console.error('BookService:', error);
            const message = error instanceof Error ? error.message : 'Failed to submit service request. Please try again.';
            toast.error(message);
            setSubmitting(false);
        }
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <BrandLoader size="md" message="Preparing booking checkout..." />
            </div>
        );
    }

    return (
        <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pb-24 lg:pb-16 pt-2">
            {/* Top Navigation & Breadcrumbs */}
            <div className="flex items-center justify-between py-3 mb-4">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate(-1)}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 transition-all shadow-2xs cursor-pointer group"
                        title="Go back"
                        aria-label="Go back"
                    >
                        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    </button>

                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/services" className="text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-900">
                                    Service
                                </BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage className="text-xs sm:text-sm font-bold text-slate-900">
                                    Book Service
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>
            </div>

            {/* Visual Checkout Funnel Stepper */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 mb-6 shadow-2xs">
                <div className="flex items-center justify-between max-w-3xl mx-auto">
                    {/* Step 1: Selected Services (Completed) */}
                    <div className="flex items-center gap-2">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs shadow-2xs shrink-0">
                            <Check className="w-4 h-4" />
                        </div>
                        <div className="hidden sm:block">
                            <p className="text-xs font-bold text-slate-900">1. Services Chosen</p>
                            <p className="text-[10px] text-slate-400">{cartItems.length} items in cart</p>
                        </div>
                    </div>

                    <div className="flex-1 h-0.5 mx-3 sm:mx-6 bg-emerald-200" />

                    {/* Step 2: Schedule & Pin (Active) */}
                    <div className="flex items-center gap-2">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center font-bold text-xs ring-4 ring-amber-100 shadow-2xs shrink-0">
                            2
                        </div>
                        <div className="hidden sm:block">
                            <p className="text-xs font-black text-amber-900">2. Schedule & Pin</p>
                            <p className="text-[10px] text-amber-700 font-medium">Date, time & location</p>
                        </div>
                    </div>

                    <div className="flex-1 h-0.5 mx-3 sm:mx-6 bg-slate-200" />

                    {/* Step 3: Match & Dispatch (Upcoming) */}
                    <div className="flex items-center gap-2 opacity-60">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center font-bold text-xs shrink-0">
                            3
                        </div>
                        <div className="hidden sm:block">
                            <p className="text-xs font-bold text-slate-600">3. Match Provider</p>
                            <p className="text-[10px] text-slate-400">Live GPS radar search</p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Booking Two-Column Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                {/* Left Column: Form Details (col-span-2) */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Location Picker Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6">
                            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                                <div className="flex items-start gap-3">
                                    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 mt-0.5 border border-amber-200/80">
                                        <MapPin className="w-5 h-5" />
                                    </div>
                                    <div>
                                        <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                            Confirm your service location
                                        </h3>
                                        <p className="text-xs text-slate-500 max-w-xl mt-0.5 leading-relaxed">
                                            Auto-location can be off by a lot. Drag the pin (or tap the map) to the exact
                                            spot the provider should come to — this is what we use to match nearby providers.
                                        </p>
                                    </div>
                                </div>

                                {userLocation ? (
                                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-semibold py-1 px-2.5">
                                        <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                                        Pin Confirmed
                                    </Badge>
                                ) : (
                                    <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-300 text-xs font-semibold py-1 px-2.5 animate-pulse">
                                        <AlertCircle className="w-3.5 h-3.5 mr-1 text-amber-600" />
                                        Action Needed
                                    </Badge>
                                )}
                            </div>

                            {/* Embedded Map Picker */}
                            <div className="rounded-xl overflow-hidden border border-slate-200 shadow-inner">
                                <LocationPicker
                                    value={userLocation}
                                    onChange={handleLocationChange}
                                    disabled={submitting}
                                />
                            </div>

                            {!userLocation && (
                                <p className="text-xs text-amber-700 mt-2.5 flex items-center gap-1.5 font-medium bg-amber-50 p-2.5 rounded-xl border border-amber-200">
                                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                                    Set your location on the map to continue.
                                </p>
                            )}
                        </CardContent>
                    </Card>

                    {/* Schedule & Curfew Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6 space-y-5">
                            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-200/80">
                                    <Calendar className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                        Schedule Appointment
                                    </h3>
                                    <p className="text-xs text-slate-500">
                                        Pick your convenient arrival window within standard working hours.
                                    </p>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-slate-700">Preferred Date *</Label>
                                    <Input
                                        type="date"
                                        value={preferredDate}
                                        onChange={(e) => setPreferredDate(e.target.value)}
                                        min={new Date().toISOString().split('T')[0]}
                                        disabled={submitting}
                                        className="h-11 rounded-xl border-slate-200 text-sm font-medium focus-visible:ring-amber-400 cursor-pointer"
                                    />
                                    {errors.preferredDate && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.preferredDate}</p>}
                                </div>

                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-slate-700">Preferred Time *</Label>
                                    <Input
                                        type="time"
                                        value={preferredTime}
                                        onChange={(e) => setPreferredTime(e.target.value)}
                                        max={timeMax}
                                        min={timeMin}
                                        disabled={submitting}
                                        className="h-11 rounded-xl border-slate-200 text-sm font-medium focus-visible:ring-amber-400 cursor-pointer"
                                    />
                                    {errors.preferredTime && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.preferredTime}</p>}
                                </div>
                            </div>

                            {/* Curfew Info Alert Box */}
                            <div className="rounded-xl p-3.5 text-xs bg-slate-50 border border-slate-200/80">
                                {fitsWindow ? (
                                    <div className="flex items-start gap-2.5 text-slate-600">
                                        <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                        <p className="leading-relaxed">
                                            Bookings run 6:00 AM to 10:00 PM. Latest start for these services is{' '}
                                            <span className="font-bold text-slate-900">{minutesToTimeStr(latestStart)}</span>{' '}
                                            so they finish by 10:00 PM.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="flex items-start gap-2.5 text-amber-800">
                                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                        <p className="leading-relaxed font-medium">
                                            These services are too long to fit the 6:00 AM to 10:00 PM window. Remove some or pick another day.
                                        </p>
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>

                    {/* Address & Contact Information */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6 space-y-4">
                            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-200/80">
                                    <FileText className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                        Address & Contact Information
                                    </h3>
                                    <p className="text-xs text-slate-500">
                                        The specialist will navigate to this address and call upon arrival.
                                    </p>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-xs font-bold text-slate-700">Service Address *</Label>
                                <Textarea
                                    value={address}
                                    onChange={(e) => setAddress(e.target.value)}
                                    placeholder="House/Apartment number, street name, landmark..."
                                    rows={2}
                                    disabled={submitting}
                                    className="rounded-xl border-slate-200 text-sm focus-visible:ring-amber-400"
                                />
                                {errors.address && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.address}</p>}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-slate-700">Phone Number *</Label>
                                    <div className="relative">
                                        <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                                        <Input
                                            type="tel"
                                            value={phone}
                                            onChange={(e) => setPhone(e.target.value)}
                                            placeholder="08012345678"
                                            disabled={submitting}
                                            className="pl-10 h-11 rounded-xl border-slate-200 text-sm focus-visible:ring-amber-400"
                                        />
                                    </div>
                                    {errors.phone && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.phone}</p>}
                                </div>

                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-slate-700">Promo Code (Optional)</Label>
                                    <div className="relative">
                                        <Tag className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                                        <Input
                                            value={promoCode}
                                            onChange={(e) => setPromoCode(e.target.value)}
                                            placeholder="Enter promo code"
                                            disabled={submitting}
                                            className="pl-10 h-11 rounded-xl border-slate-200 text-sm focus-visible:ring-amber-400 uppercase"
                                        />
                                    </div>
                                    {errors.promoCode && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.promoCode}</p>}
                                </div>
                            </div>

                            <div className="space-y-1.5 pt-1">
                                <Label className="text-xs font-bold text-slate-700">Additional Notes</Label>
                                <Textarea
                                    value={additionalNotes}
                                    onChange={(e) => setAdditionalNotes(e.target.value)}
                                    placeholder="Any special requests, instructions, or building access codes?"
                                    rows={2}
                                    disabled={submitting}
                                    className="rounded-xl border-slate-200 text-sm focus-visible:ring-amber-400"
                                />
                                {errors.additionalNotes && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.additionalNotes}</p>}

                                {/* Quick suggestion tags */}
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                    <span className="text-[11px] text-slate-400 mr-1">Quick add:</span>
                                    {["Call on arrival", "Ring bell", "Gate code required", "Parking available"].map((note) => (
                                        <button
                                            key={note}
                                            type="button"
                                            onClick={() => handleAddPresetNote(note)}
                                            className="text-[11px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-amber-100 hover:text-amber-900 text-slate-600 border border-slate-200 transition-colors cursor-pointer"
                                        >
                                            + {note}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Right Column: Sticky Order Summary & Submit (col-span-1) */}
                <div className="lg:col-span-1">
                    <div className="sticky top-24 space-y-4">
                        <Card className="rounded-2xl border-slate-200 shadow-md bg-white overflow-hidden">
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
                                    <h3 className="font-extrabold text-lg text-slate-900">
                                        Selected Services
                                    </h3>
                                    <Badge variant="secondary" className="bg-amber-100 text-amber-900 font-bold text-xs px-2.5 py-0.5">
                                        {cartItems.length} {cartItems.length === 1 ? "Item" : "Items"}
                                    </Badge>
                                </div>

                                {/* Items List */}
                                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1 mb-4">
                                    {cartItems.map((item, index) => (
                                        <div
                                            key={index}
                                            className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs flex justify-between items-start gap-2"
                                        >
                                            <div className="flex-1 min-w-0">
                                                <h4 className="font-bold text-slate-900 truncate">{item.subServiceName}</h4>
                                                <p className="text-[11px] text-slate-500 truncate">{item.subcategoryName}</p>
                                                <p className="text-[10px] text-slate-400 truncate">{item.serviceName}</p>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <p className="font-extrabold text-slate-900">₦{item.price.toLocaleString()}</p>
                                                <p className="text-[10px] text-slate-500 font-medium">{item.duration}</p>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                {/* Metrics Tally */}
                                <div className="space-y-2 pt-3 border-t border-slate-100 text-xs">
                                    <div className="flex justify-between text-slate-600">
                                        <span>Total Duration:</span>
                                        <span className="font-bold text-slate-900">{getTotalDuration()}</span>
                                    </div>
                                    <div className="flex justify-between text-slate-600">
                                        <span>Specialist Matching:</span>
                                        <span className="font-bold text-emerald-600">Included</span>
                                    </div>
                                    <div className="flex justify-between text-base font-black text-slate-900 pt-2 border-t border-slate-100">
                                        <span>Total Amount:</span>
                                        <span className="text-emerald-600">₦{getTotalAmount().toLocaleString()}</span>
                                    </div>
                                </div>

                                {/* Primary Action CTA */}
                                <Button
                                    className="w-full h-13 mt-5 rounded-xl bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-black text-base shadow-md hover:shadow-lg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                    onClick={handleSubmitRequest}
                                    disabled={submitting || !userLocation}
                                >
                                    {submitting ? (
                                        <>
                                            <MiniSpinner size="sm" className="mr-2" />
                                            Finding Providers...
                                        </>
                                    ) : (
                                        'Find Available Providers'
                                    )}
                                </Button>
                            </CardContent>
                        </Card>

                        {/* Safety & Trust Badges */}
                        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3 text-xs text-slate-600 shadow-2xs">
                            <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                                    <ShieldCheck className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="font-bold text-slate-900">Vetted & Insured Providers</p>
                                    <p className="text-[11px] text-slate-500">Every specialist undergoes strict verification.</p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                                    <Lock className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="font-bold text-slate-900">Protected Escrow Release</p>
                                    <p className="text-[11px] text-slate-500">Funds released only upon job completion.</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default BookServicePage;
