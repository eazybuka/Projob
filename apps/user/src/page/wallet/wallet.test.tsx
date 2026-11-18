import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * Wallet history merges wallet rows with confirmed card payments.
 * Boundaries mocked: Firestore listeners (keyed by the path they watch) and auth.
 */

const h = vi.hoisted(() => ({
    data: {} as Record<string, { id: string; data: Record<string, unknown> }[] | Record<string, unknown>>,
}));

vi.mock("@/config/firebase", () => ({ db: {}, functions: {} }));

vi.mock("firebase/firestore", () => ({
    doc: (_db: unknown, ...path: string[]) => ({ path: path.join("/"), kind: "doc" }),
    collection: (_db: unknown, ...path: string[]) => ({ path: path.join("/"), kind: "collection" }),
    query: (target: { path: string }) => target,
    orderBy: () => ({}),
    where: () => ({}),
    // Called as (target, next) or (target, options, next), like the real one.
    onSnapshot: (target: { path: string; kind: string }, ...args: unknown[]) => {
        const next = (typeof args[0] === "function" ? args[0] : args[1]) as (snap: unknown) => void;
        const value = h.data[target.path];
        const metadata = { fromCache: false, hasPendingWrites: false };
        if (target.kind === "doc") {
            next({ exists: () => !!value, data: () => value, metadata });
        } else {
            const rows = (value as { id: string; data: Record<string, unknown> }[]) || [];
            next({ docs: rows.map((r) => ({ id: r.id, data: () => r.data })), metadata });
        }
        return () => {};
    },
}));

vi.mock("firebase/functions", () => ({ httpsCallable: () => vi.fn() }));

vi.mock("@/context/auth-context", () => ({ useAuth: () => ({ user: { uid: "u1" } }) }));

import WalletPage from "./wallet.tsx";

const ts = (iso: string) => ({ toMillis: () => Date.parse(iso), toDate: () => new Date(iso) });

beforeEach(() => {
    h.data = {
        "wallets/u1": { balance: 2000, totalSpending: 0 },
        "wallets/u1/transactions": [
            {
                id: "w1",
                data: { type: "wallet_topup", direction: "credit", amount: 2000, status: "completed", title: "Wallet Top-Up", reference: "topup_1", createdAt: ts("2026-10-01T10:00:00Z") },
            },
        ],
        payments: [
            { id: "topup_1", data: { purpose: "wallet_topup", amount: 2000, status: "success", createdAt: ts("2026-10-01T10:00:00Z") } },
            { id: "mkt_1", data: { purpose: "marketplace", amount: 7500, status: "success", reference: "mkt_1", orderIds: ["o1"], verifiedAt: ts("2026-10-20T10:00:00Z") } },
        ],
    };
});

describe("WalletPage history", () => {
    it("lists a card marketplace purchase alongside wallet rows, newest first", () => {
        render(<WalletPage />);
        const rows = screen.getAllByRole("row").slice(1);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toHaveTextContent("Marketplace Order");
        expect(rows[0]).toHaveTextContent("Paid by card via Paystack");
        expect(rows[0]).toHaveTextContent("-₦7,500");
        expect(rows[1]).toHaveTextContent("Wallet Top-Up");
    });

    it("counts card payments in Total Spending on top of wallet spending", () => {
        h.data["wallets/u1"] = { balance: 2000, totalSpending: 1000 };
        render(<WalletPage />);
        expect(screen.getByText("Total Spending").closest("div")?.parentElement).toHaveTextContent("₦8,500");
    });

    it("does not count card payments as top-ups", () => {
        render(<WalletPage />);
        expect(screen.getByText("Total Top-Ups").closest("div")?.parentElement).toHaveTextContent("₦2,000");
    });
});
