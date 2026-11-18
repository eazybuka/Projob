import { useEffect, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import {
    doc,
    getDoc,
    getDocs,
    collection,
    query,
    where,
    orderBy,
    limit,
} from "firebase/firestore";
import { getFunctions } from "firebase/functions";
import { httpsCallable } from "@/lib/callable";
import { getAuth } from "firebase/auth";
import { db } from "@/config/firebase";
import { Header } from "@/components/ui/header.tsx";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import {
    MIN_HOURS,
    MAX_HOURS,
    MIN_FIELD_EXPERTS,
    DEFAULT_CONSULTATION_RATE,
    computeConsultationQuote,
    CONSULTATION_TRANSPORT_FEE,
    formatNaira,
} from "@/lib/consultation-pricing.ts";
import {
    Sparkles,
    Star,
    Video,
    MapPin,
    Clock,
    CheckCircle2,
    ShieldCheck,
    ArrowRight,
    X,
    User,
    Calendar,
    HelpCircle,
    ChevronRight,
    Award,
    Layers,
    BookOpen,
    MessageSquare,
    Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { providerProfilePath } from "@/lib/provider-profile";

/* ─────────────────────────────────────────────
   Types
───────────────────────────────────────────── */
interface SubService {
    id: string;
    name: string;
    description: string;
    price: number;
    currency: string;
    duration: string;
    addOn: boolean;
}

interface Subcategory {
    id: string;
    name: string;
    description: string;
    subServices: SubService[];
}

interface ServiceCatalog {
    id: string;
    serviceName: string;
    description: string;
    image: string;
    subcategories: Subcategory[];
    consultationRatePerHour?: number;
}

interface TopExpert {
    id: string;
    userName: string;
    profileImage?: string;
    rating: number;
    ratingCount: number;
    expertise: { id: string; name: string }[];
}

interface ReviewItem {
    id: string;
    userName: string;
    rating: number;
    comment: string;
    date: string;
}

interface MatchForm {
    reason: string;
    experience: string;
    hours: number;
    sessionType: "online" | "physical" | "";
    userLocation?: { latitude: number; longitude: number; address?: string } | null;
}

const REASON_PRESETS = [
    "Getting expert advice",
    "A specific problem to solve",
    "Learning something new",
    "A second opinion on my project",
];

const EXPERIENCE_PRESETS = ["Beginner", "Intermediate", "Experienced"];

/* ─────────────────────────────────────────────
   Star Rating Helper
───────────────────────────────────────────── */
function StarDisplay({ rating }: { rating: number }) {
    return (
        <div className="flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((s) => (
                <Star
                    key={s}
                    className={`w-3.5 h-3.5 ${
                        s <= Math.round(rating)
                            ? "fill-amber-400 text-amber-400"
                            : "text-slate-200 fill-slate-100"
                    }`}
                />
            ))}
        </div>
    );
}

