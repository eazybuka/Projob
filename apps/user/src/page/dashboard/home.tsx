import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/auth-context";
import { db } from "@/config/firebase";
import {
    doc,
    onSnapshot,
    collection,
    query,
    where,
    getDocs,
    limit,
} from "firebase/firestore";
import {
    Card,
    CardContent,
} from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { FaLocationDot, FaX } from "react-icons/fa6";
import { FaSearch, FaWallet, FaCalendarAlt, FaGraduationCap, FaTools, FaComments, FaClock } from "react-icons/fa";
import { 
    ChevronRightIcon,
    Star,
    ArrowRight,
    Sparkles,
    ShieldCheck,
    Wrench,
    Utensils,
    Scissors,
    MessageSquare,
    Award,
    Calendar,
    Zap,
    CheckCircle2
} from "lucide-react";
import Autoplay from "embla-carousel-autoplay";
import {
    Carousel,
    CarouselContent,
    CarouselItem,
    CarouselNext,
    CarouselPrevious,
} from "@/components/ui/carousel";
import { getPublishedEvents, hasEventEnded } from "@/services/eventService";
import { getAllCourses } from "@/services/courseService";
import type { EventDocument, CourseDocument } from "@easybuka/shared";
import type { Order } from "@/page/order/order.tsx";

interface ServiceCatalogItem {
    id: string;
    serviceName: string;
    description: string;
    image?: string;
    category?: string;
}

// Service reviews store serviceRating/providerRating, consultation reviews store
// rating. Returns 0 when there is no usable 1-5 star value.
const reviewStars = (data: Record<string, unknown>): number => {
    const value = Number(data.serviceRating ?? data.rating ?? data.providerRating);
    return value >= 1 && value <= 5 ? value : 0;
};

