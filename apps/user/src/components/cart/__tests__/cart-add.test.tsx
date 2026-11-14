import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { CartProvider, useCart } from "@/context/cart-context";
import { AuthPromptProvider } from "@/context/auth-prompt-context";
import { installMemoryLocalStorage } from "@/test/memory-storage";

/**
 * QA BUG-033: a product with no variants has no variantId, and the real Firestore SDK
 * refuses `undefined` field values, so Buy Now / Add to Cart failed for such products.
 * The addDoc mock below rejects undefined values the same way the SDK does.
 */
installMemoryLocalStorage();

const h = vi.hoisted(() => ({ written: [] as Record<string, unknown>[] }));
vi.mock("@/config/firebase", () => ({ db: {} }));
vi.mock("@/lib/features", () => ({ SERVICES_ENABLED: false, featureEnabled: () => false }));
vi.mock("@/context/auth-context", () => ({ useAuth: () => ({ user: { uid: "buyer-1", email: "b@example.com" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("firebase/firestore", () => ({
    collection: (_db: unknown, name: string) => ({ name }),
    query: (c: unknown) => c,
    where: () => ({}),
    onSnapshot: () => () => {},
    doc: (_db: unknown, coll: string, id: string) => ({ coll, id }),
    deleteDoc: vi.fn().mockResolvedValue(undefined),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    serverTimestamp: () => ({ serverTimestamp: true }),
    addDoc: vi.fn(async (_ref: unknown, data: Record<string, unknown>) => {
        const bad = Object.entries(data).find(([, v]) => v === undefined);
        if (bad) throw new Error(`Function addDoc() called with invalid data. Unsupported field value: undefined (found in field ${bad[0]})`);
        h.written.push(data);
        return { id: "cart-1" };
    }),
}));

function AddProduct({ onResult }: { onResult: (id: string | null) => void }) {
    const { addToCart } = useCart();
    return (
        <button
            onClick={async () =>
                onResult(
                    await addToCart({
                        type: "product",
                        productId: "p1",
                        productTitle: "Bag",
                        variantId: undefined, // no variants
                        variantTitle: undefined,
                        price: 5000,
                        quantity: 1,
                        providerId: "seller-1",
                        providerName: "Seller",
                        shippingFee: 0,
                        stock: 10,
                    } as never)
                )
            }
        >
            add
        </button>
    );
}

describe("adding a product without variants to the cart", () => {
    it("saves it, leaving out the empty variant fields", async () => {
        const results: (string | null)[] = [];
        render(
            <MemoryRouter>
                <AuthPromptProvider>
                    <CartProvider>
                        <AddProduct onResult={(id) => results.push(id)} />
                    </CartProvider>
                </AuthPromptProvider>
            </MemoryRouter>
        );
        await userEvent.click(screen.getByText("add"));
        await waitFor(() => expect(results).toEqual(["cart-1"]));
        expect(h.written).toHaveLength(1);
        expect(h.written[0]).toMatchObject({ userId: "buyer-1", productId: "p1", madePayment: false, type: "product" });
        expect("variantId" in h.written[0]).toBe(false);
    });
});
