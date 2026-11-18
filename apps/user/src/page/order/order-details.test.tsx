import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";

/**
 * Component-level tests for the order details page (spec 0003a + 0003c, user side).
 * We mock at the boundaries only: Firebase (the order + liveLocations listeners and
 * the callables), Google Maps, the router, and sonner. The behaviour a user relies on
 * (which settlement action shows, what the buttons call, when the review prompt
 * appears) is exercised for real. The live-map math (interpolation, heading, stale) is
 * a browser concern and is left to /check verify.
 */

const h = vi.hoisted(() => ({
    orderNext: undefined as ((snap: unknown) => void) | undefined,
    liveNext: undefined as ((snap: unknown) => void) | undefined,
    unsub: vi.fn(),
    // Every callable invocation lands here as { name, payload }.
    calls: [] as { name: string; payload: unknown }[],
    // Per-name result override; defaults to a resolved success.
    resultFor: {} as Record<string, () => Promise<unknown>>,
}));

// These cover the service-order page itself, so services are on here (they're paused for
// launch, when the page shows a "paused" notice instead: user.services-off.spec).
vi.mock("@/lib/features", () => ({ SERVICES_ENABLED: true, REFERRALS_ENABLED: false, featureEnabled: () => true }));
vi.mock("@/config/firebase", () => ({ db: {}, functions: {}, auth: { currentUser: { uid: "client1" } } }));

vi.mock("firebase/firestore", () => ({
    doc: (_db: unknown, coll: string, id: string) => ({ coll, id }),
    getDoc: () => Promise.resolve({ data: () => ({ ratingSum: 41, ratingCount: 10 }) }),
    onSnapshot: (ref: { coll: string }, next: (s: unknown) => void) => {
        if (ref.coll === "orders") h.orderNext = next;
        else h.liveNext = next;
        return h.unsub;
    },
    Timestamp: class {},
}));

vi.mock("firebase/functions", () => ({
    httpsCallable: (_fns: unknown, name: string) => (payload: unknown) => {
        h.calls.push({ name, payload });
        return (h.resultFor[name] ?? (() => Promise.resolve({ data: { success: true } })))();
    },
}));

vi.mock("@/components/map/live-tracking-map.tsx", () => ({
    LiveTrackingMap: () => <div data-testid="live-tracking-map" />,
}));

vi.mock("react-router-dom", async (orig) => {
    const actual = await orig<typeof import("react-router-dom")>();
    return { ...actual, useParams: () => ({ id: "order1" }) };
});

// Approving or disputing asks for photo evidence first. The camera dialog is a
// browser concern: stand it in with a button that hands back one photo.
vi.mock("@/components/modals/photo-capture-modal", () => ({
    PhotoCaptureModal: ({ isOpen, onPhotosCapture }: { isOpen: boolean; onPhotosCapture: (p: unknown[]) => Promise<void> }) =>
        isOpen ? <button onClick={() => onPhotosCapture([TEST_PHOTO])}>Submit photos</button> : null,
}));

// Storage upload is a boundary; it returns each photo with a download URL.
vi.mock("@/services/storage-service", () => ({
    uploadPhotosToStorage: (_order: string, _uid: string, _isProvider: boolean, photos: object[]) =>
        Promise.resolve(photos.map((p) => ({ ...p, url: "https://storage.test/photo-1.jpg" }))),
}));

const TEST_PHOTO = { blob: new Blob(["x"]), timestamp: 1_700_000_000_000, deviceSource: "web", location: null, sequenceNumber: 1 };
const EXPECTED_PHOTOS = [
    { url: "https://storage.test/photo-1.jpg", timestamp: 1_700_000_000_000, deviceSource: "web", location: null, sequenceNumber: 1 },
];

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import OrderDetailsPage from "./order-details.tsx";

// A timestamp-like value with the toDate/toMillis the page reads.
const tsAt = (ms: number) => ({ toDate: () => new Date(ms), toMillis: () => ms });

const baseOrder = (over: Record<string, unknown> = {}) => ({
    id: "order1",
    bookingId: "bk1",
    trackOrderId: "order1",
    orderType: "service",
    orderStatus: "confirmed",
    paymentStatus: "paid",
    service: { serviceName: "Plumbing", subcategoryName: "Pipes", subServiceName: "Leak fix", serviceId: "svc1" },
    totalAmount: 5000,
    dueDate: tsAt(Date.now() - 60 * 60 * 1000), // due 1h ago by default
    preferredDate: "2026-07-27",
    preferredTime: "10:00",
    userId: "client1",
    userName: "Ada Client",
    providerId: "prov1",
    providerName: "Ben Provider",
    location: "12 Test St",
    userLocation: { latitude: 6.5, longitude: 3.3 },
    rating: null,
    createdAt: tsAt(Date.now() - 2 * 60 * 60 * 1000),
    statusHistory: { confirmed: tsAt(Date.now() - 2 * 60 * 60 * 1000) },
    ...over,
});

// Push an order snapshot into the page's order listener.
async function emitOrder(order: Record<string, unknown>) {
    await act(async () => {
        h.orderNext?.({ exists: () => true, id: order.id, data: () => order });
    });
}

beforeAll(() => {
    // Minimal google stub so LiveMap (rendered only while en route) does not throw.
    (window as unknown as { google: unknown }).google = {
        maps: {
            Size: class { constructor(_w: number, _h: number) {} },
            SymbolPath: { FORWARD_CLOSED_ARROW: 1 },
            LatLngBounds: class { extend() {} },
            DirectionsService: class { route() {} },
            TravelMode: { DRIVING: "DRIVING" },
            geometry: { spherical: { computeHeading: () => 0, computeDistanceBetween: () => 1000 } },
        },
    };
});

