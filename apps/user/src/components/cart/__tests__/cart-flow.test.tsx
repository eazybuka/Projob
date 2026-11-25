import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { CartProvider, useCart } from "@/context/cart-context";
import { AuthPromptProvider } from "@/context/auth-prompt-context";
import { CartDrawer } from "../CartDrawer";
import { installMemoryLocalStorage } from "@/test/memory-storage";

installMemoryLocalStorage();

vi.mock("@/config/firebase", () => ({ db: {} }));

// Launch flag, switchable per test (services ship paused).
const features = vi.hoisted(() => ({ servicesEnabled: false }));
vi.mock("@/lib/features", () => ({
    get SERVICES_ENABLED() {
        return features.servicesEnabled;
    },
    featureEnabled: () => features.servicesEnabled,
}));

// Signed in by default; a test can set auth.user = null to browse as a guest.
const auth = vi.hoisted(() => ({ user: { uid: "test-user-123", email: "test@example.com" } as { uid: string; email: string } | null }));
vi.mock("@/context/auth-context", () => ({
    useAuth: () => ({ user: auth.user }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

vi.mock("firebase/firestore", () => ({
    collection: (_db: unknown, name: string) => ({ name }),
    query: (c: unknown) => c,
    where: () => ({}),
    orderBy: () => ({}),
    onSnapshot: (_query: unknown, _callback: (snap: unknown) => void) => {
        // Return dummy unsubscribe
        return () => {};
    },
    doc: (_db: unknown, coll: string, id: string) => ({ coll, id }),
    deleteDoc: vi.fn().mockResolvedValue(undefined),
    serverTimestamp: () => ({}),
    // platform_settings/marketplace for the minimum order; empty means the default.
    getDoc: vi.fn().mockResolvedValue({ exists: () => false, data: () => undefined }),
}));

function ConsumerComponent() {
    const { totalActiveCount, isCartOpen, setIsCartOpen } = useCart();
    return (
        <div>
            <span data-testid="cart-count">{totalActiveCount}</span>
            <span data-testid="drawer-status">{isCartOpen ? "open" : "closed"}</span>
            <button onClick={() => setIsCartOpen(true)}>Open</button>
        </div>
    );
}

describe("Cart System", () => {
    it("provides safe fallback defaults outside of CartProvider without crashing", () => {
        render(<ConsumerComponent />);
        expect(screen.getByTestId("cart-count").textContent).toBe("0");
        expect(screen.getByTestId("drawer-status").textContent).toBe("closed");
    });

    it("renders CartDrawer with both tabs and empty state", () => {
        render(
            <MemoryRouter>
                <AuthPromptProvider>
                <CartProvider>
                    <CartDrawer />
                </CartProvider>
                </AuthPromptProvider>
            </MemoryRouter>
        );

        // When closed, Sheet is not visible.
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("hides service tabs and CTAs while services are paused", async () => {
        features.servicesEnabled = false;
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AuthPromptProvider>
                <CartProvider>
                    <ConsumerComponent />
                    <CartDrawer />
                </CartProvider>
                </AuthPromptProvider>
            </MemoryRouter>
        );

        await user.click(screen.getByRole("button", { name: "Open" }));

        expect(await screen.findByRole("dialog")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /pending payments/i })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /browse services/i })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: /shop marketplace/i })).toBeInTheDocument();
    });

    it("opens CartDrawer when triggered and displays tabs", async () => {
        features.servicesEnabled = true;
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AuthPromptProvider>
                <CartProvider>
                    <ConsumerComponent />
                    <CartDrawer />
                </CartProvider>
                </AuthPromptProvider>
            </MemoryRouter>
        );

        await user.click(screen.getByRole("button", { name: "Open" }));

        // Sheet should now be open
        expect(await screen.findByRole("dialog")).toBeInTheDocument();
        const cartTab = screen.getByRole("button", { name: /cart items/i });
        const pendingTab = screen.getByRole("button", { name: /pending payments/i });
        expect(cartTab).toBeInTheDocument();
        expect(pendingTab).toBeInTheDocument();

        // Clicking Pending Payments switches view
        await user.click(pendingTab);
        expect(screen.getByText(/no pending payments/i)).toBeInTheDocument();
    });

    describe("as a guest", () => {
        afterEach(() => {
            auth.user = { uid: "test-user-123", email: "test@example.com" };
            localStorage.clear();
        });

        function GuestShopper() {
            const { cartCount, cartItems, addToCart } = useCart();
            const add = () => addToCart({ type: "product", productId: "p1", productTitle: "Shea butter", price: 2500, quantity: 1 });
            return (
                <div>
                    <span data-testid="guest-count">{cartCount}</span>
                    <span data-testid="guest-qty">{cartItems[0]?.quantity ?? 0}</span>
                    <button onClick={add}>Add</button>
                </div>
            );
        }

        it("keeps products on the device, adding to the quantity of a repeat", async () => {
            auth.user = null;
            const user = userEvent.setup();
            render(
                <MemoryRouter>
                    <AuthPromptProvider>
                        <CartProvider>
                            <GuestShopper />
                        </CartProvider>
                    </AuthPromptProvider>
                </MemoryRouter>
            );

            await user.click(screen.getByText("Add"));
            await user.click(screen.getByText("Add"));

            expect(screen.getByTestId("guest-count").textContent).toBe("1");
            expect(screen.getByTestId("guest-qty").textContent).toBe("2");
            const saved = JSON.parse(localStorage.getItem("eb.guestCart") || "[]");
            expect(saved).toHaveLength(1);
            expect(saved[0].id.startsWith("guest-")).toBe(true);
        });
    });
});
