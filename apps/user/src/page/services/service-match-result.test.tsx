import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * Component-level tests for the service match result page.
 * We mock at the boundaries only: Firebase (the request listener + provider read),
 * Google Maps, and the router. Everything the user perceives (which state renders,
 * the arrival estimate, navigation targets) is exercised for real.
 */

// Hoisted so the vi.mock factories below can reference them.
const h = vi.hoisted(() => ({
    onNext: undefined as ((snap: unknown) => void) | undefined,
    onError: undefined as ((err: unknown) => void) | undefined,
    unsub: vi.fn(),
    getDoc: vi.fn(),
    navigate: vi.fn(),
}));

vi.mock("@/config/firebase.ts", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
    doc: () => ({}),
    collection: () => ({}),
    query: () => ({}),
    where: () => ({}),
    limit: () => ({}),
    getDocs: vi.fn().mockResolvedValue({
        forEach: (cb: (doc: any) => void) => {
            cb({
                id: "prov-1",
                data: () => ({
                    firstName: "Oluwatayo",
                    lastName: "David",
                    role: "provider",
                    rating: 4.8,
                    ratingCount: 12,
                    expertiseType: "dry-cleaning",
                }),
            });
        },
        docs: [],
        size: 1,
    }),
    onSnapshot: (_ref: unknown, next: (s: unknown) => void, error: (e: unknown) => void) => {
        h.onNext = next;
        h.onError = error;
        return h.unsub;
    },
    getDoc: h.getDoc,
}));

vi.mock("@react-google-maps/api", () => ({
    useJsApiLoader: () => ({ isLoaded: true }),
    GoogleMap: ({ children }: { children?: React.ReactNode }) => <div data-testid="map">{children}</div>,
    Marker: () => <div data-testid="marker" />,
}));

vi.mock("react-router-dom", async (orig) => {
    const actual = await orig<typeof import("react-router-dom")>();
    return { ...actual, useNavigate: () => h.navigate, useParams: () => ({ id: "req1" }) };
});

// The waiting view is a live radar map (Leaflet + its own provider query); its
// internals are a browser concern, so stand it in with a marker we can assert on.
vi.mock("@/components/map/searching-radar-map.tsx", () => ({
    SearchingRadarMap: () => <div data-testid="searching-radar" />,
}));

import ServiceMatchResult from "./service-match-result.tsx";

const acceptedData = (over: Record<string, unknown> = {}) => ({
    status: "accepted",
    acceptedBy: "prov1",
    acceptedByName: "Ada Provider",
    acceptedByEmail: "ada@example.com",
    acceptedByPhone: "08011112222",
    acceptedByProfileImage: "",
    acceptedByRating: 4.5,
    acceptedByDistance: 3,
    cartIds: ["c1", "c2"],
    totalAmount: 2000,
    userLocation: { latitude: 9, longitude: 7 },
    services: [
        { subServiceName: "Pipe fix", subcategoryName: "Plumbing", duration: "1h", price: 2000 },
    ],
    ...over,
});

const providerDoc = {
    exists: () => true,
    data: () => ({ location: { latitude: 9.1, longitude: 7.1 }, reviewsCount: 12 }),
};

// Deliver a snapshot to the component's onSnapshot handler, flushing async work.
async function emit(data: Record<string, unknown> | null) {
    const snap = data === null ? { exists: () => false } : { exists: () => true, data: () => data };
    await act(async () => {
        h.onNext?.(snap);
    });
}

beforeEach(() => {
    h.onNext = undefined;
    h.onError = undefined;
    h.getDoc.mockReset();
    h.navigate.mockReset();
});