function HomePage() {
    const { user } = useAuth();
    const navigate = useNavigate();

    // Search and location
    const [searchQuery, setSearchQuery] = useState("");
    const [userLocation, setUserLocation] = useState<string>("Lagos, NG");
    const [userDisplayName, setUserDisplayName] = useState<string>("");

    // Stat counts
    const [walletBalance, setWalletBalance] = useState<number | null>(null);
    const [consultationCount, setConsultationCount] = useState<number>(0);
    const [eventCount, setEventCount] = useState<number>(0);
    const [serviceCount, setServiceCount] = useState<number>(0);
    const [enrolledCoursesCount, setEnrolledCoursesCount] = useState<number>(0);

    // Active order hero
    const [activeServiceOrder, setActiveServiceOrder] = useState<Order | null>(null);
    const [loadingActiveOrder, setLoadingActiveOrder] = useState<boolean>(true);

    // Catalog items
    const [topServices, setTopServices] = useState<ServiceCatalogItem[]>([]);
    // The whole catalog, so service category tiles only show when they lead somewhere.
    const [catalogServices, setCatalogServices] = useState<ServiceCatalogItem[]>([]);
    const [loadingServices, setLoadingServices] = useState<boolean>(true);

    const [popularEvents, setPopularEvents] = useState<EventDocument[]>([]);
    const [loadingEvents, setLoadingEvents] = useState<boolean>(true);

    const [topCourses, setTopCourses] = useState<CourseDocument[]>([]);
    const [loadingCourses, setLoadingCourses] = useState<boolean>(true);

    // Live Testimonials from real reviews
    interface TestimonialItem {
        id: string;
        name: string;
        role: string;
        avatar: string;
        rating: number;
        comment: string;
        date: string;
    }
    const [testimonials, setTestimonials] = useState<TestimonialItem[]>([]);
    const [loadingTestimonials, setLoadingTestimonials] = useState<boolean>(true);

    const plugin = React.useRef(Autoplay({ delay: 3000 }));

    // 1. Subscribe to User Doc & Wallet
    useEffect(() => {
        if (!user?.uid) return;

        // User profile info (city/state, full name)
        const unsubUser = onSnapshot(doc(db, "users", user.uid), (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                if (data.fullName || data.name || data.displayName) {
                    setUserDisplayName(data.fullName || data.name || data.displayName);
                }
                const loc = data.city ? `${data.city}${data.state ? `, ${data.state}` : ""}` : (data.address || data.location?.address);
                if (loc && typeof loc === "string") {
                    setUserLocation(loc);
                }
            }
        });

        // Live Wallet balance
        const unsubWallet = onSnapshot(doc(db, "wallets", user.uid), (snap) => {
            if (snap.exists()) {
                setWalletBalance(Number(snap.data()?.balance) || 0);
            } else {
                setWalletBalance(0);
            }
        });

        return () => {
            unsubUser();
            unsubWallet();
        };
    }, [user?.uid]);

    // 2. Subscribe to Orders (Services, Consultations, and Active Hero Order)
    useEffect(() => {
        if (!user?.uid) {
            setLoadingActiveOrder(false);
            return;
        }

        const q = query(
            collection(db, "orders"),
            where("userId", "==", user.uid)
        );

        const unsubOrders = onSnapshot(q, (snap) => {
            const allOrders = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Order));

            // Upcoming services count
            const services = allOrders.filter(
                (o) => o.orderType === "service" && ["confirmed", "provider_en_route", "service_started", "pending"].includes(o.orderStatus)
            );
            setServiceCount(services.length);

            // Upcoming consultations count
            const consultations = allOrders.filter(
                (o) => o.orderType === "consultation" && ["confirmed", "pending", "accepted", "service_started"].includes(o.orderStatus)
            );
            setConsultationCount(consultations.length);

            // Active order for hero card (prioritize en_route or service_started, then confirmed/upcoming)
            const active = allOrders.find(
                (o) => ["provider_en_route", "service_started"].includes(o.orderStatus)
            ) || allOrders.find(
                (o) => ["confirmed", "upcoming"].includes(o.orderStatus)
            );

            setActiveServiceOrder(active || null);
            setLoadingActiveOrder(false);
        }, (err) => {
            console.warn("Could not listen to user orders:", err);
            setLoadingActiveOrder(false);
        });

        return () => unsubOrders();
    }, [user?.uid]);

    // 3. Listen to Event Orders for upcoming events count
    useEffect(() => {
        if (!user?.uid) return;

        const q = query(
            collection(db, "eventOrders"),
            where("userId", "==", user.uid)
        );

        const unsubEvents = onSnapshot(q, (snap) => {
            setEventCount(snap.size);
        }, (err) => {
            console.warn("Could not listen to eventOrders:", err);
        });

        return () => unsubEvents();
    }, [user?.uid]);

    // 4. Listen to Course Enrollments for enrolled count
    useEffect(() => {
        if (!user?.uid) return;

        const q = query(
            collection(db, "courseEnrollments"),
            where("userId", "==", user.uid)
        );

        const unsubEnrollments = onSnapshot(q, (snap) => {
            setEnrolledCoursesCount(snap.size);
        }, (err) => {
            console.warn("Could not listen to courseEnrollments:", err);
        });

        return () => unsubEnrollments();
    }, [user?.uid]);

    // 5. Fetch Top Services from services-catalog
    useEffect(() => {
        const fetchCatalogServices = async () => {
            try {
                const snap = await getDocs(collection(db, "services-catalog"));
                const list: ServiceCatalogItem[] = snap.docs.map((docSnap) => {
                    const data = docSnap.data();
                    return {
                        id: docSnap.id,
                        serviceName: data.serviceName || "Service",
                        description: data.description || "Professional services tailored for your needs",
                        image: data.image || "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=600&q=80",
                        category: data.category || "General Service",
                    };
                });
                setCatalogServices(list);
                setTopServices(list.slice(0, 3));
            } catch (error) {
                console.error("Error fetching services catalog:", error);
            } finally {
                setLoadingServices(false);
            }
        };

        fetchCatalogServices();
    }, []);

    // 6. Fetch Popular Events
    useEffect(() => {
        const fetchEvents = async () => {
            try {
                const events = await getPublishedEvents();
                setPopularEvents(events.filter((ev) => !hasEventEnded(ev)).slice(0, 3));
            } catch (error) {
                console.error("Error fetching popular events:", error);
            } finally {
                setLoadingEvents(false);
            }
        };

        fetchEvents();
    }, []);

    // 7. Fetch Top Courses
    useEffect(() => {
        const fetchCourses = async () => {
            try {
                const courses = await getAllCourses();
                setTopCourses(courses.slice(0, 3));
            } catch (error) {
                console.error("Error fetching courses:", error);
            } finally {
                setLoadingCourses(false);
            }
        };

        fetchCourses();
    }, []);

    // 8. Fetch Real Customer Reviews from Firestore
    useEffect(() => {
        const fetchRealTestimonials = async () => {
            setLoadingTestimonials(true);
            try {
                const list: TestimonialItem[] = [];

                // 1. Fetch from 'reviews' collection
                try {
                    const snapReviews = await getDocs(query(collection(db, "reviews"), limit(20)));
                    snapReviews.forEach((d) => {
                        const data = d.data();
                        const comment = data.review || data.comment;
                        if (comment && typeof comment === "string" && comment.trim()) {
                            const name = data.userName || data.clientName || "Verified Client";
                            let dateStr = "Recently";
                            if (data.createdAt?.toDate) {
                                dateStr = data.createdAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
                            }
                            list.push({
                                id: d.id,
                                name,
                                role: data.serviceName || data.category || "Service Client",
                                avatar: data.userProfileImage || data.userAvatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=FFDB58&color=000`,
                                rating: reviewStars(data),
                                comment: comment.trim(),
                                date: dateStr,
                            });
                        }
                    });
                } catch (err) {
                    console.warn("Could not load from reviews collection:", err);
                }

                // 2. Fetch from 'consultationReviews' collection
                try {
                    const snapConsultationReviews = await getDocs(query(collection(db, "consultationReviews"), limit(20)));
                    snapConsultationReviews.forEach((d) => {
                        const data = d.data();
                        const comment = data.comment || data.review;
                        if (comment && typeof comment === "string" && comment.trim()) {
                            const name = data.userName || "Verified Client";
                            let dateStr = "Recently";
                            if (data.createdAt?.toDate) {
                                dateStr = data.createdAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
                            }
                            list.push({
                                id: d.id,
                                name,
                                role: data.category || data.expertiseType || "Consultation Client",
                                avatar: data.userProfileImage || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=FFDB58&color=000`,
                                rating: reviewStars(data),
                                comment: comment.trim(),
                                date: dateStr,
                            });
                        }
                    });
                } catch (err) {
                    console.warn("Could not load from consultationReviews collection:", err);
                }

                // 3. Check for any reviewed orders owned by the current user (if logged in)
                if (list.length < 5 && user?.uid) {
                    try {
                        const snapOrders = await getDocs(
                            query(
                                collection(db, "orders"),
                                where("userId", "==", user.uid),
                                limit(10)
                            )
                        );
                        snapOrders.forEach((d) => {
                            const data = d.data();
                            if (data.review && typeof data.review === "string" && data.review.trim().length > 0) {
                                const name = data.userName || "Verified Client";
                                let dateStr = "Recently";
                                if (data.ratedAt?.toDate) {
                                    dateStr = data.ratedAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
                                } else if (data.createdAt?.toDate) {
                                    dateStr = data.createdAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
                                }
                                list.push({
                                    id: d.id,
                                    name,
                                    role: data.service?.subServiceName || data.service?.serviceName || "Service Client",
                                    avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=FFDB58&color=000`,
                                    rating: reviewStars(data),
                                    comment: data.review.trim(),
                                    date: dateStr,
                                });
                            }
                        });
                    } catch (err) {
                        console.warn("Could not load from orders reviews:", err);
                    }
                }

                const uniqueList = Array.from(new Map(list.map(item => [item.id, item])).values())
                    .filter((item) => item.rating > 0);
                setTestimonials(uniqueList);
            } catch (e) {
                console.error("Error loading real testimonials:", e);
            } finally {
                setLoadingTestimonials(false);
            }
        };

        fetchRealTestimonials();
    }, [user?.uid]);

    // Search submit handler
    const handleSearchSubmit = (e?: React.FormEvent | React.KeyboardEvent) => {
        if (e && "key" in e && e.key !== "Enter") return;
        if (searchQuery.trim()) {
            navigate(`/services?search=${encodeURIComponent(searchQuery.trim())}`);
        } else {
            navigate("/services");
        }
    };

    const renderStars = (rating: number) => (
        <div className="flex gap-1">
            {[...Array(5)].map((_, index) => (
                <Star
                    key={index}
                    size={18}
                    className={index < rating ? "fill-amber-400 text-amber-400" : "fill-gray-200 text-gray-200"}
                />
            ))}
        </div>
    );

    const formatEventBadgeDate = (dateStr?: string) => {
        if (!dateStr) return "TBA";
        try {
            const d = new Date(dateStr);
            if (isNaN(d.getTime())) return "TBA";
            const day = d.getDate();
            const month = d.toLocaleString("en-US", { month: "short" }).toUpperCase();
            return `${day} ${month}`;
        } catch {
            return "TBA";
        }
    };

    const formatEventTimeRange = (start?: string, end?: string) => {
        if (!start) return "Time TBA";
        try {
            const s = new Date(start);
            const startFmt = s.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            if (!end) return startFmt;
            const e = new Date(end);
            const endFmt = e.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            return `${startFmt} - ${endFmt}`;
        } catch {
            return "Time TBA";
        }
    };

    const getStatusBadge = (status: string) => {
        switch (status) {
            case "provider_en_route":
                return <Badge className="bg-blue-500 text-white hover:bg-blue-600">Provider En Route</Badge>;
            case "service_started":
                return <Badge className="bg-emerald-600 text-white hover:bg-emerald-700">In Progress</Badge>;
            case "confirmed":
                return <Badge className="bg-amber-500 text-gray-950 font-semibold hover:bg-amber-600">Confirmed</Badge>;
            default:
                return <Badge variant="secondary">{status.replace(/_/g, " ")}</Badge>;
        }
    };

    const getTimeGreeting = () => {
        const hour = new Date().getHours();
        if (hour < 12) return "Good morning";
        if (hour < 18) return "Good afternoon";
        return "Good evening";
    };

    const greetingName = userDisplayName || user?.displayName || user?.email?.split("@")[0] || "there";

    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-16 space-y-6 sm:space-y-8">
            {/* Dynamic Hero Section */}
            <div className="relative overflow-hidden rounded-2xl sm:rounded-3xl border border-amber-200/90 bg-gradient-to-br from-amber-100/70 via-amber-50/40 to-white p-3.5 sm:p-6 md:p-8 shadow-xs transition-all">
                {/* Ambient decorative glowing orbs */}
                <div className="pointer-events-none absolute -top-16 -right-16 w-80 h-80 rounded-full bg-gradient-to-br from-amber-300/30 to-yellow-200/20 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-16 -left-16 w-64 h-64 rounded-full bg-gradient-to-tr from-amber-400/20 to-transparent blur-2xl" />

                <div className="relative z-10 space-y-4">
                    {/* Top Meta Chips */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-200/70 border border-amber-300/80 text-amber-950 text-xs font-bold tracking-wide">
                            <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                            <span>{getTimeGreeting()}, {greetingName}</span>
                        </div>

                        <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/90 backdrop-blur-xs border border-amber-200/80 text-gray-800 text-xs font-semibold shadow-2xs">
                            <FaLocationDot className="text-amber-500 w-3 h-3" />
                            <span>{userLocation}</span>
                        </div>
                    </div>

                    {/* Headline & Pitch */}
                    <div className="max-w-2xl">
                        <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-gray-950 tracking-tight leading-snug">
                            Find trusted services, expert guidance, and top events.
                        </h1>
                        <p className="text-xs sm:text-sm md:text-base text-gray-600 mt-1.5 leading-relaxed">
                            Book vetted local professionals, consult certified field experts, register for live events, and earn verified certificates.
                        </p>
                    </div>

                    {/* High-Impact Hero Search Bar */}
                    <div className="pt-2 max-w-2xl w-full">
                        <div className="relative flex items-center bg-white rounded-2xl border border-amber-200/90 shadow-md focus-within:ring-2 focus-within:ring-amber-400/60 focus-within:border-amber-400 transition-all p-1.5">
                            <FaSearch className="w-4 h-4 text-amber-500 ml-3 mr-2 shrink-0" />
                            <input
                                type="text"
                                placeholder="Search electricians, catering, events, courses, or experts..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                onKeyDown={handleSearchSubmit}
                                className="w-full bg-transparent text-xs sm:text-sm text-gray-900 placeholder:text-gray-400 focus:outline-hidden px-2 py-1.5"
                            />
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery("")}
                                    className="p-1.5 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600 mr-1 cursor-pointer"
                                    aria-label="Clear search"
                                >
                                    <FaX size={10} />
                                </button>
                            )}
                            <Button
                                onClick={() => handleSearchSubmit()}
                                className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-xs sm:text-sm px-4 sm:px-6 h-10 rounded-xl shadow-xs shrink-0 cursor-pointer"
                            >
                                Search
                            </Button>
                        </div>

                        {/* Quick filter chips */}
                        <div className="flex flex-wrap items-center gap-2 pt-3 text-xs">
                            <span className="font-semibold text-gray-600">Quick explore:</span>
                            {[
                                { label: "Home Repairs", query: "repair" },
                                { label: "Hair & Grooming", query: "hair" },
                                { label: "Catering & Buka", query: "food" },
                                { label: "Consultation", path: "/field-experts" },
                                { label: "Live Events", path: "/events" },
                            ].map((tag, idx) => (
                                <button
                                    key={idx}
                                    onClick={() => {
                                        if (tag.path) navigate(tag.path);
                                        else {
                                            setSearchQuery(tag.query || "");
                                            navigate(`/services?search=${encodeURIComponent(tag.query || "")}`);
                                        }
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white border border-amber-200/80 text-gray-700 hover:text-amber-900 text-xs font-medium transition-all shadow-2xs hover:scale-105 cursor-pointer"
                                >
                                    {tag.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {/* Category Quick-Nav Showcase */}
            <div>
                <div className="flex items-center justify-between mb-3 px-1">
                    <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-gray-500">
                        Explore Categories
                    </h2>
                    <button
                        onClick={() => navigate("/services")}
                        className="text-xs text-amber-700 font-bold hover:underline cursor-pointer flex items-center gap-1"
                    >
                        All Services <ChevronRightIcon className="w-3.5 h-3.5" />
                    </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 sm:gap-3">
                    {[
                        { name: "Catering & Buka", icon: Utensils, color: "from-amber-500/20 to-orange-500/10 text-amber-600", search: "food" },
                        { name: "Repairs & Tech", icon: Wrench, color: "from-blue-500/20 to-cyan-500/10 text-blue-600", search: "repair" },
                        { name: "Home Cleaning", icon: Sparkles, color: "from-emerald-500/20 to-teal-500/10 text-emerald-600", search: "cleaning" },
                        { name: "Beauty & Style", icon: Scissors, color: "from-rose-500/20 to-pink-500/10 text-rose-600", search: "beauty" },
                    ]
                        // Same match as the Services page search, so a tile never opens an empty list.
                        .filter((cat) =>
                            catalogServices.some((svc) =>
                                `${svc.serviceName} ${svc.description}`.toLowerCase().includes(cat.search)
                            )
                        )
                        .map(({ search, ...cat }) => ({ ...cat, action: () => navigate(`/services?search=${search}`) }))
                        .concat([
                        { name: "Field Experts", icon: MessageSquare, color: "from-indigo-500/20 to-violet-500/10 text-indigo-600", action: () => navigate("/field-experts") },
                        { name: "Live Events", icon: Calendar, color: "from-purple-500/20 to-fuchsia-500/10 text-purple-600", action: () => navigate("/events") },
                        { name: "Pro Courses", icon: Award, color: "from-yellow-500/20 to-amber-500/10 text-amber-700", action: () => navigate("/courses") },
                    ]).map((cat, i) => (
                        <button
                            key={i}
                            onClick={cat.action}
                            className="flex flex-col items-center text-center p-3 rounded-2xl bg-white border border-slate-200/80 hover:border-amber-400 hover:shadow-md transition-all duration-200 hover:-translate-y-1 group cursor-pointer"
                        >
                            <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${cat.color} flex items-center justify-center mb-2 group-hover:scale-110 transition-transform`}>
                                <cat.icon className="w-5 h-5" />
                            </div>
                            <span className="text-xs font-bold text-gray-800 group-hover:text-amber-800 transition-colors line-clamp-1">
                                {cat.name}
                            </span>
                        </button>
                    ))}
                </div>
            </div>

            {/* 5 Elevated Stat Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                {/* 1. Wallet Balance */}
                <div
                    onClick={() => navigate("/wallet")}
                    className="card-modern rounded-2xl p-4 sm:p-5 flex flex-col justify-between cursor-pointer group"
                >
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-semibold text-gray-500">Wallet Balance</span>
                        <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 group-hover:scale-110 transition-transform">
                            <FaWallet className="w-3.5 h-3.5" />
                        </div>
                    </div>
                    <div>
                        <p className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                            {walletBalance === null ? "..." : `₦${walletBalance.toLocaleString("en-NG")}`}
                        </p>
                        <span className="text-[11px] font-bold text-amber-600 flex items-center gap-1 mt-1 group-hover:underline">
                            Top up funds &rarr;
                        </span>
                    </div>
                </div>

                {/* 2. Upcoming Services */}
                <div
                    onClick={() => navigate("/order")}
                    className="card-modern rounded-2xl p-4 sm:p-5 flex flex-col justify-between cursor-pointer group"
                >
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-semibold text-gray-500">Active Services</span>
                        <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 group-hover:scale-110 transition-transform">
                            <FaTools className="w-3.5 h-3.5" />
                        </div>
                    </div>
                    <div>
                        <p className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                            {serviceCount}
                        </p>
                        <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1 mt-1 group-hover:underline">
                            View orders &rarr;
                        </span>
                    </div>
                </div>

                {/* 3. Upcoming Consultations */}
                <div
                    onClick={() => navigate("/order")}
                    className="card-modern rounded-2xl p-4 sm:p-5 flex flex-col justify-between cursor-pointer group"
                >
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-semibold text-gray-500">Consultations</span>
                        <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 group-hover:scale-110 transition-transform">
                            <FaComments className="w-3.5 h-3.5" />
                        </div>
                    </div>
                    <div>
                        <p className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                            {consultationCount}
                        </p>
                        <span className="text-[11px] font-bold text-indigo-600 flex items-center gap-1 mt-1 group-hover:underline">
                            Field experts &rarr;
                        </span>
                    </div>
                </div>

                {/* 4. Upcoming Events */}
                <div
                    onClick={() => navigate("/order")}
                    className="card-modern rounded-2xl p-4 sm:p-5 flex flex-col justify-between cursor-pointer group"
                >
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-semibold text-gray-500">Event Tickets</span>
                        <div className="w-8 h-8 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-600 group-hover:scale-110 transition-transform">
                            <FaCalendarAlt className="w-3.5 h-3.5" />
                        </div>
                    </div>
                    <div>
                        <p className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                            {eventCount}
                        </p>
                        <span className="text-[11px] font-bold text-purple-600 flex items-center gap-1 mt-1 group-hover:underline">
                            My passes &rarr;
                        </span>
                    </div>
                </div>

                {/* 5. Enrolled Courses */}
                <div
                    onClick={() => navigate("/courses")}
                    className="card-modern rounded-2xl p-4 sm:p-5 flex flex-col justify-between cursor-pointer group col-span-2 sm:col-span-1"
                >
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-semibold text-gray-500">My Courses</span>
                        <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 group-hover:scale-110 transition-transform">
                            <FaGraduationCap className="w-3.5 h-3.5" />
                        </div>
                    </div>
                    <div>
                        <p className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                            {enrolledCoursesCount}
                        </p>
                        <span className="text-[11px] font-bold text-blue-600 flex items-center gap-1 mt-1 group-hover:underline">
                            Classroom &rarr;
                        </span>
                    </div>
                </div>
            </div>

            {/* Active Service Order OR High-Conversion Spotlight Hub */}
            <div className="pt-2 w-full">
                <div className="flex items-center justify-between pb-3 px-1">
                    <h2 className="text-lg font-bold text-gray-900">Service Activity & Spotlight</h2>
                    {activeServiceOrder && (
                        <Button
                            variant="link"
                            className="text-amber-600 hover:text-amber-700 text-sm font-semibold p-0 h-auto"
                            onClick={() => navigate("/order")}
                        >
                            View all orders &rarr;
                        </Button>
                    )}
                </div>

                {loadingActiveOrder ? (
                    <Card className="w-full card-modern rounded-2xl p-6 flex items-center justify-center">
                        <MiniSpinner size="md" />
                        <span className="ml-2 text-sm text-gray-500">Checking active bookings...</span>
                    </Card>
                ) : activeServiceOrder ? (
                    <Card className="w-full card-modern rounded-2xl border-amber-200 bg-gradient-to-br from-amber-50/50 via-white to-yellow-50/30 hover:shadow-lg transition-all">
                        <CardContent className="p-5 sm:p-6 flex flex-col gap-3">
                            <div className="flex items-start justify-between gap-2">
                                <div>
                                    <span className="text-xs font-bold uppercase tracking-wider text-amber-600">Active Booking In Progress</span>
                                    <h3 className="text-lg font-bold text-gray-900 mt-0.5">
                                        {activeServiceOrder.orderType === "consultation"
                                            ? ((activeServiceOrder as any).consultationName || `${(activeServiceOrder as any).expertiseType || "Field Expert"} Advisory`)
                                            : (activeServiceOrder.service?.subServiceName || activeServiceOrder.service?.serviceName || "Service Request")}
                                    </h3>
                                </div>
                                {getStatusBadge(activeServiceOrder.orderStatus)}
                            </div>

                            <div className="space-y-1.5 text-sm text-gray-600">
                                <p className="font-medium text-gray-800">
                                    {activeServiceOrder.orderType === "consultation" ? "Expert: " : "Provider: "}
                                    <span className="text-gray-900 font-semibold">
                                        {(activeServiceOrder as any).expertName || activeServiceOrder.providerName || "Assigned Specialist"}
                                    </span>
                                    {activeServiceOrder.orderType === "consultation" && (
                                        <span className="ml-2 text-xs font-bold text-amber-800 bg-amber-100/90 border border-amber-200 px-2 py-0.5 rounded-full capitalize">
                                            {(activeServiceOrder as any).sessionType || (activeServiceOrder as any).mode || "Session"}
                                        </span>
                                    )}
                                </p>
                                <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-gray-600 pt-1">
                                    {(activeServiceOrder.preferredTime || activeServiceOrder.preferredDate) && (
                                        <span className="flex items-center gap-1.5 font-medium">
                                            <FaClock className="text-amber-500" />
                                            {activeServiceOrder.preferredTime || "Flexible"} | {activeServiceOrder.preferredDate || "Scheduled"}
                                        </span>
                                    )}
                                    {((activeServiceOrder.service as any)?.duration || (activeServiceOrder as any).duration) && (
                                        <span className="text-gray-500">
                                            Duration: {(activeServiceOrder.service as any)?.duration || (activeServiceOrder as any).duration}
                                        </span>
                                    )}
                                </div>
                            </div>

                            <div className="pt-2 flex items-center gap-3">
                                <Button
                                    className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-sm px-5 rounded-xl shadow-xs"
                                    onClick={() => {
                                        if (activeServiceOrder.orderType === "consultation") {
                                            navigate(`/order/consultation/${activeServiceOrder.id}`);
                                        } else {
                                            navigate(`/order/${activeServiceOrder.id}`);
                                        }
                                    }}
                                >
                                    Track Order
                                    <ArrowRight className="w-4 h-4 ml-1.5" />
                                </Button>
                                <Button
                                    variant="outline"
                                    className="border-slate-300 text-gray-700 hover:bg-gray-50 text-sm rounded-xl"
                                    onClick={() => navigate("/order")}
                                >
                                    Order History
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                ) : (
                    <div className="rounded-2xl border border-amber-200/90 bg-gradient-to-r from-amber-500/10 via-amber-50/50 to-white p-6 sm:p-7 shadow-xs hover:shadow-sm transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                        <div className="space-y-2 max-w-xl">
                            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-amber-100/90 border border-amber-200 text-amber-900 text-xs font-bold">
                                <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                                <span>Verified & Escrow Protected</span>
                            </div>
                            <h3 className="text-lg sm:text-xl font-bold text-gray-950">
                                Ready for on-demand home & office assistance?
                            </h3>
                            <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                                Book vetted plumbers, electricians, cleaners, event caterers, and stylists in your area with guaranteed quality.
                            </p>
                            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-gray-700 font-semibold">
                                <span className="flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Vetted Providers
                                </span>
                                <span className="flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Instant Match
                                </span>
                                <span className="flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Money-Back Escrow
                                </span>
                            </div>
                        </div>

                        <div className="shrink-0">
                            <Button
                                className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-sm px-6 py-5 rounded-xl shadow-xs hover:scale-105 transition-all cursor-pointer flex items-center gap-2"
                                onClick={() => navigate("/services")}
                            >
                                <Zap className="w-4 h-4 fill-gray-950" />
                                <span>Book a Service Now</span>
                                <ArrowRight className="w-4 h-4" />
                            </Button>
                        </div>
                    </div>
                )}
            </div>

                {/* Top Services Section */}
                <div>
                    <div className="flex items-center justify-between pb-4">
                        <div>
                            <h2 className="text-xl font-bold text-gray-900">Top Services</h2>
                            <p className="text-xs sm:text-sm text-gray-500">Popular on-demand home and commercial services</p>
                        </div>
                        <Button
                            variant="ghost"
                            className="text-amber-600 hover:text-amber-700 hover:bg-amber-50 text-sm font-semibold"
                            onClick={() => navigate("/services")}
                        >
                            View all <ChevronRightIcon className="w-4 h-4 ml-0.5" />
                        </Button>
                    </div>

                    {loadingServices ? (
                        <div className="grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1">
                            {[1, 2, 3].map((n) => (
                                <Card key={n} className="animate-pulse bg-gray-100 h-64 rounded-xl" />
                            ))}
                        </div>
                    ) : topServices.length > 0 ? (
                        <div className="grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1">
                            {topServices.map((service) => (
                                <Card
                                    key={service.id}
                                    className="p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer border border-amber-100/80 bg-white"
                                    onClick={() => navigate(`/services/service/${service.id}`)}
                                >
                                    <CardContent className="p-0">
                                        <div className="relative overflow-hidden group h-44">
                                            <img
                                                src={service.image || "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=600&q=80"}
                                                alt={service.serviceName}
                                                className="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-300"
                                            />
                                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-all duration-300" />
                                        </div>
                                        <div className="p-4 space-y-2">
                                            <h3 className="font-bold text-lg text-gray-900 group-hover:text-amber-600 transition-colors">
                                                {service.serviceName}
                                            </h3>
                                            <p className="text-sm text-gray-600 line-clamp-2">
                                                {service.description}
                                            </p>
                                            <div className="pt-2 flex items-center justify-between text-xs text-gray-500">
                                                <span className="flex items-center gap-1">
                                                    <FaLocationDot className="text-amber-500" size={12} />
                                                    Nationwide Coverage
                                                </span>
                                                <span className="font-semibold text-amber-600 hover:underline">
                                                    Explore &rarr;
                                                </span>
                                            </div>
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    ) : (
                        <Card className="p-6 text-center text-gray-500">
                            No services currently available in the catalog.
                        </Card>
                    )}
                </div>

                {/* Popular Events Section */}
                <div>
                    <div className="flex items-center justify-between pb-4">
                        <div>
                            <h2 className="text-xl font-bold text-gray-900">Popular Events</h2>
                            <p className="text-xs sm:text-sm text-gray-500">Network, learn, and grow at verified premier events</p>
                        </div>
                        <Button
                            variant="ghost"
                            className="text-amber-600 hover:text-amber-700 hover:bg-amber-50 text-sm font-semibold"
                            onClick={() => navigate("/events")}
                        >
                            View all <ChevronRightIcon className="w-4 h-4 ml-0.5" />
                        </Button>
                    </div>

                    {loadingEvents ? (
                        <div className="grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1">
                            {[1, 2, 3].map((n) => (
                                <Card key={n} className="animate-pulse bg-gray-100 h-64 rounded-xl" />
                            ))}
                        </div>
                    ) : popularEvents.length > 0 ? (
                        <div className="grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1">
                            {popularEvents.map((ev) => (
                                <Card
                                    key={ev.id}
                                    className="p-0 overflow-hidden hover:shadow-2xl transition-all duration-500 hover:-translate-y-2 cursor-pointer border border-amber-100/80 bg-white"
                                    onClick={() => navigate(`/events/${ev.id}`)}
                                >
                                    <CardContent className="p-0 relative">
                                        <div className="relative overflow-hidden group h-44">
                                            <img
                                                src={ev.bannerUrl || "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=800&q=80"}
                                                alt={ev.title}
                                                className="w-full h-full object-cover transform group-hover:scale-110 transition-transform duration-700"
                                            />
                                            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent opacity-75 group-hover:opacity-90 transition-opacity" />
                                            <div className="absolute top-3 right-3 bg-white/95 backdrop-blur-sm px-3 py-1 rounded-full shadow-md">
                                                <span className="text-xs font-bold text-amber-600">
                                                    {formatEventBadgeDate(ev.startDateTime)}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="p-5 space-y-3">
                                            <h3 className="text-lg font-bold text-gray-900 group-hover:text-amber-600 transition-colors line-clamp-1">
                                                {ev.title}
                                            </h3>
                                            <div className="space-y-2">
                                                <div className="flex items-center gap-2 text-xs font-medium text-gray-700">
                                                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                                                    <span>{ev.category || "General Event"}</span>
                                                </div>
                                                <div className="flex items-center gap-2 bg-amber-50/70 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-amber-800">
                                                    <FaClock className="text-amber-500" />
                                                    <span>{formatEventTimeRange(ev.startDateTime, ev.endDateTime)}</span>
                                                </div>
                                                <div className="flex items-center gap-2 text-xs text-gray-500">
                                                    <FaLocationDot className="text-amber-500" />
                                                    <span className="truncate">{ev.venueName || ev.venueAddress || "Online / Physical Venue"}</span>
                                                </div>
                                            </div>
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    ) : (
                        <Card className="p-6 text-center text-gray-500">
                            No upcoming events published right now. Check back soon!
                        </Card>
                    )}
                </div>

                {/* Field Experts Banner */}
                <div
                    onClick={() => navigate("/field-experts")}
                    className="relative w-full rounded-2xl overflow-hidden cursor-pointer shadow-md hover:shadow-xl transition-all duration-300 bg-gradient-to-r from-amber-100/90 via-yellow-50 to-amber-100/70 border border-amber-200/80 group"
                >
                    <div className="flex flex-col md:flex-row items-center justify-between p-6 sm:p-8 md:p-10 relative">
                        <div className="space-y-4 max-w-xl text-start z-10">
                            <span className="inline-block text-xs font-bold tracking-wider uppercase text-amber-900 bg-amber-200/80 px-3 py-1 rounded-full">
                                1-on-1 Consultations
                            </span>
                            <h3 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-gray-950 leading-tight">
                                Book Consultations with Verified Field Experts
                            </h3>
                            <p className="text-sm sm:text-base text-gray-700 leading-relaxed max-w-lg">
                                Not sure of which course or career path to go for? Consult our certified field experts for tailored 1-on-1 guidance, reviews, and mentorship.
                            </p>
                            <div className="pt-2">
                                <Button
                                    className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-sm px-7 py-3 rounded-xl shadow-md hover:shadow-lg transition-all flex items-center gap-2"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        navigate("/field-experts");
                                    }}
                                >
                                    View Experts
                                    <ChevronRightIcon className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                                </Button>
                            </div>
                        </div>

                        {/* Lady cropped image with ample space and visibility */}
                        <div className="mt-6 md:mt-0 md:absolute md:right-8 md:bottom-0 z-0 flex justify-center items-end pointer-events-none">
                            <img
                                src="/lady.png"
                                alt="Consult our field experts"
                                className="w-64 sm:w-80 md:w-88 lg:w-96 max-h-80 sm:max-h-96 md:max-h-[380px] object-contain object-bottom drop-shadow-2xl transform group-hover:scale-105 transition-transform duration-500"
                            />
                        </div>
                    </div>
                </div>

                {/* Top Courses Section */}
                <div>
                    <div className="flex items-center justify-between pb-4">
                        <div>
                            <h2 className="text-xl font-bold text-gray-900">Top Courses</h2>
                            <p className="text-xs sm:text-sm text-gray-500">Master new skills and earn certificates from industry leaders</p>
                        </div>
                        <Button
                            variant="ghost"
                            className="text-amber-600 hover:text-amber-700 hover:bg-amber-50 text-sm font-semibold"
                            onClick={() => navigate("/courses")}
                        >
                            View all <ChevronRightIcon className="w-4 h-4 ml-0.5" />
                        </Button>
                    </div>

                    {loadingCourses ? (
                        <div className="grid lg:grid-cols-3 gap-6 md:grid-cols-2 grid-cols-1">
                            {[1, 2, 3].map((n) => (
                                <Card key={n} className="animate-pulse bg-gray-100 h-64 rounded-xl" />
                            ))}
                        </div>
                    ) : topCourses.length > 0 ? (
                        <div className="grid lg:grid-cols-3 gap-6 md:grid-cols-2 grid-cols-1">
                            {topCourses.map((course) => (
                                <Card
                                    key={course.id}
                                    className="group relative p-0 overflow-hidden cursor-pointer border border-amber-100/80 bg-white transition-all duration-300 hover:shadow-xl hover:-translate-y-1 rounded-xl"
                                    onClick={() => navigate(`/courses/${course.id}`)}
                                >
                                    <CardContent className="p-0 relative flex flex-col h-full">
                                        <div className="relative overflow-hidden h-44">
                                            <img
                                                src={course.thumbnailUrl || "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=600&q=80"}
                                                alt={course.title}
                                                className="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-500"
                                                onError={(e) => {
                                                    const img = e.currentTarget;
                                                    img.onerror = null;
                                                    img.src = "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=600&q=80";
                                                }}
                                            />
                                            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent opacity-60" />
                                            <div className="absolute top-3 right-3 bg-white/95 backdrop-blur-md px-2.5 py-1 rounded-full shadow-md">
                                                <span className="text-xs font-bold text-amber-700">
                                                    {course.category || "Skill Course"}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="p-5 flex-1 flex flex-col justify-between bg-white">
                                            <div className="space-y-3">
                                                <h3 className="font-bold text-lg text-gray-900 group-hover:text-amber-600 transition-colors line-clamp-1">
                                                    {course.title}
                                                </h3>
                                                <div className="space-y-1.5 text-xs text-gray-600">
                                                    <p className="flex items-center gap-1.5">
                                                        <span className="font-semibold text-gray-800">Instructor:</span>
                                                        {course.providerName || "Verified Instructor"}
                                                    </p>
                                                    <p className="flex items-center gap-1.5">
                                                        <span className="font-semibold text-gray-800">Duration:</span>
                                                        {course.durationHours ? `${course.durationHours} hrs` : "Self-paced"}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="mt-5 pt-3 border-t border-gray-100 flex items-center justify-between">
                                                <div>
                                                    <span className="text-xs text-gray-400">Price</span>
                                                    <p className="text-lg font-bold text-amber-600">
                                                        {course.price === 0 || !course.price
                                                            ? "Free"
                                                            : `₦${course.price.toLocaleString("en-NG")}`}
                                                    </p>
                                                </div>
                                                <Button
                                                    className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-semibold text-xs px-4 py-1.5 rounded-lg"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        navigate(`/courses/${course.id}`);
                                                    }}
                                                >
                                                    Enroll Now
                                                </Button>
                                            </div>
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    ) : (
                        <Card className="p-6 text-center text-gray-500">
                            No courses available right now. Check back soon!
                        </Card>
                    )}
                </div>

                {/* Testimonials Carousel */}
                <div className="w-full pt-4">
                    <div className="mb-6">
                        <h2 className="text-2xl font-bold text-start mb-1 text-gray-900">What our customers say</h2>
                        <p className="text-gray-600 text-start text-sm">Real feedback from our amazing community</p>
                    </div>

                    {loadingTestimonials ? (
                        <div className="flex items-center justify-center p-8 bg-gray-50 rounded-xl">
                            <MiniSpinner size="md" className="mr-2" />
                            <span className="text-sm text-gray-600">Loading community feedback...</span>
                        </div>
                    ) : testimonials.length > 0 ? (
                        <Carousel
                            plugins={[plugin.current]}
                            className="w-full"
                            onMouseEnter={plugin.current.stop}
                            onMouseLeave={plugin.current.reset}
                            opts={{
                                align: "start",
                                loop: true,
                            }}
                        >
                            <CarouselContent className="-ml-2 md:-ml-4">
                                {testimonials.map((testimonial) => (
                                    <CarouselItem key={testimonial.id} className="pl-2 md:pl-4 md:basis-1/2 lg:basis-1/3">
                                        <Card className="h-full border border-amber-100/80 shadow-md hover:shadow-xl transition-all duration-300 hover:-translate-y-1 bg-gradient-to-br from-white via-amber-50/20 to-yellow-50/30">
                                            <CardContent className="p-6 flex flex-col h-full min-h-[260px]">
                                                {/* Header with avatar and name */}
                                                <div className="flex items-start gap-4 mb-4">
                                                    <div className="relative shrink-0">
                                                        <img
                                                            src={testimonial.avatar}
                                                            alt={testimonial.name}
                                                            className="w-12 h-12 rounded-full object-cover ring-2 ring-amber-300"
                                                        />
                                                        <div className="absolute -bottom-1 -right-1 bg-amber-400 rounded-full p-0.5">
                                                            <Star size={10} className="fill-white text-white" />
                                                        </div>
                                                    </div>
                                                    <div className="flex-1 text-start min-w-0">
                                                        <h4 className="font-bold text-base text-gray-900 truncate">
                                                            {testimonial.name}
                                                        </h4>
                                                        <p className="text-xs text-gray-500 truncate">{testimonial.role}</p>
                                                        <p className="text-[11px] text-gray-400 mt-0.5">{testimonial.date}</p>
                                                    </div>
                                                </div>

                                                {/* Rating */}
                                                <div className="mb-3">
                                                    {renderStars(testimonial.rating)}
                                                </div>

                                                {/* Comment */}
                                                <div className="flex-1 text-start">
                                                    <p className="text-gray-700 text-sm leading-relaxed line-clamp-4">
                                                        "{testimonial.comment}"
                                                    </p>
                                                </div>
                                            </CardContent>
                                        </Card>
                                    </CarouselItem>
                                ))}
                            </CarouselContent>
                            <div className="flex justify-center gap-2 mt-6">
                                <CarouselPrevious className="static translate-y-0 hover:bg-amber-100 hover:text-amber-700" />
                                <CarouselNext className="static translate-y-0 hover:bg-amber-100 hover:text-amber-700" />
                            </div>
                        </Carousel>
                    ) : (
                        <Card className="p-8 border border-dashed border-amber-200 bg-amber-50/30 text-center">
                            <div className="max-w-md mx-auto space-y-2">
                                <p className="font-semibold text-gray-900 text-base">No community reviews yet</p>
                                <p className="text-xs text-gray-500">
                                    Feedback from customers who complete bookings, consultations, and courses will automatically display here in real time.
                                </p>
                            </div>
                        </Card>
                    )}
                </div>
            </div>
        );
    }

export default HomePage;