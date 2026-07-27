import { useState, useEffect } from 'react';
import { Header } from "@/components/ui/header.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Star, Clock, ChevronDown, ChevronUp, Plus, Check, ShoppingCart, Loader2 } from 'lucide-react';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb.tsx";
import { FaSearch } from "react-icons/fa";
import { useNavigate, useParams } from "react-router-dom";
import { db } from "@/config/firebase.ts";
import { collection, addDoc, deleteDoc, query, where, getDocs, serverTimestamp, doc, getDoc, orderBy, limit, Timestamp } from "firebase/firestore";
import { useAuth } from "@/context/auth-context";
import { toast } from "sonner";

interface SubService {
    id: string;
    name: string;
    description?: string;
    price: number | null;
    currency: string;
    duration: string | null;
    addOn?: boolean;
}

interface Subcategory {
    id: string;
    name: string;
    description: string;
    subServices: SubService[];
}

interface Service {
    id: string;
    image:string;
    serviceName: string;
    description: string;
    subcategories: Subcategory[];
    rating: number | null;
    reviewsCount: number;
}

interface ReviewItem {
    id: string;
    userName: string;
    providerRating: number;
    serviceRating: number;
    comment: string;
    createdAt: Timestamp | null;
}

interface CartItem {
    id?: string;
    userId: string;
    serviceId: string;
    serviceName: string;
    subcategoryId: string;
    subcategoryName: string;
    subServiceId: string;
    subServiceName: string;
    price: number;
    duration: string;
    description?: string;
    madePayment: boolean;
    createdAt: any;
}

