import React, { createContext, useContext, useEffect, useState, useMemo } from "react";
import {
    collection,
    query,
    where,
    onSnapshot,
    doc,
    deleteDoc,
    addDoc,
    updateDoc,
    serverTimestamp,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { toast } from "sonner";

export interface CartItem {
    id: string;
    userId: string;
    type?: "service" | "course";
    // Service fields
    serviceId?: string;
    serviceName?: string;
    subcategoryId?: string;
    subcategoryName?: string;
    subServiceId?: string;
    subServiceName?: string;
    price: number;
    duration?: string;
    description?: string;
    // Course fields
    courseId?: string;
    courseTitle?: string;
    thumbnailUrl?: string;
    instructorName?: string;
    madePayment: boolean;
    createdAt?: any;
}

export interface PendingServiceRequest {
    id: string;
    status: "pending" | "accepted" | "confirmed" | "cancelled" | string;
    paymentStatus: "unpaid" | "paid" | string;
    services: Array<{
        serviceId?: string;
        serviceName?: string;
        subcategoryId?: string;
        subcategoryName?: string;
        subServiceId?: string;
        subServiceName?: string;
        price: number;
        duration?: string;
        description?: string;
    }>;
    totalAmount: number;
    preferredDate?: string;
    preferredTime?: string;
    userAddress?: string;
    acceptedBy?: string;
    acceptedByName?: string;
    acceptedByPhone?: string;
    acceptedByEmail?: string;
    acceptedByProfileImage?: string;
    acceptedByRating?: number;
    acceptedByDistance?: number;
    acceptedAt?: any;
    cartIds?: string[];
    createdAt?: any;
}

export interface PendingCoursePayment {
    id: string;
    courseId: string;
    courseTitle?: string;
    amount: number;
    reference: string;
    status: "pending" | string;
    paymentType: "course" | string;
    createdAt?: any;
}

interface CartContextType {
    cartItems: CartItem[];
    pendingRequests: PendingServiceRequest[];
    pendingCourses: PendingCoursePayment[];
    loadingCart: boolean;
    loadingPending: boolean;
    cartCount: number;
    pendingCount: number;
    totalActiveCount: number;
    hasAcceptedUnpaid: boolean;
    isCartOpen: boolean;
    setIsCartOpen: (open: boolean) => void;
    openCart: () => void;
    closeCart: () => void;
    addToCart: (item: Omit<CartItem, "id" | "userId" | "madePayment" | "createdAt">) => Promise<string | null>;
    removeFromCart: (cartItemId: string) => Promise<boolean>;
    clearCart: () => Promise<void>;
    cancelPendingRequest: (requestId: string) => Promise<boolean>;
    isItemInCart: (identifier: { serviceId?: string; subServiceId?: string; courseId?: string }) => boolean;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
    const { user } = useAuth();
    const [cartItems, setCartItems] = useState<CartItem[]>([]);
    const [pendingRequests, setPendingRequests] = useState<PendingServiceRequest[]>([]);
    const [pendingCourses, setPendingCourses] = useState<PendingCoursePayment[]>([]);
    const [loadingCart, setLoadingCart] = useState(true);
    const [loadingPending, setLoadingPending] = useState(true);
    const [isCartOpen, setIsCartOpen] = useState(false);

    // 1. Listen to active cart items in Firestore
    useEffect(() => {
        if (!user?.uid) {
            setCartItems([]);
            setLoadingCart(false);
            return;
        }

        const cartRef = collection(db, "cart");
        const q = query(
            cartRef,
            where("userId", "==", user.uid),
            where("madePayment", "==", false)
        );

        const unsub = onSnapshot(
            q,
            (snap) => {
                const items: CartItem[] = snap.docs.map((d) => ({
                    id: d.id,
                    ...(d.data() as Omit<CartItem, "id">),
                }));
                setCartItems(items);
                setLoadingCart(false);
            },
            (error) => {
                console.error("CartContext: error listening to cart:", error);
                setLoadingCart(false);
            }
        );

        return () => unsub();
    }, [user?.uid]);

    // 2. Listen to active unpaid serviceRequests (Pending matching or accepted awaiting payment)
    useEffect(() => {
        if (!user?.uid) {
            setPendingRequests([]);
            setLoadingPending(false);
            return;
        }

        const requestsRef = collection(db, "serviceRequests");
        // Listen for unpaid requests belonging to user
        const q = query(
            requestsRef,
            where("userId", "==", user.uid),
            where("paymentStatus", "==", "unpaid")
        );

        const unsub = onSnapshot(
            q,
            (snap) => {
                const list: PendingServiceRequest[] = [];
                snap.docs.forEach((d) => {
                    const data = d.data() as any;
                    // Only keep requests that are pending matching or accepted (not cancelled/expired)
                    if (data.status === "accepted" || data.status === "pending") {
                        list.push({
                            id: d.id,
                            ...data,
                        });
                    }
                });

                // Sort: accepted first (urgent payment required), then newest
                list.sort((a, b) => {
                    if (a.status === "accepted" && b.status !== "accepted") return -1;
                    if (b.status === "accepted" && a.status !== "accepted") return 1;
                    const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
                    const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
                    return timeB - timeA;
                });

                setPendingRequests(list);
                setLoadingPending(false);
            },
            (error) => {
                console.error("CartContext: error listening to pending requests:", error);
                setLoadingPending(false);
            }
        );

        return () => unsub();
    }, [user?.uid]);

    // 3. Listen to pending course payments
    useEffect(() => {
        if (!user?.uid) {
            setPendingCourses([]);
            return;
        }

        const paymentsRef = collection(db, "payments");
        const q = query(
            paymentsRef,
            where("userId", "==", user.uid),
            where("paymentType", "==", "course"),
            where("status", "==", "pending")
        );

        const unsub = onSnapshot(
            q,
            (snap) => {
                const list: PendingCoursePayment[] = snap.docs.map((d) => ({
                    id: d.id,
                    ...(d.data() as any),
                }));
                setPendingCourses(list);
            },
            (error) => {
                console.warn("CartContext: payments listener error:", error);
            }
        );

        return () => unsub();
    }, [user?.uid]);

    // Helpers
    const openCart = () => setIsCartOpen(true);
    const closeCart = () => setIsCartOpen(false);

    const isItemInCart = (identifier: { serviceId?: string; subServiceId?: string; courseId?: string }) => {
        if (identifier.courseId) {
            return cartItems.some((item) => item.courseId === identifier.courseId);
        }
        if (identifier.subServiceId) {
            return cartItems.some((item) => item.subServiceId === identifier.subServiceId);
        }
        return false;
    };

    const addToCart = async (
        item: Omit<CartItem, "id" | "userId" | "madePayment" | "createdAt">
    ): Promise<string | null> => {
        if (!user?.uid) {
            toast.error("Please login to add items to your cart");
            return null;
        }

        try {
            // Check for duplicates
            if (item.type === "course" && item.courseId) {
                const alreadyInCart = cartItems.some((ci) => ci.courseId === item.courseId);
                if (alreadyInCart) {
                    toast.info("This course is already in your cart");
                    setIsCartOpen(true);
                    return null;
                }
            } else if (item.subServiceId) {
                const alreadyInCart = cartItems.some((ci) => ci.subServiceId === item.subServiceId);
                if (alreadyInCart) {
                    toast.info("This service is already in your cart");
                    setIsCartOpen(true);
                    return null;
                }
            }

            const docData = {
                userId: user.uid,
                madePayment: false,
                type: item.type || "service",
                createdAt: serverTimestamp(),
                ...item,
            };

            const docRef = await addDoc(collection(db, "cart"), docData);
            toast.success(item.type === "course" ? "Course added to cart!" : "Service added to cart!");
            return docRef.id;
        } catch (error: any) {
            console.error("CartContext: error adding to cart:", error);
            toast.error(error?.message || "Failed to add item to cart");
            return null;
        }
    };

    const removeFromCart = async (cartItemId: string): Promise<boolean> => {
        try {
            await deleteDoc(doc(db, "cart", cartItemId));
            toast.success("Item removed from cart");
            return true;
        } catch (error: any) {
            console.error("CartContext: error removing item from cart:", error);
            toast.error("Failed to remove item from cart");
            return false;
        }
    };

    const clearCart = async () => {
        try {
            const deletePromises = cartItems.map((item) => deleteDoc(doc(db, "cart", item.id)));
            await Promise.all(deletePromises);
            toast.success("Cart cleared");
        } catch (error) {
            console.error("CartContext: error clearing cart:", error);
            toast.error("Failed to clear cart");
        }
    };

    const cancelPendingRequest = async (requestId: string): Promise<boolean> => {
        try {
            await updateDoc(doc(db, "serviceRequests", requestId), {
                status: "cancelled",
                cancelledReason: "Cancelled by customer",
                cancelledAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
            toast.success("Booking request cancelled");
            return true;
        } catch (error: any) {
            console.error("CartContext: error cancelling request:", error);
            toast.error("Failed to cancel request");
            return false;
        }
    };

    const hasAcceptedUnpaid = useMemo(
        () => pendingRequests.some((r) => r.status === "accepted"),
        [pendingRequests]
    );

    const cartCount = cartItems.length;
    const pendingCount = pendingRequests.length + pendingCourses.length;
    const totalActiveCount = cartCount + pendingCount;

    return (
        <CartContext.Provider
            value={{
                cartItems,
                pendingRequests,
                pendingCourses,
                loadingCart,
                loadingPending,
                cartCount,
                pendingCount,
                totalActiveCount,
                hasAcceptedUnpaid,
                isCartOpen,
                setIsCartOpen,
                openCart,
                closeCart,
                addToCart,
                removeFromCart,
                clearCart,
                cancelPendingRequest,
                isItemInCart,
            }}
        >
            {children}
        </CartContext.Provider>
    );
}

const defaultCartContext: CartContextType = {
    cartItems: [],
    pendingRequests: [],
    pendingCourses: [],
    loadingCart: false,
    loadingPending: false,
    cartCount: 0,
    pendingCount: 0,
    totalActiveCount: 0,
    hasAcceptedUnpaid: false,
    isCartOpen: false,
    setIsCartOpen: () => {},
    openCart: () => {},
    closeCart: () => {},
    addToCart: async () => null,
    removeFromCart: async () => true,
    clearCart: async () => {},
    cancelPendingRequest: async () => true,
    isItemInCart: () => false,
};

export function useCart() {
    const context = useContext(CartContext);
    if (!context) {
        return defaultCartContext;
    }
    return context;
}
