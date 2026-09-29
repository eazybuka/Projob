import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
    collection,
    query,
    where,
    onSnapshot,
    getDocs,
    doc,
    updateDoc,
    serverTimestamp,
} from "firebase/firestore";
import { db } from "../../config/firebase";
import {
    Users,
    Video,
    MapPin,
    Clock,
    CheckCircle2,
    ShieldAlert,
    AlertTriangle,
    Search,
    Filter,
    Calendar,
    DollarSign,
    ArrowUpRight,
    Star,
    Award,
    Edit3,
    Check,
    X,
    Eye,
    Sliders,
    Sparkles,
    ShieldCheck,
    Hourglass,
} from "lucide-react";
import toast from "react-hot-toast";

const STATUS_CONFIG = {
    upcoming: { label: "Confirmed", bg: "bg-amber-100 text-amber-800 border-amber-300" },
    confirmed: { label: "Confirmed", bg: "bg-amber-100 text-amber-800 border-amber-300" },
    provider_en_route: { label: "En Route", bg: "bg-blue-100 text-blue-800 border-blue-300" },
    service_started: { label: "In Progress", bg: "bg-purple-100 text-purple-800 border-purple-300" },
    completed: { label: "Completed", bg: "bg-emerald-100 text-emerald-800 border-emerald-300" },
    approved: { label: "Approved & Settled", bg: "bg-emerald-100 text-emerald-800 border-emerald-300" },
    disputed: { label: "Disputed", bg: "bg-rose-100 text-rose-800 border-rose-300" },
    refunded: { label: "Refunded", bg: "bg-slate-100 text-slate-800 border-slate-300" },
};

