import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc } from "firebase/firestore";
import { Users } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../config/firebase";

// Team buying, "Team up" (spec 0009). Sellers set a team price in the provider
// app; teams that don't fill in the window are refunded automatically by
// expireTeamBuys. The backend (functions/src/payments/team-buys.ts) reads these
// from platform_settings/team_buys and falls back to its default for anything
// outside the ranges below, so keep the two in step.

const DEFAULTS = { enabled: true, maxTeamSize: 3, minDiscountPercent: 10, windowHours: 24 };
const FIELDS = [
    ["maxTeamSize", "Biggest team a seller can ask for", 2, 10],
    ["minDiscountPercent", "Smallest team discount (%)", 1, 90],
    ["windowHours", "Hours a team has to fill", 1, 72],
];
const inputClass = "px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-400";
const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString("en-NG")}`;
const STATUS_STYLE = { forming: "text-violet-700", complete: "text-emerald-700", failing: "text-amber-700", failed: "text-gray-500" };

export default function TeamBuysAdminPanel() {
    const [settings, setSettings] = useState(DEFAULTS);
    const [teams, setTeams] = useState([]);

    useEffect(() => {
        Promise.all([
            getDoc(doc(db, "platform_settings", "team_buys")),
            getDocs(query(collection(db, "group_buys"), orderBy("createdAt", "desc"), limit(100))),
        ])
            .then(([settingsSnap, teamSnap]) => {
                setSettings((s) => ({ ...s, ...(settingsSnap.data() || {}) }));
                setTeams(teamSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
            })
            .catch((err) => {
                console.error("Error loading team buys:", err);
                toast.error("Failed to load team buys");
            });
    }, []);

    const save = async () => {
        const values = {};
        for (const [key, label, min, max] of FIELDS) {
            const n = Number(settings[key]);
            if (!Number.isInteger(n) || n < min || n > max) {
                toast.error(`${label}: a whole number from ${min} to ${max}`);
                return;
            }
            values[key] = n;
        }
        try {
            await setDoc(doc(db, "platform_settings", "team_buys"), { ...values, enabled: !!settings.enabled, updatedAt: serverTimestamp() }, { merge: true });
            toast.success("Team settings saved. They apply within a minute.");
        } catch (err) {
            console.error("Error saving team settings:", err);
            toast.error("Failed to save the settings");
        }
    };

    const counts = teams.reduce((c, t) => ({ ...c, [t.status]: (c[t.status] || 0) + 1 }), {});
    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="p-5 rounded-2xl bg-white border border-gray-200 space-y-3">
                <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-violet-600" />
                    <p className="text-sm font-black text-gray-900">Team buying rules</p>
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-gray-900 cursor-pointer">
                    <input type="checkbox" checked={!!settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} className="accent-amber-500" />
                    Buyers can start teams
                </label>
                {FIELDS.map(([key, label, min, max]) => (
                    <label key={key} className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                        {label}
                        <input type="number" min={min} max={max} value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} w-20`} />
                    </label>
                ))}
                <p className="text-[11px] text-gray-500">Teams already forming keep their window and price. Unfilled teams are refunded the way each member paid (card through Paystack, or wallet).</p>
                <button onClick={save} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer">Save settings</button>
            </div>

            <div className="lg:col-span-2 p-5 rounded-2xl bg-white border border-gray-200 space-y-3">
                <div className="flex items-center justify-between">
                    <p className="text-sm font-black text-gray-900">Recent teams</p>
                    <p className="text-[11px] text-gray-500">
                        {counts.forming || 0} forming · {counts.complete || 0} full · {(counts.failed || 0) + (counts.failing || 0)} didn&apos;t fill
                    </p>
                </div>
                {teams.length === 0 ? (
                    <p className="text-[11px] text-gray-500">No teams yet.</p>
                ) : (
                    <div className="divide-y divide-gray-100">
                        {teams.map((t) => (
                            <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-[11px]">
                                <div className="min-w-0">
                                    <p className="font-bold text-gray-900 truncate">{t.productTitle} <span className="font-normal text-gray-500">· started by {t.leaderName}</span></p>
                                    <p className="text-gray-600">
                                        {naira(t.teamPrice)} <span className="line-through text-gray-400">{naira(t.regularPrice)}</span> · {t.paid}/{t.size} paid ·
                                        ends {t.expiresAt?.toDate?.().toLocaleString("en-NG")}
                                    </p>
                                </div>
                                <span className={`shrink-0 font-bold capitalize ${STATUS_STYLE[t.status] || ""}`}>{t.status}</span>
                            </div>
                        ))}
                    </div>
                )}
                {(counts.failing || 0) > 0 && (
                    <p className="text-[11px] text-amber-700">A team marked “failing” is still being refunded; it is retried every 5 minutes.</p>
                )}
            </div>
        </div>
    );
}