function ServiceDetailsPage() {
    const [expandedSubService, setExpandedSubService] = useState<string | null>(null);
    const [cartItems, setCartItems] = useState<CartItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [fetchingService, setFetchingService] = useState(true);
    const [service, setService] = useState<Service | null>(null);
    const [reviews, setReviews] = useState<ReviewItem[]>([]);
    const navigate = useNavigate();
    const { id: serviceId } = useParams();
    const { user } = useAuth();

    // Fetch service details from Firebase
    useEffect(() => {
        if (serviceId) {
            fetchServiceDetails();
        }
    }, [serviceId]);

    const fetchServiceDetails = async () => {
        if (!serviceId) return;

        try {
            setFetchingService(true);
            const serviceDoc = await getDoc(doc(db, 'services-catalog', serviceId));

            if (serviceDoc.exists()) {
                const data = serviceDoc.data();
                setService({
                    id: serviceDoc.id,
                    image:data?.image || '',
                    serviceName: data.serviceName || '',
                    description: data.description || '',
                    subcategories: data.subcategories || [],
                    rating: typeof data.rating === 'number' ? data.rating : null,
                    reviewsCount: data.serviceRatingCount || 0,
                } as Service);
                fetchReviews();
            } else {
                toast.error('Service not found');
                navigate('/services');
            }
        } catch (error) {
            console.error('Error fetching service:', error);
            toast.error('Failed to load service details');
            navigate('/services');
        } finally {
            setFetchingService(false);
        }
    };

    // Load the public reviews for this catalog service (most recent first).
    const fetchReviews = async () => {
        if (!serviceId) return;
        try {
            const q = query(
                collection(db, "reviews"),
                where("serviceId", "==", serviceId),
                orderBy("createdAt", "desc"),
                limit(20),
            );
            const snap = await getDocs(q);
            setReviews(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ReviewItem)));
        } catch (error) {
            // The review list is an enhancement; a missing index or read error must
            // not break the page, so we log and show the page without it.
            console.error("Error fetching reviews:", error);
        }
    };

    // Fetch cart items on mount
    useEffect(() => {
        if (user?.uid) {
            fetchCartItems();
        }
    }, [user]);

    // Fetch cart items from Firestore
    const fetchCartItems = async () => {
        if (!user?.uid) return;

        try {
            const cartRef = collection(db, "cart");
            const q = query(cartRef, where("userId", "==", user.uid), where("madePayment", "==", false));
            const querySnapshot = await getDocs(q);

            const items: CartItem[] = [];
            querySnapshot.forEach((doc) => {
                items.push({ id: doc.id, ...doc.data() } as CartItem);
            });

            setCartItems(items);
        } catch (error) {
            console.error("Error fetching cart:", error);
        }
    };

    // Check if item is in cart
    const isInCart = (subcategoryName: string, subServiceName: string): boolean => {
        return cartItems.some(
            item => item.subcategoryName === subcategoryName && item.subServiceName === subServiceName
        );
    };

    // Add item to cart
    const addToCart = async (subcategory: Subcategory, subService: SubService) => {
        if (!user?.uid) {
            toast.error("Please login to add items to cart");
            return;
        }

        if (!service) return;

        // Check if already in cart
        if (isInCart(subcategory.name, subService.name)) {
            toast.info("Item already in cart");
            return;
        }

        setLoading(true);

        try {
            const cartItem: CartItem = {
                userId: user.uid,
                serviceId: service.id,
                serviceName: service.serviceName,
                subcategoryId: subcategory.id,
                subcategoryName: subcategory.name,
                subServiceId: subService.id,
                subServiceName: subService.name,
                price: subService.price || 0,
                duration: subService.duration || "N/A",
                description: subService.description || "",
                madePayment: false,
                createdAt: serverTimestamp()
            };

            const docRef = await addDoc(collection(db, "cart"), cartItem);

            setCartItems([...cartItems, { ...cartItem, id: docRef.id }]);
            toast.success("Service added to cart!");
        } catch (error) {
            console.error("Error adding to cart:", error);
            toast.error("Failed to add service to cart");
        } finally {
            setLoading(false);
        }
    };
    // Remove item from cart
    const removeFromCart = async (subcategoryName: string, subServiceName: string) => {
        if (!user?.uid) return;

        setLoading(true);

        try {
            const itemToRemove = cartItems.find(
                item => item.subcategoryName === subcategoryName && item.subServiceName === subServiceName
            );

            if (itemToRemove?.id) {
                const docRef = doc(db, "cart", itemToRemove.id);
                await deleteDoc(docRef);
                setCartItems(cartItems.filter(item => item.id !== itemToRemove.id));
                toast.success("Service removed from cart");
            }
        } catch (error) {
            console.error("Error removing from cart:", error);
            toast.error("Failed to remove service from cart");
        } finally {
            setLoading(false);
        }
    };

    // Toggle add/remove
    const toggleCartItem = (subcategory: Subcategory, subService: SubService) => {
        if (isInCart(subcategory.name, subService.name)) {
            removeFromCart(subcategory.name, subService.name);
        } else {
            addToCart(subcategory, subService);
        }
    };

    // Toggle sub-service expansion
    const toggleSubService = (subcategoryId: string) => {
        setExpandedSubService(expandedSubService === subcategoryId ? null : subcategoryId);
    };

    // Calculate total
    const getTotalPrice = () => {
        return cartItems.reduce((sum, item) => sum + item.price, 0);
    };

    // Navigate to booking with cart items
    const handleProceedToBooking = () => {
        if (cartItems.length === 0) {
            toast.error("Please add at least one service to cart");
            return;
        }

        const cartIds = cartItems.map(item => item.id).join(',');
        navigate(`/services/book-service?cartIds=${cartIds}`);
    };

    // Loading state
    if (fetchingService) {
        return (
            <div className="flex flex-col items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin text-[#FFDB58]" />
                <p className="mt-3 text-gray-600">Loading service details...</p>
            </div>
        );
    }

    // Service not found
    if (!service) {
        return (
            <div className="flex flex-col items-center justify-center h-screen">
                <p className="text-xl text-gray-600">Service not found</p>
                <Button
                    onClick={() => navigate('/services')}
                    className="mt-4 bg-[#FFDB58] hover:bg-[#ffd13d]"
                >
                    Back to Services
                </Button>
            </div>
        );
    }

    return (
        <div>
            <Header
                leftSide={
                    <Input
                        placeholder="Search.."
                        rightIcon={<FaX size={10}/>}
                        leftIcon={<FaSearch size={15}/>}
                    />
                }
                EnableProfile
            />

            <div className="py-3 flex items-center justify-between">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/services">Service</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>{service.serviceName}</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>

                <div className="flex items-center gap-3">
                    <div className="relative">
                        <Button
                            variant="outline"
                            className="border-amber-400 text-amber-600 hover:bg-amber-50"
                        >
                            <ShoppingCart className="w-4 h-4 mr-2" />
                            Cart ({cartItems.length})
                        </Button>
                        {cartItems.length > 0 && (
                            <span className="absolute -top-2 -right-2 bg-red-500 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center">
                                {cartItems.length}
                            </span>
                        )}
                    </div>

                    <Button
                        className="bg-[#FFDB58] text-gray-800 px-8 hover:bg-[#ffd13d]"
                        onClick={handleProceedToBooking}
                        disabled={cartItems.length === 0}
                    >
                        Book Now (₦{getTotalPrice().toLocaleString()})
                    </Button>
                </div>
            </div>

            <div className="max-w-5xl mx-auto">
                <Card className="overflow-hidden hover:shadow-2xl transition-all duration-300 border-2 border-amber-200">
                    <CardContent className="p-0">
                        {/* Main Service Header */}
                        <div className="relative overflow-hidden group">
                            <img
                                src={`${service.image}`}
                                alt={service.serviceName}
                                className="w-full h-72 md:h-96 object-cover transform group-hover:scale-105 transition-transform duration-500"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent"></div>
                            <div className="absolute bottom-0 left-0 right-0 p-6 md:p-8 text-white">
                                <h1 className="text-3xl md:text-4xl font-bold mb-3">{service.serviceName}</h1>
                                <p className="text-base md:text-lg opacity-90 mb-3">{service.description}</p>
                                <div className="flex items-center gap-2">
                                    <div className="flex items-center gap-1 bg-white/20 backdrop-blur-sm px-3 py-1.5 rounded-full">
                                        <Star className="w-5 h-5 fill-yellow-400 text-yellow-400" />
                                        <span className="font-semibold text-lg">
                                            {service.rating != null ? service.rating.toFixed(1) : "New"}
                                        </span>
                                        <span className="text-sm opacity-90">
                                            ({service.reviewsCount} {service.reviewsCount === 1 ? "review" : "reviews"})
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Sub-services Section */}
                        <div className="p-4 md:p-6 bg-white">
                            <h2 className="text-2xl font-bold text-gray-800 mb-6">Service Categories</h2>

                            {service.subcategories.length === 0 ? (
                                <p className="text-center text-gray-500 py-8">No subcategories available for this service.</p>
                            ) : (
                                <div className="space-y-4">
                                    {service.subcategories.map((subcategory) => (
                                        <Card key={subcategory.id} className="overflow-hidden border-2 border-amber-100 hover:border-amber-300 transition-all duration-300">
                                            <CardContent className="p-0">
                                                <div
                                                    className="p-4 md:p-5 bg-gradient-to-r from-amber-50 to-yellow-50 cursor-pointer hover:from-amber-100 hover:to-yellow-100 transition-all duration-300"
                                                    onClick={() => toggleSubService(subcategory.id)}
                                                >
                                                    <div className="flex justify-between items-start gap-4">
                                                        <div className="flex-1">
                                                            <h3 className="text-xl font-bold text-gray-800 mb-2">{subcategory.name}</h3>
                                                            <p className="text-sm text-gray-600 leading-relaxed">{subcategory.description}</p>
                                                        </div>
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="text-amber-600 hover:text-amber-700 hover:bg-amber-100 shrink-0"
                                                        >
                                                            {expandedSubService === subcategory.id ? (
                                                                <ChevronUp className="w-5 h-5" />
                                                            ) : (
                                                                <ChevronDown className="w-5 h-5" />
                                                            )}
                                                        </Button>
                                                    </div>
                                                </div>

                                                {/* Sub-services Grid */}
                                                {expandedSubService === subcategory.id && (
                                                    <div className="p-4 md:p-5 bg-white grid gap-3 md:gap-4 grid-cols-1 lg:grid-cols-2">
                                                        {subcategory.subServices.length === 0 ? (
                                                            <p className="text-gray-500 col-span-full text-center py-4">No services available in this category.</p>
                                                        ) : (
                                                            subcategory.subServices.map((subService) => {
                                                                const inCart = isInCart(subcategory.name, subService.name);

                                                                return (
                                                                    <Card
                                                                        key={subService.id}
                                                                        className={`overflow-hidden border transition-all duration-300 ${
                                                                            inCart
                                                                                ? 'border-green-400 bg-green-50'
                                                                                : 'border-amber-200 hover:border-amber-400 hover:shadow-lg'
                                                                        }`}
                                                                    >
                                                                        <CardContent className="p-4">
                                                                            <div className="mb-3">
                                                                                <h4 className="font-semibold text-gray-800 mb-1.5 text-base">
                                                                                    {subService.name}
                                                                                </h4>
                                                                                {subService.description && (
                                                                                    <p className="text-xs text-gray-500 leading-relaxed">{subService.description}</p>
                                                                                )}
                                                                            </div>

                                                                            <div className="flex flex-wrap items-center gap-2 mb-3">
                                                                                <Badge variant="secondary" className="bg-green-50 text-green-700 border-green-200 text-xs">
                                                                                    {subService.currency || '₦'}{(subService.price || 0).toLocaleString()}
                                                                                </Badge>
                                                                                {subService.duration && (
                                                                                    <Badge variant="secondary" className="bg-blue-50 text-blue-700 border-blue-200 text-xs">
                                                                                        <Clock className="w-3 h-3 mr-1" />
                                                                                        {subService.duration}
                                                                                    </Badge>
                                                                                )}
                                                                            </div>

                                                                            <Button
                                                                                className={`w-full font-semibold shadow-md hover:shadow-xl transition-all duration-300 text-sm ${
                                                                                    inCart
                                                                                        ? 'bg-green-600 hover:bg-green-700 text-white'
                                                                                        : 'bg-gradient-to-r from-amber-400 to-yellow-500 hover:from-amber-500 hover:to-yellow-600 text-white'
                                                                                }`}
                                                                                onClick={() => toggleCartItem(subcategory, subService)}
                                                                                disabled={loading}
                                                                            >
                                                                                {inCart ? (
                                                                                    <>
                                                                                        <Check className="w-4 h-4 mr-2" />
                                                                                        Added to Cart
                                                                                    </>
                                                                                ) : (
                                                                                    <>
                                                                                        <Plus className="w-4 h-4 mr-2" />
                                                                                        Add Service
                                                                                    </>
                                                                                )}
                                                                            </Button>
                                                                        </CardContent>
                                                                    </Card>
                                                                );
                                                            })
                                                        )}
                                                    </div>
                                                )}
                                            </CardContent>
                                        </Card>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Reviews */}
                        <div className="p-4 md:p-6 bg-white border-t border-amber-100">
                            <div className="flex items-center gap-2 mb-4">
                                <h2 className="text-2xl font-bold text-gray-800">Reviews</h2>
                                {service.reviewsCount > 0 && (
                                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-gray-700">
                                        <Star className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                                        {service.rating != null ? service.rating.toFixed(1) : "—"}
                                        <span className="font-normal text-gray-500">({service.reviewsCount})</span>
                                    </span>
                                )}
                            </div>

                            {reviews.length === 0 ? (
                                <p className="text-gray-500 py-4">No reviews yet. Be the first to book and rate this service.</p>
                            ) : (
                                <div className="space-y-3">
                                    {reviews.map((r) => (
                                        <Card key={r.id} className="border border-amber-100">
                                            <CardContent className="p-4">
                                                <div className="flex items-center justify-between gap-2 mb-1">
                                                    <span className="font-semibold text-gray-800">{r.userName || "Anonymous"}</span>
                                                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-gray-700">
                                                        <Star className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                                                        {r.serviceRating}
                                                    </span>
                                                </div>
                                                {r.comment && <p className="text-sm text-gray-600">{r.comment}</p>}
                                            </CardContent>
                                        </Card>
                                    ))}
                                </div>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}

export default ServiceDetailsPage;