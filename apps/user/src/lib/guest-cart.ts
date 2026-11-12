import type { CartItem } from "@/context/cart-context";

/**
 * The cart of a visitor who hasn't signed in, kept on this device. It uses the
 * account cart's item shape; ids start with "guest-". At sign-in CartProvider
 * moves every line into the account cart and clears this one.
 */
export type GuestCartInput = Omit<CartItem, "id" | "userId" | "madePayment" | "createdAt">;

const KEY = "eb.guestCart";

export const isGuestCartId = (id: string): boolean => id.startsWith("guest-");

export function loadGuestCart(): CartItem[] {
    try {
        const raw = localStorage.getItem(KEY);
        const items = raw ? JSON.parse(raw) : [];
        return Array.isArray(items) ? (items as CartItem[]) : [];
    } catch {
        return [];
    }
}

export function saveGuestCart(items: CartItem[]): void {
    try {
        if (items.length === 0) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, JSON.stringify(items));
    } catch (err) {
        console.warn("Could not save the cart on this device:", err);
    }
}

export function clearGuestCart(): void {
    saveGuestCart([]);
}

export type GuestAddOutcome = "added" | "incremented" | "duplicate";

/**
 * Add an item to a guest cart with the account cart's rules: the same product
 * and variant adds to the quantity, a course already in the cart is refused.
 */
export function addGuestItem(
    items: CartItem[],
    item: GuestCartInput,
    makeId: () => string = () => `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
): { items: CartItem[]; outcome: GuestAddOutcome; id: string | null } {
    if (item.type === "course" && item.courseId) {
        const existing = items.find((ci) => ci.courseId === item.courseId);
        if (existing) return { items, outcome: "duplicate", id: null };
    } else if (item.type === "product" && item.productId) {
        const existing = items.find((ci) => ci.productId === item.productId && ci.variantId === item.variantId);
        if (existing) {
            const quantity = (existing.quantity || 1) + (item.quantity || 1);
            return {
                items: items.map((ci) => (ci.id === existing.id ? { ...ci, quantity } : ci)),
                outcome: "incremented",
                id: existing.id,
            };
        }
    }
    const id = makeId();
    const line: CartItem = {
        ...item,
        id,
        userId: "",
        madePayment: false,
        type: item.type || "product",
        quantity: item.quantity || 1,
        createdAt: new Date().toISOString(),
    };
    return { items: [...items, line], outcome: "added", id };
}

/** The fields addToCart needs to recreate a guest line in the account cart. */
export function toCartInput(item: CartItem): GuestCartInput {
    // Drop the guest-only fields; the account cart sets its own.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, userId, madePayment, createdAt, ...rest } = item;
    return rest;
}
