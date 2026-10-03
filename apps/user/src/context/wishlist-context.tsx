import React, { createContext, useContext, useEffect, useState } from "react";
import {
    doc,
    onSnapshot,
    setDoc,
    serverTimestamp,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "./auth-context";
import { type Product, type WishlistItem } from "@easybuka/shared";
import { toast } from "sonner";

interface WishlistContextType {
    wishlist: WishlistItem[];
    wishlistCount: number;
    isInWishlist: (productId: string) => boolean;
    toggleWishlist: (product: Product) => Promise<void>;
    removeFromWishlist: (productId: string) => Promise<void>;
    clearWishlist: () => Promise<void>;
}

const WishlistContext = createContext<WishlistContextType | undefined>(undefined);

const LOCAL_STORAGE_KEY = "easybuka_user_wishlist";

export const WishlistProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user } = useAuth();
    const [wishlist, setWishlist] = useState<WishlistItem[]>(() => {
        try {
            const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
            return cached ? JSON.parse(cached) : [];
        } catch {
            return [];
        }
    });

    // Sync from Firestore when user is authenticated
    useEffect(() => {
        if (!user?.uid) return;

        const wishlistRef = doc(db, "user_wishlists", user.uid);
        const unsub = onSnapshot(
            wishlistRef,
            (snap) => {
                if (snap.exists()) {
                    const data = snap.data();
                    const items: WishlistItem[] = data.items || [];
                    setWishlist(items);
                    try {
                        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
                    } catch (e) {
                        console.warn("Could not cache wishlist to localStorage:", e);
                    }
                }
            },
            (error) => {
                console.error("Error listening to wishlist:", error);
            }
        );

        return () => unsub();
    }, [user?.uid]);

    const persistWishlist = async (items: WishlistItem[]) => {
        setWishlist(items);
        try {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
        } catch (e) {
            console.warn(e);
        }

        if (user?.uid) {
            try {
                await setDoc(
                    doc(db, "user_wishlists", user.uid),
                    {
                        items,
                        updatedAt: serverTimestamp(),
                    },
                    { merge: true }
                );
            } catch (err) {
                console.error("Error persisting wishlist to Firestore:", err);
            }
        }
    };

    const isInWishlist = (productId: string): boolean => {
        return wishlist.some((item) => item.productId === productId);
    };

    const toggleWishlist = async (product: Product) => {
        if (isInWishlist(product.id)) {
            const updated = wishlist.filter((item) => item.productId !== product.id);
            await persistWishlist(updated);
            toast.info(`Removed "${product.title}" from saved items`);
        } else {
            const newItem: WishlistItem = {
                productId: product.id,
                productTitle: product.title,
                thumbnailUrl: product.thumbnailUrl || (product.images && product.images[0]) || "",
                price: product.price,
                compareAtPrice: product.compareAtPrice,
                categoryName: product.categoryName || "General",
                providerId: product.providerId,
                providerName: product.providerName,
                stock: product.stock,
                addedAt: new Date().toISOString(),
            };
            const updated = [newItem, ...wishlist];
            await persistWishlist(updated);
            toast.success(`Saved "${product.title}" to wishlist!`);
        }
    };

    const removeFromWishlist = async (productId: string) => {
        const updated = wishlist.filter((item) => item.productId !== productId);
        await persistWishlist(updated);
        toast.info("Item removed from saved list");
    };

    const clearWishlist = async () => {
        await persistWishlist([]);
    };

    return (
        <WishlistContext.Provider
            value={{
                wishlist,
                wishlistCount: wishlist.length,
                isInWishlist,
                toggleWishlist,
                removeFromWishlist,
                clearWishlist,
            }}
        >
            {children}
        </WishlistContext.Provider>
    );
};

export const useWishlist = () => {
    const context = useContext(WishlistContext);
    if (!context) {
        throw new Error("useWishlist must be used within a WishlistProvider");
    }
    return context;
};