/* ─────────────────────────────────────────────
   Matchmaking Modal
───────────────────────────────────────────── */
function MatchModal({
    serviceName,
    ratePerHour,
    initialUserLocation,
    onClose,
    onSubmit,
}: {
    serviceName: string;
    ratePerHour: number;
    initialUserLocation?: { latitude: number; longitude: number; address?: string } | null;
    onClose: () => void;
    onSubmit: (form: MatchForm) => void;
}) {
    const [step, setStep] = useState(1);
    const [selectedLocation, setSelectedLocation] = useState(initialUserLocation || null);
    const [form, setForm] = useState<MatchForm>({
        reason: "",
        experience: "",
        hours: MIN_HOURS,
        sessionType: "",
        userLocation: initialUserLocation || null,
    });

    const setReason = (val: string) => setForm((f) => ({ ...f, reason: val }));
    const setExperience = (val: string) => setForm((f) => ({ ...f, experience: val }));
    const setSessionType = (val: "online" | "physical") => setForm((f) => ({ ...f, sessionType: val }));
    const setHours = (val: number) =>
        setForm((f) => ({ ...f, hours: Math.max(MIN_HOURS, Math.min(MAX_HOURS, Math.round(val || MIN_HOURS))) }));

    const quote = computeConsultationQuote(form.hours, ratePerHour);

    const canNext = (s: number) => {
        if (s === 1) return form.reason.trim() !== "";
        if (s === 2) return form.experience !== "" && form.hours >= MIN_HOURS && form.hours <= MAX_HOURS;
        if (s === 3) return form.sessionType !== "";
        return true;
    };

    return (
        <div
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="bg-white rounded-3xl w-full max-w-lg p-6 sm:p-8 shadow-2xl border border-slate-100 relative animate-in fade-in zoom-in-95 duration-200">
                {/* Close Button */}
                <button
                    onClick={onClose}
                    className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center transition-colors"
                >
                    <X className="w-4 h-4" />
                </button>

                {/* Progress bar */}
                <div className="flex gap-2 mb-6">
                    {[1, 2, 3].map((s) => (
                        <div
                            key={s}
                            className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${
                                s <= step ? "bg-amber-400" : "bg-slate-100"
                            }`}
                        />
                    ))}
                </div>

                {/* Step 1 */}
                {step === 1 && (
                    <div className="space-y-5 text-start">
                        <div>
                            <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">
                                Step 1 of 3 • Consultation Objective
                            </span>
                            <h2 className="text-xl font-black text-slate-900 mt-1">
                                What is the goal of your consultation?
                            </h2>
                            <p className="text-xs text-slate-500 mt-1">
                                Tell our {serviceName} experts what you would like to achieve or solve.
                            </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                            {REASON_PRESETS.map((preset) => {
                                const active = form.reason === preset;
                                return (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => setReason(preset)}
                                        className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all border ${
                                            active
                                                ? "bg-amber-400/15 border-amber-400 text-slate-900 shadow-2xs"
                                                : "bg-slate-50/80 border-slate-200 text-slate-600 hover:border-slate-300"
                                        }`}
                                    >
                                        {preset}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="space-y-1">
                            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                                Or describe your request in detail
                            </label>
                            <textarea
                                value={form.reason}
                                onChange={(e) => setReason(e.target.value)}
                                placeholder="e.g. Need architectural review for kitchen rewiring and power load balance..."
                                rows={3}
                                className="w-full rounded-2xl border border-slate-200 p-3.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400/40 focus:border-amber-400 resize-none transition-all"
                            />
                        </div>
                    </div>
                )}

                {/* Step 2 */}
                {step === 2 && (
                    <div className="space-y-5 text-start">
                        <div>
                            <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">
                                Step 2 of 3 • Session Duration & Level
                            </span>
                            <h2 className="text-xl font-black text-slate-900 mt-1">
                                Experience Level & Time
                            </h2>
                            <p className="text-xs text-slate-500 mt-1">
                                Tailors the advisory pace and calculates an upfront transparent quote.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                                Your Experience Level
                            </label>
                            <div className="flex gap-2">
                                {EXPERIENCE_PRESETS.map((lvl) => {
                                    const active = form.experience === lvl;
                                    return (
                                        <button
                                            key={lvl}
                                            type="button"
                                            onClick={() => setExperience(lvl)}
                                            className={`flex-1 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                                                active
                                                    ? "bg-amber-400/15 border-amber-400 text-slate-900 shadow-2xs"
                                                    : "bg-slate-50/80 border-slate-200 text-slate-600 hover:border-slate-300"
                                            }`}
                                        >
                                            {lvl}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Hours Stepper */}
                        <div className="space-y-2">
                            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                                Consultation Hours ({MIN_HOURS} – {MAX_HOURS} hrs)
                            </label>
                            <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-200">
                                <span className="text-xs text-slate-600 font-medium">Booked Session Length:</span>
                                <div className="flex items-center gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setHours(form.hours - 1)}
                                        disabled={form.hours <= MIN_HOURS}
                                        className="w-8 h-8 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold flex items-center justify-center hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed shadow-2xs"
                                    >
                                        −
                                    </button>
                                    <span className="text-base font-black text-slate-900 min-w-16 text-center">
                                        {form.hours} {form.hours === 1 ? "hr" : "hrs"}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setHours(form.hours + 1)}
                                        disabled={form.hours >= MAX_HOURS}
                                        className="w-8 h-8 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold flex items-center justify-center hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed shadow-2xs"
                                    >
                                        +
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Quote summary card */}
                        <div className="rounded-2xl bg-amber-50/70 border border-amber-200/80 p-4 space-y-2 text-xs">
                            <div className="flex justify-between text-slate-600">
                                <span>{form.hours} hr × {formatNaira(ratePerHour)}/hr</span>
                                <span className="font-semibold text-slate-800">{formatNaira(quote.subtotal)}</span>
                            </div>
                            <div className="flex justify-between text-slate-600">
                                <span>VAT (7.5%)</span>
                                <span className="font-semibold text-slate-800">{formatNaira(quote.vat)}</span>
                            </div>
                            <div className="flex justify-between text-slate-600">
                                <span>Service fee (2.5%)</span>
                                <span className="font-semibold text-slate-800">{formatNaira(quote.platformFee)}</span>
                            </div>
                            <div className="flex justify-between pt-2 border-t border-amber-200 font-black text-sm text-slate-950">
                                <span>Estimated Total</span>
                                <span className="text-amber-800 font-black">{formatNaira(quote.amount)}</span>
                            </div>
                            <p className="text-[11px] text-slate-500">
                                In-person sessions add {formatNaira(CONSULTATION_TRANSPORT_FEE)} transport.
                            </p>
                        </div>
                    </div>
                )}

                {/* Step 3 */}
                {step === 3 && (
                    <div className="space-y-5 text-start">
                        <div>
                            <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">
                                Step 3 of 3 • Meeting Format
                            </span>
                            <h2 className="text-xl font-black text-slate-900 mt-1">
                                How would you like to connect?
                            </h2>
                            <p className="text-xs text-slate-500 mt-1">
                                Choose between high-definition remote video or in-person site advisory.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={() => setSessionType("online")}
                                className={`p-4 rounded-2xl border text-start transition-all ${
                                    form.sessionType === "online"
                                        ? "bg-amber-400/15 border-amber-400 ring-2 ring-amber-400/30 shadow-xs"
                                        : "bg-white border-slate-200 hover:border-slate-300"
                                }`}
                            >
                                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center font-bold mb-3">
                                    <Video className="w-5 h-5 text-amber-700" />
                                </div>
                                <h3 className="text-sm font-bold text-slate-900">Online Call & Chat</h3>
                                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                                    Stream video, screen share, and instant messaging directly on EazyBuka.
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => setSessionType("physical")}
                                className={`p-4 rounded-2xl border text-start transition-all ${
                                    form.sessionType === "physical"
                                        ? "bg-amber-400/15 border-amber-400 ring-2 ring-amber-400/30 shadow-xs"
                                        : "bg-white border-slate-200 hover:border-slate-300"
                                }`}
                            >
                                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-900 flex items-center justify-center font-bold mb-3">
                                    <MapPin className="w-5 h-5 text-emerald-700" />
                                </div>
                                <h3 className="text-sm font-bold text-slate-900">Physical In-Person</h3>
                                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                                    Expert travels to your location for on-site inspection and advisory.
                                </p>
                            </button>
                        </div>

                        {/* Location confirmation badge */}
                        <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/80 flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                                <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
                                <div className="min-w-0">
                                    <span className="font-bold text-slate-500 block text-[10px] uppercase tracking-wider">
                                        Your Matched Location
                                    </span>
                                    <span className="text-slate-900 font-semibold truncate block text-xs">
                                        {selectedLocation?.address || "Abuja, FCT, Nigeria"}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Actions */}
                <div className="flex items-center justify-between gap-3 pt-6 mt-6 border-t border-slate-100">
                    {step > 1 ? (
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setStep((s) => s - 1)}
                            className="h-11 px-5 rounded-xl border-slate-200 font-bold text-xs"
                        >
                            Back
                        </Button>
                    ) : (
                        <div />
                    )}

                    <Button
                        type="button"
                        onClick={() => {
                            if (step < 3) setStep((s) => s + 1);
                            else onSubmit({ ...form, userLocation: selectedLocation });
                        }}
                        disabled={!canNext(step)}
                        className="h-11 px-7 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-xs shadow-md disabled:opacity-40"
                    >
                        {step === 3 ? "Find Verified Expert →" : "Continue →"}
                    </Button>
                </div>
            </div>
        </div>
    );
}

