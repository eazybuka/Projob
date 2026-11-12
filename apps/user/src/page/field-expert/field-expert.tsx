import { useState, useMemo, useEffect } from "react";
import { Header } from "@/components/ui/header.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { useNavigate } from "react-router-dom";
import {
    MapPin,
    Sparkles,
    ShieldCheck,
    Clock,
    Users,
    ArrowRight,
    Star,
    Award,
    Briefcase,
} from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "@/config/firebase";
import { toast } from "sonner";
import { DEFAULT_CONSULTATION_RATE } from "@/lib/consultation-pricing.ts";

interface ServiceCategory {
    id: string;
    image: string;
    serviceName: string;
    description: string;
    category: string;
    consultationRatePerHour: number;
    verifiedExpertsCount: number;
    // Average of the verified experts' ratings in this domain; 0 when none rated yet.
    averageRating: number;
    ratingCount: number;
}

interface VerifiedExpert {
    expertise: { id?: string; name?: string }[];
    ratingSum: number;
    ratingCount: number;
}

export default function FieldExpertPage() {
    const navigate = useNavigate();
    const [searchTerm, setSearchTerm] = useState("");
    const [selectedCategoryFilter, setSelectedCategoryFilter] = useState("all");
    const [services, setServices] = useState<ServiceCategory[]>([]);
    const [totalVerifiedExperts, setTotalVerifiedExperts] = useState<number>(0);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetchData();
    }, []);

    const fetchData = async () => {
        try {
            setLoading(true);

            // 1. Counts and ratings per domain: one stats document, rebuilt hourly by the
            //    refreshExpertDirectoryStats Cloud Function. Until it exists, tally every
            //    verified expert here as before.
            const experts: VerifiedExpert[] = [];
            let expertCount = 0;
            let fieldStats: Record<string, { count: number; ratingSum: number; ratingCount: number }> | null = null;
            try {
                const statsSnap = await getDoc(doc(db, "public_stats", "expertDirectory"));
                if (statsSnap.exists()) {
                    fieldStats = statsSnap.data().byField || {};
                    expertCount = Number(statsSnap.data().total) || 0;
                }
            } catch (err) {
                console.warn("Could not read expert directory stats:", err);
            }
            if (!fieldStats) {
            try {
                const expertsSnap = await getDocs(
                    query(collection(db, "field-experts"), where("verified", "==", true))
                );
                expertCount = expertsSnap.size;
                expertsSnap.forEach((doc) => {
                    const data = doc.data();
                    experts.push({
                        expertise: data.expertise || [],
                        ratingSum: Number(data.ratingSum) || 0,
                        ratingCount: Number(data.ratingCount) || 0,
                    });
                });
            } catch (err) {
                console.warn("Could not query field-experts collection:", err);
            }
            }
            setTotalVerifiedExperts(expertCount);

            // 2. Fetch services catalog
            const querySnapshot = await getDocs(collection(db, "services-catalog"));
            const servicesData: ServiceCategory[] = [];

            querySnapshot.forEach((doc) => {
                const data = doc.data();
                const nameKey = (data.serviceName || "").toLowerCase();
                // An expert lists a domain by catalog id or by name.
                const inDomain = fieldStats ? [] : experts.filter((e) =>
                    e.expertise.some((ex) => ex.id === doc.id || (!!nameKey && (ex.name || "").toLowerCase() === nameKey))
                );
                const stats = fieldStats?.[doc.id];
                const ratingSum = stats ? stats.ratingSum : inDomain.reduce((acc, e) => acc + e.ratingSum, 0);
                const ratingCount = stats ? stats.ratingCount : inDomain.reduce((acc, e) => acc + e.ratingCount, 0);
                const verifiedCount = fieldStats ? stats?.count ?? 0 : inDomain.length;

                servicesData.push({
                    id: doc.id,
                    image: data.image || "https://images.unsplash.com/photo-1521791136064-7986c2920216?auto=format&fit=crop&w=800&q=80",
                    serviceName: data.serviceName || "",
                    description: data.description || "Professional consultations, troubleshooting, and advisory sessions.",
                    category: String(data.category || "").trim(),
                    consultationRatePerHour: Number(data.consultationRatePerHour) || DEFAULT_CONSULTATION_RATE,
                    verifiedExpertsCount: verifiedCount,
                    averageRating: ratingCount ? ratingSum / ratingCount : 0,
                    ratingCount,
                });
            });

            setServices(servicesData);
        } catch (error) {
            console.error("Error fetching services:", error);
            toast.error("Failed to load field experts");
        } finally {
            setLoading(false);
        }
    };

    // Quick filters come from the catalog itself so every chip matches something:
    // categories when the catalog has several, otherwise the domain names.
    const useCategories = useMemo(
        () => new Set(services.map((s) => s.category).filter(Boolean)).size >= 2,
        [services]
    );
    const filterOptions = useMemo(() => {
        const labels = services.map((s) => (useCategories ? s.category : s.serviceName)).filter(Boolean);
        return Array.from(new Set(labels)).sort((a, b) => a.localeCompare(b));
    }, [services, useCategories]);

    // Filter services based on search and quick filter tags
    const filteredServices = useMemo(() => {
        return services.filter((service) => {
            const matchesSearch =
                !searchTerm ||
                service.serviceName.toLowerCase().includes(searchTerm.toLowerCase()) ||
                service.description.toLowerCase().includes(searchTerm.toLowerCase());

            const matchesCategory =
                selectedCategoryFilter === "all" ||
                (useCategories ? service.category : service.serviceName) === selectedCategoryFilter;

            return matchesSearch && matchesCategory;
        });
    }, [searchTerm, selectedCategoryFilter, services, useCategories]);

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <BrandLoader size="md" message="Discovering certified field experts..." />
            </div>
        );
    }

    return (
        <div className="w-full pb-20 px-2.5 sm:px-4 md:px-6 space-y-6">
            {/* Top Search & Profile Navigation */}
            <Header
                leftSide={
                    <div className="relative w-full max-w-md">
                        <Input
                            placeholder="Search experts by specialty, domain, or skills..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="h-11 rounded-2xl bg-white/90 border-slate-200/90 pl-10 pr-9 text-sm focus-visible:ring-amber-400 shadow-2xs"
                            rightIcon={
                                searchTerm ? (
                                    <FaX
                                        size={11}
                                        onClick={() => setSearchTerm("")}
                                        className="cursor-pointer text-slate-400 hover:text-slate-600 transition-colors"
                                    />
                                ) : undefined
                            }
                            leftIcon={<FaSearch size={14} className="text-slate-400" />}
                        />
                    </div>
                }
            />

            {/* Premium Hero Banner */}
            <div className="relative overflow-hidden rounded-3xl border border-amber-200/90 bg-gradient-to-br from-amber-100/70 via-amber-50/40 to-white p-6 sm:p-8 shadow-xs">
                <div className="pointer-events-none absolute -top-12 -right-12 w-64 h-64 rounded-full bg-gradient-to-br from-amber-300/30 to-yellow-200/20 blur-3xl" />
                <div className="relative z-10 max-w-2xl">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-950 font-bold text-xs mb-3 shadow-2xs">
                        <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                        1-on-1 Expert Advisory
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
                        Certified Field Experts & Consultants
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
                        Schedule video, audio, or in-person advisory sessions with vetted specialists. Get actionable second opinions, troubleshooting, and direct industry mentorship.
                    </p>

                    {/* Trust Indicators */}
                    <div className="flex flex-wrap items-center gap-4 mt-5 text-xs font-semibold text-slate-700">
                        <div className="flex items-center gap-1.5 bg-white/80 backdrop-blur-xs px-3 py-1 rounded-full border border-amber-200/70 shadow-2xs">
                            <ShieldCheck className="w-4 h-4 text-emerald-600" />
                            <span>Vetted & KYC Verified</span>
                        </div>
                        <div className="flex items-center gap-1.5 bg-white/80 backdrop-blur-xs px-3 py-1 rounded-full border border-amber-200/70 shadow-2xs">
                            <Clock className="w-4 h-4 text-blue-600" />
                            <span>Flexible Hourly Sessions</span>
                        </div>
                        <div className="flex items-center gap-1.5 bg-white/80 backdrop-blur-xs px-3 py-1 rounded-full border border-amber-200/70 shadow-2xs">
                            <Award className="w-4 h-4 text-amber-600" />
                            <span>Escrow Protected</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Quick Filters */}
            <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
                <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full">
                    {["all", ...filterOptions].map((cat) => {
                        const active = selectedCategoryFilter === cat;
                        const label = cat === "all" ? "All Specialties" : cat;
                        return (
                            <button
                                key={cat}
                                type="button"
                                onClick={() => setSelectedCategoryFilter(cat)}
                                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap border ${
                                    active
                                        ? "bg-amber-400 text-slate-950 border-amber-400 shadow-xs"
                                        : "bg-white text-slate-600 border-slate-200 hover:border-amber-300 hover:bg-amber-50/50"
                                }`}
                            >
                                {label}
                            </button>
                        );
                    })}
                </div>

                <span className="text-xs font-bold text-slate-500">
                    Showing {filteredServices.length} {filteredServices.length === 1 ? "Domain" : "Domains"}
                </span>
            </div>

            {/* Empty State */}
            {filteredServices.length === 0 && (
                <div className="flex flex-col items-center justify-center py-20 bg-white rounded-3xl border border-slate-200/80 p-8 text-center">
                    <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center text-amber-500 mb-4 shadow-2xs">
                        <MapPin className="w-8 h-8" />
                    </div>
                    <h3 className="text-xl font-bold text-slate-900 mb-1">
                        No Field Experts Found
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-500 max-w-sm mb-6">
                        {searchTerm
                            ? `No experts matching "${searchTerm}" were found. Try another search term or reset filters.`
                            : "No field experts are currently active in this category."}
                    </p>
                    <Button
                        onClick={() => {
                            setSearchTerm("");
                            setSelectedCategoryFilter("all");
                        }}
                        className="bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-bold px-6 rounded-xl shadow-xs cursor-pointer"
                    >
                        Reset Search
                    </Button>
                </div>
            )}

            {/* Responsive Services Grid */}
            {filteredServices.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                    {filteredServices.map((service) => (
                        <Card
                            key={service.id}
                            onClick={() => navigate(`/field-experts/${service.id}`)}
                            className="group relative overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-2xs hover:shadow-md hover:border-amber-300 transition-all duration-300 cursor-pointer flex flex-col justify-between"
                        >
                            <div>
                                {/* Image Cover */}
                                <div className="relative w-full h-44 overflow-hidden bg-slate-100">
                                    <img
                                        src={service.image}
                                        alt={service.serviceName}
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                        onError={(e) => {
                                            (e.currentTarget as HTMLImageElement).src =
                                                "https://images.unsplash.com/photo-1521791136064-7986c2920216?auto=format&fit=crop&w=800&q=80";
                                        }}
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-slate-950/20 to-transparent" />

                                    <div className="absolute top-3 left-3 flex items-center gap-1.5">
                                        <Badge className="bg-white/90 backdrop-blur-xs text-slate-900 border-none font-bold text-[11px] px-2.5 py-0.5 shadow-2xs">
                                            Field Expert
                                        </Badge>
                                    </div>

                                    <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between text-white">
                                        <div className="flex items-center gap-1 text-xs font-bold text-amber-300">
                                            <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                                            <span>
                                                {service.ratingCount > 0
                                                    ? `${service.averageRating.toFixed(1)} (${service.ratingCount})`
                                                    : "New"}
                                            </span>
                                        </div>
                                        <span className="text-[11px] font-semibold text-slate-200">
                                            Starting ₦{service.consultationRatePerHour.toLocaleString("en-NG")}/hr
                                        </span>
                                    </div>
                                </div>

                                {/* Content Details */}
                                <CardContent className="p-5">
                                    <h3 className="font-black text-lg text-slate-950 tracking-tight group-hover:text-amber-700 transition-colors">
                                        {service.serviceName}
                                    </h3>

                                    <p className="text-xs sm:text-sm text-slate-500 mt-2 line-clamp-2 leading-relaxed">
                                        {service.description}
                                    </p>

                                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                                        <span className="flex items-center gap-1 font-medium">
                                            <Users className="w-3.5 h-3.5 text-slate-400" />
                                            {service.verifiedExpertsCount ? `${service.verifiedExpertsCount} verified` : "Specialists available"}
                                        </span>
                                        <span className="font-bold text-amber-600">Online & On-Site</span>
                                    </div>
                                </CardContent>
                            </div>

                            <div className="p-5 pt-0">
                                <Button
                                    className="w-full h-11 rounded-xl bg-slate-100 group-hover:bg-gradient-to-r group-hover:from-amber-400 group-hover:to-yellow-400 text-slate-900 font-extrabold text-xs sm:text-sm shadow-none group-hover:shadow-sm transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <span>Consult Specialists</span>
                                    <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                                </Button>
                            </div>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}