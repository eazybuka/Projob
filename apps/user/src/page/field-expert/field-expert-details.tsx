import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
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
import { getFunctions, httpsCallable } from "firebase/functions";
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
import {
    MIN_HOURS,
    MAX_HOURS,
    MIN_FIELD_EXPERTS,
    DEFAULT_CONSULTATION_RATE,
    computeConsultationQuote,
    formatNaira,
} from "@/lib/consultation-pricing.ts";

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
}

interface MatchForm {
    reason: string;
    experience: string;
    hours: number;
    sessionType: "online" | "physical" | "";
}

/* ─────────────────────────────────────────────
   Constants
───────────────────────────────────────────── */
const YELLOW = "#FFDB58";
const YELLOW_DARK = "#D4A900";
const YELLOW_LIGHT = "#FFF7D6";

const formatPrice = (price: number, currency = "NGN") =>
    currency === "NGN" ? `₦${price.toLocaleString("en-NG")}` : `${currency} ${price.toLocaleString()}`;

/* ─────────────────────────────────────────────
   Stars
───────────────────────────────────────────── */
function Stars({ rating }: { rating: number }) {
    return (
        <span style={{ display: "inline-flex", gap: 2 }}>
            {[1, 2, 3, 4, 5].map((s) => (
                <svg key={s} width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path
                        d="M7 1l1.545 3.13L12 4.635l-2.5 2.435.59 3.44L7 8.885l-3.09 1.625L4.5 7.07 2 4.635l3.455-.505L7 1z"
                        fill={s <= Math.round(rating) ? YELLOW : "#E5E7EB"}
                    />
                </svg>
            ))}
        </span>
    );
}

/* ─────────────────────────────────────────────
   Matchmaking Modal (preference gathering)
───────────────────────────────────────────── */
const REASON_PRESETS = [
    "Getting expert advice",
    "A specific problem to solve",
    "Learning something new",
    "A second opinion",
];
const EXPERIENCE_PRESETS = ["Beginner", "Intermediate", "Experienced"];

