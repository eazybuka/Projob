import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * Component-level tests for the payment summary page.
 * Boundaries mocked: Firebase (load request by id + the payment callable) and the
 * router. The fee maths and the load/error states are exercised for real.
 */

const h = vi.hoisted(() => ({
    getDoc: vi.fn(),
    initFn: vi.fn(),
    navigate: vi.fn(),
    query: "requestId=req1",
}));

vi.mock("@/config/firebase", () => ({ db: {}, functions: {} }));

vi.mock("firebase/firestore", () => ({
    doc: () => ({}),
    getDoc: h.getDoc,
    onSnapshot: () => () => {},
}));

vi.mock("firebase/functions", () => ({
    httpsCallable: () => h.initFn,
}));

vi.mock("@/context/auth-context", () => ({
    useAuth: () => ({ user: { email: "buyer@example.com", displayName: "Buyer" } }),
}));

vi.mock("react-router-dom", async (orig) => {
    const actual = await orig<typeof import("react-router-dom")>();
    return {
        ...actual,
        useNavigate: () => h.navigate,
        useSearchParams: () => [new URLSearchParams(h.query)],
    };
});

import PaymentSummary from "./payment-summary.tsx";

const acceptedRequest = (over: Record<string, unknown> = {}) => ({
    exists: () => true,
    data: () => ({
        status: "accepted",
        paymentStatus: "unpaid",
        services: [
            { subServiceName: "Pipe fix", subcategoryName: "Plumbing", duration: "1h", price: 5000 },
        ],
        totalAmount: 5000,
        cartIds: ["c1"],
        acceptedByName: "Ada Provider",
        acceptedByProfileImage: "",
        acceptedByRating: 4.5,
        acceptedByDistance: 3,
        preferredDate: "2026-08-01",
        preferredTime: "10:00",
        userAddress: "12 Test Street",
        ...over,
    }),
});

beforeEach(() => {
    h.getDoc.mockReset();
    h.initFn.mockReset();
    h.navigate.mockReset();
    h.query = "requestId=req1";
});

describe("PaymentSummary", () => {
    it("loads the request by id and computes transport, VAT and total from the stored distance", async () => {
        // covers: AC-4
        h.getDoc.mockResolvedValue(acceptedRequest());
        render(<PaymentSummary />);

        // booking fee 5000 + transport (1000 + 3*50 = 1150) = 6150; VAT 7.5% = 461.25;
        // total 6611.25 -> rounded 6611.
        expect(await screen.findByText("Ada Provider")).toBeInTheDocument();
        expect(screen.getByText("₦1,150")).toBeInTheDocument();
        expect(screen.getByText("₦461")).toBeInTheDocument();
        expect(
            screen.getByRole("button", { name: /(proceed to checkout - ₦6,611|pay ₦6,611)/i })
        ).toBeInTheDocument();
    });

    it("shows the error state when no requestId is in the URL", async () => {
        // covers: AC-6 (payment side of refresh safety)
        h.query = "";
        render(<PaymentSummary />);
        expect(await screen.findByText(/couldn't load this payment/i)).toBeInTheDocument();
    });

    it("shows the error state when the request document is missing", async () => {
        // covers: AC-6
        h.getDoc.mockResolvedValue({ exists: () => false });
        render(<PaymentSummary />);
        expect(await screen.findByText(/couldn't load this payment/i)).toBeInTheDocument();
    });

    it("shows the error state when the request is not yet accepted", async () => {
        // covers: AC-4 guard against an unready request
        h.getDoc.mockResolvedValue(acceptedRequest({ status: "pending" }));
        render(<PaymentSummary />);
        expect(await screen.findByText(/couldn't load this payment/i)).toBeInTheDocument();
    });

    it("initializes payment with the request id and the request's cart ids", async () => {
        // covers: AC-4
        Object.defineProperty(window, "location", {
            configurable: true,
            value: { origin: "http://localhost", href: "" },
        });
        h.getDoc.mockResolvedValue(acceptedRequest());
        h.initFn.mockResolvedValue({ data: { success: true, authorization_url: "https://pay.test" } });
        render(<PaymentSummary />);

        const user = userEvent.setup();
        const paystackOption = await screen.findByText(/cards \/ transfer/i);
        await user.click(paystackOption);
        await user.click(await screen.findByRole("button", { name: /pay with paystack/i }));

        expect(h.initFn).toHaveBeenCalledTimes(1);
        const payload = h.initFn.mock.calls[0][0] as Record<string, unknown>;
        expect(payload.requestId).toBe("req1");
        expect(payload.cartIds).toEqual(["c1"]);
        expect(payload.amount).toBe(6611);
    });
});
