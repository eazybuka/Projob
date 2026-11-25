import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import type { CourseDocument, EventDocument, Product } from "@easybuka/shared";
import { resolveProviderIdentity, providerProfilePath, type PublicExpert, type PublicProfileRecord } from "@/lib/provider-profile";
import type { ProviderProfileData } from "@/hooks/use-provider-profile";

/**
 * Provider profile page. Boundaries mocked: the data hook (its Firestore reads),
 * auth, the sign-in guard and the chat helper.
 */

const h = vi.hoisted(() => ({
    data: null as unknown as ProviderProfileData,
    user: null as null | { uid: string; displayName?: string },
    requireAuth: vi.fn(),
    openChat: vi.fn(),
}));

vi.mock("@/config/firebase", () => ({ db: {} }));
vi.mock("@/hooks/use-provider-profile", () => ({ useProviderProfile: () => h.data }));
vi.mock("@/context/auth-context", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("@/hooks/use-require-auth", () => ({ useRequireAuth: () => h.requireAuth }));
vi.mock("@/lib/provider-chat", () => ({ openProviderChat: h.openChat }));
// Seller stats come from Firestore; covered by their own component.
vi.mock("@/components/marketplace/seller-performance", () => ({ SellerPerformance: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
// ProductCard needs the cart and wishlist providers; its own tests cover it.
vi.mock("@/page/marketplace/components/ProductCard", () => ({
    ProductCard: ({ product }: { product: Product }) => <div>{product.title}</div>,
}));

import ProviderProfilePage from "./provider-profile";

const product = (id: string, title: string) =>
    ({ id, title, providerId: "u1", providerName: "Ada Stores", providerVerified: true, categoryId: "c", categoryName: "Phones", rating: 0, reviewCount: 0 }) as Product;
const course = { id: "c1", providerId: "u1", providerName: "Ada", title: "Intro to Law", category: "Law", price: 5000, modules: [] } as unknown as CourseDocument;
const event = { id: "e1", providerId: "u1", providerName: "Ada", title: "Law Meetup", startDateTime: "2030-01-01T10:00:00Z", ticketTiers: [] } as unknown as EventDocument;
const expert: PublicExpert = { id: "u1", userName: "Dr Ada", verified: true, offersConsultation: true, expertise: [{ id: "law", name: "Legal Advice" }] };

function setData(
    parts: Partial<Pick<ProviderProfileData, "expert" | "products" | "courses" | "upcomingEvents" | "pastEvents">>,
    loading = false,
    record: PublicProfileRecord | null = null
) {
    const full = { expert: null, products: [], courses: [], upcomingEvents: [], pastEvents: [], ...parts };
    h.data = {
        ...full,
        reviews: [],
        loading,
        identity: resolveProviderIdentity({
            record,
            expert: full.expert,
            products: full.products,
            courses: full.courses,
            events: [...full.upcomingEvents, ...full.pastEvents],
        }),
    };
}

function LocationProbe() {
    const { pathname, search } = useLocation();
    return <div data-testid="location">{pathname + search}</div>;
}

function StoreRedirect() {
    const { providerId = "" } = useParams();
    return <Navigate to={providerProfilePath(providerId, "products")} replace />;
}

const renderAt = (url: string) =>
    render(
        <MemoryRouter initialEntries={[url]}>
            <Routes>
                <Route path="/providers/:providerId" element={<ProviderProfilePage />} />
                <Route path="/marketplace/store/:providerId" element={<StoreRedirect />} />
                <Route path="*" element={null} />
            </Routes>
            <LocationProbe />
        </MemoryRouter>
    );

beforeEach(() => {
    h.user = null;
    h.requireAuth.mockReset().mockImplementation(() => h.user !== null);
    h.openChat.mockReset().mockResolvedValue("/field-experts/message-expert?requestId=x");
});

describe("ProviderProfilePage", () => {
    it("shows the provider with a tab for each kind of offering they have", () => {
        setData({ expert, products: [product("p1", "Phone")], courses: [course] });
        renderAt("/providers/u1");

        expect(screen.getByRole("heading", { level: 1, name: "Dr Ada" })).toBeInTheDocument();
        expect(screen.getByText("Verified")).toBeInTheDocument();
        const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
        expect(tabs).toEqual(["Overview", "Products", "Courses", "Consultations"]);
        // Overview has a row of each.
        expect(screen.getByText("Phone")).toBeInTheDocument();
        expect(screen.getByText("Intro to Law")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Request consultation" })).toHaveAttribute("href", "/field-experts/law");
    });

    it("opens the tab named in the link and ignores one the provider doesn't have", () => {
        setData({ products: [product("p1", "Phone")], upcomingEvents: [event] });
        const { unmount } = renderAt("/providers/u1?tab=events");
        expect(screen.getByRole("tab", { name: "Events" })).toHaveAttribute("aria-selected", "true");
        expect(screen.getByText("Upcoming events (1)")).toBeInTheDocument();
        unmount();

        renderAt("/providers/u1?tab=courses");
        expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    });

    it("switches tabs and puts the tab in the URL", async () => {
        setData({ products: [product("p1", "Phone"), product("p2", "Charger")], courses: [course] });
        renderAt("/providers/u1");

        await userEvent.click(screen.getByRole("tab", { name: "Products" }));
        expect(screen.getByTestId("location")).toHaveTextContent("/providers/u1?tab=products");
        expect(screen.getByText("Products (2)")).toBeInTheDocument();

        await userEvent.type(screen.getByPlaceholderText(/search this seller/i), "charg");
        expect(screen.getByText("Products (1)")).toBeInTheDocument();
        expect(screen.queryByText("Phone")).not.toBeInTheDocument();
    });

    it("says so when the provider has nothing public", () => {
        setData({});
        renderAt("/providers/u1");
        expect(screen.getByText("This provider has nothing listed yet")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /message/i })).not.toBeInTheDocument();
        expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    });

    it("asks a guest to sign in before messaging", async () => {
        setData({ products: [product("p1", "Phone")] });
        renderAt("/providers/u1");

        await userEvent.click(screen.getByRole("button", { name: /message/i }));
        expect(h.requireAuth).toHaveBeenCalledWith("message this provider");
        expect(h.openChat).not.toHaveBeenCalled();
    });

    it("opens the conversation for a signed-in buyer", async () => {
        h.user = { uid: "buyer", displayName: "Bola" };
        setData({ products: [product("p1", "Phone")] });
        renderAt("/providers/u1");

        await userEvent.click(screen.getByRole("button", { name: /message/i }));
        expect(h.openChat).toHaveBeenCalledWith(
            h.user,
            expect.objectContaining({ providerId: "u1", providerName: "Ada Stores" })
        );
        expect(await screen.findByTestId("location")).toHaveTextContent("/field-experts/message-expert?requestId=x");
    });

    it("doesn't let a provider message themselves", async () => {
        h.user = { uid: "u1" };
        setData({ products: [product("p1", "Phone")] });
        renderAt("/providers/u1");

        await userEvent.click(screen.getByRole("button", { name: /message/i }));
        expect(h.openChat).not.toHaveBeenCalled();
    });

    it("sends old store links to the profile's products tab", () => {
        setData({ products: [product("p1", "Phone")] });
        renderAt("/marketplace/store/u1");
        expect(screen.getByTestId("location")).toHaveTextContent("/providers/u1?tab=products");
        expect(screen.getByRole("tab", { name: "Products" })).toHaveAttribute("aria-selected", "true");
    });

    it("shows the cover, member-since date, city and bio from the public record", () => {
        setData({ products: [product("p1", "Phone")] }, false, {
            displayName: "Ada Gadgets",
            coverImage: "https://img/cover.png",
            bio: "Phones, laptops and repairs.",
            city: "Ikeja",
            state: "Lagos",
            memberSince: { toDate: () => new Date(Date.UTC(2025, 2, 14)) },
        });
        const { container } = renderAt("/providers/u1");

        expect(screen.getByRole("heading", { level: 1, name: "Ada Gadgets" })).toBeInTheDocument();
        expect(container.querySelector('img[src="https://img/cover.png"]')).not.toBeNull();
        expect(screen.getByText(/Member since March 2025/)).toBeInTheDocument();
        expect(screen.getByText("Ikeja, Lagos")).toBeInTheDocument();
        expect(screen.getByText("Phones, laptops and repairs.")).toBeInTheDocument();
    });

    it("shows the bio even when the provider has nothing listed yet", () => {
        setData({}, false, { displayName: "Ada", bio: "Opening soon." });
        renderAt("/providers/u1");
        expect(screen.getByText("Opening soon.")).toBeInTheDocument();
        expect(screen.getByText("This provider has nothing listed yet")).toBeInTheDocument();
    });
});
