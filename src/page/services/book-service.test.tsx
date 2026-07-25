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
    createServiceRequest: vi.fn(),
    navigate: vi.fn(),
    query: "cartIds=c1,c2",
    userHasLocation: true,
}));

vi.mock("@/config/firebase.ts", () => ({ db: {}, functions: {} }));

vi.mock("firebase/firestore", () => ({
    doc: (_db: unknown, col: string, id: string) => ({ _col: col, _id: id }),
    collection: () => ({}),
    serverTimestamp: () => "ts",
    getDoc: h.getDoc,
    onSnapshot: vi.fn(),
}));

// Service-request creation now goes through the createServiceRequest callable.
vi.mock("firebase/functions", () => ({
    httpsCallable: () => h.createServiceRequest,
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
    h.createServiceRequest.mockReset();
    h.navigate.mockReset();
    h.query = "cartIds=c1,c2";
    h.userHasLocation = true;
    wireReads();
});

describe("BookServicePage submit", () => {
    it("calls createServiceRequest with cartIds + scheduled end time, then navigates to the match page", async () => {
        // covers: AC-1, AC-9
        h.createServiceRequest.mockResolvedValue({ data: { success: true, requestId: "newreq" } });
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

        expect(h.createServiceRequest).toHaveBeenCalledTimes(1);
        const payload = h.createServiceRequest.mock.calls[0][0] as Record<string, unknown>;
        expect(payload.cartIds).toEqual(["c1", "c2"]);
        expect((payload.services as unknown[]).length).toBe(2);
        // Two 1h services from 10:00 → finishes 12:00, comfortably inside the curfew.
        expect(payload.scheduledEndTime).toBe("12:00");
        expect(payload.preferredTime).toBe("10:00");
        // Server-owned fields are not sent by the client.
        expect(payload).not.toHaveProperty("status");
        expect(payload).not.toHaveProperty("userId");

        expect(h.navigate).toHaveBeenCalledWith("/services/match-result/newreq");
    });

    it("blocks a booking that would run past 10 PM and never calls createServiceRequest", async () => {
        // covers: curfew (spec 0002). Two 1h services starting 21:30 would finish 23:30.
        render(<BookServicePage />);

        const submit = await screen.findByRole("button", { name: /find available providers/i });
        const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
        const timeInput = document.querySelector('input[type="time"]') as HTMLInputElement;
        fireEvent.change(dateInput, { target: { value: "2026-08-01" } });
        fireEvent.change(timeInput, { target: { value: "21:30" } });

        const user = userEvent.setup();
        await user.click(submit);

        expect(h.createServiceRequest).not.toHaveBeenCalled();
        expect(h.navigate).not.toHaveBeenCalled();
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
