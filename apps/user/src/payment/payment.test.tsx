import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";

/**
 * Component-level tests for the Paystack callback page.
 * Boundaries mocked: the payments/{reference} listener, the verify callable and
 * the router. The retry, settle and slow-fallback logic runs for real.
 */

const h = vi.hoisted(() => ({
    verify: vi.fn(),
    navigate: vi.fn(),
    emit: null as null | ((data: Record<string, unknown> | undefined) => void),
    query: "reference=topup_abc",
}));

vi.mock("@/config/firebase", () => ({ db: {}, functions: {} }));

vi.mock("firebase/firestore", () => ({
    doc: () => ({}),
    onSnapshot: (_ref: unknown, next: (snap: { data: () => unknown }) => void) => {
        h.emit = (data) => next({ data: () => data });
        return () => {};
    },
}));

vi.mock("firebase/functions", () => ({
    httpsCallable: () => h.verify,
}));

vi.mock("@/context/auth-context", () => ({
    useAuth: () => ({ loading: false }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("react-router-dom", async (orig) => {
    const actual = await orig<typeof import("react-router-dom")>();
    return {
        ...actual,
        useNavigate: () => h.navigate,
        useSearchParams: () => [new URLSearchParams(h.query)],
    };
});

import PaymentCallback from "./payment.tsx";
import { SLOW_AFTER_MS } from "./use-payment-confirmation.ts";

const networkError = () => Object.assign(new Error("network"), { code: "functions/unavailable" });

beforeEach(() => {
    vi.useFakeTimers();
    h.verify.mockReset();
    h.navigate.mockReset();
    h.emit = null;
    h.query = "reference=topup_abc";
});

afterEach(() => {
    vi.useRealTimers();
});

const flush = () => act(async () => {
    await vi.advanceTimersByTimeAsync(0);
});

describe("PaymentCallback", () => {
    it("shows success when the webhook fulfils the payment after the verify call dropped", async () => {
        h.verify.mockRejectedValue(networkError());
        render(<PaymentCallback />);
        await flush();
        expect(screen.getByText("Confirming Your Payment")).toBeInTheDocument();

        act(() => h.emit?.({ status: "success", fulfillment: { result: { amount: 5000 } } }));
        expect(screen.getByText("Payment Successful!")).toBeInTheDocument();
        expect(screen.getByText(/₦5,000 has been added/)).toBeInTheDocument();

        await act(async () => {
            await vi.advanceTimersByTimeAsync(2500);
        });
        expect(h.navigate).toHaveBeenCalledWith("/wallet", { replace: true });
    });

    it("retries the verify call and settles on its success", async () => {
        h.query = "reference=course_xyz";
        h.verify
            .mockRejectedValueOnce(networkError())
            .mockResolvedValueOnce({ data: { success: true, courseId: "c1" } });
        render(<PaymentCallback />);
        await flush();
        expect(h.verify).toHaveBeenCalledTimes(1);

        await act(async () => {
            await vi.advanceTimersByTimeAsync(3000);
        });
        expect(h.verify).toHaveBeenCalledTimes(2);
        expect(screen.getByText("Payment Successful!")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Start Learning" })).toBeInTheDocument();
    });

    it("says not charged only when the backend records the payment as abandoned", async () => {
        h.verify.mockRejectedValue(networkError());
        render(<PaymentCallback />);
        await flush();

        act(() => h.emit?.({ status: "pending" }));
        expect(screen.queryByText("Payment Failed")).not.toBeInTheDocument();

        act(() => h.emit?.({ status: "abandoned" }));
        expect(screen.getByText("Payment Failed")).toBeInTheDocument();
        expect(screen.getByText(/wasn't completed, so you haven't been charged/)).toBeInTheDocument();
    });

    it("falls back to a still-confirming state instead of failing when nothing answers", async () => {
        h.verify.mockRejectedValue(Object.assign(new Error("internal"), { code: "functions/internal" }));
        render(<PaymentCallback />);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS);
        });

        expect(screen.getByText("Still Confirming")).toBeInTheDocument();
        expect(screen.getByText(/please don't pay again/)).toBeInTheDocument();
        expect(screen.getByText("Reference: topup_abc")).toBeInTheDocument();
        expect(screen.queryByText("Payment Failed")).not.toBeInTheDocument();
    });

    it("fails straight away when the server rejects the reference", async () => {
        h.verify.mockRejectedValue(
            Object.assign(new Error("This reference is not a wallet top-up"), { code: "functions/invalid-argument" })
        );
        render(<PaymentCallback />);
        await flush();

        expect(screen.getByText("Payment Failed")).toBeInTheDocument();
        expect(screen.getByText("This reference is not a wallet top-up")).toBeInTheDocument();
        expect(h.verify).toHaveBeenCalledTimes(1);
    });

    it("shows the review state for a flagged payment", async () => {
        h.verify.mockReturnValue(new Promise(() => {}));
        render(<PaymentCallback />);
        await flush();

        act(() => h.emit?.({ status: "flagged" }));
        expect(screen.getByText("Payment Under Review")).toBeInTheDocument();
        expect(screen.getByText(/please don't pay again/)).toBeInTheDocument();
    });
});
