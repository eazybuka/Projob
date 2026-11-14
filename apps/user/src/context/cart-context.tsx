import React, { createContext, useContext, useEffect, useRef, useState, useMemo } from "react";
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
import { SERVICES_ENABLED } from "@/lib/features";
import { useAuthPrompt } from "@/context/auth-prompt-context";
import { addGuestItem, clearGuestCart, isGuestCartId, loadGuestCart, saveGuestCart, toCartInput } from "@/lib/guest-cart";

export interface CartItem {
    id: string;
    userId: string;
    type?: "service" | "course" | "product";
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
    // Product fields
    productId?: string;
    productTitle?: string;
    variantId?: string;
    variantTitle?: string;
    quantity?: number;
    providerId?: string;
    providerName?: string;
    shippingFee?: number;
    stock?: number;
    madePayment: boolean;
    createdAt?: any;
}

/** Legacy service lines were saved without a `type`, so anything that isn't a course or product is one. */
const isServiceCartItem =(item: CartItem): boolean =>
    item.type === "service" || (!item.type && !item.courseId && !item.productId);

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
    selectedItemIds: string[];
    toggleSelectItem: (id: string) => void;
    selectAllItems: () => void;
    deselectAllItems: () => void;
    isItemSelected: (id: string) => boolean;
    selectedCartItems: CartItem[];
    selectedTotalAmount: number;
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
    updateQuantity: (cartItemId: string, newQty: number) => Promise<boolean>;
    removeFromCart: (cartItemId: string) => Promise<boolean>;
    clearCart: () => Promise<void>;
    cancelPendingRequest: (requestId: string) => Promise<boolean>;
    isItemInCart: (identifier: { serviceId?: string; subServiceId?: string; courseId?: string; productId?: string }) => boolean;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
    const { user } = useAuth();
    const { promptSignIn } = useAuthPrompt();
    const [cartItems, setCartItems] = useState<CartItem[]>([]);
    // The uid whose cart has finished loading, so a guest's device cart is
    // merged into the real cart (duplicates, quantities) only once it's known.
    const [cartLoadedFor, setCartLoadedFor] = useState<string | null>(null);
    // Who was signed in last render, to tell a sign-out from a first visit.
    const lastUid = useRef<string | null>(user?.uid ?? null);
    const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
    const [pendingRequests, setPendingRequests] = useState<PendingServiceRequest[]>([]);
    const [pendingCourses, setPendingCourses] = useState<PendingCoursePayment[]>([]);
    const [loadingCart, setLoadingCart] = useState(true);
    const [loadingPending, setLoadingPending] = useState(true);
    const [isCartOpen, setIsCartOpen] = useState(false);

    // Auto-sync selection when cartItems update
    useEffect(() => {
        setSelectedItemIds((prev) => {
            const currentIds = new Set(cartItems.map((i) => i.id));
            const stillExisting = prev.filter((id) => currentIds.has(id));

            // Select all by default if no selection exists yet
            if (prev.length === 0 && cartItems.length > 0) {
                return cartItems.map((i) => i.id);
            }

            // Auto-include any brand new item added to the cart
            const brandNewItems = cartItems.filter((i) => !prev.includes(i.id) && !stillExisting.includes(i.id));
            if (brandNewItems.length > 0) {
                return Array.from(new Set([...stillExisting, ...brandNewItems.map((i) => i.id)]));
            }

            return stillExisting;
        });
    }, [cartItems]);

    const toggleSelectItem = (id: string) => {
        setSelectedItemIds((prev) =>
            prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
        );
    };

    const selectAllItems = () => {
        setSelectedItemIds(cartItems.map((i) => i.id));
    };

    const deselectAllItems = () => {
        setSelectedItemIds([]);
    };

    const isItemSelected = (id: string) => selectedItemIds.includes(id);

    const selectedCartItems = useMemo(
        () => cartItems.filter((item) => selectedItemIds.includes(item.id)),
        [cartItems, selectedItemIds]
    );

    const selectedTotalAmount = useMemo(
        () => selectedCartItems.reduce((sum, item) => sum + (item.price || 0) * (item.quantity || 1), 0),
        [selectedCartItems]
    );

    // 1. Listen to active cart items in Firestore
    useEffect(() => {
        if (!user?.uid) {
            // Signing out leaves an empty cart for the next visitor on this
            // device; otherwise show the guest's device cart.
            if (lastUid.current) clearGuestCart();
            lastUid.current = null;
            setCartItems(loadGuestCart());
            setLoadingCart(false);
            setCartLoadedFor(null);
            return;
        }
        lastUid.current = user.uid;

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
                // While services are paused, service lines stay in Firestore but out of the cart UI.
                setCartItems(SERVICES_ENABLED ? items : items.filter((item) => !isServiceCartItem(item)));
                setLoadingCart(false);
                setCartLoadedFor(user.uid);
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
        if (!user?.uid || !SERVICES_ENABLED) {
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

    const isItemInCart = (identifier: { serviceId?: string; subServiceId?: string; courseId?: string; productId?: string }) => {
        if (identifier.courseId) {
            return cartItems.some((item) => item.courseId === identifier.courseId);
        }
        if (identifier.subServiceId) {
            return cartItems.some((item) => item.subServiceId === identifier.subServiceId);
        }
        if (identifier.productId) {
            return cartItems.some((item) => item.productId === identifier.productId);
        }
        return false;
    };

    // Guest carts live on the device: change the local list and save it.
    const setGuestItems = (items: CartItem[]) => {
        saveGuestCart(items);
        setCartItems(items);
    };

    const updateQuantity = async (cartItemId: string, newQty: number): Promise<boolean> => {
        if (newQty <= 0) {
            return removeFromCart(cartItemId);
        }
        if (!user?.uid || isGuestCartId(cartItemId)) {
            setGuestItems(cartItems.map((ci) => (ci.id === cartItemId ? { ...ci, quantity: newQty } : ci)));
            return true;
        }
        try {
            await updateDoc(doc(db, "cart", cartItemId), {
                quantity: newQty,
                updatedAt: serverTimestamp(),
            });
            return true;
        } catch (error: any) {
            console.error("CartContext: error updating quantity:", error);
            toast.error("Failed to update item quantity");
            return false;
        }
    };

    const addToCart = async (
        item: Omit<CartItem, "id" | "userId" | "madePayment" | "createdAt">
    ): Promise<string | null> => {
        if (!user?.uid) {
            // Services need an account (and are paused for launch).
            if (isServiceCartItem(item as CartItem)) {
                promptSignIn({ reason: "book services" });
                return null;
            }
            // Guest: keep it on this device; it moves to the account at sign-in.
            const { items, outcome, id } = addGuestItem(cartItems, item);
            if (outcome === "duplicate") {
                toast.info("This course is already in your cart");
                setIsCartOpen(true);
                return null;
            }
            setGuestItems(items);
            toast.success(
                outcome === "incremented"
                    ? "Updated product quantity in cart!"
                    : item.type === "course" ? "Course added to cart!" : "Product added to cart!"
            );
            if (outcome === "incremented") setIsCartOpen(true);
            return id;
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
            } else if (item.type === "product" && item.productId) {
                // If product with same variant exists in cart, increment quantity
                const existingProduct = cartItems.find(
                    (ci) => ci.productId === item.productId && ci.variantId === item.variantId
                );
                if (existingProduct) {
                    const nextQty = (existingProduct.quantity || 1) + (item.quantity || 1);
                    await updateQuantity(existingProduct.id, nextQty);
                    toast.success("Updated product quantity in cart!");
                    setIsCartOpen(true);
                    return existingProduct.id;
                }
            } else if (item.subServiceId) {
                const alreadyInCart = cartItems.some((ci) => ci.subServiceId === item.subServiceId);
                if (alreadyInCart) {
                    toast.info("This service is already in your cart");
                    setIsCartOpen(true);
                    return null;
                }
            }

            // Firestore refuses `undefined` field values (the client SDK doesn't ignore them),
            // and a product without variants has no variantId/variantTitle: drop them, or
            // every such product fails to reach the cart (QA BUG-033).
            const docData = Object.fromEntries(
                Object.entries({
                    userId: user.uid,
                    madePayment: false,
                    type: item.type || "service",
                    quantity: item.quantity || 1,
                    createdAt: serverTimestamp(),
                    ...item,
                }).filter(([, value]) => value !== undefined)
            );

            const docRef = await addDoc(collection(db, "cart"), docData);
            const successMsg =
                item.type === "course"
                    ? "Course added to cart!"
                    : item.type === "product"
                    ? "Product added to cart!"
                    : "Service added to cart!";
            toast.success(successMsg);
            return docRef.id;
        } catch (error: any) {
            console.error("CartContext: error adding to cart:", error);
            toast.error(error?.message || "Failed to add item to cart");
            return null;
        }
    };

    // Move a guest's device cart into their account once it has loaded. Each
    // line goes through addToCart, so a product already in the account cart
    // gains quantity instead of appearing twice.
    useEffect(() => {
        if (!user?.uid || cartLoadedFor !== user.uid) return;
        const guestItems = loadGuestCart();
        if (guestItems.length === 0) return;
        clearGuestCart();
        (async () => {
            for (const line of guestItems) {
                await addToCart(toCartInput(line));
            }
            setIsCartOpen(true);
        })();
        // Runs once per loaded cart; addToCart is recreated every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.uid, cartLoadedFor]);

    const removeFromCart = async (cartItemId: string): Promise<boolean> => {
        if (!user?.uid || isGuestCartId(cartItemId)) {
            setGuestItems(cartItems.filter((ci) => ci.id !== cartItemId));
            toast.success("Item removed from cart");
            return true;
        }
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
        if (!user?.uid) {
            setGuestItems([]);
            toast.success("Cart cleared");
            return;
        }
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
                selectedItemIds,
                toggleSelectItem,
                selectAllItems,
                deselectAllItems,
                isItemSelected,
                selectedCartItems,
                selectedTotalAmount,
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
                updateQuantity,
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
    selectedItemIds: [],
    toggleSelectItem: () => {},
    selectAllItems: () => {},
    deselectAllItems: () => {},
    isItemSelected: () => false,
    selectedCartItems: [],
    selectedTotalAmount: 0,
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
    updateQuantity: async () => true,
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
