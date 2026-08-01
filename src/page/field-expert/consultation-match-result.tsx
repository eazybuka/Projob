import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getFirestore, doc, onSnapshot } from "firebase/firestore";
import { CLIENT_MATCH_TIMEOUT_MS } from "@/lib/consultation-pricing.ts";
import { Header } from "@/components/ui/header.tsx";
import {
    Breadcrumb, BreadcrumbItem, BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";

/* ── Types ─────────────────────────────────────────────────────── */

interface ExpertCourse {
    id: string; title: string; bio: string;
    category: string; price: number; videoUrl: string;
}

interface ExpertConsultation {
    id: string; title: string; bio: string;
    category: string; price: number; rating: number; imageUrl: string;
}

interface ExpertExpertise { id: string; name: string; }

interface MatchedExpert {
    expertId: string; expertName: string; expertEmail: string;
    expertPhone: string; expertProfileImage: string; expertRating: number;
    expertBio: string; expertEducation: string;
    expertExpertise: ExpertExpertise[];
    expertCourses: ExpertCourse[];
    expertConsultations: ExpertConsultation[];
}

type MatchStatus = "listening" | "pending" | "accepted" | "no_experts_available" | "error";

/* ── Constants ─────────────────────────────────────────────────── */

const YELLOW       = "#FFDB58";
const YELLOW_DARK  = "#D4A900";
const YELLOW_LIGHT = "#FFF7D6";

const formatPrice = (price: number) => `₦${price.toLocaleString("en-NG")}`;

/* ── Stars ─────────────────────────────────────────────────────── */

function Stars({ rating, size = 16 }: { rating: number; size?: number }) {
    return (
        <span style={{ display: "inline-flex", gap: 3 }}>
            {[1, 2, 3, 4, 5].map((s) => (
                <svg key={s} width={size} height={size} viewBox="0 0 14 14" fill="none">
                    <path
                        d="M7 1l1.545 3.13L12 4.635l-2.5 2.435.59 3.44L7 8.885l-3.09 1.625L4.5 7.07 2 4.635l3.455-.505L7 1z"
                        fill={s <= Math.round(rating) ? YELLOW : "#E5E7EB"}
                    />
                </svg>
            ))}
        </span>
    );
}

/* ── WaitingState ──────────────────────────────────────────────── */

function WaitingState() {
    return (
        <div style={{ maxWidth: 480, margin: "80px auto", padding: "0 20px", textAlign: "center" }}>
            <div style={{ position: "relative", width: 96, height: 96, margin: "0 auto 32px" }}>
                <svg width="96" height="96" viewBox="0 0 96 96"
                     style={{ animation: "spin 1.4s linear infinite" }}>
                    <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
                    <circle cx="48" cy="48" r="40" fill="none" stroke="#F3F4F6" strokeWidth="6" />
                    <circle cx="48" cy="48" r="40" fill="none" stroke={YELLOW} strokeWidth="6"
                            strokeDasharray="90 162" strokeLinecap="round" />
                </svg>
                <div style={{
                    position: "absolute", inset: 0,
                    display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34,
                }}>
                    🔍
                </div>
            </div>

            <h2 style={{ fontSize: 22, fontWeight: 800, margin: "0 0 10px", color: "#111827" }}>
                Finding your expert…
            </h2>
            <p style={{ fontSize: 14, color: "#6B7280", margin: 0, lineHeight: 1.7 }}>
                We've notified available experts in your area.<br />
                Sit tight — this usually takes under 2 minutes.
            </p>
        </div>
    );
}

/* ── NoExpertsState ────────────────────────────────────────────── */

function NoExpertsState({ onRetry }: { onRetry: () => void }) {
    const navigate = useNavigate();
    return (
        <div style={{ maxWidth: 420, margin: "80px auto", padding: "0 20px", textAlign: "center" }}>
            <div style={{ fontSize: 56, marginBottom: 20 }}>😔</div>
            <h2 style={{ fontSize: 22, fontWeight: 800, margin: "0 0 12px", color: "#111827" }}>
                No experts available right now
            </h2>
            <p style={{ fontSize: 14, color: "#6B7280", margin: "0 0 32px", lineHeight: 1.7 }}>
                No experts matching your criteria are online at the moment.
                Try again shortly — our experts come online throughout the day.
            </p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
                <button onClick={onRetry} style={btnPrimary}>Try Again</button>
                <button onClick={() => navigate(-1)} style={btnSecondary}>Go Back</button>
            </div>
        </div>
    );
}

/* ── MatchedExpertProfile ──────────────────────────────────────── */

function MatchedExpertProfile({ expert, requestId }: { expert: MatchedExpert; requestId: string }) {
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState<"about" | "courses" | "consultations">("about");

    const initials = expert.expertName.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase();
    const avatarBg   = ["#FEF3C7","#DBEAFE","#D1FAE5","#FCE7F3"];
    const avatarText = ["#92400E","#1E40AF","#065F46","#9D174D"];
    const ci = expert.expertId.charCodeAt(0) % avatarBg.length;

    return (
        <div style={{ maxWidth: 860, margin: "0 auto", padding: "24px 20px 120px" }}>

            {/* Success banner */}
            <div style={{
                background: "linear-gradient(135deg,#FFF7D6,#FFFBEC)",
                border: `1.5px solid ${YELLOW}`, borderRadius: 16,
                padding: "16px 20px", marginBottom: 28,
                display: "flex", alignItems: "center", gap: 14,
            }}>
                <span style={{ fontSize: 28 }}>🎉</span>
                <div>
                    <p style={{ fontWeight: 700, fontSize: 15, margin: "0 0 3px", color: "#111827" }}>Expert Found!</p>
                    <p style={{ fontSize: 13, color: "#6B7280", margin: 0 }}>
                        {expert.expertName} has accepted your request and is ready to help.
                    </p>
                </div>
            </div>

            {/* Profile card */}
            <div style={{
                background: "#fff", border: "1px solid #F3F4F6",
                borderRadius: 20, overflow: "hidden", marginBottom: 24,
                boxShadow: "0 2px 12px rgba(0,0,0,0.06)",
            }}>
                <div style={{ height: 100, background: `linear-gradient(135deg,${YELLOW},${YELLOW_DARK})` }} />

                <div style={{ padding: "0 24px 24px", position: "relative" }}>
                    {/* Avatar */}
                    <div style={{
                        width: 80, height: 80, borderRadius: "50%",
                        border: "4px solid #fff",
                        background: expert.expertProfileImage ? "transparent" : avatarBg[ci],
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 24, fontWeight: 800, color: avatarText[ci],
                        marginTop: -40, marginBottom: 14, overflow: "hidden",
                        boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
                    }}>
                        {expert.expertProfileImage
                            ? <img src={expert.expertProfileImage} alt={expert.expertName}
                                   style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                            : initials}
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
                        <div>
                            <h2 style={{ fontSize: 22, fontWeight: 800, margin: "0 0 4px", color: "#111827" }}>
                                {expert.expertName}
                            </h2>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                                {expert.expertExpertise.map(ex => (
                                    <span key={ex.id} style={expertiseTag}>{ex.name}</span>
                                ))}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <Stars rating={expert.expertRating} />
                                <span style={{ fontSize: 13, fontWeight: 600, color: "#374151" }}>
                                    {expert.expertRating.toFixed(1)}
                                </span>
                            </div>
                        </div>

                        <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                            {expert.expertEducation && (
                                <span style={greenChip}>🎓 {expert.expertEducation}</span>
                            )}
                            <span style={blueChip}>✅ Verified Expert</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Tabs */}
            <div style={{ display: "flex", borderBottom: "1.5px solid #E5E7EB", marginBottom: 24 }}>
                {(["about", "consultations", "courses"] as const).map(tab => (
                    <button
                        key={tab}
                        onClick={() => setActiveTab(tab)}
                        style={{
                            padding: "10px 22px", background: "none", border: "none",
                            borderBottom: activeTab === tab ? `2.5px solid ${YELLOW_DARK}` : "2.5px solid transparent",
                            fontWeight: activeTab === tab ? 700 : 400, fontSize: 14,
                            color: activeTab === tab ? YELLOW_DARK : "#6B7280",
                            cursor: "pointer", marginBottom: -1.5, textTransform: "capitalize",
                        }}
                    >
                        {tab}
                    </button>
                ))}
            </div>

            {/* About */}
            {activeTab === "about" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                    {expert.expertBio && (
                        <InfoCard title="About">
                            <p style={{ fontSize: 14, color: "#374151", lineHeight: 1.8, margin: 0 }}>
                                {expert.expertBio}
                            </p>
                        </InfoCard>
                    )}

                    <InfoCard title="Contact Details">
                        {expert.expertEmail && (
                            <ContactRow icon="📧" label="Email" value={expert.expertEmail} />
                        )}
                        {expert.expertPhone && (
                            <ContactRow icon="📱" label="Phone" value={expert.expertPhone} />
                        )}
                    </InfoCard>

                    {expert.expertExpertise.length > 0 && (
                        <InfoCard title="Areas of Expertise">
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                {expert.expertExpertise.map(ex => (
                                    <span key={ex.id} style={plainTag}>{ex.name}</span>
                                ))}
                            </div>
                        </InfoCard>
                    )}
                </div>
            )}

            {/* Consultations */}
            {activeTab === "consultations" && (
                expert.expertConsultations.length > 0
                    ? <CardGrid>
                        {expert.expertConsultations.map(c => (
                            <ItemCard key={c.id}
                                      imageSrc={c.imageUrl} title={c.title}
                                      bio={c.bio} price={c.price} rating={c.rating} />
                        ))}
                    </CardGrid>
                    : <EmptyState icon="📋" message="No consultations listed yet" />
            )}

            {/* Courses */}
            {activeTab === "courses" && (
                expert.expertCourses.length > 0
                    ? <CardGrid>
                        {expert.expertCourses.map(c => (
                            <CourseCard key={c.id}
                                        videoUrl={c.videoUrl} title={c.title}
                                        bio={c.bio} price={c.price} />
                        ))}
                    </CardGrid>
                    : <EmptyState icon="🎬" message="No courses uploaded yet" />
            )}

            {/* Sticky action bar */}
            <div style={{
                position: "fixed", bottom: 0, left: 0, right: 0,
                background: "#fff", borderTop: "1px solid #F3F4F6",
                padding: "14px 20px", display: "flex", gap: 12,
                zIndex: 40, boxShadow: "0 -4px 20px rgba(0,0,0,0.07)",
            }}>
                <button
                    onClick={() => navigate(`/field-experts/message-expert?requestId=${requestId}`)}
                    style={btnSecondary}
                    onMouseEnter={e => (e.currentTarget.style.borderColor = YELLOW)}
                    onMouseLeave={e => (e.currentTarget.style.borderColor = "#E5E7EB")}
                >
                    <span style={{ fontSize: 18 }}>💬</span> Message
                </button>
                <button
                    onClick={() => navigate(`/field-experts/book-consultation?requestId=${requestId}`)}
                    style={{ ...btnPrimary, flex: 2 }}
                >
                    <span style={{ fontSize: 18 }}>📅</span> Book
                </button>
            </div>
        </div>
    );
}

