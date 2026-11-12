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
import { useAuthPrompt } from "@/context/auth-prompt-context";
import { savePendingAction, takePendingAction } from "@/lib/pending-action";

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
    const { promptSignIn } = useAuthPrompt();
    // The uid whose saved items have loaded, so a guest's pending "save" is
    // applied on top of them rather than replaced by the first snapshot.
    const [wishlistLoadedFor, setWishlistLoadedFor] = useState<string | null>(null);
    const [wishlist, setWishlist] = useState<WishlistItem[]>(() => {
        try {
            const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
            return cached ? JSON.parse(cached) : [];
        } catch {
            return [];
        }
    });

    // Sync from Firestore when user is authenticated. Guests have no saved
    // items: clear the device cache so a signed-out visitor doesn't see the
    // previous account's list.
    useEffect(() => {
        if (!user?.uid) {
            setWishlist([]);
            setWishlistLoadedFor(null);
            try {
                localStorage.removeItem(LOCAL_STORAGE_KEY);
            } catch {
                // Storage unavailable: nothing cached either.
            }
            return;
        }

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
                setWishlistLoadedFor(user.uid);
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
        if (!user?.uid) {
            // Guest: ask them to sign in, then save it once their list loads.
            savePendingAction("wishlist-add", product);
            promptSignIn({ reason: "save items for later" });
            return;
        }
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

    // Finish a "save" a guest started before signing in (only adds, never
    // removes something already saved).
    useEffect(() => {
        if (!user?.uid || wishlistLoadedFor !== user.uid) return;
        const pending = takePendingAction<Product>("wishlist-add");
        if (pending && !isInWishlist(pending.id)) toggleWishlist(pending);
        // Runs once per loaded list; the helpers are recreated every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.uid, wishlistLoadedFor]);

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
