import { useState, useEffect } from 'react';
import { Header } from "@/components/ui/header.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useNavigate, useSearchParams } from "react-router-dom";
import { db } from "@/config/firebase.ts";
import { collection, addDoc, doc, getDoc, onSnapshot, serverTimestamp } from "firebase/firestore";
import { useAuth } from "@/context/auth-context";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Loader2, Star, CheckCircle2, AlertCircle, MapPin } from "lucide-react";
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

interface Provider {
    id: string;
    name: string;
    email: string;
    phone: string;
    profileImage?: string;
    rating: number;
    reviewsCount: number;
    distance: number;
}

function BookServicePage() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { user } = useAuth();

    const [cartItems, setCartItems] = useState<CartItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);

    // Dialog states
    const [showProviderDialog, setShowProviderDialog] = useState(false);
    const [searchingProviders, setSearchingProviders] = useState(false);
    const [acceptedProvider, setAcceptedProvider] = useState<Provider | null>(null);
    const [requestId, setRequestId] = useState<string | null>(null);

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
    const [userData, setUserData] = useState<any>(null);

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

        // Check if user has location enabled
        if (!userLocation) {
            toast.error('Please enable location services in your profile to use this feature');
            navigate('/profile/settings');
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
        setShowProviderDialog(false); // Reset dialog
        setAcceptedProvider(null); // Reset provider

        try {
            console.log('📤 Creating service request...');
            console.log('📍 User location:', userLocation);
            console.log('🛒 Cart items:', cartItems);

            // Create service request with all required IDs
            const serviceRequest = {
                userId: user.uid,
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
                additionalNotes: additionalNotes,
                promoCode: promoCode,
                status: 'pending',
                payment_status:"pending",
                noProvidersNotificationSent: false,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            };

            console.log('📋 Service request data:', serviceRequest);

            const docRef = await addDoc(collection(db, 'serviceRequests'), serviceRequest);
            console.log('✅ Service request created with ID:', docRef.id);

            setRequestId(docRef.id);

            // Show provider search dialog
            setShowProviderDialog(true);
            setSearchingProviders(true);

            // Listen for provider acceptance
            listenForProviderAcceptance(docRef.id);

            toast.success('Finding nearby providers...');
        } catch (error) {
            console.error('❌ Error submitting request:', error);
            toast.error('Failed to submit service request. Please try again.');
            setSubmitting(false);
            setShowProviderDialog(false);
        }
    };

    const listenForProviderAcceptance = (reqId: string) => {
        console.log('👂 Setting up listener for request:', reqId);

        let timeoutId: ReturnType<typeof setTimeout>;
        let hasResolved = false;

        // Listen to serviceRequests document for status changes
        const unsubscribe = onSnapshot(
            doc(db, 'serviceRequests', reqId),
            async (docSnapshot) => {
                if (!docSnapshot.exists()) {
                    console.error('❌ Request document does not exist');
                    return;
                }

                try {
                    const data = docSnapshot.data();
                    console.log('📊 Request status update:', {
                        status: data?.status,
                        acceptedBy: data?.acceptedBy,
                        notifiedProviders: data?.notifiedProvidersCount
                    });

                    // Check if accepted
                    if (data?.status === 'accepted' && data?.acceptedBy && !hasResolved) {
                        hasResolved = true;
                        console.log('✅ Provider accepted! Provider ID:', data.acceptedBy);

                        // Fetch provider details
                        const providerDoc = await getDoc(doc(db, 'users', data.acceptedBy));

                        if (providerDoc.exists()) {
                            const providerData = providerDoc.data();
                            console.log('👤 Provider details:', providerData);

                            setAcceptedProvider({
                                id: providerDoc.id,
                                name: `${providerData.firstName} ${providerData.lastName}` || 'Provider',
                                email: providerData.email || '',
                                phone: providerData.phoneNumber || providerData.phone || '',
                                profileImage: providerData.profileImage || '',
                                rating: providerData.rating || 0,
                                reviewsCount: providerData.reviewsCount || 0,
                                distance: data.acceptedByDistance || 0
                            });
                            setSearchingProviders(false);
                            setSubmitting(false);
                            clearTimeout(timeoutId);
                            toast.success('Provider found!');
                        } else {
                            console.error('❌ Provider document not found');
                            toast.error('Provider details not found');
                            setSearchingProviders(false);
                            setSubmitting(false);
                        }

                        unsubscribe(); // Stop listening
                    }
                    // Check if no providers available
                    else if (data?.status === 'no_providers_available' && !hasResolved) {
                        hasResolved = true;
                        console.log('⚠️ No providers available');
                        setSearchingProviders(false);
                        setSubmitting(false);
                        setShowProviderDialog(false);
                        toast.error('No providers available at the moment. Please try again later.');
                        clearTimeout(timeoutId);
                        unsubscribe();
                    }
                    // Check if still pending but no providers were notified
                    else if (
                        data?.status === 'pending' &&
                        data?.notificationSentAt &&
                        data?.notifiedProvidersCount === 0 &&
                        !hasResolved
                    ) {
                        hasResolved = true;
                        console.log('⚠️ No matching providers found');
                        setSearchingProviders(false);
                        setSubmitting(false);
                        setShowProviderDialog(false);
                        toast.error('No providers offer this service in your area. Please try a different service.');
                        clearTimeout(timeoutId);
                        unsubscribe();
                    }
                } catch (error) {
                    console.error('❌ Error in listener:', error);
                    if (!hasResolved) {
                        toast.error('An error occurred while finding providers');
                        setSearchingProviders(false);
                        setSubmitting(false);
                        setShowProviderDialog(false);
                    }
                }
            },
            (error) => {
                console.error('❌ Snapshot listener error:', error);
                if (!hasResolved) {
                    toast.error('Connection error. Please check your internet and try again.');
                    setSearchingProviders(false);
                    setSubmitting(false);
                    setShowProviderDialog(false);
                }
            }
        );

        // Auto-stop searching after 3 minutes (give cloud function time to process)
        timeoutId = setTimeout(() => {
            if (!hasResolved) {
                console.log('⏰ Timeout reached - no response from providers');
                hasResolved = true;
                setSearchingProviders(false);
                setSubmitting(false);
                setShowProviderDialog(false);
                toast.error('Search timeout. No providers responded. Please try again.');
                unsubscribe();
            }
        }, 180000); // 3 minutes
    };

    const handleProceedToPayment = () => {
        if (!acceptedProvider || !requestId) {
            toast.error('Missing provider or request information');
            return;
        }

        setShowProviderDialog(false);
        navigate('/services/payment-summary', {
            state: {
                requestId: requestId,
                provider: acceptedProvider,
                cartItems: cartItems,
                totalAmount: getTotalAmount(),
                bookingDetails: {
                    date: preferredDate,
                    time: preferredTime,
                    address: address,
                    phone: phone,
                    notes: additionalNotes
                }
            }
        });
    };

    const handleCancelSearch = () => {
        setShowProviderDialog(false);
        setSearchingProviders(false);
        setSubmitting(false);
        setAcceptedProvider(null);
        toast.info('Search cancelled');
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin text-[#FFDB58]" />
            </div>
        );
    }

    return (
        <div>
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
                                disabled={submitting}
                            />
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

            {/* Provider Search Dialog */}
            <Dialog open={showProviderDialog} onOpenChange={(open) => {
                if (!open && searchingProviders) {
                    // Prevent closing while searching
                    return;
                }
                setShowProviderDialog(open);
            }}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>
                            {searchingProviders ? 'Searching for Providers...' : acceptedProvider ? 'Provider Found!' : 'Search Complete'}
                        </DialogTitle>
                        <DialogDescription>
                            {searchingProviders
                                ? 'We are notifying nearby service providers. This may take a few moments.'
                                : acceptedProvider
                                    ? 'A provider has accepted your request!'
                                    : 'Search completed'}
                        </DialogDescription>
                    </DialogHeader>

                    {searchingProviders ? (
                        <div className="space-y-4">
                            <div className="flex flex-col items-center justify-center py-8">
                                <Loader2 className="w-16 h-16 animate-spin text-[#FFDB58] mb-4" />
                                <p className="text-gray-600 text-center font-medium">
                                    Looking for available providers nearby...
                                </p>
                                <p className="text-sm text-gray-500 text-center mt-2">
                                    This usually takes 30-60 seconds
                                </p>
                            </div>
                            <Button
                                variant="outline"
                                className="w-full"
                                onClick={handleCancelSearch}
                            >
                                Cancel Search
                            </Button>
                        </div>
                    ) : acceptedProvider ? (
                        <div className="space-y-4">
                            <Card className="border-green-200 bg-green-50">
                                <CardContent className="p-4">
                                    <div className="flex items-start gap-4">
                                        <Avatar className="w-16 h-16">
                                            <AvatarImage src={acceptedProvider.profileImage} />
                                            <AvatarFallback className="bg-green-200 text-green-700">
                                                {acceptedProvider.name[0]}
                                            </AvatarFallback>
                                        </Avatar>
                                        <div className="flex-1">
                                            <div className="flex items-center gap-2">
                                                <h3 className="font-bold text-lg">{acceptedProvider.name}</h3>
                                                <CheckCircle2 className="w-5 h-5 text-green-600" />
                                            </div>
                                            <div className="flex items-center gap-1 mt-1">
                                                <Star className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                                                <span className="text-sm font-semibold">{acceptedProvider.rating}</span>
                                                <span className="text-xs text-gray-500">
                                                    ({acceptedProvider.reviewsCount} reviews)
                                                </span>
                                            </div>
                                            <p className="text-sm text-gray-600 mt-2">{acceptedProvider.phone}</p>
                                            {acceptedProvider.distance > 0 && (
                                                <p className="text-xs text-gray-500 mt-1">
                                                    📍 {acceptedProvider.distance.toFixed(1)} km away
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            <Button
                                className="w-full bg-green-600 hover:bg-green-700 text-white font-semibold"
                                onClick={handleProceedToPayment}
                            >
                                Proceed to Payment
                            </Button>
                        </div>
                    ) : null}
                </DialogContent>
            </Dialog>
        </div>
    );
}

export default BookServicePage;