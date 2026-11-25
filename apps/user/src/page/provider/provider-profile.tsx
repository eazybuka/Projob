import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
    Award,
    BookOpen,
    Calendar,
    CalendarDays,
    ChevronRight,
    GraduationCap,
    MapPin,
    MessageSquare,
    Package,
    Search,
    Share2,
    ShieldCheck,
    Star,
    Store,
    Ticket,
    UserRound,
} from "lucide-react";
import { toast } from "sonner";
import type { CourseDocument, EventDocument } from "@easybuka/shared";
import { useAuth } from "@/context/auth-context";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { useProviderProfile, type ConsultationReview } from "@/hooks/use-provider-profile";
import {
    availableTabs,
    PROVIDER_TABS,
    ROLE_LABELS,
    type ProviderTab,
    type PublicExpert,
} from "@/lib/provider-profile";
import { openProviderChat } from "@/lib/provider-chat";
import { plural } from "@/lib/utils";
import { ProductCard } from "@/page/marketplace/components/ProductCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SellerPerformance } from "@/components/marketplace/seller-performance";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

const TAB_LABELS: Record<ProviderTab, string> = {
    overview: "Overview",
    products: "Products",
    courses: "Courses",
    events: "Events",
    consultations: "Consultations",
};

const COURSE_PLACEHOLDER =
    "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=600&q=60";

const isTab = (value: string | null): value is ProviderTab =>
    !!value && (PROVIDER_TABS as readonly string[]).includes(value);

const formatEventDate = (iso?: string) => {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime())
        ? d.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
        : "Date to be announced";
};

const eventPrice = (evt: EventDocument) => {
    const paid = (evt.ticketTiers || []).map((t) => Number(t.price) || 0).filter((p) => p > 0);
    if (!paid.length) return "Free";
    return `From ₦${Math.min(...paid).toLocaleString()}`;
};

