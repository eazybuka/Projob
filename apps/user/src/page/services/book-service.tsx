import { useState, useEffect, useMemo } from 'react';
import { Header } from "@/components/ui/header.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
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
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, AlertCircle, MapPin } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { LocationPicker, type PickedLocation } from "@/components/location-picker.tsx";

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

    const [cartItems, setCartItems] = useState<CartItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);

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

    // Confirmed pin from the map — this is what actually feeds provider distance matching.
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
        // Convert all durations to minutes and sum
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
    // finish by 10:00 PM, so the latest allowed start is 22:00 minus the total duration
    // of the basket. Drives the time field bounds and the submit-time check below.
    const durationMin = useMemo(() => totalDurationMinutes(cartItems), [cartItems]);
    const latestStart = latestStartMinutes(durationMin);
    const fitsWindow = latestStart >= DAY_START_MIN;
    const timeMax = fitsWindow ? minutesToTimeStr(latestStart) : '22:00';
    const timeMin = minutesToTimeStr(earliestStartMinutes(preferredDate || ''));

    const handleSubmitRequest = async () => {
        // Validation
        if (!preferredDate || !preferredTime || !address || !phone) {
            toast.error('Please fill in all required fields');
            return;
        }

        if (!user?.uid) {
            toast.error('Please login to continue');
            return;
        }

        // Curfew guard (mirrored authoritatively in the createServiceRequest function).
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

        // Location is required to match nearby providers. Prompt in place — the map picker
        // is right here on this page, so there's nowhere to redirect to.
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
            // Creation goes through a Cloud Function so ownership and the 10 PM curfew are
            // enforced before the request doc exists (Firestore rules deny client creates).
            // cartIds is denormalized onto the request so the payment page (loaded by request
            // id) can clean up the cart on checkout without router state. The scheduled* fields
            // are convenience echoes; the function recomputes them authoritatively.
            const startMin = timeStrToMinutes(preferredTime);
            const createServiceRequest = httpsCallable<
                Record<string, unknown>,
                { success: boolean; requestId: string }
            >(functions, 'createServiceRequest');

            const result = await createServiceRequest({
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
            });

            // Hand off to the dedicated match result page, keyed by the request id, which
            // listens for the provider match in real time.
            navigate(`/services/match-result/${result.data.requestId}`);
        } catch (error) {
            console.error('BookService:', error);
            const message = error instanceof Error ? error.message : 'Failed to submit service request. Please try again.';
            toast.error(message);
            setSubmitting(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin text-[#FFDB58]" />
            </div>
        );
    }

    return (
        <div className="px-2.5 sm:px-4 md:px-6 pb-16">
            <Header
                leftSide={
                    <Input
                        placeholder="Search.."
                        rightIcon={<FaX size={10} />}
                        leftIcon={<FaSearch size={15} />}
                    />
                }
                EnableProfile
            />

            <div className="pb-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/services">Service</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Book Service</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Card className="mb-6 border-amber-200">
                <CardContent className="p-4">
                    <div className="flex items-start gap-2 mb-3">
                        <MapPin className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
                        <div>
                            <p className="font-semibold">Confirm your service location</p>
                            <p className="text-xs text-gray-500">
                                Auto-location can be off by a lot. Drag the pin (or tap the map) to the exact
                                spot the provider should come to — this is what we use to match nearby providers.
                            </p>
                        </div>
                    </div>
                    <LocationPicker
                        value={userLocation}
                        onChange={handleLocationChange}
                        disabled={submitting}
                    />
                    {!userLocation && (
                        <p className="text-xs text-yellow-700 mt-2 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Set your location on the map to continue.
                        </p>
                    )}
                </CardContent>
            </Card>

            <div className="grid md:grid-cols-2 gap-8">
                {/* Left Column - Service Details */}
                <div>
                    <h2 className="text-2xl font-bold mb-4">Selected Services</h2>
                    <div className="space-y-3">
                        {cartItems.map((item, index) => (
                            <Card key={index} className="border-amber-200">
                                <CardContent className="p-4">
                                    <div className="flex justify-between items-start">
                                        <div className="flex-1">
                                            <h3 className="font-semibold text-lg">{item.subServiceName}</h3>
                                            <p className="text-sm text-gray-600">{item.subcategoryName}</p>
                                            <p className="text-xs text-gray-500">{item.serviceName}</p>
                                            {item.description && (
                                                <p className="text-xs text-gray-500 mt-1">{item.description}</p>
                                            )}
                                        </div>
                                        <div className="text-right">
                                            <p className="font-bold text-lg">₦{item.price.toLocaleString()}</p>
                                            <p className="text-xs text-gray-500">{item.duration}</p>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                        ))}
                    </div>

                    <Card className="mt-4 bg-amber-50 border-amber-200">
                        <CardContent className="p-4">
                            <div className="space-y-2">
                                <div className="flex justify-between">
                                    <span>Total Duration:</span>
                                    <span className="font-semibold">{getTotalDuration()}</span>
                                </div>
                                <div className="flex justify-between text-lg font-bold">
                                    <span>Total Amount:</span>
                                    <span className="text-green-600">₦{getTotalAmount().toLocaleString()}</span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Right Column - Booking Form */}
                <div>
                    <h2 className="text-2xl font-bold mb-4">Booking Details</h2>
                    <div className="space-y-4">
                        <div>
                            <Label>Preferred Date *</Label>
                            <Input
                                type="date"
                                value={preferredDate}
                                onChange={(e) => setPreferredDate(e.target.value)}
                                min={new Date().toISOString().split('T')[0]}
                                disabled={submitting}
                            />
                        </div>

                        <div>
                            <Label>Preferred Time *</Label>
                            <Input
                                type="time"
                                value={preferredTime}
                                onChange={(e) => setPreferredTime(e.target.value)}
                                max={timeMax}
                                min={timeMin}
                                disabled={submitting}
                            />
                            {fitsWindow ? (
                                <p className="text-xs text-gray-500 mt-1">
                                    Bookings run 6:00 AM to 10:00 PM. Latest start for these services is {minutesToTimeStr(latestStart)} so they finish by 10:00 PM.
                                </p>
                            ) : (
                                <p className="text-xs text-yellow-700 mt-1 flex items-center gap-1">
                                    <AlertCircle className="w-3.5 h-3.5" />
                                    These services are too long to fit the 6:00 AM to 10:00 PM window. Remove some or pick another day.
                                </p>
                            )}
                        </div>

                        <div>
                            <Label>Service Address *</Label>
                            <Textarea
                                value={address}
                                onChange={(e) => setAddress(e.target.value)}
                                placeholder="Enter your full address"
                                rows={3}
                                disabled={submitting}
                            />
                        </div>

                        <div>
                            <Label>Phone Number *</Label>
                            <Input
                                type="tel"
                                value={phone}
                                onChange={(e) => setPhone(e.target.value)}
                                placeholder="08012345678"
                                disabled={submitting}
                            />
                        </div>

                        <div>
                            <Label>Additional Notes</Label>
                            <Textarea
                                value={additionalNotes}
                                onChange={(e) => setAdditionalNotes(e.target.value)}
                                placeholder="Any special requests or instructions?"
                                rows={3}
                                disabled={submitting}
                            />
                        </div>

                        <div>
                            <Label>Promo Code (Optional)</Label>
                            <Input
                                value={promoCode}
                                onChange={(e) => setPromoCode(e.target.value)}
                                placeholder="Enter promo code"
                                disabled={submitting}
                            />
                        </div>

                        <Button
                            className="w-full bg-[#FFDB58] text-gray-800 hover:bg-[#ffd13d] font-semibold py-6 text-lg"
                            onClick={handleSubmitRequest}
                            disabled={submitting || !userLocation}
                        >
                            {submitting ? (
                                <>
                                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                    Finding Providers...
                                </>
                            ) : (
                                'Find Available Providers'
                            )}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default BookServicePage;