describe("ServiceMatchResult", () => {
    it("shows the waiting state before any snapshot arrives", () => {
        // covers: AC-2
        render(<ServiceMatchResult />);
        expect(screen.getByTestId("searching-radar")).toBeInTheDocument();
    });

    it("keeps showing the waiting state while the request is pending", async () => {
        // covers: AC-2
        render(<ServiceMatchResult />);
        await emit({ status: "pending" });
        expect(screen.getByTestId("searching-radar")).toBeInTheDocument();
    });

    it("renders the matched provider with identity, rating, reviews, distance and arrival", async () => {
        // covers: AC-3, AC-7
        h.getDoc.mockResolvedValue(providerDoc);
        render(<ServiceMatchResult />);
        await emit(acceptedData());

        expect(await screen.findByText("Ada Provider")).toBeInTheDocument();
        expect(screen.getByText(/verified/i)).toBeInTheDocument();
        expect(screen.getByText("4.5")).toBeInTheDocument();
        expect(screen.getByText(/\(12 reviews\)/)).toBeInTheDocument();
        expect(screen.getByText(/3\.0 km away/)).toBeInTheDocument();
        // 3 km / 25 km/h * 60 = 7.2 -> rounded 7
        expect(screen.getByText(/~7 min away/)).toBeInTheDocument();
        expect(screen.getByText("Pipe fix")).toBeInTheDocument();
        expect(screen.getByText("ada@example.com")).toBeInTheDocument();
        expect(screen.getByText("08011112222")).toBeInTheDocument();
    });

    it("hides the distance and arrival chips when distance is zero", async () => {
        // covers: AC-3
        h.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ reviewsCount: 0 }) });
        render(<ServiceMatchResult />);
        await emit(acceptedData({ acceptedByDistance: 0 }));

        expect(await screen.findByText("Ada Provider")).toBeInTheDocument();
        expect(screen.queryByText(/km away/)).not.toBeInTheDocument();
        expect(screen.queryByText(/min away/)).not.toBeInTheDocument();
    });

    it("proceeds to payment with the request id", async () => {
        // covers: AC-4
        h.getDoc.mockResolvedValue(providerDoc);
        render(<ServiceMatchResult />);
        await emit(acceptedData());

        const user = userEvent.setup();
        await user.click(await screen.findByRole("button", { name: /proceed to payment/i }));
        expect(h.navigate).toHaveBeenCalledWith("/services/payment-summary?requestId=req1");
    });

    it("shows the no-providers state and Retry returns to the booking form with the same cart", async () => {
        // covers: AC-5
        render(<ServiceMatchResult />);
        await emit({ status: "no_providers_available", cartIds: ["c1", "c2"] });

        expect(screen.getByRole("heading", { name: /no provider found/i })).toBeInTheDocument();
        expect(screen.queryByTestId("searching-radar")).not.toBeInTheDocument();

        const user = userEvent.setup();
        await user.click(screen.getByRole("button", { name: /try again/i }));
        expect(h.navigate).toHaveBeenCalledWith("/services/book-service?cartIds=c1,c2");
    });

    it("goes back to services from the no-providers state", async () => {
        // covers: AC-5
        render(<ServiceMatchResult />);
        await emit({ status: "no_providers_available" });

        const user = userEvent.setup();
        await user.click(screen.getByRole("button", { name: /go back/i }));
        expect(h.navigate).toHaveBeenCalledWith("/services");
    });

    it("shows the error state when the request document is missing", async () => {
        // covers: AC-6
        render(<ServiceMatchResult />);
        await emit(null);
        expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
    });

    it("shows the error state when the snapshot listener errors", async () => {
        // covers: AC-6
        render(<ServiceMatchResult />);
        await act(async () => {
            h.onError?.(new Error("permission denied"));
        });
        expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
    });

    it("unsubscribes the listener on unmount", () => {
        // covers: AC-7
        const { unmount } = render(<ServiceMatchResult />);
        unmount();
        expect(h.unsub).toHaveBeenCalled();
    });

    it("prefers the provider's real aggregated rating and count from the users doc", async () => {
        // covers: AC-5 (spec 0003c) — real rating replaces the accept-time snapshot
        h.getDoc.mockResolvedValue({
            exists: () => true,
            data: () => ({ location: { latitude: 9.1, longitude: 7.1 }, rating: 4.8, ratingCount: 30 }),
        });
        render(<ServiceMatchResult />);
        await emit(acceptedData({ acceptedByRating: 4.5 }));

        expect(await screen.findByText("Ada Provider")).toBeInTheDocument();
        expect(screen.getByText("4.8")).toBeInTheDocument();
        expect(screen.getByText(/\(30 reviews\)/)).toBeInTheDocument();
        expect(screen.queryByText("4.5")).not.toBeInTheDocument();
    });

    it("falls back to the accept-time rating when the provider has no aggregate yet", async () => {
        // covers: AC-5 (spec 0003c) — legacy provider without ratingSum/ratingCount
        h.getDoc.mockResolvedValue({
            exists: () => true,
            data: () => ({ location: { latitude: 9.1, longitude: 7.1 } }),
        });
        render(<ServiceMatchResult />);
        await emit(acceptedData({ acceptedByRating: 4.2 }));

        expect(await screen.findByText("Ada Provider")).toBeInTheDocument();
        expect(screen.getByText("4.2")).toBeInTheDocument();
    });
});