export default function ProviderProfilePage() {
    const { providerId } = useParams<{ providerId: string }>();
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const requireAuth = useRequireAuth();
    const profile = useProviderProfile(providerId);
    const { identity, expert, products, courses, upcomingEvents, pastEvents, reviews, loading } = profile;
    const [startingChat, setStartingChat] = useState(false);

    const tabs = availableTabs(identity.roles);
    const requested = searchParams.get("tab");
    const activeTab: ProviderTab = isTab(requested) && tabs.includes(requested) ? requested : "overview";

    const selectTab = (tab: ProviderTab) => {
        const next = new URLSearchParams(searchParams);
        if (tab === "overview") next.delete("tab");
        else next.set("tab", tab);
        setSearchParams(next, { replace: true });
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const handleShare = async () => {
        const url = window.location.href;
        try {
            if (navigator.share) {
                await navigator.share({ title: `${identity.name} on EazyBuka`, url });
            } else {
                await navigator.clipboard.writeText(url);
                toast.success("Profile link copied");
            }
        } catch (err) {
            if ((err as Error)?.name !== "AbortError") {
                console.error("Error sharing profile:", err);
                toast.error("Couldn't share this profile. Copy the link from your address bar.");
            }
        }
    };

    const handleMessage = async () => {
        if (!requireAuth("message this provider") || !user || !providerId) return;
        if (user.uid === providerId) {
            toast.info("This is your own profile");
            return;
        }
        setStartingChat(true);
        try {
            const url = await openProviderChat(user, {
                providerId,
                providerName: identity.name,
                providerAvatar: identity.avatarIsFallback ? "" : identity.avatar,
                title: `Chat with ${identity.name}`,
            });
            navigate(url);
        } catch (err) {
            console.error("Error opening provider chat:", err);
            toast.error("Couldn't start the conversation. Please try again.");
        } finally {
            setStartingChat(false);
        }
    };

    const word = (n: number, one: string) => (n === 1 ? one : `${one}s`);
    const stats = [
        { value: products.length, label: word(products.length, "Product") },
        { value: courses.length, label: word(courses.length, "Course") },
        { value: upcomingEvents.length, label: word(upcomingEvents.length, "Upcoming event") },
        { value: identity.ratingCount, label: word(identity.ratingCount, "Review") },
    ].filter((s) => s.value > 0);

    const nothingListed = !loading && identity.roles.length === 0;

    return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink asChild>
                            <Link to="/dashboard">Home</Link>
                        </BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage className="truncate max-w-[60vw]">
                            {loading ? "Provider" : identity.name}
                        </BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            {/* HEADER */}
            <section className="rounded-3xl bg-white border border-slate-200 overflow-hidden shadow-xs">
                <div className="h-28 sm:h-48 w-full bg-gradient-to-br from-[#FFDB58] via-amber-200 to-orange-100 relative overflow-hidden">
                    {identity.coverImage && (
                        <img
                            src={identity.coverImage}
                            alt=""
                            className="absolute inset-0 w-full h-full object-cover"
                            onError={(e) => {
                                e.currentTarget.style.display = "none";
                            }}
                        />
                    )}
                    <div className="absolute top-3 right-3">
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={handleShare}
                            className="bg-white/90 hover:bg-white text-gray-900 font-bold text-xs rounded-xl shadow-sm cursor-pointer"
                        >
                            <Share2 className="w-3.5 h-3.5" />
                            Share
                        </Button>
                    </div>
                </div>

                <div className="px-4 sm:px-8 pb-6">
                    <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 sm:-mt-14">
                        {/* Only the picture overlaps the cover; the name and badges start below its edge. */}
                        <div className="flex flex-col sm:flex-row sm:items-start gap-4 min-w-0">
                            {loading ? (
                                <Skeleton className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl border-4 border-white" />
                            ) : (
                                <img
                                    src={identity.avatar}
                                    alt={identity.name}
                                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl border-4 border-white bg-slate-100 shadow-lg object-cover shrink-0"
                                />
                            )}
                            <div className="space-y-2 min-w-0 sm:pt-16">
                                {loading ? (
                                    <>
                                        <Skeleton className="h-7 w-56" />
                                        <Skeleton className="h-4 w-40" />
                                    </>
                                ) : (
                                    <>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h1 className="text-2xl sm:text-3xl font-black text-gray-950 tracking-tight break-words">
                                                {identity.name}
                                            </h1>
                                            {identity.verified && (
                                                <Badge className="bg-emerald-600 text-white font-bold text-[11px] rounded-full border-0">
                                                    <ShieldCheck className="w-3.5 h-3.5" />
                                                    Verified
                                                </Badge>
                                            )}
                                        </div>
                                        {identity.roles.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5">
                                                {identity.roles.map((role) => (
                                                    <span
                                                        key={role}
                                                        className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900"
                                                    >
                                                        {ROLE_LABELS[role]}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                        <div className="flex items-center gap-x-4 gap-y-1 text-xs text-gray-600 flex-wrap">
                                            <span className="flex items-center gap-1 font-bold text-gray-900">
                                                <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                                                {identity.ratingCount > 0 ? identity.rating.toFixed(1) : "New"}
                                                {identity.ratingCount > 0 && (
                                                    <span className="font-normal text-gray-400">({identity.ratingCount})</span>
                                                )}
                                            </span>
                                            {identity.location && (
                                                <span className="flex items-center gap-1">
                                                    <MapPin className="w-3.5 h-3.5 text-gray-400" />
                                                    {identity.location}
                                                </span>
                                            )}
                                            {providerId && <SellerPerformance sellerId={providerId} className="gap-1" />}
                                            {identity.memberSince && (
                                                <span className="flex items-center gap-1">
                                                    <CalendarDays className="w-3.5 h-3.5 text-gray-400" />
                                                    Member since{" "}
                                                    {identity.memberSince.toLocaleDateString("en-NG", { month: "long", year: "numeric" })}
                                                </span>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>

                        {!nothingListed && (
                            <Button
                                onClick={handleMessage}
                                disabled={startingChat || loading}
                                className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-sm h-11 px-5 rounded-2xl shadow-xs cursor-pointer w-full sm:w-auto"
                            >
                                <MessageSquare className="w-4 h-4" />
                                {startingChat ? "Opening chat..." : "Message"}
                            </Button>
                        )}
                    </div>

                    {stats.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-5 mt-5 border-t border-slate-100">
                            {stats.map((s) => (
                                <div key={s.label} className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-center">
                                    <p className="text-lg sm:text-xl font-black text-gray-900">{s.value}</p>
                                    <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">{s.label}</p>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </section>

            {nothingListed ? (
                <div className="space-y-4">
                {identity.bio && (
                    <section className="p-5 rounded-3xl bg-white border border-slate-200 space-y-2">
                        <h2 className="text-base font-black text-gray-950">About</h2>
                        <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line">{identity.bio}</p>
                    </section>
                )}
                <div className="py-16 text-center bg-white rounded-3xl border border-slate-200 p-8 space-y-3">
                    <UserRound className="w-12 h-12 text-gray-300 mx-auto" />
                    <h2 className="text-base font-bold text-gray-900">This provider has nothing listed yet</h2>
                    <p className="text-xs text-gray-500 max-w-sm mx-auto">
                        When they publish products, courses, events or consultations, you'll find them here.
                    </p>
                    <Button asChild variant="outline" size="sm" className="rounded-xl text-xs font-bold">
                        <Link to="/dashboard">Back to home</Link>
                    </Button>
                </div>
                </div>
            ) : loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {[1, 2, 3, 4].map((i) => (
                        <Skeleton key={i} className="h-64 rounded-2xl" />
                    ))}
                </div>
            ) : (
                <>
                    {/* TABS */}
                    {tabs.length > 1 && (
                        <nav
                            role="tablist"
                            aria-label="Profile sections"
                            className="flex gap-2 overflow-x-auto pb-1 scrollbar-none -mx-3 px-3 sm:mx-0 sm:px-0 sticky top-0 z-10 bg-background/95 backdrop-blur py-2"
                        >
                            {tabs.map((tab) => (
                                <button
                                    key={tab}
                                    role="tab"
                                    aria-selected={activeTab === tab}
                                    onClick={() => selectTab(tab)}
                                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
                                        activeTab === tab
                                            ? "bg-gray-950 text-white shadow-xs"
                                            : "bg-white text-gray-700 border border-slate-200 hover:border-slate-300"
                                    }`}
                                >
                                    {TAB_LABELS[tab]}
                                </button>
                            ))}
                        </nav>
                    )}

                    <div role="tabpanel" aria-label={TAB_LABELS[activeTab]}>
                        {activeTab === "overview" && (
                            <OverviewPanel profile={profile} onSeeAll={selectTab} />
                        )}
                        {activeTab === "products" && <ProductsPanel products={products} />}
                        {activeTab === "courses" && <CourseGrid courses={courses} />}
                        {activeTab === "events" && <EventsPanel upcoming={upcomingEvents} past={pastEvents} />}
                        {activeTab === "consultations" && expert && (
                            <ConsultationsPanel expert={expert} reviews={reviews} />
                        )}
                    </div>
                </>
            )}
        </div>
    );
}

function SectionHeader({ icon: Icon, title, onSeeAll }: { icon: typeof Package; title: string; onSeeAll?: () => void }) {
    return (
        <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-base sm:text-lg font-black text-gray-950 tracking-tight flex items-center gap-2">
                <Icon className="w-5 h-5 text-amber-600" />
                {title}
            </h2>
            {onSeeAll && (
                <button
                    onClick={onSeeAll}
                    className="text-xs font-bold text-amber-700 hover:text-amber-900 flex items-center gap-0.5 cursor-pointer"
                >
                    See all
                    <ChevronRight className="w-3.5 h-3.5" />
                </button>
            )}
        </div>
    );
}

function OverviewPanel({
    profile,
    onSeeAll,
}: {
    profile: ReturnType<typeof useProviderProfile>;
    onSeeAll: (tab: ProviderTab) => void;
}) {
    const { identity, expert, products, courses, upcomingEvents, pastEvents } = profile;
    const shownEvents = upcomingEvents.length ? upcomingEvents : pastEvents;

    return (
        <div className="space-y-8">
            {(identity.bio || expert?.education) && (
                <section className="p-5 rounded-3xl bg-white border border-slate-200 space-y-2">
                    <h2 className="text-base font-black text-gray-950">About</h2>
                    {identity.bio && (
                        <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line">{identity.bio}</p>
                    )}
                    {expert?.education && (
                        <p className="text-xs text-gray-500 flex items-center gap-1.5">
                            <GraduationCap className="w-4 h-4 text-gray-400" />
                            {expert.education}
                        </p>
                    )}
                </section>
            )}

            {products.length > 0 && (
                <section>
                    <SectionHeader
                        icon={Store}
                        title="Products"
                        onSeeAll={products.length > 4 ? () => onSeeAll("products") : undefined}
                    />
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                        {products.slice(0, 4).map((p) => (
                            <ProductCard key={p.id} product={p} />
                        ))}
                    </div>
                </section>
            )}

            {courses.length > 0 && (
                <section>
                    <SectionHeader
                        icon={BookOpen}
                        title="Courses"
                        onSeeAll={courses.length > 3 ? () => onSeeAll("courses") : undefined}
                    />
                    <CourseGrid courses={courses.slice(0, 3)} />
                </section>
            )}

            {shownEvents.length > 0 && (
                <section>
                    <SectionHeader
                        icon={Ticket}
                        title={upcomingEvents.length ? "Upcoming events" : "Past events"}
                        onSeeAll={upcomingEvents.length + pastEvents.length > 3 ? () => onSeeAll("events") : undefined}
                    />
                    <EventGrid events={shownEvents.slice(0, 3)} past={!upcomingEvents.length} />
                </section>
            )}

            {expert && (
                <section>
                    <SectionHeader icon={Award} title="Consultations" onSeeAll={() => onSeeAll("consultations")} />
                    <ExpertiseList expert={expert} />
                </section>
            )}
        </div>
    );
}

function ProductsPanel({ products }: { products: ReturnType<typeof useProviderProfile>["products"] }) {
    const [search, setSearch] = useState("");
    const [category, setCategory] = useState("all");

    const categories = useMemo(() => {
        const map = new Map<string, { id: string; name: string; count: number }>();
        for (const p of products) {
            if (!p.categoryId) continue;
            const c = map.get(p.categoryId) ?? { id: p.categoryId, name: p.categoryName || "General", count: 0 };
            c.count += 1;
            map.set(p.categoryId, c);
        }
        return [...map.values()];
    }, [products]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return products.filter(
            (p) =>
                (category === "all" || p.categoryId === category) &&
                (!q || p.title?.toLowerCase().includes(q) || p.description?.toLowerCase().includes(q))
        );
    }, [products, category, search]);

    const pill = (active: boolean) =>
        `px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
            active ? "bg-gray-950 text-white shadow-xs" : "bg-white text-gray-700 border border-slate-200 hover:border-slate-300"
        }`;

    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-base sm:text-lg font-black text-gray-950 flex items-center gap-2">
                    <Package className="w-5 h-5 text-amber-600" />
                    Products ({filtered.length})
                </h2>
                <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                        placeholder="Search this seller's products..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="pl-9 text-xs h-10 rounded-xl bg-white border-slate-200"
                    />
                </div>
            </div>

            {categories.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                    <button onClick={() => setCategory("all")} className={pill(category === "all")}>
                        All ({products.length})
                    </button>
                    {categories.map((c) => (
                        <button key={c.id} onClick={() => setCategory(c.id)} className={pill(category === c.id)}>
                            {c.name} ({c.count})
                        </button>
                    ))}
                </div>
            )}

            {filtered.length > 0 ? (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                    {filtered.map((p) => (
                        <ProductCard key={p.id} product={p} />
                    ))}
                </div>
            ) : (
                <div className="py-12 text-center bg-white rounded-3xl border border-slate-200 p-8 space-y-3">
                    <Package className="w-10 h-10 text-gray-300 mx-auto" />
                    <p className="text-sm font-bold text-gray-900">No products match</p>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            setSearch("");
                            setCategory("all");
                        }}
                        className="text-xs font-bold rounded-xl"
                    >
                        Clear filters
                    </Button>
                </div>
            )}
        </div>
    );
}

function CourseGrid({ courses }: { courses: CourseDocument[] }) {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {courses.map((course) => {
                const lessons = (course.modules || []).reduce((n, m) => n + (m.lessons?.length || 0), 0);
                return (
                    <Link
                        key={course.id}
                        to={`/courses/${course.id}`}
                        className="group rounded-2xl bg-white border border-slate-200 overflow-hidden hover:shadow-md transition-all flex flex-col"
                    >
                        <div className="aspect-video bg-slate-900 overflow-hidden">
                            <img
                                src={course.thumbnailUrl || COURSE_PLACEHOLDER}
                                alt=""
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                onError={(e) => {
                                    const img = e.currentTarget;
                                    img.onerror = null;
                                    img.src = COURSE_PLACEHOLDER;
                                }}
                            />
                        </div>
                        <div className="p-4 flex flex-col flex-1 gap-2">
                            <span className="text-[11px] font-semibold text-[#B8860B] uppercase tracking-wider">
                                {course.category}
                            </span>
                            <h3 className="font-bold text-gray-900 text-sm line-clamp-2 group-hover:text-amber-800">
                                {course.title}
                            </h3>
                            <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-gray-500">
                                <span className="flex items-center gap-1">
                                    <BookOpen className="w-3.5 h-3.5" />
                                    {plural(lessons, "Lesson")}
                                </span>
                                <span className="text-sm font-extrabold text-gray-900">
                                    {Number(course.price) > 0 ? `₦${Number(course.price).toLocaleString()}` : "Free"}
                                </span>
                            </div>
                        </div>
                    </Link>
                );
            })}
        </div>
    );
}

function EventGrid({ events, past = false }: { events: EventDocument[]; past?: boolean }) {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {events.map((evt) => (
                <Link
                    key={evt.id}
                    to={`/events/${evt.id}`}
                    className={`group rounded-2xl bg-white border border-slate-200 overflow-hidden hover:shadow-md transition-all flex flex-col ${
                        past ? "opacity-70" : ""
                    }`}
                >
                    <div className="h-36 bg-gray-100 overflow-hidden relative">
                        <img
                            src={evt.bannerUrl}
                            alt=""
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <span className="absolute top-2 right-2 bg-gray-900/80 text-white px-2.5 py-0.5 rounded-full text-[11px] font-medium">
                            {past ? "Ended" : evt.eventType === "virtual" ? "Virtual" : "In-person"}
                        </span>
                    </div>
                    <div className="p-4 space-y-2 flex flex-col flex-1">
                        <h3 className="font-bold text-gray-900 text-sm line-clamp-1 group-hover:text-amber-800">{evt.title}</h3>
                        <p className="text-xs text-gray-600 flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-[#CCAB46]" />
                            {formatEventDate(evt.startDateTime)}
                        </p>
                        <p className="text-xs text-gray-500 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#CCAB46] shrink-0" />
                            <span className="truncate">
                                {evt.eventType === "virtual" ? "Online" : evt.venueName || evt.venueCity || "Venue TBA"}
                            </span>
                        </p>
                        <p className="mt-auto pt-2 border-t border-slate-100 text-sm font-extrabold text-gray-900">
                            {eventPrice(evt)}
                        </p>
                    </div>
                </Link>
            ))}
        </div>
    );
}

function EventsPanel({ upcoming, past }: { upcoming: EventDocument[]; past: EventDocument[] }) {
    return (
        <div className="space-y-8">
            <section>
                <SectionHeader icon={Ticket} title={`Upcoming events (${upcoming.length})`} />
                {upcoming.length ? (
                    <EventGrid events={upcoming} />
                ) : (
                    <p className="text-sm text-gray-500 bg-white border border-slate-200 rounded-2xl p-5">
                        No upcoming events right now.
                    </p>
                )}
            </section>
            {past.length > 0 && (
                <section>
                    <SectionHeader icon={Calendar} title={`Past events (${past.length})`} />
                    <EventGrid events={past} past />
                </section>
            )}
        </div>
    );
}

function ExpertiseList({ expert }: { expert: PublicExpert }) {
    const fields = (expert.expertise || []).filter((f) => f.name || f.id);
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {fields.map((field) => (
                <div
                    key={field.id || field.name}
                    className="p-4 rounded-2xl bg-white border border-slate-200 flex items-center justify-between gap-3"
                >
                    <div className="min-w-0">
                        <p className="text-sm font-bold text-gray-900 truncate">{field.name || "Field expert"}</p>
                        <p className="text-xs text-gray-500">Verified by EazyBuka</p>
                    </div>
                    {field.id && expert.offersConsultation && (
                        <Button
                            asChild
                            size="sm"
                            className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-bold text-xs rounded-xl shrink-0"
                        >
                            <Link to={`/field-experts/${field.id}`}>Request consultation</Link>
                        </Button>
                    )}
                </div>
            ))}
        </div>
    );
}

function ConsultationsPanel({ expert, reviews }: { expert: PublicExpert; reviews: ConsultationReview[] }) {
    return (
        <div className="space-y-8">
            <section>
                <SectionHeader icon={Award} title="Fields of expertise" />
                <ExpertiseList expert={expert} />
                {expert.offersConsultation && (
                    <p className="text-xs text-gray-500 mt-3">
                        Consultations are matched: request one in a field and EazyBuka connects you with an available
                        verified expert.
                    </p>
                )}
            </section>

            <section>
                <SectionHeader icon={Star} title={`Consultation reviews (${reviews.length})`} />
                {reviews.length ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {reviews.map((r) => (
                            <div key={r.id} className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <p className="text-sm font-bold text-gray-900 truncate">{r.userName}</p>
                                    <span className="flex items-center gap-0.5 shrink-0" aria-label={`${r.rating} out of 5`}>
                                        {[1, 2, 3, 4, 5].map((n) => (
                                            <Star
                                                key={n}
                                                className={`w-3.5 h-3.5 ${
                                                    n <= r.rating ? "text-amber-500 fill-amber-500" : "text-gray-200"
                                                }`}
                                            />
                                        ))}
                                    </span>
                                </div>
                                {r.comment && <p className="text-xs text-gray-600 leading-relaxed">{r.comment}</p>}
                                <p className="text-[11px] text-gray-400">
                                    {[r.expertiseType, r.createdAt?.toLocaleDateString("en-NG", { month: "short", day: "numeric", year: "numeric" })]
                                        .filter(Boolean)
                                        .join(" · ")}
                                </p>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="text-sm text-gray-500 bg-white border border-slate-200 rounded-2xl p-5">
                        No consultation reviews yet.
                    </p>
                )}
            </section>
        </div>
    );
}
