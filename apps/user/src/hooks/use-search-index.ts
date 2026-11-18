import { useEffect, useState } from "react";
import { REFERRALS_ENABLED } from "@/lib/features";
import { providerProfilePath } from "@/lib/provider-profile";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import type { Product } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { getAllCourses } from "@/services/courseService";
import { getPublishedEvents, hasEventEnded } from "@/services/eventService";
import type { SearchDoc } from "@/lib/search/search-engine";
import { SELLABLE, fetchProducts } from "@/lib/search/product-search";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

/** In-app destinations, with the words people actually type to find them. */
const PAGES: SearchDoc[] = [
    { id: "wallet", kind: "page", title: "Wallet", subtitle: "Balance, top up and transactions", href: "/wallet", keywords: ["balance", "top up", "fund", "money", "pay", "withdraw"] },
    { id: "orders", kind: "page", title: "My orders", subtitle: "Track purchases, tickets and bookings", href: "/order", keywords: ["track", "delivery", "bookings", "tickets", "purchases", "history"] },
    { id: "saved", kind: "page", title: "Saved items", subtitle: "Your wishlist", href: "/marketplace/wishlist", keywords: ["wishlist", "favourites", "favorites", "liked"] },
    { id: "cart", kind: "page", title: "Cart", subtitle: "Review and check out", href: "/cart", keywords: ["checkout", "basket", "bag"] },
    { id: "messages", kind: "page", title: "Messages", subtitle: "Chats with sellers and experts", href: "/messages", keywords: ["chat", "inbox", "dm"] },
    { id: "notifications", kind: "page", title: "Notifications", href: "/notifications", keywords: ["alerts", "updates"] },
    { id: "settings", kind: "page", title: "Settings", subtitle: "Profile, security and banks", href: "/settings?tab=account", keywords: ["profile", "account", "password", "bank", "security"] },
    ...(REFERRALS_ENABLED ? [{ id: "refer", kind: "page", title: "Refer and earn", href: "/settings?tab=refer", keywords: ["referral", "invite", "friends", "bonus"] } as SearchDoc] : []),
    { id: "promote", kind: "page", title: "Promoter dashboard", subtitle: "Earn commission sharing products", href: "/promote", keywords: ["promo code", "affiliate", "commission", "earn"] },
    { id: "marketplace", kind: "page", title: "Marketplace", subtitle: "Shop products from verified sellers", href: "/marketplace", keywords: ["shop", "buy", "store", "products"] },
    { id: "events", kind: "page", title: "Events", subtitle: "Conferences, workshops and meetups", href: "/events", keywords: ["tickets", "conference", "workshop", "meetup", "concert"] },
    { id: "courses", kind: "page", title: "Courses", subtitle: "Learn and earn certificates", href: "/courses", keywords: ["learn", "class", "training", "certificate", "exam"] },
    { id: "experts", kind: "page", title: "Field experts", subtitle: "Book a 1-on-1 consultation", href: "/field-experts", keywords: ["consultation", "consult", "advice", "mentor", "expert"] },
];

const toProductDoc = (p: Product): SearchDoc => ({
    id: p.id,
    kind: "product",
    title: p.title,
    subtitle: [naira(Number(p.price) || 0), p.providerName].filter(Boolean).join(" · "),
    image: p.thumbnailUrl || p.images?.[0],
    href: `/marketplace/product/${p.id}`,
    keywords: [p.brand, p.categoryName, p.subcategoryName, p.providerName, p.condition, ...(p.tags ?? [])].filter(Boolean) as string[],
    boost: Math.min(2, Math.log10((p.soldCount || 0) + 1)) + (p.featured ? 0.5 : 0) - (p.status === "out_of_stock" ? 1 : 0),
});

/**
 * Products matching typed text, straight from the server's word index, so
 * any product can be found (the preloaded set below is only a sample).
 */
export async function searchProductDocs(text: string): Promise<SearchDoc[]> {
    return (await fetchProducts({ text, max: 30 })).map(toProductDoc);
}

// A sample of products for instant suggestions and the store list; typed
// searches also query the server (searchProductDocs), so this needn't be the whole catalogue.
async function loadProducts(): Promise<SearchDoc[]> {
    const snap = await getDocs(query(collection(db, "products"), where("status", "in", SELLABLE), limit(100)));
    const products = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) }));

    const docs: SearchDoc[] = products.map(toProductDoc);

    // Stores are the sellers behind the listings.
    const stores = new Map<string, { name: string; image?: string; count: number; categories: Set<string> }>();
    for (const p of products) {
        if (!p.providerId) continue;
        const s = stores.get(p.providerId) ?? { name: p.providerName || "EazyBuka seller", image: p.providerProfileImage, count: 0, categories: new Set<string>() };
        s.count += 1;
        if (p.categoryName) s.categories.add(p.categoryName);
        stores.set(p.providerId, s);
    }
    for (const [id, s] of stores) {
        docs.push({
            id: `store-${id}`,
            kind: "store",
            title: s.name,
            subtitle: `${s.count} ${s.count === 1 ? "product" : "products"}${s.categories.size ? ` · ${[...s.categories].slice(0, 2).join(", ")}` : ""}`,
            image: s.image,
            href: providerProfilePath(id, "products"),
            keywords: ["store", "seller", "shop", ...s.categories],
            boost: Math.min(1, s.count / 10),
        });
    }
    return docs;
}

