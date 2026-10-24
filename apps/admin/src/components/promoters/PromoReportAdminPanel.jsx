import { useEffect, useMemo, useState } from "react";
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { BarChart3, Search } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../config/firebase";

// Promoter commission report and controls (spec 0007 §4.6). Commission moves
// through promo_attributions: pending (paid, waiting for delivery) → held
// (48-hour hold) → paid (in the promoter's wallet), or reversed (refunded).
// Admins can also end any campaign, switch off any code, and change the
// promoter settings the backend reads (platform_settings/promoters).

const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString("en-NG")}`;
const STATUSES = ["pending", "held", "paid", "reversed"];
const STATUS_LABEL = { pending: "Owed (not delivered)", held: "On hold (48h)", paid: "Paid", reversed: "Reversed" };
const inputClass = "px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-400";

/**
 * @param {object[]} rows Attributions.
 * @param {string} key "providerId" or "promoterId".
 * @returns {Array<[string, Record<string, number>]>} Commission per status, by key, biggest first.
 */
function totalsBy(rows, key) {
    const map = new Map();
    for (const r of rows) {
        if (!STATUSES.includes(r.status)) continue;
        const t = map.get(r[key]) || { pending: 0, held: 0, paid: 0, reversed: 0 };
        t[r.status] += Number(r.commissionAmount) || 0;
        map.set(r[key], t);
    }
    return [...map.entries()].sort((a, b) => (b[1].pending + b[1].held + b[1].paid) - (a[1].pending + a[1].held + a[1].paid));
}

function Breakdown({ title, rows, names }) {
    return (
        <div className="space-y-1">
            <p className="text-xs font-black text-gray-900">{title}</p>
            <div className="overflow-x-auto border border-gray-100 rounded-xl">
                <table className="w-full text-left text-[11px]">
                    <thead className="bg-gray-50 text-gray-500">
                        <tr>
                            <th className="px-3 py-2">Name</th>
                            {STATUSES.map((s) => <th key={s} className="px-3 py-2 text-right">{STATUS_LABEL[s]}</th>)}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {rows.length === 0 && <tr><td colSpan={5} className="px-3 py-2 text-gray-500">Nothing yet.</td></tr>}
                        {rows.map(([id, t]) => (
                            <tr key={id}>
                                <td className="px-3 py-2 text-gray-900">{names[id] || id}</td>
                                {STATUSES.map((s) => <td key={s} className="px-3 py-2 text-right">{naira(t[s])}</td>)}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

export default function PromoReportAdminPanel() {
    const [attributions, setAttributions] = useState([]);
    const [campaigns, setCampaigns] = useState([]);
    const [promoterNames, setPromoterNames] = useState({});
    const [settings, setSettings] = useState({ maxCommissionPercent: 30, holdHours: 48, minWithdrawal: 1000, attributionWindowDays: 7, autoApprovePromoters: false });
    const [codeQuery, setCodeQuery] = useState("");
    const [foundCode, setFoundCode] = useState(null);

    const load = async () => {
        try {
            const [attrSnap, campaignSnap, promoterSnap, settingsSnap] = await Promise.all([
                getDocs(collection(db, "promo_attributions")),
                getDocs(collection(db, "promo_campaigns")),
                getDocs(collection(db, "promoters")),
                getDoc(doc(db, "platform_settings", "promoters")),
            ]);
            setAttributions(attrSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
            setCampaigns(campaignSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.status === "ended") - (b.status === "ended")));
            setPromoterNames(Object.fromEntries(promoterSnap.docs.map((d) => [d.id, `${d.data().handle} · ${d.data().displayName || ""}`])));
            setSettings((s) => ({ ...s, ...(settingsSnap.data() || {}) }));
        } catch (err) {
            console.error("Error loading promoter report:", err);
            toast.error("Failed to load the promoter report");
        }
    };
    useEffect(() => {
        load();
    }, []);

    const providerNames = useMemo(() => Object.fromEntries(campaigns.map((c) => [c.providerId, c.providerName])), [campaigns]);
    const overall = useMemo(() => {
        const t = { pending: 0, held: 0, paid: 0, reversed: 0 };
        for (const a of attributions) if (STATUSES.includes(a.status)) t[a.status] += Number(a.commissionAmount) || 0;
        return t;
    }, [attributions]);

    const saveSettings = async () => {
        // Same ranges as the backend, which falls back to the default for anything outside them.
        const checks = [
            ["maxCommissionPercent", 1, 50, "The commission limit is a whole percentage from 1 to 50"],
            ["holdHours", 0, 720, "The hold is 0 to 720 whole hours"],
            ["minWithdrawal", 1000, 1000000, "The minimum withdrawal is ₦1,000 to ₦1,000,000"],
            ["attributionWindowDays", 1, 90, "Links are remembered for 1 to 90 days"],
        ];
        const values = {};
        for (const [key, min, max, message] of checks) {
            const n = Number(settings[key]);
            if (!Number.isInteger(n) || n < min || n > max) {
                toast.error(message);
                return;
            }
            values[key] = n;
        }
        try {
            await setDoc(doc(db, "platform_settings", "promoters"), {
                ...values,
                autoApprovePromoters: !!settings.autoApprovePromoters,
                updatedAt: serverTimestamp(),
            }, { merge: true });
            toast.success("Promoter settings saved");
        } catch (err) {
            console.error("Error saving promoter settings:", err);
            toast.error("Failed to save the settings");
        }
    };

    const endCampaign = async (c) => {
        if (!window.confirm(`End "${c.title}" by ${c.providerName}? Its codes stop working at once. Orders already placed keep their commission.`)) return;
        try {
            await updateDoc(doc(db, "promo_campaigns", c.id), { status: "ended", endedAt: serverTimestamp(), endedBy: "admin", updatedAt: serverTimestamp() });
            toast.success("Campaign ended");
            load();
        } catch (err) {
            console.error("Error ending campaign:", err);
            toast.error("Failed to end the campaign");
        }
    };

    const findCode = async (e) => {
        e.preventDefault();
        const code = codeQuery.trim().toUpperCase();
        if (!code) return;
        try {
            const snap = await getDoc(doc(db, "promo_codes", code));
            setFoundCode(snap.exists() ? { id: snap.id, ...snap.data() } : { id: code, missing: true });
        } catch (err) {
            console.error("Error finding code:", err);
            toast.error("Failed to look up the code");
        }
    };

    const toggleCode = async () => {
        try {
            await updateDoc(doc(db, "promo_codes", foundCode.id), { isActive: !foundCode.isActive, updatedAt: serverTimestamp() });
            setFoundCode({ ...foundCode, isActive: !foundCode.isActive });
            toast.success(`${foundCode.id} ${foundCode.isActive ? "switched off" : "switched on"}`);
        } catch (err) {
            console.error("Error updating code:", err);
            toast.error("Failed to update the code");
        }
    };

    return (
        <div className="p-5 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-5">
            <h3 className="font-black text-sm text-gray-900 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-amber-600" />
                Promoter commission
            </h3>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {STATUSES.map((s) => (
                    <div key={s} className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                        <p className="text-[10px] font-bold text-gray-500">{STATUS_LABEL[s]}</p>
                        <p className="text-sm font-black text-gray-900">{naira(overall[s])}</p>
                    </div>
                ))}
            </div>

            <Breakdown title="By provider (who pays)" rows={totalsBy(attributions, "providerId")} names={providerNames} />
            <Breakdown title="By promoter (who earns)" rows={totalsBy(attributions, "promoterId")} names={promoterNames} />

            <div className="space-y-1">
                <p className="text-xs font-black text-gray-900">Campaigns ({campaigns.length})</p>
                <div className="overflow-x-auto border border-gray-100 rounded-xl">
                    <table className="w-full text-left text-[11px]">
                        <thead className="bg-gray-50 text-gray-500">
                            <tr>
                                <th className="px-3 py-2">Campaign</th>
                                <th className="px-3 py-2">Status</th>
                                <th className="px-3 py-2 text-right">Promoters</th>
                                <th className="px-3 py-2 text-right">Clicks</th>
                                <th className="px-3 py-2 text-right">Orders</th>
                                <th className="px-3 py-2 text-right">Sales</th>
                                <th className="px-3 py-2 text-right">Commission owed</th>
                                <th className="px-3 py-2 text-right">Commission paid</th>
                                <th className="px-3 py-2" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {campaigns.map((c) => (
                                <tr key={c.id}>
                                    <td className="px-3 py-2 text-gray-900">{c.title}<span className="text-gray-500"> · {c.providerName}</span></td>
                                    <td className="px-3 py-2">{c.status}</td>
                                    <td className="px-3 py-2 text-right">{c.stats?.promoters || 0}</td>
                                    <td className="px-3 py-2 text-right">{c.stats?.clicks || 0}</td>
                                    <td className="px-3 py-2 text-right">{c.stats?.orders || 0}</td>
                                    <td className="px-3 py-2 text-right">{naira(c.stats?.revenue)}</td>
                                    <td className="px-3 py-2 text-right">{naira(c.stats?.commissionPending)}</td>
                                    <td className="px-3 py-2 text-right">{naira(c.stats?.commissionPaid)}</td>
                                    <td className="px-3 py-2 text-right">
                                        {c.status !== "ended" && <button onClick={() => endCampaign(c)} className="font-bold text-rose-600 cursor-pointer">End</button>}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form onSubmit={findCode} className="space-y-2">
                    <p className="text-xs font-black text-gray-900">Switch a code off</p>
                    <div className="flex gap-2">
                        <input value={codeQuery} onChange={(e) => setCodeQuery(e.target.value.toUpperCase())} placeholder="e.g. TOLU-AMAKA" className={`${inputClass} flex-1 font-mono`} />
                        <button type="submit" className="px-3 rounded-xl border border-gray-200 cursor-pointer" title="Find"><Search className="w-3.5 h-3.5" /></button>
                    </div>
                    {foundCode?.missing && <p className="text-[11px] text-gray-500">No code {foundCode.id}.</p>}
                    {foundCode && !foundCode.missing && (
                        <div className="flex items-center justify-between text-[11px] p-2 rounded-xl bg-gray-50">
                            <span>
                                <span className="font-mono font-bold">{foundCode.id}</span> · {foundCode.kind}
                                {foundCode.promoterId ? ` · ${promoterNames[foundCode.promoterId] || foundCode.promoterId}` : ""} · {foundCode.isActive ? "on" : "off"}
                            </span>
                            <button type="button" onClick={toggleCode} className="font-bold text-amber-700 cursor-pointer">{foundCode.isActive ? "Switch off" : "Switch on"}</button>
                        </div>
                    )}
                </form>

                <div className="space-y-2">
                    <p className="text-xs font-black text-gray-900">Promoter settings</p>
                    <label className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                        Highest commission a campaign may offer (%)
                        <input type="number" min={1} max={50} value={settings.maxCommissionPercent}
                            onChange={(e) => setSettings({ ...settings, maxCommissionPercent: e.target.value })} className={`${inputClass} w-20`} />
                    </label>
                    {[
                        ["holdHours", "Hours a promoter's commission is held after delivery"],
                        ["minWithdrawal", "Smallest promoter withdrawal (₦)"],
                        ["attributionWindowDays", "Days a share link is remembered"],
                    ].map(([key, label]) => (
                        <label key={key} className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                            {label}
                            <input type="number" value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} w-24`} />
                        </label>
                    ))}
                    <label className="flex items-center gap-2 text-[11px] text-gray-700 cursor-pointer">
                        <input type="checkbox" checked={!!settings.autoApprovePromoters}
                            onChange={(e) => setSettings({ ...settings, autoApprovePromoters: e.target.checked })} className="accent-amber-500" />
                        Approve new promoters automatically
                    </label>
                    <button onClick={saveSettings} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer">Save settings</button>
                </div>
            </div>
        </div>
    );
}
