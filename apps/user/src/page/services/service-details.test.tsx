import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * Component-level tests for the service details page (spec 0003c AC-5).
 * The page must show the real aggregated service rating (from services-catalog)
 * and a list of reviews, replacing the old hardcoded 4.9 / 768. We mock Firebase,
 * auth, the router, and sonner at the boundary; the rendered rating and review list
 * are exercised for real.
 */

const h = vi.hoisted(() => ({
    getDoc: vi.fn(),
    reviews: [] as { id: string; data: () => Record<string, unknown> }[],
}));

vi.mock("@/config/firebase.ts", () => ({ db: {} }));

vi.mock("@/context/auth-context", () => ({ useAuth: () => ({ user: { uid: "u1" } }) }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

vi.mock("react-router-dom", async (orig) => {
    const actual = await orig<typeof import("react-router-dom")>();
    return { ...actual, useNavigate: () => vi.fn(), useParams: () => ({ id: "svc1" }) };
});

vi.mock("firebase/firestore", () => ({
    doc: () => ({}),
    getDoc: h.getDoc,
    collection: (_db: unknown, name: string) => ({ __coll: name }),
    query: (coll: { __coll: string }) => ({ __coll: coll.__coll }),
    where: () => ({}),
    orderBy: () => ({}),
    limit: () => ({}),
    getDocs: async (q: { __coll: string }) =>
        q.__coll === "reviews"
            ? { docs: h.reviews, forEach: (fn: (d: unknown) => void) => h.reviews.forEach(fn) }
            : { docs: [], forEach: () => {} },
    addDoc: vi.fn(),
    deleteDoc: vi.fn(),
    serverTimestamp: () => ({}),
    Timestamp: class {},
}));

import ServiceDetailsPage from "./service-details.tsx";

const serviceDoc = (over: Record<string, unknown> = {}) => ({
    exists: () => true,
    id: "svc1",
    data: () => ({
        image: "",
        serviceName: "Plumbing",
        description: "Pipes and taps",
        subcategories: [],
        rating: 4.3,
        serviceRatingCount: 12,
        ...over,
    }),
});

beforeEach(() => {
    h.getDoc.mockReset();
    h.reviews = [];
});

describe("ServiceDetailsPage — real ratings (spec 0003c AC-5)", () => {
    it("shows the real aggregated service rating and review count in the header", async () => {
        // covers: AC-5
        h.getDoc.mockResolvedValue(serviceDoc());
        render(<ServiceDetailsPage />);

        // The aggregate shows in the hero and the Reviews section header; both are correct.
        expect((await screen.findAllByText("4.3")).length).toBeGreaterThan(0);
        // "(12 reviews)" is unique to the hero, proving the real count replaced the hardcoded one.
        expect(screen.getByText(/\(12 reviews\)/)).toBeInTheDocument();
    });

    it("renders the list of reviews for the service", async () => {
        // covers: AC-5
        h.getDoc.mockResolvedValue(serviceDoc());
        h.reviews = [
            { id: "o1", data: () => ({ userName: "Ada", comment: "Neat and fast", serviceRating: 5 }) },
            { id: "o2", data: () => ({ userName: "Bimpe", comment: "Good value", serviceRating: 4 }) },
        ];
        render(<ServiceDetailsPage />);

        expect(await screen.findByText("Ada")).toBeInTheDocument();
        expect(screen.getByText("Neat and fast")).toBeInTheDocument();
        expect(screen.getByText("Bimpe")).toBeInTheDocument();
    });

    it("shows a friendly empty state and a 'New' rating when there are no reviews", async () => {
        // covers: AC-5 (edge: unrated service)
        h.getDoc.mockResolvedValue(serviceDoc({ rating: null, serviceRatingCount: 0 }));
        render(<ServiceDetailsPage />);

        expect(await screen.findByText(/no reviews yet/i)).toBeInTheDocument();
        expect(screen.getByText("New")).toBeInTheDocument();
        expect(screen.getByText(/\(0 reviews\)/)).toBeInTheDocument();
    });
});
