import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

/**
 * Field-expert domains: quick filters come from the catalog and ratings come
 * from the verified experts in each domain. Boundaries mocked: Firestore and auth.
 */

const h = vi.hoisted(() => ({
    catalog: [
        { id: "hair", data: { serviceName: "Hairstyle", description: "Braids" } },
        { id: "law", data: { serviceName: "Legal Advice", description: "Contracts" } },
    ],
    experts: [
        // Listed by catalog id
        { id: "e1", data: { expertise: [{ id: "hair" }], ratingSum: 25, ratingCount: 6 } },
        // Listed by name only
        { id: "e2", data: { expertise: [{ name: "Hairstyle" }], ratingSum: 16, ratingCount: 4 } },
    ],
}));

vi.mock("@/config/firebase", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
    collection: (_db: unknown, name: string) => ({ name }),
    query: (target: { name: string }) => target,
    where: () => ({}),
    getDocs: async (target: { name: string }) => {
        const rows = target.name === "field-experts" ? h.experts : h.catalog;
        return {
            size: rows.length,
            forEach: (fn: (d: { id: string; data: () => Record<string, unknown> }) => void) =>
                rows.forEach((r) => fn({ id: r.id, data: () => r.data })),
        };
    },
}));

vi.mock("@/context/auth-context.tsx", () => ({ useAuth: () => ({ user: null, signOut: vi.fn() }) }));

import FieldExpertPage from "./field-expert.tsx";

const renderPage = () =>
    render(
        <MemoryRouter>
            <FieldExpertPage />
        </MemoryRouter>
    );

describe("FieldExpertPage", () => {
    it("averages the domain's expert ratings and shows New when nobody is rated", async () => {
        renderPage();
        // (25 + 16) / (6 + 4) = 4.1
        expect(await screen.findByText("4.1 (10)")).toBeInTheDocument();
        expect(screen.getByText("New")).toBeInTheDocument();
        expect(screen.queryByText(/4\.9/)).not.toBeInTheDocument();
    });

    it("builds the quick filters from the catalog and each one matches", async () => {
        renderPage();
        const chip = await screen.findByRole("button", { name: "Legal Advice" });
        await userEvent.setup().click(chip);
        expect(screen.getByText("Showing 1 Domain")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Legal Advice" })).toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: "Hairstyle" })).not.toBeInTheDocument();
    });
});
