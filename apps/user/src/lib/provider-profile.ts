import type { CourseDocument, EventDocument, Product } from "@easybuka/shared";

/** The public side of field-experts/{uid}: only fields every visitor may see. */
export interface PublicExpert {
    id: string;
    userName?: string;
    profileImage?: string;
    bio?: string;
    education?: string | null;
    verified?: boolean;
    offersConsultation?: boolean;
    rating?: number;
    ratingSum?: number;
    ratingCount?: number;
    expertise?: Array<{ id?: string; name?: string }>;
}

/**
 * publicProfiles/{uid}: the provider's public record, kept by the
 * syncPublicProfile Cloud Function from a whitelist of users/{uid} fields.
 */
export interface PublicProfileRecord {
    displayName?: string;
    photoURL?: string;
    coverImage?: string;
    bio?: string;
    city?: string;
    state?: string;
    verified?: boolean;
    /** Firestore Timestamp, or anything with toDate(). */
    memberSince?: { toDate: () => Date } | null;
}

export type ProviderRole = "seller" | "instructor" | "host" | "expert";

export const ROLE_LABELS: Record<ProviderRole, string> = {
    seller: "Seller",
    instructor: "Instructor",
    host: "Event host",
    expert: "Field expert",
};

export interface ProviderIdentity {
    name: string;
    avatar: string;
    /** True when the avatar is a generated initials image, not the provider's photo. */
    avatarIsFallback: boolean;
    verified: boolean;
    roles: ProviderRole[];
    rating: number;
    ratingCount: number;
    bio: string;
    location: string;
    /** Cover photo URL, or "" for the default banner. */
    coverImage: string;
    memberSince: Date | null;
}

export interface ProviderListings {
    /** The server-kept public record; preferred over everything else. */
    record?: PublicProfileRecord | null;
    expert: PublicExpert | null;
    products: Product[];
    courses: CourseDocument[];
    events: EventDocument[];
}

export const FALLBACK_PROVIDER_NAME = "EazyBuka Provider";

const firstText = (...values: Array<string | null | undefined>) =>
    values.map((v) => (typeof v === "string" ? v.trim() : "")).find(Boolean) || "";

export const initialsAvatar = (name: string) =>
    `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=FFDB58&color=000&bold=true`;

/** An expert counts as one on the profile once verified and holding a live field. */
export const isPublicExpert = (expert: PublicExpert | null): expert is PublicExpert =>
    !!expert && expert.verified === true && (expert.expertise?.length ?? 0) > 0;

/**
 * Work out who a provider is from the public documents about them. The private
 * users/{uid} profile is never read, so guests and signed-in visitors see the
 * same thing. Each value comes from the public record first, then falls back
 * through the expert profile, products, courses and events (providers without
 * a record yet look as they did before it existed).
 */
export function resolveProviderIdentity({ record, expert, products, courses, events }: ProviderListings): ProviderIdentity {
    const shownExpert = isPublicExpert(expert) ? expert : null;

    const name =
        firstText(
            record?.displayName,
            shownExpert?.userName,
            ...products.map((p) => p.providerName),
            ...courses.map((c) => c.providerName),
            ...events.map((e) => e.providerName),
        ) || FALLBACK_PROVIDER_NAME;

    const photo = firstText(
        record?.photoURL,
        shownExpert?.profileImage,
        ...products.map((p) => p.providerProfileImage),
        ...courses.map((c) => c.providerAvatar),
        ...events.map((e) => e.providerAvatar),
    );

    const roles: ProviderRole[] = [];
    if (products.length) roles.push("seller");
    if (courses.length) roles.push("instructor");
    if (events.length) roles.push("host");
    if (shownExpert) roles.push("expert");

    // Expert reviews come from consultations; otherwise use the products'
    // ratings, weighted by how many reviews each has.
    let rating = 0;
    let ratingCount = 0;
    if (shownExpert && (shownExpert.ratingCount ?? 0) > 0) {
        ratingCount = shownExpert.ratingCount ?? 0;
        rating = shownExpert.ratingSum != null ? shownExpert.ratingSum / ratingCount : Number(shownExpert.rating) || 0;
    } else {
        const rated = products.filter((p) => (p.reviewCount ?? 0) > 0 && Number(p.rating) > 0);
        ratingCount = rated.reduce((n, p) => n + (p.reviewCount ?? 0), 0);
        rating = ratingCount ? rated.reduce((sum, p) => sum + Number(p.rating) * (p.reviewCount ?? 0), 0) / ratingCount : 0;
    }

    const recordPlace = [firstText(record?.city), firstText(record?.state)].filter(Boolean).join(", ");
    const located = products.find((p) => p.location?.city);
    const location =
        recordPlace ||
        (located?.location ? [located.location.city, located.location.state].filter(Boolean).join(", ") : "");

    let memberSince: Date | null = null;
    try {
        const d = record?.memberSince?.toDate?.();
        memberSince = d && !Number.isNaN(d.getTime()) ? d : null;
    } catch {
        memberSince = null;
    }

    return {
        name,
        avatar: photo || initialsAvatar(name),
        avatarIsFallback: !photo,
        verified:
            record?.verified === true ||
            shownExpert?.verified === true ||
            products.some((p) => p.providerVerified === true),
        roles,
        rating: Math.round(rating * 10) / 10,
        ratingCount,
        bio: firstText(record?.bio, shownExpert?.bio),
        location,
        coverImage: firstText(record?.coverImage),
        memberSince,
    };
}

const startTime = (e: Pick<EventDocument, "startDateTime">) => {
    const t = e.startDateTime ? new Date(e.startDateTime).getTime() : NaN;
    return Number.isNaN(t) ? Number.MAX_SAFE_INTEGER : t;
};

/** Upcoming events soonest first; past ones most recent first. */
export function splitEvents<T extends Pick<EventDocument, "startDateTime" | "endDateTime">>(
    events: T[],
    hasEnded: (e: T) => boolean,
): { upcoming: T[]; past: T[] } {
    const upcoming = events.filter((e) => !hasEnded(e)).sort((a, b) => startTime(a) - startTime(b));
    const past = events.filter((e) => hasEnded(e)).sort((a, b) => startTime(b) - startTime(a));
    return { upcoming, past };
}

export const PROVIDER_TABS = ["overview", "products", "courses", "events", "consultations"] as const;
export type ProviderTab = (typeof PROVIDER_TABS)[number];

/** The profile's tabs: overview, then only the kinds of offering this provider has. */
export function availableTabs(roles: ProviderRole[]): ProviderTab[] {
    const tabs: ProviderTab[] = ["overview"];
    if (roles.includes("seller")) tabs.push("products");
    if (roles.includes("instructor")) tabs.push("courses");
    if (roles.includes("host")) tabs.push("events");
    if (roles.includes("expert")) tabs.push("consultations");
    return tabs;
}

export const providerProfilePath = (providerId: string, tab?: ProviderTab) =>
    `/providers/${encodeURIComponent(providerId)}${tab && tab !== "overview" ? `?tab=${tab}` : ""}`;