/* ── Small reusable pieces ─────────────────────────────────────── */

function InfoCard({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div style={{
            background: "#fff", borderRadius: 16, padding: 22,
            border: "1px solid #F3F4F6", boxShadow: "0 1px 4px rgba(0,0,0,0.05)",
        }}>
            <p style={{ fontWeight: 700, fontSize: 15, marginBottom: 10 }}>{title}</p>
            {children}
        </div>
    );
}

function ContactRow({ icon, label, value }: { icon: string; label: string; value: string }) {
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <div style={{
                width: 36, height: 36, borderRadius: 10, background: YELLOW_LIGHT,
                display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18,
            }}>
                {icon}
            </div>
            <div>
                <p style={{ fontSize: 11, color: "#9CA3AF", margin: "0 0 2px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                    {label}
                </p>
                <p style={{ fontSize: 14, fontWeight: 500, margin: 0, color: "#111827" }}>{value}</p>
            </div>
        </div>
    );
}

function CardGrid({ children }: { children: React.ReactNode }) {
    return (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 16 }}>
            {children}
        </div>
    );
}

function EmptyState({ icon, message }: { icon: string; message: string }) {
    return (
        <div style={{ textAlign: "center", padding: "60px 20px", color: "#9CA3AF" }}>
            <p style={{ fontSize: 32, marginBottom: 10 }}>{icon}</p>
            <p style={{ fontWeight: 600, fontSize: 15 }}>{message}</p>
        </div>
    );
}

