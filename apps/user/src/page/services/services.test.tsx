import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * The dashboard search hands its query over as /services?search=...
 * Boundary mocked: the services-catalog read.
 */

vi.mock("@/config/firebase", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
    collection: () => ({}),
    getDocs: async () => ({
        forEach: (fn: (d: { id: string; data: () => Record<string, unknown> }) => void) => {
            fn({ id: "s1", data: () => ({ serviceName: "Hairstyle", description: "Braids and weaves" }) });
            fn({ id: "s2", data: () => ({ serviceName: "Plumbing", description: "Pipes and leaks" }) });
        },
    }),
}));

import ServicesPage from "./services.tsx";

const renderAt = (url: string) =>
    render(
        <MemoryRouter initialEntries={[url]}>
            <ServicesPage />
        </MemoryRouter>
    );

describe("ServicesPage search", () => {
    it("filters by the ?search= query from the dashboard", async () => {
        renderAt("/services?search=hair");
        expect(await screen.findByText("Hairstyle")).toBeInTheDocument();
        expect(screen.queryByText("Plumbing")).not.toBeInTheDocument();
        expect(screen.getByPlaceholderText("Search services...")).toHaveValue("hair");
    });

    it("shows every service without a query", async () => {
        renderAt("/services");
        expect(await screen.findByText("Hairstyle")).toBeInTheDocument();
        expect(screen.getByText("Plumbing")).toBeInTheDocument();
    });
});