function MatchModal({
                        serviceName,
                        ratePerHour,
                        onClose,
                        onSubmit,
                    }: {
    serviceName: string;
    ratePerHour: number;
    onClose: () => void;
    onSubmit: (form: MatchForm) => void;
}) {
    const [step, setStep] = useState(1);
    const [form, setForm] = useState<MatchForm>({ reason: "", experience: "", hours: MIN_HOURS, sessionType: "" });

    const setReason = (val: string) => setForm((f) => ({ ...f, reason: val }));
    const setExperience = (val: string) => setForm((f) => ({ ...f, experience: val }));
    const setSessionType = (val: "online" | "physical") => setForm((f) => ({ ...f, sessionType: val }));
    const setHours = (val: number) =>
        setForm((f) => ({ ...f, hours: Math.max(MIN_HOURS, Math.min(MAX_HOURS, Math.round(val || MIN_HOURS))) }));

    // Live preview only; the server recomputes and stores the real quote.
    const quote = computeConsultationQuote(form.hours, ratePerHour);

    const chip = (label: string, active: boolean, onClick: () => void) => (
        <button
            key={label}
            onClick={onClick}
            style={{
                padding: "8px 16px",
                borderRadius: 999,
                border: `1.5px solid ${active ? YELLOW_DARK : "#E5E7EB"}`,
                background: active ? YELLOW_LIGHT : "#fff",
                color: active ? YELLOW_DARK : "#374151",
                fontSize: 13,
                fontWeight: active ? 600 : 400,
                cursor: "pointer",
                transition: "all 0.15s",
            }}
        >
            {label}
        </button>
    );

    const canNext = (s: number) => {
        if (s === 1) return form.reason.trim() !== "";
        if (s === 2) return form.experience !== "" && form.hours >= MIN_HOURS && form.hours <= MAX_HOURS;
        if (s === 3) return form.sessionType !== "";
        return true;
    };

    return (
        <div
            style={{
                position: "fixed", inset: 0, zIndex: 50,
                background: "rgba(0,0,0,0.45)",
                display: "flex", alignItems: "center", justifyContent: "center",
                padding: 16,
            }}
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div
                style={{
                    background: "#fff",
                    borderRadius: 20,
                    width: "100%",
                    maxWidth: 500,
                    padding: 28,
                    boxShadow: "0 24px 60px rgba(0,0,0,0.18)",
                    position: "relative",
                }}
            >
                <button
                    onClick={onClose}
                    style={{ position: "absolute", top: 16, right: 16, background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#9CA3AF" }}
                >
                    ✕
                </button>

                {/* Progress bar */}
                <div style={{ display: "flex", gap: 6, marginBottom: 24 }}>
                    {[1, 2, 3].map((s) => (
                        <div
                            key={s}
                            style={{
                                height: 4, flex: 1, borderRadius: 4,
                                background: s <= step ? YELLOW : "#E5E7EB",
                                transition: "background 0.3s",
                            }}
                        />
                    ))}
                </div>

                {step === 1 && (
                    <>
                        <p style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>Why do you need this consultation?</p>
                        <p style={{ fontSize: 13, color: "#6B7280", marginBottom: 20 }}>Tell the {serviceName} expert what you're after</p>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
                            {REASON_PRESETS.map((o) => chip(o, form.reason === o, () => setReason(o)))}
                        </div>
                        <textarea
                            value={form.reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="Or describe it in your own words…"
                            rows={3}
                            style={{
                                width: "100%", borderRadius: 12, border: "1.5px solid #E5E7EB",
                                padding: "10px 14px", fontSize: 13, resize: "vertical", fontFamily: "inherit",
                            }}
                        />
                    </>
                )}

                {step === 2 && (
                    <>
                        <p style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>Your experience and time</p>
                        <p style={{ fontSize: 13, color: "#6B7280", marginBottom: 20 }}>This sets how long the session runs and what you pay</p>

                        <p style={{ fontSize: 13, color: "#6B7280", marginBottom: 8, fontWeight: 500 }}>Your experience level</p>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 22 }}>
                            {EXPERIENCE_PRESETS.map((o) => chip(o, form.experience === o, () => setExperience(o)))}
                        </div>

                        <p style={{ fontSize: 13, color: "#6B7280", marginBottom: 8, fontWeight: 500 }}>
                            How many hours do you need? ({MIN_HOURS}–{MAX_HOURS})
                        </p>
                        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 18 }}>
                            <button
                                onClick={() => setHours(form.hours - 1)}
                                disabled={form.hours <= MIN_HOURS}
                                aria-label="Decrease hours"
                                style={{
                                    width: 40, height: 40, borderRadius: 10, border: "1.5px solid #E5E7EB",
                                    background: "#fff", fontSize: 20, fontWeight: 700,
                                    cursor: form.hours <= MIN_HOURS ? "not-allowed" : "pointer",
                                    color: form.hours <= MIN_HOURS ? "#D1D5DB" : "#1F2937",
                                }}
                            >
                                −
                            </button>
                            <span style={{ fontSize: 22, fontWeight: 800, minWidth: 64, textAlign: "center" }}>
                                {form.hours} {form.hours === 1 ? "hour" : "hours"}
                            </span>
                            <button
                                onClick={() => setHours(form.hours + 1)}
                                disabled={form.hours >= MAX_HOURS}
                                aria-label="Increase hours"
                                style={{
                                    width: 40, height: 40, borderRadius: 10, border: "1.5px solid #E5E7EB",
                                    background: "#fff", fontSize: 20, fontWeight: 700,
                                    cursor: form.hours >= MAX_HOURS ? "not-allowed" : "pointer",
                                    color: form.hours >= MAX_HOURS ? "#D1D5DB" : "#1F2937",
                                }}
                            >
                                +
                            </button>
                        </div>

                        <div style={{ background: YELLOW_LIGHT, borderRadius: 12, padding: "12px 16px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#6B7280" }}>
                                <span>{form.hours} × {formatNaira(ratePerHour)}/hour</span>
                                <span>{formatNaira(quote.subtotal)}</span>
                            </div>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#6B7280", marginTop: 4 }}>
                                <span>VAT (7.5%)</span>
                                <span>{formatNaira(quote.vat)}</span>
                            </div>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15, fontWeight: 800, marginTop: 8, color: "#111827" }}>
                                <span>Estimated total</span>
                                <span>{formatNaira(quote.amount)}</span>
                            </div>
                        </div>
                    </>
                )}

                {step === 3 && (
                    <>
                        <p style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>How would you like to meet?</p>
                        <p style={{ fontSize: 13, color: "#6B7280", marginBottom: 20 }}>Pick your preferred session type</p>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            {chip("Online", form.sessionType === "online", () => setSessionType("online"))}
                            {chip("Physical", form.sessionType === "physical", () => setSessionType("physical"))}
                        </div>
                    </>
                )}

                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, gap: 12 }}>
                    {step > 1 ? (
                        <button
                            onClick={() => setStep((s) => s - 1)}
                            style={{ padding: "10px 20px", borderRadius: 10, border: "1.5px solid #E5E7EB", background: "#fff", cursor: "pointer", fontWeight: 500, fontSize: 14 }}
                        >
                            Back
                        </button>
                    ) : <div />}
                    <button
                        onClick={() => {
                            if (step < 3) setStep((s) => s + 1);
                            else onSubmit(form);
                        }}
                        disabled={!canNext(step)}
                        style={{
                            padding: "11px 28px",
                            borderRadius: 10,
                            border: "none",
                            background: canNext(step) ? YELLOW : "#E5E7EB",
                            color: canNext(step) ? "#1F2937" : "#9CA3AF",
                            fontWeight: 700, fontSize: 14,
                            cursor: canNext(step) ? "pointer" : "not-allowed",
                            transition: "all 0.2s",
                        }}
                    >
                        {step === 3 ? "Find My Expert →" : "Continue →"}
                    </button>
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
        <div
            style={{
                position: "fixed", inset: 0, zIndex: 60,
                background: "rgba(0,0,0,0.55)",
                display: "flex", alignItems: "center", justifyContent: "center",
                padding: 16,
                backdropFilter: "blur(4px)",
            }}
        >
            <div
                style={{
                    background: "#fff",
                    borderRadius: 24,
                    width: "100%",
                    maxWidth: 380,
                    padding: "48px 36px",
                    boxShadow: "0 32px 80px rgba(0,0,0,0.2)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 24,
                    textAlign: "center",
                }}
            >
                {/* Animated spinner */}
                <div style={{ position: "relative", width: 72, height: 72 }}>
                    <svg
                        width="72"
                        height="72"
                        viewBox="0 0 72 72"
                        style={{ animation: "spin 1s linear infinite" }}
                    >
                        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
                        <circle cx="36" cy="36" r="30" fill="none" stroke="#F3F4F6" strokeWidth="5" />
                        <circle
                            cx="36" cy="36" r="30"
                            fill="none"
                            stroke={YELLOW}
                            strokeWidth="5"
                            strokeDasharray="70 120"
                            strokeLinecap="round"
                        />
                    </svg>
                    <div
                        style={{
                            position: "absolute",
                            inset: 0,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 26,
                        }}
                    >
                        🔍
                    </div>
                </div>

                <div>
                    <p style={{ fontWeight: 800, fontSize: 20, margin: "0 0 8px", color: "#111827" }}>
                        Matching you now
                    </p>
                    <p style={{ fontSize: 14, color: "#6B7280", margin: 0, lineHeight: 1.6 }}>
                        We're finding the best expert<br />for your needs. Hang tight!
                    </p>
                </div>

                {/* Pulsing dots */}
                <div style={{ display: "flex", gap: 8 }}>
                    {[0, 1, 2].map((i) => (
                        <div
                            key={i}
                            style={{
                                width: 8, height: 8,
                                borderRadius: "50%",
                                background: YELLOW,
                                animation: `pulse 1.2s ease-in-out ${i * 0.2}s infinite`,
                            }}
                        />
                    ))}
                </div>
                <style>{`
                    @keyframes pulse {
                        0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
                        40% { transform: scale(1); opacity: 1; }
                    }
                `}</style>
            </div>
        </div>
    );
}