function ItemCard({ imageSrc, title, bio, price, rating }: {
    imageSrc?: string; title: string; bio: string; price: number; rating: number;
}) {
    return (
        <div style={card}>
            {imageSrc && (
                <img src={imageSrc} alt={title}
                     style={{ width: "100%", height: 150, objectFit: "cover", display: "block" }} />
            )}
            <div style={{ padding: 16 }}>
                <p style={{ fontWeight: 700, fontSize: 14, margin: "0 0 6px", color: "#111827" }}>{title}</p>
                <p style={{ fontSize: 12, color: "#6B7280", margin: "0 0 12px", lineHeight: 1.5 }}>{bio}</p>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <p style={{ fontWeight: 800, fontSize: 15, margin: 0, color: "#111827" }}>{formatPrice(price)}</p>
                    <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                        <Stars rating={rating} size={12} />
                        <span style={{ fontSize: 12, color: "#6B7280" }}>{rating}</span>
                    </div>
                </div>
            </div>
        </div>
    );
}

function CourseCard({ videoUrl, title, bio, price }: {
    videoUrl: string; title: string; bio: string; price: number;
}) {
    return (
        <div style={card}>
            <div style={{ height: 160, background: "#1F2937", overflow: "hidden", position: "relative" }}>
                <video src={videoUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }}
                       preload="metadata" muted />
                <div style={{
                    position: "absolute", inset: 0,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    background: "rgba(0,0,0,0.3)",
                }}>
                    <div style={{
                        width: 44, height: 44, borderRadius: "50%",
                        background: "rgba(255,255,255,0.9)",
                        display: "flex", alignItems: "center", justifyContent: "center",
                    }}>
                        <svg width="16" height="18" viewBox="0 0 16 18" fill="none">
                            <path d="M2 1.5l13 7-13 7V1.5z" fill="#1F2937" />
                        </svg>
                    </div>
                </div>
            </div>
            <div style={{ padding: 16 }}>
                <p style={{ fontWeight: 700, fontSize: 14, margin: "0 0 6px", color: "#111827" }}>{title}</p>
                <p style={{ fontSize: 12, color: "#6B7280", margin: "0 0 12px", lineHeight: 1.5 }}>{bio}</p>
                <p style={{ fontWeight: 800, fontSize: 15, margin: 0, color: "#111827" }}>{formatPrice(price)}</p>
            </div>
        </div>
    );
}

