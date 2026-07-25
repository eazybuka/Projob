import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * Component-level tests for the booking form's submit behavior.
 * Boundaries mocked: Firebase (user + cart reads, the request write), the map
 * picker (its own Google Maps concerns are tested elsewhere), and the router.
 * We prove the created request shape and the navigation target, the two bug
 * fixes this feature shipped.
 */

const h = vi.hoisted(() => ({
    getDoc: vi.fn(),
    addDoc: vi.fn(),
    navigate: vi.fn(),
    query: "cartIds=c1,c2",
    userHasLocation: true,
}));

vi.mock("@/config/firebase.ts", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
    doc: (_db: unknown, col: string, id: string) => ({ _col: col, _id: id }),
    collection: () => ({}),
    serverTimestamp: () => "ts",
    getDoc: h.getDoc,
    addDoc: h.addDoc,
    onSnapshot: vi.fn(),
}));

vi.mock("@/context/auth-context", () => ({
    useAuth: () => ({ user: { uid: "u1", email: "buyer@example.com", displayName: "Buyer" } }),
}));

// The map picker pulls in Google Maps; stub it so the form renders without it.
vi.mock("@/components/location-picker.tsx", () => ({
    LocationPicker: () => <div data-testid="location-picker" />,
}));

vi.mock("react-router-dom", async (orig) => {
    const actual = await orig<typeof import("react-router-dom")>();
    return {
        ...actual,
        useNavigate: () => h.navigate,
        useSearchParams: () => [new URLSearchParams(h.query)],
    };
});

import BookServicePage from "./book-service.tsx";

const cartItem = (id: string) => ({
    exists: () => true,
    id,
    data: () => ({
        serviceId: "svc1",
        serviceName: "Plumbing",
        subcategoryId: "sub1",
        subcategoryName: "Pipes",
        subServiceId: "ss1",
        subServiceName: "Pipe fix",
        price: 2000,
        duration: "1h",
    }),
});

// getDoc is called for users/{uid} and for each cart/{id}; branch on the ref.
function wireReads() {
    h.getDoc.mockImplementation((ref: { _col: string; _id: string }) => {
        if (ref._col === "users") {
            return Promise.resolve({
                exists: () => true,
                data: () => ({
                    name: "Buyer",
                    email: "buyer@example.com",
                    phoneNumber: "08099998888",
                    location: h.userHasLocation
                        ? { latitude: 9, longitude: 7, address: "12 Test Street" }
                        : undefined,
                }),
            });
        }
        // a cart doc
        const snap = cartItem(ref._id);
        return Promise.resolve({ ...snap, id: ref._id });
    });
}

beforeEach(() => {
    h.getDoc.mockReset();
    h.addDoc.mockReset();
    h.navigate.mockReset();
    h.query = "cartIds=c1,c2";
    h.userHasLocation = true;
    wireReads();
});

describe("BookServicePage submit", () => {
    it("creates the request with paymentStatus unpaid and cartIds, then navigates to the match page", async () => {
        // covers: AC-1, AC-9
        h.addDoc.mockResolvedValue({ id: "newreq" });
        render(<BookServicePage />);

        // Wait for the form (cart + user reads resolved).
        const submit = await screen.findByRole("button", { name: /find available providers/i });

        // Address and phone prefill from the user doc; set the date and time.
        const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
        const timeInput = document.querySelector('input[type="time"]') as HTMLInputElement;
        fireEvent.change(dateInput, { target: { value: "2026-08-01" } });
        fireEvent.change(timeInput, { target: { value: "10:00" } });

        const user = userEvent.setup();
        await user.click(submit);

        expect(h.addDoc).toHaveBeenCalledTimes(1);
        const payload = h.addDoc.mock.calls[0][1] as Record<string, unknown>;
        expect(payload.paymentStatus).toBe("unpaid");
        expect(payload).not.toHaveProperty("payment_status");
        expect(payload.cartIds).toEqual(["c1", "c2"]);
        expect(payload.status).toBe("pending");

        expect(h.navigate).toHaveBeenCalledWith("/services/match-result/newreq");
    });

    it("disables submit and never redirects to /profile/settings when the user has no saved location", async () => {
        // covers: AC-9
        h.userHasLocation = false;
        render(<BookServicePage />);

        const submit = await screen.findByRole("button", { name: /find available providers/i });
        expect(submit).toBeDisabled();
        expect(h.navigate).not.toHaveBeenCalledWith("/profile/settings");
    });
});
