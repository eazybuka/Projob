import { useEffect, useState } from "react";
import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { ExternalLink, Megaphone } from "lucide-react";
import toast from "react-hot-toast";
import { db, functions } from "../../config/firebase";

// Promoter applications and accounts (promoters/{uid}, spec 0007). Promoters
// sell providers' products for a commission. Each one is approved here by
// hand; approving, turning down or suspending goes through setPromoterStatus,
// which notifies the promoter.

const FILTERS = [
    { id: "pending", label: "Waiting for approval" },
    { id: "active", label: "Active" },
    { id: "suspended", label: "Suspended / turned down" },
];
const STATUS_STYLE = {
    pending: "bg-amber-50 text-amber-700",
    active: "bg-emerald-50 text-emerald-700",
    suspended: "bg-rose-50 text-rose-700",
};

export default function PromotersAdminPanel() {
    const [promoters, setPromoters] = useState([]);
    const [filter, setFilter] = useState("pending");
    const [busyId, setBusyId] = useState(null);

    const load = async () => {
        try {
            const snap = await getDocs(query(collection(db, "promoters"), orderBy("createdAt", "desc")));
            setPromoters(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        } catch (err) {
            console.error("Error loading promoters:", err);
            toast.error("Failed to load promoters");
        }
    };
    useEffect(() => {
        load();
    }, []);

    const setStatus = async (p, status) => {
        let reason = "";
        if (status === "suspended") {
            reason = window.prompt(
                p.status === "pending" ? `Why is ${p.displayName}'s application turned down? They will see this.` : `Why is ${p.displayName} suspended? They will see this.`
            )?.trim() || "";
            if (!reason) return;
        }
        setBusyId(p.id);
        try {
            await httpsCallable(functions, "setPromoterStatus")({ promoterId: p.id, status, reason });
            toast.success(status === "active" ? `${p.handle} approved` : `${p.handle} ${p.status === "pending" ? "turned down" : "suspended"}`);
            load();
        } catch (err) {
            console.error("Error updating promoter:", err);
            toast.error(err.message || "Failed to update promoter");
        } finally {
            setBusyId(null);
        }
    };

    const shown = promoters.filter((p) => p.status === filter);
    const count = (status) => promoters.filter((p) => p.status === status).length;

    return (
        <div className="p-5 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-4">
            <h3 className="font-black text-sm text-gray-900 flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-amber-600" />
                Promoters ({promoters.length})
            </h3>
            <p className="text-[11px] text-gray-500">
                Promoters share providers&apos; products for a commission. Check who they are and where they post before approving.
            </p>

            <div className="flex flex-wrap gap-2">
                {FILTERS.map((f) => (
                    <button
                        key={f.id}
                        onClick={() => setFilter(f.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                            filter === f.id ? "bg-amber-400 border-amber-400 text-gray-900" : "bg-white border-gray-200 text-gray-600"
                        }`}
                    >
                        {f.label} ({count(f.id)})
                    </button>
                ))}
            </div>

            <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
                {shown.length === 0 && <p className="px-3 py-3 text-xs text-gray-500">Nobody here.</p>}
                {shown.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5 text-xs">
                        <div className="space-y-0.5">
                            <div>
                                <span className="font-black text-gray-900 font-mono">{p.handle}</span>
                                <span className="text-gray-700"> · {p.displayName}</span>
                                <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] font-bold ${STATUS_STYLE[p.status] || ""}`}>{p.status}</span>
                            </div>
                            <p className="text-[11px] text-gray-500">
                                {[p.email, p.phone].filter(Boolean).join(" · ")}
                                {p.createdAt?.toDate ? ` · applied ${p.createdAt.toDate().toLocaleDateString("en-NG")}` : ""}
                            </p>
                            {p.socials?.length > 0 && (
                                <div className="flex flex-wrap gap-3">
                                    {p.socials.map((s) => (
                                        <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700">
                                            {s.platform} <ExternalLink className="w-3 h-3" />
                                        </a>
                                    ))}
                                </div>
                            )}
                            {p.suspendedReason && <p className="text-[11px] text-rose-600">Reason: {p.suspendedReason}</p>}
                        </div>
                        <div className="flex items-center gap-3">
                            {p.status !== "active" && (
                                <button disabled={busyId === p.id} onClick={() => setStatus(p, "active")} className="text-xs font-bold text-emerald-700 cursor-pointer disabled:opacity-50">
                                    {p.status === "pending" ? "Approve" : "Reinstate"}
                                </button>
                            )}
                            {p.status !== "suspended" && (
                                <button disabled={busyId === p.id} onClick={() => setStatus(p, "suspended")} className="text-xs font-bold text-rose-600 cursor-pointer disabled:opacity-50">
                                    {p.status === "pending" ? "Turn down" : "Suspend"}
                                </button>
                            )}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