export default function FieldExpertsPage() {
    const navigate = useNavigate();

    const [activeTab, setActiveTab] = useState("consultations"); // "consultations" | "experts" | "settings"
    const [consultations, setConsultations] = useState([]);
    const [experts, setExperts] = useState([]);
    const [services, setServices] = useState([]);
    const [loadingConsultations, setLoadingConsultations] = useState(true);
    const [loadingExperts, setLoadingExperts] = useState(true);
    const [loadingServices, setLoadingServices] = useState(true);

    // Search and filters for consultations
    const [searchTerm, setSearchTerm] = useState("");
    const [modeFilter, setModeFilter] = useState("all"); // "all" | "online" | "physical"
    const [statusFilter, setStatusFilter] = useState("all");

    // Editing rate modal/state
    const [editingServiceId, setEditingServiceId] = useState(null);
    const [editingRate, setEditingRate] = useState("");
    const [savingRate, setSavingRate] = useState(false);

    // 1. Listen for consultation orders in real-time
    useEffect(() => {
        const q = query(
            collection(db, "orders"),
            where("orderType", "==", "consultation")
        );
        const unsub = onSnapshot(
            q,
            (snap) => {
                const list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                // Sort by date / createdAt desc
                list.sort((a, b) => {
                    const tA = a.createdAt?.toMillis?.() || 0;
                    const tB = b.createdAt?.toMillis?.() || 0;
                    return tB - tA;
                });
                setConsultations(list);
                setLoadingConsultations(false);
            },
            (err) => {
                console.error("Error listening to consultation orders:", err);
                setLoadingConsultations(false);
            }
        );
        return () => unsub();
    }, []);

    // 2. Listen for field experts in real-time
    useEffect(() => {
        const q = query(collection(db, "field-experts"));
        const unsub = onSnapshot(
            q,
            (snap) => {
                const list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                setExperts(list);
                setLoadingExperts(false);
            },
            (err) => {
                console.error("Error listening to field experts:", err);
                setLoadingExperts(false);
            }
        );
        return () => unsub();
    }, []);

    // 3. Fetch services-catalog for category hourly consultation rates
    const fetchServices = async () => {
        try {
            setLoadingServices(true);
            const snap = await getDocs(collection(db, "services-catalog"));
            const list = [];
            snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
            setServices(list);
        } catch (err) {
            console.error("Error fetching services catalog:", err);
        } finally {
            setLoadingServices(false);
        }
    };

    useEffect(() => {
        fetchServices();
    }, []);

    // Metrics
    const metrics = useMemo(() => {
        const total = consultations.length;
        let inProgress = 0;
        let completed = 0;
        let disputed = 0;
        let onlineCount = 0;
        let physicalCount = 0;

        consultations.forEach((c) => {
            const st = (c.orderStatus || c.status || "").toLowerCase();
            const mode = (c.sessionType || c.mode || "").toLowerCase();
            if (["confirmed", "provider_en_route", "service_started"].includes(st)) inProgress++;
            if (["completed", "approved"].includes(st)) completed++;
            if (st === "disputed") disputed++;
            if (mode === "online") onlineCount++;
            if (mode === "physical") physicalCount++;
        });

        return {
            total,
            inProgress,
            completed,
            disputed,
            onlineCount,
            physicalCount,
            totalExperts: experts.length,
        };
    }, [consultations, experts]);

    // Filtered consultations
    const filteredConsultations = useMemo(() => {
        return consultations.filter((item) => {
            const term = searchTerm.toLowerCase().trim();
            const id = (item.id || item.trackOrderId || item.bookingId || "").toLowerCase();
            const client = (item.userName || "").toLowerCase();
            const expert = (item.expertName || item.providerName || "").toLowerCase();
            const title = (item.consultationName || item.expertiseType || "").toLowerCase();

            const matchesSearch =
                !term ||
                id.includes(term) ||
                client.includes(term) ||
                expert.includes(term) ||
                title.includes(term);

            const itemMode = (item.sessionType || item.mode || "").toLowerCase();
            const matchesMode = modeFilter === "all" || itemMode === modeFilter;

            const itemStatus = (item.orderStatus || item.status || "").toLowerCase();
            const matchesStatus =
                statusFilter === "all" || itemStatus === statusFilter.toLowerCase();

            return matchesSearch && matchesMode && matchesStatus;
        });
    }, [consultations, searchTerm, modeFilter, statusFilter]);

    // Save edited hourly consultation rate
    const handleSaveRate = async (serviceId) => {
        const numRate = Number(editingRate);
        if (isNaN(numRate) || numRate < 0) {
            toast.error("Please enter a valid rate (e.g. 5000)");
            return;
        }

        try {
            setSavingRate(true);
            const docRef = doc(db, "services-catalog", serviceId);
            await updateDoc(docRef, {
                consultationRatePerHour: numRate,
                updatedAt: serverTimestamp(),
            });
            toast.success("Consultation hourly rate updated successfully!");
            setEditingServiceId(null);
            fetchServices();
        } catch (err) {
            console.error("Error updating rate:", err);
            toast.error(err?.message || "Failed to update consultation rate");
        } finally {
            setSavingRate(false);
        }
    };

    return (
        <div className="pb-24 pt-2 max-w-7xl mx-auto px-4 sm:px-6">
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-5 mb-6">
                <div>
                    <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-pulse" />
                        <h1 className="text-2xl font-black text-gray-900 tracking-tight">
                            Field Experts & Consultations Hub
                        </h1>
                    </div>
                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                        Oversee live online video/audio consultations, physical meetups, forensic session attendance, and hourly rates.
                    </p>
                </div>

                {/* Tab Switcher */}
                <div className="flex items-center bg-gray-100 p-1 rounded-xl self-start sm:self-auto border border-gray-200">
                    <button
                        onClick={() => setActiveTab("consultations")}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            activeTab === "consultations"
                                ? "bg-white text-gray-900 shadow-sm"
                                : "text-gray-600 hover:text-gray-900"
                        }`}
                    >
                        Live Tracking ({consultations.length})
                    </button>
                    <button
                        onClick={() => setActiveTab("experts")}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            activeTab === "experts"
                                ? "bg-white text-gray-900 shadow-sm"
                                : "text-gray-600 hover:text-gray-900"
                        }`}
                    >
                        Accredited Experts ({experts.length})
                    </button>
                    <button
                        onClick={() => setActiveTab("settings")}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            activeTab === "settings"
                                ? "bg-white text-gray-900 shadow-sm"
                                : "text-gray-600 hover:text-gray-900"
                        }`}
                    >
                        Category Rates & Curfew
                    </button>
                </div>
            </div>

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
                <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-xs">
                    <div className="flex items-center justify-between text-gray-500">
                        <span className="text-xs font-bold uppercase tracking-wider">Active In Progress</span>
                        <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center">
                            <Clock className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-2xl font-black text-gray-900">{metrics.inProgress}</span>
                        <span className="text-[11px] font-semibold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full">
                            Live Sessions
                        </span>
                    </div>
                </div>

                <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-xs">
                    <div className="flex items-center justify-between text-gray-500">
                        <span className="text-xs font-bold uppercase tracking-wider">Accredited Experts</span>
                        <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                            <Award className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-2xl font-black text-gray-900">{metrics.totalExperts}</span>
                        <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
                            Specialists
                        </span>
                    </div>
                </div>

                <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-xs">
                    <div className="flex items-center justify-between text-gray-500">
                        <span className="text-xs font-bold uppercase tracking-wider">Completed Sessions</span>
                        <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                            <CheckCircle2 className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-2xl font-black text-gray-900">{metrics.completed}</span>
                        <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                            Settled
                        </span>
                    </div>
                </div>

                <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-xs">
                    <div className="flex items-center justify-between text-gray-500">
                        <span className="text-xs font-bold uppercase tracking-wider">Disputes Pending</span>
                        <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center">
                            <ShieldAlert className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-2xl font-black text-gray-900">{metrics.disputed}</span>
                        {metrics.disputed > 0 ? (
                            <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full animate-pulse">
                                Needs Action
                            </span>
                        ) : (
                            <span className="text-[11px] font-semibold text-slate-500 bg-slate-50 px-2 py-0.5 rounded-full">
                                All Clear
                            </span>
                        )}
                    </div>
                </div>
            </div>

            {/* TAB 1: CONSULTATION LIVE TRACKING */}
            {activeTab === "consultations" && (
                <div className="space-y-4">
                    {/* Search & Filter Toolbar */}
                    <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                        <div className="relative flex-1">
                            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                placeholder="Search by client, expert, order ID, or field..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-2 rounded-xl border border-gray-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                            />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            {/* Mode Filter */}
                            <select
                                value={modeFilter}
                                onChange={(e) => setModeFilter(e.target.value)}
                                className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold bg-white text-gray-700 focus:outline-none"
                            >
                                <option value="all">All Modes</option>
                                <option value="online">Online Video/Audio</option>
                                <option value="physical">Physical Meetup</option>
                            </select>

                            {/* Status Filter */}
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold bg-white text-gray-700 focus:outline-none"
                            >
                                <option value="all">All Statuses</option>
                                <option value="confirmed">Confirmed</option>
                                <option value="provider_en_route">En Route</option>
                                <option value="service_started">In Progress</option>
                                <option value="completed">Completed</option>
                                <option value="approved">Approved & Settled</option>
                                <option value="disputed">Disputed</option>
                                <option value="refunded">Refunded</option>
                            </select>
                        </div>
                    </div>

                    {/* Table View */}
                    <div className="bg-white border border-gray-200/90 rounded-2xl shadow-xs overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                                        <th className="py-3.5 px-4">Booking / Date</th>
                                        <th className="py-3.5 px-4">Client</th>
                                        <th className="py-3.5 px-4">Field Expert</th>
                                        <th className="py-3.5 px-4">Mode & Duration</th>
                                        <th className="py-3.5 px-4">Amount / Payout</th>
                                        <th className="py-3.5 px-4">Status</th>
                                        <th className="py-3.5 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 text-xs">
                                    {loadingConsultations ? (
                                        <tr>
                                            <td colSpan={7} className="py-12 text-center text-gray-400">
                                                Loading consultation sessions...
                                            </td>
                                        </tr>
                                    ) : filteredConsultations.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-12 text-center text-gray-400">
                                                No consultations match the selected filters.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredConsultations.map((item) => {
                                            const isOnline =
                                                item.sessionType === "online" || item.mode === "online";
                                            const currentStatus =
                                                item.orderStatus || item.status || "confirmed";
                                            const isLive = currentStatus === "service_started";

                                            return (
                                                <tr
                                                    key={item.id}
                                                    className="hover:bg-gray-50/80 transition-colors"
                                                >
                                                    <td className="py-3.5 px-4">
                                                        <div className="font-mono font-bold text-gray-900">
                                                            #{item.bookingId || item.id.slice(-6).toUpperCase()}
                                                        </div>
                                                        <div className="text-[11px] text-gray-500 flex items-center gap-1 mt-0.5">
                                                            <Calendar className="w-3 h-3" />
                                                            <span>
                                                                {item.preferredDate || "—"}{" "}
                                                                {item.preferredTime ? `@ ${item.preferredTime}` : ""}
                                                            </span>
                                                        </div>
                                                    </td>

                                                    <td className="py-3.5 px-4">
                                                        <div className="font-semibold text-gray-900">
                                                            {item.userName || "Client"}
                                                        </div>
                                                        <div className="text-[11px] text-gray-500">
                                                            {item.userPhone || item.userEmail || "—"}
                                                        </div>
                                                    </td>

                                                    <td className="py-3.5 px-4">
                                                        <div className="font-semibold text-gray-900 flex items-center gap-1.5">
                                                            <span>{item.expertName || item.providerName || "Assigned Expert"}</span>
                                                        </div>
                                                        <div className="text-[11px] text-indigo-700 font-medium">
                                                            {item.expertiseType || item.consultationName || "Specialist"}
                                                        </div>
                                                    </td>

                                                    <td className="py-3.5 px-4">
                                                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border mb-1 bg-gray-50 border-gray-200">
                                                            {isOnline ? (
                                                                <>
                                                                    <Video className="w-3 h-3 text-purple-600" />
                                                                    <span>Online Call</span>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <MapPin className="w-3 h-3 text-amber-600" />
                                                                    <span>Physical Meetup</span>
                                                                </>
                                                            )}
                                                        </div>
                                                        <div className="text-[11px] text-gray-500">
                                                            {item.hours ? `${item.hours} hr(s)` : item.duration || "1 hr"}
                                                        </div>
                                                    </td>

                                                    <td className="py-3.5 px-4">
                                                        <div className="font-bold text-gray-900">
                                                            ₦{Number(item.totalAmount || item.amount || 0).toLocaleString("en-NG")}
                                                        </div>
                                                        <div className="text-[11px] text-emerald-700 font-medium">
                                                            Payout: ₦{Number(item.payoutAmount || item.pricing?.providerTotalPayout || Math.round((item.totalAmount || 0) * 0.9)).toLocaleString("en-NG")}
                                                        </div>
                                                    </td>

                                                    <td className="py-3.5 px-4">
                                                        <span
                                                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                                                                STATUS_CONFIG[currentStatus]?.bg ||
                                                                "bg-gray-100 text-gray-800 border-gray-300"
                                                            }`}
                                                        >
                                                            {isLive && (
                                                                <span className="w-1.5 h-1.5 rounded-full bg-purple-600 animate-ping" />
                                                            )}
                                                            {STATUS_CONFIG[currentStatus]?.label || currentStatus}
                                                        </span>
                                                        {item.subStatus === "provider_late_25_refund" && (
                                                            <div className="text-[10px] text-amber-700 font-bold mt-0.5">
                                                                25% Late Refund Applied
                                                            </div>
                                                        )}
                                                        {item.subStatus === "client_no_show" && (
                                                            <div className="text-[10px] text-emerald-700 font-bold mt-0.5">
                                                                Client No-Show Resolved
                                                            </div>
                                                        )}
                                                    </td>

                                                    <td className="py-3.5 px-4 text-right">
                                                        <button
                                                            onClick={() =>
                                                                navigate(`/field-experts/consultation/${item.id}`)
                                                            }
                                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-900 text-white font-bold text-xs hover:bg-black transition-colors cursor-pointer shadow-2xs"
                                                        >
                                                            <Eye className="w-3.5 h-3.5" />
                                                            <span>Inspect Tracking</span>
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* TAB 2: ACCREDITED FIELD EXPERTS DIRECTORY */}
            {activeTab === "experts" && (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {loadingExperts ? (
                            <div className="col-span-full py-12 text-center text-gray-400">
                                Loading accredited field experts...
                            </div>
                        ) : experts.length === 0 ? (
                            <div className="col-span-full py-12 text-center text-gray-400">
                                No accredited field experts found in database.
                            </div>
                        ) : (
                            experts.map((exp) => (
                                <div
                                    key={exp.id}
                                    className="bg-white border border-gray-200/90 rounded-2xl p-5 shadow-xs flex flex-col justify-between"
                                >
                                    <div>
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex items-center gap-3">
                                                <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-indigo-500 to-violet-500 text-white font-black text-lg flex items-center justify-center shrink-0 shadow-2xs">
                                                    {(exp.userName || "E").charAt(0).toUpperCase()}
                                                </div>
                                                <div>
                                                    <h3 className="font-extrabold text-sm text-gray-900 leading-tight">
                                                        {exp.userName || "Field Expert"}
                                                    </h3>
                                                    <p className="text-[11px] text-gray-500">
                                                        {exp.phoneNumber || "No phone registered"}
                                                    </p>
                                                </div>
                                            </div>
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                                                Verified
                                            </span>
                                        </div>

                                        {/* Bio / Summary */}
                                        {exp.bio && (
                                            <p className="text-xs text-gray-600 mt-3 line-clamp-2 leading-relaxed">
                                                {exp.bio}
                                            </p>
                                        )}

                                        {/* Expertise badges */}
                                        <div className="mt-3 flex flex-wrap gap-1.5">
                                            {Array.isArray(exp.expertise) &&
                                                exp.expertise.map((ex, idx) => (
                                                    <span
                                                        key={idx}
                                                        className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200/60"
                                                    >
                                                        {typeof ex === "string" ? ex : ex.name || "Specialist"}
                                                    </span>
                                                ))}
                                        </div>
                                    </div>

                                    <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-xs">
                                        <span className="text-gray-500 font-mono text-[11px]">
                                            UID: {exp.userId ? `${exp.userId.slice(0, 8)}…` : exp.id.slice(0, 8)}
                                        </span>
                                        <button
                                            onClick={() => navigate(`/verify`)}
                                            className="text-xs font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer"
                                        >
                                            View Verification Dossier →
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}

            {/* TAB 3: CATEGORY RATES & CURFEW POLICY SETTINGS */}
            {activeTab === "settings" && (
                <div className="space-y-6">
                    {/* Platform Automated Rules Overview Card */}
                    <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-md">
                        <div className="flex items-center gap-2 mb-2">
                            <Sliders className="w-5 h-5 text-indigo-400" />
                            <h2 className="text-lg sm:text-xl font-black">
                                Platform Consultation Rules & Policies
                            </h2>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
                            These automated business rules run server-side across all field expert consultations.
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
                            <div className="bg-white/10 rounded-2xl p-4 border border-white/10 backdrop-blur-xs">
                                <div className="text-amber-400 font-black text-sm mb-1">
                                    10-Minute No-Show
                                </div>
                                <p className="text-xs text-slate-300 leading-normal">
                                    If either party is over 10m late to an online session without joining, the waiting participant can claim automated resolution (100% refund to client or 100% net earnings to expert).
                                </p>
                            </div>

                            <div className="bg-white/10 rounded-2xl p-4 border border-white/10 backdrop-blur-xs">
                                <div className="text-indigo-400 font-black text-sm mb-1">
                                    15-Minute Late Arrival
                                </div>
                                <p className="text-xs text-slate-300 leading-normal">
                                    If an expert joins 15+ minutes late, the client is granted a choice: extend session for full delivery, or end on schedule with a 25% refund credited upon completion.
                                </p>
                            </div>

                            <div className="bg-white/10 rounded-2xl p-4 border border-white/10 backdrop-blur-xs">
                                <div className="text-blue-400 font-black text-sm mb-1">
                                    10:00 PM Physical Curfew
                                </div>
                                <p className="text-xs text-slate-300 leading-normal">
                                    Strict safety curfew enforced: in-person physical consultations cannot start later than 10:00 PM (WAT). Online video consultations are exempt.
                                </p>
                            </div>

                            <div className="bg-white/10 rounded-2xl p-4 border border-white/10 backdrop-blur-xs">
                                <div className="text-emerald-400 font-black text-sm mb-1">
                                    En-Route Trip Guarantee
                                </div>
                                <p className="text-xs text-slate-300 leading-normal">
                                    If a client cancels a physical meetup while the expert is en route, the guaranteed travel allowance is released to the specialist, and remainder is refunded to the client.
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Category Hourly Consultation Rates Table */}
                    <div className="bg-white border border-gray-200/90 rounded-2xl p-6 shadow-xs space-y-4">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="font-black text-gray-900 text-base">
                                    Category Hourly Consultation Rates
                                </h3>
                                <p className="text-xs text-gray-500 mt-0.5">
                                    The base rate charged per hour (excluding 7.5% VAT) when clients book a field expert in this category.
                                </p>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                                        <th className="py-3 px-4">Service Category</th>
                                        <th className="py-3 px-4">Description</th>
                                        <th className="py-3 px-4">Current Hourly Rate</th>
                                        <th className="py-3 px-4 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 text-xs">
                                    {loadingServices ? (
                                        <tr>
                                            <td colSpan={4} className="py-8 text-center text-gray-400">
                                                Loading service categories...
                                            </td>
                                        </tr>
                                    ) : services.length === 0 ? (
                                        <tr>
                                            <td colSpan={4} className="py-8 text-center text-gray-400">
                                                No service categories found in services-catalog.
                                            </td>
                                        </tr>
                                    ) : (
                                        services.map((svc) => {
                                            const isEditing = editingServiceId === svc.id;
                                            const currentRate = svc.consultationRatePerHour || 5000;

                                            return (
                                                <tr key={svc.id} className="hover:bg-gray-50/70">
                                                    <td className="py-3 px-4 font-bold text-gray-900">
                                                        {svc.serviceName || "Unnamed Category"}
                                                    </td>
                                                    <td className="py-3 px-4 text-gray-500 max-w-xs truncate">
                                                        {svc.description || "—"}
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        {isEditing ? (
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="font-bold text-gray-500">₦</span>
                                                                <input
                                                                    type="number"
                                                                    value={editingRate}
                                                                    onChange={(e) => setEditingRate(e.target.value)}
                                                                    className="w-28 px-2 py-1 border border-indigo-400 rounded-lg text-xs font-bold focus:outline-none"
                                                                    placeholder="e.g. 5000"
                                                                />
                                                                <span className="text-gray-400 text-[11px]">/ hr</span>
                                                            </div>
                                                        ) : (
                                                            <span className="font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-md">
                                                                ₦{Number(currentRate).toLocaleString("en-NG")} / hr
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-4 text-right">
                                                        {isEditing ? (
                                                            <div className="flex items-center justify-end gap-1.5">
                                                                <button
                                                                    onClick={() => handleSaveRate(svc.id)}
                                                                    disabled={savingRate}
                                                                    className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer shadow-2xs"
                                                                    title="Save rate"
                                                                >
                                                                    <Check className="w-3.5 h-3.5" />
                                                                </button>
                                                                <button
                                                                    onClick={() => setEditingServiceId(null)}
                                                                    className="p-1.5 rounded-lg bg-gray-200 text-gray-700 hover:bg-gray-300 cursor-pointer"
                                                                    title="Cancel"
                                                                >
                                                                    <X className="w-3.5 h-3.5" />
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <button
                                                                onClick={() => {
                                                                    setEditingServiceId(svc.id);
                                                                    setEditingRate(String(currentRate));
                                                                }}
                                                                className="inline-flex items-center gap-1 text-xs font-bold text-gray-700 hover:text-indigo-600 cursor-pointer p-1"
                                                            >
                                                                <Edit3 className="w-3.5 h-3.5" />
                                                                <span>Change Rate</span>
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