/* ─────────────────────────────────────────────
   Expert Card
───────────────────────────────────────────── */
function ExpertCard({ expert, ratePerHour }: { expert: TopExpert; ratePerHour: number }) {
    const colors = ["#FEF3C7", "#DBEAFE", "#D1FAE5", "#FCE7F3", "#EDE9FE"];
    const textColors = ["#92400E", "#1E40AF", "#065F46", "#9D174D", "#5B21B6"];
    const idx = (expert.id.charCodeAt(0) || 0) % colors.length;
    const initials = (expert.userName || "?")
        .split(" ")
        .map((n) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();
    const specialty = expert.expertise?.map((e) => e.name).filter(Boolean).slice(0, 2).join(", ") || "Field expert";

    return (
        <div
            style={{
                background: "#fff", border: "1px solid #F3F4F6",
                borderRadius: 16, padding: 18,
                display: "flex", flexDirection: "column", gap: 10,
                boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
                transition: "transform 0.2s, box-shadow 0.2s",
                cursor: "pointer",
            }}
            onMouseEnter={(e) => {
                (e.currentTarget as HTMLDivElement).style.transform = "translateY(-3px)";
                (e.currentTarget as HTMLDivElement).style.boxShadow = "0 8px 24px rgba(0,0,0,0.1)";
            }}
            onMouseLeave={(e) => {
                (e.currentTarget as HTMLDivElement).style.transform = "translateY(0)";
                (e.currentTarget as HTMLDivElement).style.boxShadow = "0 1px 4px rgba(0,0,0,0.06)";
            }}
        >
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                <div
                    style={{
                        width: 48, height: 48, borderRadius: "50%",
                        background: expert.profileImage ? "transparent" : colors[idx],
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 15, fontWeight: 700, color: textColors[idx],
                        flexShrink: 0, overflow: "hidden",
                    }}
                >
                    {expert.profileImage
                        ? <img src={expert.profileImage} alt={expert.userName} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                        : initials}
                </div>
                <div style={{ flex: 1 }}>
                    <p style={{ fontWeight: 600, fontSize: 14, margin: 0 }}>{expert.userName}</p>
                    <p style={{ fontSize: 12, color: "#6B7280", margin: "2px 0 0" }}>{specialty}</p>
                </div>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Stars rating={expert.rating} />
                    <span style={{ fontSize: 12, color: "#6B7280" }}>
                        {expert.rating ? expert.rating.toFixed(1) : "New"} ({expert.ratingCount})
                    </span>
                </div>
                <p style={{ fontSize: 13, fontWeight: 600, margin: 0 }}>from {formatPrice(ratePerHour)}/hr</p>
            </div>
        </div>
    );
}


function FieldExpertDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [service, setService] = useState<ServiceCatalog | null>(null);
    const [loading, setLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [isMatching, setIsMatching] = useState(false);
    const [matchError, setMatchError] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<"overview" | "courses">("overview");

    const [topExperts, setTopExperts] = useState<TopExpert[]>([]);
    const [reviews, setReviews] = useState<ReviewItem[]>([]);
    const [discoveryLoading, setDiscoveryLoading] = useState(true);

    useEffect(() => {
        if (!id) return;
        const fetch = async () => {
            try {
                const snap = await getDoc(doc(db, "services-catalog", id));
                if (snap.exists()) setService({ id: snap.id, ...(snap.data() as Omit<ServiceCatalog, "id">) });
            } catch (e) {
                console.error(e);
            } finally {
                setLoading(false);
            }
        };
        fetch();
    }, [id]);

    // Live Top Experts + reviews for this field (AC-4, AC-5). No hardcoded data.
    useEffect(() => {
        if (!service) return;
        const fieldName = (service.serviceName || "").toLowerCase();
        const fieldId = service.id;

        (async () => {
            setDiscoveryLoading(true);
            try {
                // Bounded top-rated experts who offer consultations, then filter to
                // this field with a global fallback when too few match.
                const expertsSnap = await getDocs(
                    query(
                        collection(db, "field-experts"),
                        where("verified", "==", true),
                        where("offersConsultation", "==", true),
                        orderBy("rating", "desc"),
                        limit(20),
                    ),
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
                            (x) => (x.name || "").toLowerCase() === fieldName || (x.id || "") === fieldId,
                        ),
                    )
                    .sort(byRating);
                const chosen = matching.length >= MIN_FIELD_EXPERTS ? matching : [...all].sort(byRating);
                setTopExperts(chosen.slice(0, 6));

                // Real reviews for this field, most recent first.
                const reviewsSnap = await getDocs(
                    query(
                        collection(db, "consultationReviews"),
                        where("expertiseType", "==", service.serviceName),
                        orderBy("createdAt", "desc"),
                        limit(20),
                    ),
                );
                setReviews(
                    reviewsSnap.docs.map((d) => {
                        const data = d.data() as any;
                        return {
                            id: d.id,
                            userName: data.userName || "Anonymous",
                            rating: data.rating || 0,
                            comment: data.comment || "",
                        };
                    }),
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
                setMatchError("You must be logged in to find an expert.");
                return;
            }

            const functions = getFunctions();
            const createConsultationRequest = httpsCallable(functions, "createConsultationRequest");

            // Derive expertiseType from service name/category
            const expertiseType = service?.serviceName ?? "General";

            const result = await createConsultationRequest({
                fieldId: service?.id ?? id,
                userName: currentUser.displayName || "",
                userEmail: currentUser.email || "",
                userProfileImage: currentUser.photoURL || "",
                expertiseType,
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
                // Redirect to the match result/waiting page
                navigate(`/field-experts/match-result/${data.requestId}`);
            } else {
                throw new Error("Failed to create consultation request.");
            }
        } catch (err: any) {
            console.error("Matchmaking error:", err);
            setMatchError(err.message || "Something went wrong. Please try again.");
        } finally {
            setIsMatching(false);
        }
    };

    if (loading) {
        return (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 200, color: "#9CA3AF" }}>
                Loading...
            </div>
        );
    }

    if (!service) {
        return (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 200, color: "#9CA3AF" }}>
                Service not found.
            </div>
        );
    }

    const allSubServices = service.subcategories?.flatMap((sc) => sc.subServices ?? []) ?? [];
    // System hourly rate for this field's consultations (AC-3); falls back to the
    // default when the field has none authored. The server is authoritative.
    const ratePerHour = service.consultationRatePerHour ?? DEFAULT_CONSULTATION_RATE;

    return (
        <div className="w-full pb-16 px-2 sm:px-4 md:px-6 lg:px-8 max-w-7xl mx-auto" style={{ fontFamily: "inherit", minHeight: "100vh" }}>
            {/* ── Top breadcrumb header */}
            <Header
                leftSide={
                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/services">Services</BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage>{service.serviceName}</BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                }
                EnableProfile
            />

            {/* ── Action header */}
            <Header
                leftSide={<p style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Service Details</p>}
                rightSide={
                    <div style={{ display: "flex", gap: 10 }}>
                        <Button
                            variant="outline"
                            onClick={() => setActiveTab("courses")}
                            style={{ fontSize: 13, borderColor: YELLOW, color: "#1F2937" }}
                        >
                            View Courses
                        </Button>
                        <Button
                            onClick={() => setShowModal(true)}
                            style={{ background: YELLOW, color: "#1F2937", fontWeight: 700, fontSize: 13, border: "none" }}
                        >
                            Find Expert
                        </Button>
                    </div>
                }
            />

            <div style={{ maxWidth: 900, margin: "0 auto", padding: "24px 20px 80px" }}>

                {/* Error banner */}
                {matchError && (
                    <div
                        style={{
                            background: "#FEF2F2", border: "1px solid #FECACA",
                            borderRadius: 12, padding: "12px 16px",
                            marginBottom: 20, fontSize: 13, color: "#B91C1C",
                            display: "flex", justifyContent: "space-between", alignItems: "center",
                        }}
                    >
                        <span>⚠️ {matchError}</span>
                        <button onClick={() => setMatchError(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#B91C1C", fontSize: 16 }}>✕</button>
                    </div>
                )}

                {/* ── HERO */}
                <div style={{ borderRadius: 20, overflow: "hidden", marginBottom: 28, position: "relative", minHeight: 260 }}>
                    {service.image && (
                        <img
                            src={service.image}
                            alt={service.serviceName}
                            style={{ width: "100%", height: 280, objectFit: "cover", display: "block" }}
                        />
                    )}
                    <div
                        style={{
                            position: "absolute", inset: 0,
                            background: "linear-gradient(to top, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.12) 55%, transparent 100%)",
                            display: "flex", flexDirection: "column", justifyContent: "flex-end",
                            padding: 28,
                        }}
                    >
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                            {service.subcategories?.map((sc) => (
                                <span key={sc.id} style={{ background: "rgba(255,219,88,0.92)", color: "#78400A", fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 999 }}>
                                    {sc.name}
                                </span>
                            ))}
                        </div>
                        <h1 style={{ color: "#fff", fontSize: 28, fontWeight: 800, margin: "0 0 8px", letterSpacing: "-0.3px" }}>
                            {service.serviceName}
                        </h1>
                        <p style={{ color: "rgba(255,255,255,0.85)", fontSize: 14, margin: 0, maxWidth: 500 }}>
                            {service.description}
                        </p>
                    </div>
                </div>

                {/* ── STAT PILLS */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 28 }}>
                    {[
                        { label: "Total options", value: `${allSubServices.length} services` },
                        { label: "Consultation", value: `from ${formatNaira(ratePerHour)}/hour` },
                        { label: "Categories", value: `${service.subcategories?.length ?? 0} categories` },
                        { label: "Expert match", value: "Available" },
                    ].map((s) => (
                        <div key={s.label} style={{ background: "#fff", border: "1px solid #F3F4F6", borderRadius: 12, padding: "12px 18px", flex: "1 1 140px", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
                            <p style={{ fontSize: 11, color: "#9CA3AF", margin: "0 0 4px", textTransform: "uppercase", letterSpacing: "0.5px" }}>{s.label}</p>
                            <p style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{s.value}</p>
                        </div>
                    ))}
                </div>

                {/* ── TABS */}
                <div style={{ display: "flex", gap: 0, borderBottom: "1.5px solid #E5E7EB", marginBottom: 28 }}>
                    {(["overview", "courses"] as const).map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab)}
                            style={{
                                padding: "10px 22px",
                                background: "none", border: "none",
                                borderBottom: activeTab === tab ? `2.5px solid ${YELLOW_DARK}` : "2.5px solid transparent",
                                fontWeight: activeTab === tab ? 700 : 400,
                                fontSize: 14,
                                color: activeTab === tab ? YELLOW_DARK : "#6B7280",
                                cursor: "pointer",
                                marginBottom: -1.5,
                                textTransform: "capitalize",
                                transition: "all 0.15s",
                            }}
                        >
                            {tab}
                        </button>
                    ))}
                </div>

                {activeTab === "overview" && (
                    <>
                        {/* ── WHAT'S INCLUDED */}
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 28 }}>
                            <div style={{ background: "#fff", borderRadius: 16, padding: 22, border: "1px solid #F3F4F6", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
                                <p style={{ fontWeight: 700, fontSize: 15, marginBottom: 14 }}>What's included</p>
                                {["1-on-1 expert consultation", "Personalised recommendations", "Session recap & next steps", "Follow-up support (24h)"].map((item) => (
                                    <div key={item} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                                        <div style={{ width: 20, height: 20, borderRadius: "50%", background: YELLOW_LIGHT, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                                            <svg width="10" height="8" viewBox="0 0 10 8" fill="none"><path d="M1 4l2.5 2.5L9 1" stroke={YELLOW_DARK} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                        </div>
                                        <p style={{ fontSize: 13, margin: 0 }}>{item}</p>
                                    </div>
                                ))}
                            </div>
                            <div style={{ background: "#fff", borderRadius: 16, padding: 22, border: "1px solid #F3F4F6", boxShadow: "0 1px 4px rgba(0,0,0,0.05)" }}>
                                <p style={{ fontWeight: 700, fontSize: 15, marginBottom: 14 }}>Who this is for</p>
                                {["First-timers exploring options", "People ready for a change", "Anyone wanting expert advice", "Clients with specific goals"].map((item) => (
                                    <div key={item} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                                        <div style={{ width: 6, height: 6, borderRadius: "50%", background: YELLOW, flexShrink: 0 }} />
                                        <p style={{ fontSize: 13, margin: 0 }}>{item}</p>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* ── HOW IT WORKS */}
                        <div style={{ background: "#fff", borderRadius: 16, padding: 24, border: "1px solid #F3F4F6", boxShadow: "0 1px 4px rgba(0,0,0,0.05)", marginBottom: 28 }}>
                            <p style={{ fontWeight: 700, fontSize: 15, marginBottom: 20 }}>How it works</p>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
                                {[
                                    { step: "1", label: "Choose service", sub: "Browse & pick what you need" },
                                    { step: "2", label: "Get matched", sub: "Our algorithm finds your expert" },
                                    { step: "3", label: "Book a session", sub: "Pick a date that works" },
                                    { step: "4", label: "Attend & enjoy", sub: "Connect with your expert" },
                                ].map((item, i) => (
                                    <div key={i} style={{ textAlign: "center", padding: "16px 10px" }}>
                                        <div style={{ width: 40, height: 40, borderRadius: "50%", background: YELLOW, margin: "0 auto 10px", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 16, color: "#1F2937" }}>
                                            {item.step}
                                        </div>
                                        <p style={{ fontWeight: 700, fontSize: 13, margin: "0 0 4px" }}>{item.label}</p>
                                        <p style={{ fontSize: 11, color: "#9CA3AF", margin: 0 }}>{item.sub}</p>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* ── SUBCATEGORIES */}
                        {(service.subcategories ?? []).map((cat) => (
                            <div key={cat.id} style={{ marginBottom: 24 }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
                                    <div style={{ height: 3, width: 20, background: YELLOW, borderRadius: 2 }} />
                                    <p style={{ fontWeight: 700, fontSize: 15, margin: 0 }}>{cat.name}</p>
                                    <p style={{ fontSize: 12, color: "#9CA3AF", margin: 0 }}>— {cat.description}</p>
                                </div>
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
                                    {(cat.subServices ?? []).map((svc) => (
                                        <div
                                            key={svc.id}
                                            style={{
                                                background: "#fff", border: "1px solid #F3F4F6",
                                                borderRadius: 14, padding: 16,
                                                boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
                                                cursor: "pointer", transition: "border-color 0.2s",
                                            }}
                                            onMouseEnter={(e) => ((e.currentTarget as HTMLDivElement).style.borderColor = YELLOW)}
                                            onMouseLeave={(e) => ((e.currentTarget as HTMLDivElement).style.borderColor = "#F3F4F6")}
                                        >
                                            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                                                <p style={{ fontWeight: 600, fontSize: 13, margin: 0 }}>{svc.name}</p>
                                                {svc.addOn && <span style={{ fontSize: 10, background: "#EEF2FF", color: "#4338CA", padding: "2px 7px", borderRadius: 999, fontWeight: 600 }}>Add-on</span>}
                                            </div>
                                            <p style={{ fontSize: 12, color: "#6B7280", margin: "0 0 10px" }}>{svc.description}</p>
                                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                <p style={{ fontWeight: 700, fontSize: 14, margin: 0 }}>{formatPrice(svc.price, svc.currency)}</p>
                                                <span style={{ fontSize: 11, background: "#F9FAF8", color: "#6B7280", padding: "3px 9px", borderRadius: 8 }}>{svc.duration}</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}

                        {/* ── TOP EXPERTS PREVIEW */}
                        <div style={{ marginBottom: 28 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                                <p style={{ fontWeight: 700, fontSize: 15, margin: 0 }}>Top Experts</p>
                                <button
                                    onClick={() => setShowModal(true)}
                                    style={{ fontSize: 13, color: YELLOW_DARK, fontWeight: 600, background: "none", border: "none", cursor: "pointer" }}
                                >
                                    Find my match →
                                </button>
                            </div>
                            {discoveryLoading ? (
                                <p style={{ fontSize: 13, color: "#9CA3AF" }}>Loading experts…</p>
                            ) : topExperts.length > 0 ? (
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
                                    {topExperts.map((e) => <ExpertCard key={e.id} expert={e} ratePerHour={ratePerHour} />)}
                                </div>
                            ) : (
                                <p style={{ fontSize: 13, color: "#9CA3AF" }}>
                                    No experts are available for this field yet. Tap “Find Expert” to be matched.
                                </p>
                            )}
                        </div>

                        {/* ── REVIEWS */}
                        <div>
                            <p style={{ fontWeight: 700, fontSize: 15, marginBottom: 16 }}>What clients say</p>
                            {discoveryLoading ? (
                                <p style={{ fontSize: 13, color: "#9CA3AF" }}>Loading reviews…</p>
                            ) : reviews.length > 0 ? (
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
                                    {reviews.map((r) => (
                                        <div key={r.id} style={{ background: "#fff", borderRadius: 14, padding: 18, border: "1px solid #F3F4F6", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
                                            <Stars rating={r.rating} />
                                            {r.comment && (
                                                <p style={{ fontSize: 13, color: "#374151", margin: "10px 0 12px", lineHeight: 1.6 }}>"{r.comment}"</p>
                                            )}
                                            <p style={{ fontSize: 12, fontWeight: 600, color: "#9CA3AF", margin: 0 }}>— {r.userName}</p>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p style={{ fontSize: 13, color: "#9CA3AF" }}>
                                    No reviews yet. Be the first to book and rate an expert in this field.
                                </p>
                            )}
                        </div>
                    </>
                )}

                {activeTab === "courses" && (
                    <div style={{ textAlign: "center", padding: "60px 20px", color: "#9CA3AF" }}>
                        <p style={{ fontSize: 40, marginBottom: 12 }}>🎬</p>
                        <p style={{ fontWeight: 600, fontSize: 16 }}>Courses coming soon</p>
                        <p style={{ fontSize: 13 }}>Experts are uploading their content. Check back soon!</p>
                        <button
                            onClick={() => setActiveTab("overview")}
                            style={{ marginTop: 16, padding: "10px 22px", background: YELLOW, border: "none", borderRadius: 10, fontWeight: 700, fontSize: 13, cursor: "pointer" }}
                        >
                            Back to overview
                        </button>
                    </div>
                )}
            </div>

            {/* ── STICKY CTA */}
            <div
                style={{
                    position: "fixed", bottom: 0, left: 0, right: 0,
                    background: "#fff", borderTop: "1px solid #F3F4F6",
                    padding: "12px 20px",
                    display: "flex", justifyContent: "space-between", alignItems: "center",
                    zIndex: 40, boxShadow: "0 -4px 16px rgba(0,0,0,0.06)",
                }}
            >
                <div>
                    <p style={{ fontSize: 11, color: "#9CA3AF", margin: 0 }}>Consultation</p>
                    <p style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>from {formatNaira(ratePerHour)}/hour</p>
                </div>
                <button
                    onClick={() => setShowModal(true)}
                    style={{
                        padding: "13px 32px", background: YELLOW, border: "none",
                        borderRadius: 14, fontWeight: 800, fontSize: 14,
                        cursor: "pointer", color: "#1F2937", letterSpacing: "0.2px",
                    }}
                >
                    Find Expert
                </button>
            </div>

            {/* ── Preference Modal */}
            {showModal && (
                <MatchModal
                    serviceName={service.serviceName}
                    ratePerHour={ratePerHour}
                    onClose={() => setShowModal(false)}
                    onSubmit={handleMatchSubmit}
                />
            )}

            {/* ── Matching Loading Modal */}
            {isMatching && <MatchingLoadingModal />}
        </div>
    );
}

export default FieldExpertDetailsPage;