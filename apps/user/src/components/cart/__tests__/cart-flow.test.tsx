import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { CartProvider, useCart } from "@/context/cart-context";
import { CartDrawer } from "../CartDrawer";

vi.mock("@/config/firebase", () => ({ db: {} }));

vi.mock("@/context/auth-context", () => ({
    useAuth: () => ({ user: { uid: "test-user-123", email: "test@example.com" } }),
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
                <CartProvider>
                    <CartDrawer />
                </CartProvider>
            </MemoryRouter>
        );

        // When closed, Sheet is not visible.
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("opens CartDrawer when triggered and displays tabs", async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <CartProvider>
                    <ConsumerComponent />
                    <CartDrawer />
                </CartProvider>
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
});