/* ── Shared style objects ───────────────────────────────────────── */

const card: React.CSSProperties = {
    background: "#fff", border: "1px solid #F3F4F6",
    borderRadius: 16, overflow: "hidden",
    boxShadow: "0 1px 4px rgba(0,0,0,0.06)", cursor: "pointer",
};

const btnPrimary: React.CSSProperties = {
    flex: 1, padding: "14px 20px",
    background: YELLOW, border: "none", borderRadius: 14,
    fontWeight: 800, fontSize: 14, cursor: "pointer", color: "#1F2937",
    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
};

const btnSecondary: React.CSSProperties = {
    flex: 1, padding: "14px 20px",
    background: "#fff", border: "1.5px solid #E5E7EB", borderRadius: 14,
    fontWeight: 600, fontSize: 14, cursor: "pointer", color: "#374151",
    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
};

const expertiseTag: React.CSSProperties = {
    fontSize: 12, background: YELLOW_LIGHT, color: YELLOW_DARK,
    padding: "3px 10px", borderRadius: 999, fontWeight: 600,
};

const plainTag: React.CSSProperties = {
    background: "#F9FAFB", border: "1px solid #E5E7EB",
    color: "#374151", fontSize: 13, fontWeight: 500,
    padding: "6px 14px", borderRadius: 999,
};