/* ─────────────────────────────────────────────
   Matching Loading Modal
───────────────────────────────────────────── */
function MatchingLoadingModal() {
    return (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl w-full max-w-sm p-8 text-center shadow-2xl space-y-5 animate-in zoom-in-95">
                <div className="relative w-16 h-16 mx-auto">
                    <div className="absolute inset-0 rounded-full border-4 border-amber-200 border-t-amber-500 animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center text-xl">
                        ⚡
                    </div>
                </div>
                <div>
                    <h3 className="text-lg font-black text-slate-900">Connecting to Radar</h3>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Broadcasting your consultation request to certified field experts in your area...
                    </p>
                </div>
                <div className="flex justify-center gap-1.5 pt-1">
                    {[0, 1, 2].map((i) => (
                        <div
                            key={i}
                            className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"
                            style={{ animationDelay: `${i * 200}ms` }}
                        />
                    ))}
                </div>
            </div>
        </div>
    );
}

/* ─────────────────────────────────────────────
   Main Field Expert Details Page
───────────────────────────────────────────── */
export default function FieldExpertDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const requireAuth = useRequireAuth();

    const [service, setService] = useState<ServiceCatalog | null>(null);
    const [loading, setLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [isMatching, setIsMatching] = useState(false);
    const [matchError, setMatchError] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<"overview" | "courses">("overview");

    const [topExperts, setTopExperts] = useState<TopExpert[]>([]);
    const [reviews, setReviews] = useState<ReviewItem[]>([]);
    const [discoveryLoading, setDiscoveryLoading] = useState(true);
    const [userLocation, setUserLocation] = useState<{
        latitude: number;
        longitude: number;
        address?: string;
    } | null>(null);

    // Preload authenticated user's location from profile or accurate GPS
    useEffect(() => {
        const auth = getAuth();
        const unsub = auth.onAuthStateChanged(async (currentUser) => {
            if (!currentUser?.uid) return;
            try {
                const userDoc = await getDoc(doc(db, "users", currentUser.uid));
                if (userDoc.exists()) {
                    const data = userDoc.data();
                    const loc = data.location || data.coordinates;
                    const lat = loc?.latitude ?? data.latitude ?? data.lat;
                    const lng = loc?.longitude ?? data.longitude ?? data.lng;
                    if (typeof lat === "number" && typeof lng === "number" && !isNaN(lat) && !isNaN(lng)) {
                        setUserLocation({
                            latitude: lat,
                            longitude: lng,
                            address: loc?.address || data.address || "Abuja, FCT, Nigeria",
                        });
                    }
                }
            } catch (err) {
                console.warn("Could not fetch user profile location:", err);
            }
        });
        return () => unsub();
    }, []);

    useEffect(() => {
        if (!id) return;
        const fetch = async () => {
            try {
                const snap = await getDoc(doc(db, "services-catalog", id));
                if (snap.exists()) {
                    setService({ id: snap.id, ...(snap.data() as Omit<ServiceCatalog, "id">) });
                }
            } catch (e) {
                console.error(e);
            } finally {
                setLoading(false);
            }
        };
        fetch();
    }, [id]);

    useEffect(() => {
        if (!service) return;
        const fieldName = (service.serviceName || "").toLowerCase();
        const fieldId = service.id;

        (async () => {
            setDiscoveryLoading(true);
            try {
                const expertsSnap = await getDocs(
                    query(
                        collection(db, "field-experts"),
                        where("verified", "==", true),
                        where("offersConsultation", "==", true),
                        orderBy("rating", "desc"),
                        limit(20)
                    )
                );
                const all: TopExpert[] = expertsSnap.docs.map((d) => {
                    const data = d.data() as any;
                    return {
                        id: d.id,
                        userName: data.userName || "",
                        profileImage: data.profileImage || "",
                        rating: data.rating || 0,
                        ratingCount: data.ratingCount || 0,
                        expertise: data.expertise || [],
                    };
                });
                const byRating = (a: TopExpert, b: TopExpert) =>
                    b.rating - a.rating || b.ratingCount - a.ratingCount;
                const matching = all
                    .filter((e) =>
                        e.expertise.some(
                            (x) => (x.name || "").toLowerCase() === fieldName || (x.id || "") === fieldId
                        )
                    )
                    .sort(byRating);
                const chosen = matching.length >= MIN_FIELD_EXPERTS ? matching : [...all].sort(byRating);
                setTopExperts(chosen.slice(0, 6));

                const reviewsSnap = await getDocs(
                    query(
                        collection(db, "consultationReviews"),
                        where("expertiseType", "==", service.serviceName),
                        orderBy("createdAt", "desc"),
                        limit(20)
                    )
                );
                setReviews(
                    reviewsSnap.docs.map((d) => {
                        const data = d.data() as any;
                        return {
                            id: d.id,
                            userName: data.userName || "Anonymous",
                            rating: data.rating || 0,
                            comment: data.comment || "",
                            date: data.createdAt?.toDate ? data.createdAt.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "",
                        };
                    })
                );
            } catch (e) {
                console.error("Failed to load top experts / reviews:", e);
            } finally {
                setDiscoveryLoading(false);
            }
        })();
    }, [service]);

    const handleMatchSubmit = async (form: MatchForm) => {
        setShowModal(false);
        setIsMatching(true);
        setMatchError(null);

        try {
            const auth = getAuth();
            const currentUser = auth.currentUser;

            if (!currentUser) {
                setIsMatching(false);
                setMatchError("Please log in to initiate a consultation request.");
                toast.error("Please log in to continue");
                return;
            }

            const functions = getFunctions();
            const createConsultationRequest = httpsCallable(functions, "createConsultationRequest");

            const expertiseType = service?.serviceName ?? "General";

            // Resolve genuine user coordinates from form, profile or browser geolocation
            let resolvedUserLocation = form.userLocation || userLocation;
            if (!resolvedUserLocation) {
                try {
                    const userDoc = await getDoc(doc(db, "users", currentUser.uid));
                    if (userDoc.exists()) {
                        const uData = userDoc.data();
                        const loc = uData.location || uData.coordinates;
                        const lat = loc?.latitude ?? uData.latitude ?? uData.lat;
                        const lng = loc?.longitude ?? uData.longitude ?? uData.lng;
                        if (typeof lat === "number" && typeof lng === "number" && !isNaN(lat) && !isNaN(lng)) {
                            resolvedUserLocation = {
                                latitude: lat,
                                longitude: lng,
                                address: loc?.address || uData.address || "Abuja, FCT, Nigeria",
                            };
                        }
                    }
                } catch (err) {
                    console.warn("Could not fetch user profile location:", err);
                }
            }

            if (!resolvedUserLocation && typeof navigator !== "undefined" && navigator.geolocation) {
                resolvedUserLocation = await new Promise((resolve) => {
                    navigator.geolocation.getCurrentPosition(
                        (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, address: "Current Location" }),
                        () => resolve(null),
                        { enableHighAccuracy: true, timeout: 5000 }
                    );
                });
            }

            // Nigeria Fallback: Abuja (9.0765, 7.3986)
            if (!resolvedUserLocation) {
                resolvedUserLocation = {
                    latitude: 9.0765,
                    longitude: 7.3986,
                    address: "Abuja, FCT, Nigeria",
                };
            }

            const result = await createConsultationRequest({
                fieldId: service?.id ?? id,
                userName: currentUser.displayName || "",
                userEmail: currentUser.email || "",
                userProfileImage: currentUser.photoURL || "",
                expertiseType,
                userLocation: resolvedUserLocation,
                preferences: {
                    reason: form.reason,
                    experience: form.experience,
                    hours: form.hours,
                    sessionType: form.sessionType,
                },
                additionalNotes: "",
            });

            const data = result.data as { success: boolean; requestId: string };

            if (data.success && data.requestId) {
                navigate(`/field-experts/match-result/${data.requestId}`);
            } else {
                throw new Error("Failed to create consultation request.");
            }
        } catch (err: any) {
            console.error("Matchmaking error:", err);
            setMatchError(err.message || "Could not match at this moment. Please try again.");
            toast.error(err.message || "Consultation matchmaking failed");
        } finally {
            setIsMatching(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Loading Field Details...
                </p>
            </div>
        );
    }

    if (!service) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4 text-center px-4">
                <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                    <HelpCircle className="w-7 h-7" />
                </div>
                <h3 className="text-lg font-black text-slate-800">Domain Not Found</h3>
                <p className="text-xs text-slate-500 max-w-sm">
                    This expertise category is not available or has been updated.
                </p>
                <Button onClick={() => navigate("/field-experts")} className="rounded-xl font-bold text-xs">
                    Browse Other Fields
                </Button>
            </div>
        );
    }

    const allSubServices = service.subcategories?.flatMap((sc) => sc.subServices ?? []) ?? [];
    const ratePerHour = service.consultationRatePerHour ?? DEFAULT_CONSULTATION_RATE;

    return (
        <div className="w-full min-h-screen pb-28 px-3 sm:px-6 max-w-6xl mx-auto space-y-6">
            {/* Header & Breadcrumbs */}
            <Header
                leftSide={
                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/dashboard">Home</BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/field-experts">Field Experts</BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage>{service.serviceName}</BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                }
            />

            {/* Error banner */}
            {matchError && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-between text-xs font-semibold">
                    <span>⚠️ {matchError}</span>
                    <button onClick={() => setMatchError(null)} className="text-rose-500 hover:text-rose-700">
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* HERO BANNER */}
            <div className="relative rounded-3xl overflow-hidden min-h-[300px] sm:min-h-[340px] shadow-lg border border-slate-200/80 bg-slate-900">
                {service.image && (
                    <img
                        src={service.image}
                        alt={service.serviceName}
                        className="absolute inset-0 w-full h-full object-cover opacity-60"
                    />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-transparent flex flex-col justify-end p-6 sm:p-10 text-start space-y-3">
                    <div className="flex flex-wrap gap-2">
                        {service.subcategories?.map((sc) => (
                            <span
                                key={sc.id}
                                className="bg-amber-400 text-slate-950 text-xs font-black px-3 py-1 rounded-full shadow-xs"
                            >
                                {sc.name}
                            </span>
                        ))}
                    </div>

                    <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                        {service.serviceName}
                    </h1>

                    <p className="text-xs sm:text-sm text-slate-200 max-w-2xl leading-relaxed">
                        {service.description}
                    </p>
                </div>
            </div>

            {/* STAT PILLS */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                    { label: "Total Specializations", value: `${allSubServices.length} sub-services` },
                    { label: "Hourly Advisory", value: `from ${formatNaira(ratePerHour)}/hr` },
                    { label: "Category Sub-groups", value: `${service.subcategories?.length ?? 0} modules` },
                    { label: "Match Availability", value: "Verified Active" },
                ].map((stat) => (
                    <div
                        key={stat.label}
                        className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs text-start"
                    >
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                            {stat.label}
                        </p>
                        <p className="text-sm sm:text-base font-black text-slate-900">{stat.value}</p>
                    </div>
                ))}
            </div>

            {/* TABS */}
            <div className="flex gap-2 border-b border-slate-200 pb-2">
                <button
                    onClick={() => setActiveTab("overview")}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                        activeTab === "overview"
                            ? "bg-amber-400 text-slate-950 shadow-xs"
                            : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                    Overview & Specializations
                </button>
                <button
                    onClick={() => setActiveTab("courses")}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                        activeTab === "courses"
                            ? "bg-amber-400 text-slate-950 shadow-xs"
                            : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                    Available Video Courses
                </button>
            </div>

            {activeTab === "overview" && (
                <div className="space-y-8">
                    {/* What's Included & Who this is for */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white text-start">
                            <CardContent className="p-5 sm:p-6 space-y-4">
                                <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
                                        <Award className="w-4 h-4" />
                                    </div>
                                    <h3 className="text-base font-black text-slate-900">What's Included</h3>
                                </div>
                                <div className="space-y-2.5">
                                    {[
                                        "1-on-1 verified expert advisory session",
                                        "Detailed problem diagnosis & architecture review",
                                        "Official session recap & recommended next steps",
                                        "Post-consultation chat support (24 hours)",
                                    ].map((item) => (
                                        <div key={item} className="flex items-center gap-2.5 text-xs text-slate-700">
                                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                            <span>{item}</span>
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>

                        <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white text-start">
                            <CardContent className="p-5 sm:p-6 space-y-4">
                                <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
                                        <ShieldCheck className="w-4 h-4" />
                                    </div>
                                    <h3 className="text-base font-black text-slate-900">Who This Is For</h3>
                                </div>
                                <div className="space-y-2.5">
                                    {[
                                        "Homeowners planning upgrades or structural changes",
                                        "Businesses requiring second opinions on contractor proposals",
                                        "Individuals seeking hands-on troubleshooting guidance",
                                        "Clients needing rapid expert clarification before project rollout",
                                    ].map((item) => (
                                        <div key={item} className="flex items-center gap-2.5 text-xs text-slate-700">
                                            <div className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                                            <span>{item}</span>
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* How It Works Stepper */}
                    <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 text-start shadow-2xs">
                        <h3 className="text-base font-black text-slate-900 mb-6">How Matchmaking Works</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                            {[
                                { step: "1", label: "Submit Request", desc: "Select hours and session format" },
                                { step: "2", label: "Radar Search", desc: "Our system broadcasts to verified pros" },
                                { step: "3", label: "Expert Acceptance", desc: "Accepting expert confirms availability" },
                                { step: "4", label: "Secure Advisory", desc: "Escrow payment & verified session" },
                            ].map((s) => (
                                <div key={s.step} className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-2">
                                    <div className="w-8 h-8 rounded-xl bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center">
                                        {s.step}
                                    </div>
                                    <p className="text-xs font-bold text-slate-900">{s.label}</p>
                                    <p className="text-[11px] text-slate-500">{s.desc}</p>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Subcategories Catalog */}
                    <div className="space-y-6 text-start">
                        <div>
                            <h3 className="text-lg font-black text-slate-900">Domain Specializations</h3>
                            <p className="text-xs text-slate-500">Categories covered under this professional field.</p>
                        </div>

                        {(service.subcategories ?? []).map((cat) => (
                            <div key={cat.id} className="space-y-3">
                                <div className="flex items-center gap-2">
                                    <div className="h-4 w-1 bg-amber-400 rounded-full" />
                                    <h4 className="font-bold text-sm text-slate-800">{cat.name}</h4>
                                    <span className="text-xs text-slate-400">— {cat.description}</span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    {(cat.subServices ?? []).map((svc) => (
                                        <div
                                            key={svc.id}
                                            className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs hover:border-amber-300 transition-all flex flex-col justify-between gap-3"
                                        >
                                            <div>
                                                <div className="flex justify-between items-start">
                                                    <h5 className="font-bold text-xs text-slate-900">{svc.name}</h5>
                                                    {svc.addOn && (
                                                        <span className="text-[10px] bg-amber-100 text-amber-900 font-bold px-1.5 py-0.5 rounded">
                                                            Add-on
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                                                    {svc.description}
                                                </p>
                                            </div>

                                            <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                                                <span className="font-black text-slate-900">
                                                    ₦{(svc.price || 0).toLocaleString()}
                                                </span>
                                                <span className="text-slate-400">{svc.duration || "Standard"}</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Top Verified Experts Carousel / List */}
                    <div className="space-y-4 text-start">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-lg font-black text-slate-900">Top Accredited Experts</h3>
                                <p className="text-xs text-slate-500">Verified specialists active in {service.serviceName}.</p>
                            </div>
                            <Button
                                variant="ghost"
                                onClick={() => requireAuth("book a consultation") && setShowModal(true)}
                                className="text-xs font-bold text-amber-700 hover:text-amber-800"
                            >
                                Match Me Now →
                            </Button>
                        </div>

                        {discoveryLoading ? (
                            <div className="p-8 text-center text-xs text-slate-400">Loading verified experts...</div>
                        ) : topExperts.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                {topExperts.map((exp) => (
                                    <Link
                                        key={exp.id}
                                        to={providerProfilePath(exp.id, "consultations")}
                                        aria-label={`View ${exp.userName || "this expert"}'s profile`}
                                        className="block p-5 rounded-3xl bg-white border border-slate-200/80 shadow-2xs hover:shadow-md hover:border-amber-300 transition-all space-y-3"
                                    >
                                        <div className="flex items-center gap-3">
                                            {exp.profileImage ? (
                                                <img
                                                    src={exp.profileImage}
                                                    alt={exp.userName}
                                                    className="w-12 h-12 rounded-2xl object-cover border border-slate-200"
                                                />
                                            ) : (
                                                <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-800 font-black flex items-center justify-center text-sm">
                                                    {(exp.userName || "EX").slice(0, 2).toUpperCase()}
                                                </div>
                                            )}
                                            <div>
                                                <h4 className="text-sm font-bold text-slate-900">{exp.userName}</h4>
                                                <p className="text-[11px] text-slate-400">
                                                    {exp.expertise?.[0]?.name || "Field Specialist"}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                                            <div className="flex items-center gap-1.5">
                                                <StarDisplay rating={exp.rating} />
                                                <span className="font-bold text-slate-700">{exp.rating.toFixed(1)}</span>
                                            </div>
                                            <span className="font-bold text-amber-800">{formatNaira(ratePerHour)}/hr</span>
                                        </div>
                                    </Link>
                                ))}
                            </div>
                        ) : (
                            <p className="text-xs text-slate-400 p-4 bg-slate-50 rounded-2xl">
                                No direct profiles listed yet. Click "Find Expert" to broadcast across the radar network.
                            </p>
                        )}
                    </div>

                    {/* Client Reviews */}
                    <div className="space-y-4 text-start">
                        <h3 className="text-lg font-black text-slate-900">Verified Client Reviews</h3>
                        {discoveryLoading ? (
                            <div className="p-8 text-center text-xs text-slate-400">Loading reviews...</div>
                        ) : reviews.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                {reviews.map((rev) => (
                                    <div
                                        key={rev.id}
                                        className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-2xs space-y-2 text-start"
                                    >
                                        <StarDisplay rating={rev.rating} />
                                        {rev.comment && <p className="text-xs text-slate-700 italic">"{rev.comment}"</p>}
                                        <p className="text-[11px] font-bold text-slate-400 pt-1">
                                            — {rev.userName}
                                            {rev.date && <span className="font-normal"> · {rev.date}</span>}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-xs text-slate-400 p-4 bg-slate-50 rounded-2xl">
                                Be the first client to book and review an expert in {service.serviceName}.
                            </p>
                        )}
                    </div>
                </div>
            )}

            {activeTab === "courses" && (
                <div className="p-16 text-center rounded-3xl bg-white border border-slate-200/80 space-y-3 shadow-2xs">
                    <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
                        <BookOpen className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-black text-slate-900">Accredited Courses Coming Soon</h3>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Field experts in {service.serviceName} are currently assembling certified on-demand video masterclasses. Check back shortly!
                    </p>
                    <Button onClick={() => setActiveTab("overview")} className="rounded-xl font-bold text-xs mt-2">
                        Back to Overview
                    </Button>
                </div>
            )}

            {/* STICKY BOTTOM ACTION CTA */}
            <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-slate-200 p-4 z-40 shadow-lg">
                <div className="max-w-6xl mx-auto flex items-center justify-between px-2 sm:px-4">
                    <div className="text-start">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                            Direct 1-on-1 Consultation
                        </span>
                        <p className="text-base font-black text-slate-950">
                            from {formatNaira(ratePerHour)} <span className="text-xs text-slate-500 font-medium">/ hour</span>
                        </p>
                    </div>

                    <Button
                        onClick={() => requireAuth("book a consultation") && setShowModal(true)}
                        className="h-12 px-8 rounded-2xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-sm shadow-md flex items-center gap-2"
                    >
                        <Sparkles className="w-4 h-4" />
                        <span>Find Expert</span>
                    </Button>
                </div>
            </div>

            {/* Modal */}
            {showModal && (
                <MatchModal
                    serviceName={service.serviceName}
                    ratePerHour={ratePerHour}
                    initialUserLocation={userLocation}
                    onClose={() => setShowModal(false)}
                    onSubmit={handleMatchSubmit}
                />
            )}

            {/* Matching Loader */}
            {isMatching && <MatchingLoadingModal />}
        </div>
    );
}