async function loadCategories(): Promise<SearchDoc[]> {
    const snap = await getDocs(query(collection(db, "product_categories"), where("isActive", "==", true)));
    return snap.docs.map((d) => {
        const data = d.data();
        return {
            id: `category-${d.id}`,
            kind: "category" as const,
            title: String(data.name || ""),
            subtitle: "Marketplace category",
            href: `/marketplace/search?category=${encodeURIComponent(d.id)}`,
            keywords: ["category", String(data.slug || ""), String(data.description || "")],
        };
    });
}

async function loadEvents(): Promise<SearchDoc[]> {
    const events = await getPublishedEvents();
    return events
        .filter((e) => !hasEventEnded(e))
        .map((e) => {
            const start = new Date(e.startDateTime);
            const when = Number.isNaN(start.getTime())
                ? ""
                : start.toLocaleDateString("en-NG", { weekday: "short", month: "short", day: "numeric" });
            return {
                id: e.id,
                kind: "event" as const,
                title: e.title,
                subtitle: [when, e.venueCity || (e.eventType === "virtual" ? "Online" : e.venueName)].filter(Boolean).join(" · "),
                image: e.bannerUrl,
                href: `/events/${e.id}`,
                keywords: ["event", "ticket", e.category, e.eventType, e.venueName, e.venueCity, e.venueState, e.providerName].filter(Boolean) as string[],
                boost: (e.isFeatured ? 1 : 0) + Math.min(1, (e.totalTicketsSold || 0) / 100),
            };
        });
}

async function loadCourses(): Promise<SearchDoc[]> {
    const courses = await getAllCourses();
    return courses.map((c) => ({
        id: c.id,
        kind: "course",
        title: c.title,
        subtitle: [c.providerName, c.level, !c.price ? "Free" : naira(c.price)].filter(Boolean).join(" · "),
        image: c.thumbnailUrl,
        href: `/courses/${c.id}`,
        keywords: ["course", "learn", "class", c.category, c.level, c.providerName].filter(Boolean) as string[],
        boost: Math.min(2, Math.log10((c.enrolledCount || 0) + 1)),
    }));
}

async function loadConsultations(): Promise<SearchDoc[]> {
    const snap = await getDocs(collection(db, "services-catalog"));
    return snap.docs
        .map((d) => {
            const data = d.data();
            const rate = Number(data.consultationRatePerHour);
            return {
                id: `consult-${d.id}`,
                kind: "consultation" as const,
                title: String(data.serviceName || ""),
                subtitle: ["1-on-1 consultation", rate ? `${naira(rate)}/hr` : ""].filter(Boolean).join(" · "),
                image: data.image ? String(data.image) : undefined,
                href: `/field-experts/${d.id}`,
                keywords: ["consultation", "consult", "expert", "advice", String(data.category || ""), String(data.description || "")],
            };
        })
        .filter((doc) => doc.title);
}

const SOURCES = [loadProducts, loadCategories, loadEvents, loadCourses, loadConsultations];
const STALE_AFTER_MS = 5 * 60 * 1000;

// One index per session, shared by every search box and refreshed when stale.
let cache: { docs: SearchDoc[]; at: number } | null = null;
let inflight: Promise<SearchDoc[]> | null = null;

function loadIndex(): Promise<SearchDoc[]> {
    if (cache && Date.now() - cache.at < STALE_AFTER_MS) return Promise.resolve(cache.docs);
    if (inflight) return inflight;
    inflight = Promise.allSettled(SOURCES.map((load) => load()))
        .then((results) => {
            const docs = [...PAGES];
            results.forEach((r, i) => {
                if (r.status === "fulfilled") docs.push(...r.value);
                else console.warn(`Search: could not load source ${SOURCES[i].name}:`, r.reason);
            });
            cache = { docs, at: Date.now() };
            return docs;
        })
        .finally(() => {
            inflight = null;
        });
    return inflight;
}

/** Loads the search index when `active` turns on; pages are searchable straight away. */
export function useSearchIndex(active: boolean) {
    const [docs, setDocs] = useState<SearchDoc[]>(() => cache?.docs ?? PAGES);
    const [loading, setLoading] = useState(!cache);

    useEffect(() => {
        if (!active) return;
        let cancelled = false;
        setLoading(!cache);
        loadIndex()
            .then((next) => {
                if (!cancelled) setDocs(next);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [active]);

    return { docs, loading };
}