const greenChip: React.CSSProperties = {
    fontSize: 12, background: "#F0FDF4", color: "#166534",
    padding: "4px 12px", borderRadius: 999, fontWeight: 600,
};

const blueChip: React.CSSProperties = {
    fontSize: 12, background: "#EFF6FF", color: "#1E40AF",
    padding: "4px 12px", borderRadius: 999, fontWeight: 600,
};

/* ── Main Page ─────────────────────────────────────────────────── */

function ConsultationMatchResult() {
    const {id} = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [status, setStatus] = useState<MatchStatus>("listening");
    const [matchedExpert, setMatchedExpert] = useState<MatchedExpert | null>(null);
    const timedOutRef = useRef(false);

    useEffect(() => {
        if (!id) return;

        const db = getFirestore();

        // Client safety timeout (AC-8): if nobody accepts and the server verdict
        // hasn't landed, stop spinning and show the "no expert available" state so
        // the page never hangs forever. A real match/verdict clears it.
        const timeoutId = setTimeout(() => {
            timedOutRef.current = true;
            setStatus((prev) =>
                prev === "listening" || prev === "pending" ? "no_experts_available" : prev,
            );
        }, CLIENT_MATCH_TIMEOUT_MS);

        // onSnapshot fires immediately with the current value, then again on every change.
        // This replaces all the polling logic.
        const unsubscribe = onSnapshot(
            doc(db, "consultationRequests", id),
            (snapshot) => {
                if (!snapshot.exists()) {
                    setStatus("error");
                    return;
                }

                const data = snapshot.data();
                if (data.status === "accepted" && data.acceptedBy) {
                    setMatchedExpert({
                        expertId:           data.acceptedBy,
                        expertName:         data.acceptedByName         || "Expert",
                        expertEmail:        data.acceptedByEmail        || "",
                        expertPhone:        data.acceptedByPhone        || "",
                        expertProfileImage: data.acceptedByProfileImage || "",
                        expertRating:       data.acceptedByRating       || 0,
                        expertBio:          data.acceptedByBio          || "",
                        expertEducation:    data.acceptedByEducation    || "",
                        expertExpertise:    data.acceptedByExpertise    || [],
                        expertCourses:      data.acceptedByCourses      || [],
                        expertConsultations:data.acceptedByConsultations|| [],
                    });
                    setStatus("accepted");
                    timedOutRef.current = false; // a real match wins the race
                } else if (!timedOutRef.current) {
                    setStatus(data.status ?? "pending");
                }
            },
            (error) => {
                console.error("Snapshot error:", error);
                setStatus("error");
            }
        );

        return () => {
            clearTimeout(timeoutId);
            unsubscribe();
        };
    }, [id]);

    return (
        <div style={{ fontFamily: "inherit", minHeight: "100vh" }}>
            <Header
                leftSide={
                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/services">Services</BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbLink onClick={() => navigate(-1)} href="#">
                                    Service Details
                                </BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage>
                                    {status === "accepted" ? "Expert Matched" : "Finding Expert"}
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                }
                EnableProfile
            />

            {(status === "listening" || status === "pending") && <WaitingState />}

            {status === "accepted" && matchedExpert && (
                <MatchedExpertProfile expert={matchedExpert} requestId={id!} />
            )}

            {status === "no_experts_available" && (
                <NoExpertsState onRetry={() => navigate(-1)} />
            )}

            {status === "error" && (
                <div style={{ maxWidth: 420, margin: "80px auto", padding: "0 20px", textAlign: "center" }}>
                    <div style={{ fontSize: 56, marginBottom: 20 }}>⚠️</div>
                    <h2 style={{ fontSize: 22, fontWeight: 800, margin: "0 0 12px", color: "#111827" }}>
                        Something went wrong
                    </h2>
                    <p style={{ fontSize: 14, color: "#6B7280", margin: "0 0 32px" }}>
                        We couldn't retrieve your match status. Please try again.
                    </p>
                    <button onClick={() => navigate(-1)} style={btnPrimary}>
                        Go Back & Retry
                    </button>
                </div>
            )}
        </div>
    );
}

export default ConsultationMatchResult;