beforeEach(() => {
    h.orderNext = undefined;
    h.liveNext = undefined;
    h.calls = [];
    h.resultFor = {};
    vi.clearAllMocks();
});

describe("OrderDetailsPage — settlement (spec 0003a)", () => {
    it("shows a prominent Approve and Report-a-problem action when completed", async () => {
        // covers: AC-3
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "completed" }));

        expect(await screen.findByText(/did you get the service\?/i)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /approve service/i })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /report a problem/i })).toBeInTheDocument();
    });

    it("does not show the settlement actions before the order is completed", async () => {
        // covers: AC-3 (negative)
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "service_started" }));

        expect(screen.queryByRole("button", { name: /approve service/i })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /report a problem/i })).not.toBeInTheDocument();
    });

    it("Approve asks for photos, then calls updateOrderStatus with newStatus approved", async () => {
        // covers: AC-4
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "completed" }));

        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: /approve service/i }));
        expect(h.calls.some((c) => c.name === "updateOrderStatus")).toBe(false);
        await user.click(await screen.findByRole("button", { name: /submit photos/i }));

        await waitFor(() =>
            expect(h.calls).toContainEqual({
                name: "updateOrderStatus",
                payload: { orderId: "order1", newStatus: "approved", userApprovalPhotos: EXPECTED_PHOTOS },
            })
        );
    });

    it("Report a problem reveals a reason box, asks for photos, and disputes with the typed reason", async () => {
        // covers: AC-4
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "completed" }));

        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: /report a problem/i }));

        const reason = await screen.findByPlaceholderText(/what went wrong/i);
        await user.type(reason, "Provider never arrived");
        await user.click(screen.getByRole("button", { name: /add evidence/i }));
        await user.click(await screen.findByRole("button", { name: /submit photos/i }));

        await waitFor(() =>
            expect(h.calls).toContainEqual({
                name: "updateOrderStatus",
                payload: {
                    orderId: "order1",
                    newStatus: "disputed",
                    disputeReason: "Provider never arrived",
                    disputePhotos: EXPECTED_PHOTOS,
                },
            })
        );
    });

    it("blocks a dispute with an empty reason and does not call the backend", async () => {
        // covers: AC-4 (guard)
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "completed" }));

        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: /report a problem/i }));
        await user.click(await screen.findByRole("button", { name: /add evidence/i }));

        expect(toast.error).toHaveBeenCalled();
        expect(screen.queryByRole("button", { name: /submit photos/i })).not.toBeInTheDocument();
        expect(h.calls.some((c) => c.name === "updateOrderStatus")).toBe(false);
    });

    it("shows a dispute banner when the order is disputed", async () => {
        // covers: AC-4 (state)
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "disputed", disputeReason: "No show" }));

        expect(await screen.findByText(/you reported a problem/i)).toBeInTheDocument();
        expect(screen.getByText(/no show/i)).toBeInTheDocument();
    });

    it("marks an auto-approved order as approved (auto) in the status badge", async () => {
        // covers: AC-5 (display of the auto-approve outcome)
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "approved", autoApproved: true, rating: 4 }));

        expect(await screen.findByText(/approved \(auto\)/i)).toBeInTheDocument();
    });

    it("shows the locked scheduled-time hint before the due time", async () => {
        // covers: AC-2 (user-facing context for the server due-time gate)
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "confirmed", dueDate: tsAt(Date.now() + 3 * 60 * 60 * 1000) }));

        expect(await screen.findByText(/can only start the service at its scheduled time/i)).toBeInTheDocument();
    });

    it("shows the live-location banner only while the provider is en route", async () => {
        // covers: 0003b AC-1 (the live view is scoped to provider_en_route)
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "provider_en_route" }));
        expect(await screen.findByText(/on the way — live location/i)).toBeInTheDocument();

        await emitOrder(baseOrder({ orderStatus: "completed" }));
        expect(screen.queryByText(/on the way — live location/i)).not.toBeInTheDocument();
    });
});

describe("OrderDetailsPage — review prompt (spec 0003c)", () => {
    it("shows the optional review prompt when approved and not yet rated", async () => {
        // covers: AC-1
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "approved", rating: null }));

        expect(await screen.findByText(/rate your experience/i)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /submit review/i })).toBeInTheDocument();
    });

    it("hides the review prompt once the order already carries a rating", async () => {
        // covers: AC-1 (disappears after review)
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "approved", rating: 5 }));

        expect(screen.queryByText(/rate your experience/i)).not.toBeInTheDocument();
        expect(await screen.findByText(/you rated this order 5\/5/i)).toBeInTheDocument();
    });

    it("submits the two ratings and comment through submitReview", async () => {
        // covers: AC-2 (client side)
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "approved", rating: null }));

        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: /provider: 5 stars/i }));
        await user.click(screen.getByRole("button", { name: /service: 4 stars/i }));
        await user.type(screen.getByPlaceholderText(/add a comment/i), "Excellent");
        await user.click(screen.getByRole("button", { name: /submit review/i }));

        await waitFor(() =>
            expect(h.calls).toContainEqual({
                name: "submitReview",
                payload: { orderId: "order1", providerRating: 5, serviceRating: 4, comment: "Excellent" },
            })
        );
    });

    it("requires both ratings before submitting a review", async () => {
        // covers: AC-1 (guard)
        render(<OrderDetailsPage />);
        await emitOrder(baseOrder({ orderStatus: "approved", rating: null }));

        const user = userEvent.setup();
        // Only the provider rating is set; the service rating is still 0.
        await user.click(await screen.findByRole("button", { name: /provider: 3 stars/i }));
        await user.click(screen.getByRole("button", { name: /submit review/i }));

        expect(toast.error).toHaveBeenCalled();
        expect(h.calls.some((c) => c.name === "submitReview")).toBe(false);
    });
});
