import { useEffect, useState } from "react";
import { collection, doc, getCountFromServer, getDoc, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { Gift, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../config/firebase";

// Invite-a-friend rewards (spec 0009). The backend (functions/src/referrals.ts)
// reads platform_settings/referrals and falls back to its default for anything
// outside the ranges below, so keep the two in step. Nothing pays until "On".

const DEFAULTS = {
    enabled: false,
    friendReward: 500,
    inviterReward: 500,
    minOrderAmount: 5000,
    maxRewardedFriends: 20,
    maxCreditPercent: 50,
    milestones: [{ friends: 3, bonus: 1000 }, { friends: 10, bonus: 5000 }],
};
const FIELDS = [
    ["friendReward", "Credit for the new friend (₦)", 0, 100000],
    ["inviterReward", "Credit for the inviter, per friend (₦)", 0, 100000],
    ["minOrderAmount", "Smallest first order that counts (₦, goods after discounts)", 0, 10000000],
    ["maxRewardedFriends", "Most friends one person is rewarded for", 0, 10000],
    ["maxCreditPercent", "Most of a checkout credit may pay (%)", 0, 100],
];
const inputClass = "px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-400";
const isWhole = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

export default function ReferralsAdminPanel() {
    const [settings, setSettings] = useState(DEFAULTS);
    const [counts, setCounts] = useState(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        getDoc(doc(db, "platform_settings", "referrals"))
            .then((snap) => setSettings((s) => ({ ...s, ...(snap.data() || {}) })))
            .catch((err) => {
                console.error("Error loading referral settings:", err);
                toast.error("Failed to load the invite settings");
            });
        const count = (status) => getCountFromServer(query(collection(db, "referrals"), where("status", "==", status)))
            .then((s) => s.data().count);
        Promise.all([count("signed_up"), count("rewarded"), count("cap_reached")])
            .then(([waiting, rewarded, capped]) => setCounts({ waiting, rewarded, capped }))
            .catch((err) => console.error("Error counting referrals:", err));
    }, []);

    const setMilestone = (i, key, value) => {
        const milestones = settings.milestones.map((m, j) => (j === i ? { ...m, [key]: value } : m));
        setSettings({ ...settings, milestones });
    };

    const save = async () => {
        const values = {};
        for (const [key, label, min, max] of FIELDS) {
            const n = Number(settings[key]);
            if (!isWhole(n, min, max)) {
                toast.error(`${label}: a whole number from ${min.toLocaleString()} to ${max.toLocaleString()}`);
                return;
            }
            values[key] = n;
        }
        const milestones = [];
        for (const m of settings.milestones || []) {
            const friends = Number(m.friends);
            const bonus = Number(m.bonus);
            if (!isWhole(friends, 1, 1000) || !isWhole(bonus, 0, 1000000)) {
                toast.error("Each milestone needs 1 to 1,000 friends and a bonus of ₦0 to ₦1,000,000");
                return;
            }
            milestones.push({ friends, bonus });
        }
        if (new Set(milestones.map((m) => m.friends)).size !== milestones.length) {
            toast.error("Two milestones have the same number of friends");
            return;
        }
        if (settings.enabled && !window.confirm(
            `Invite rewards will pay real credit: ₦${values.friendReward.toLocaleString()} to each new friend and ` +
            `₦${values.inviterReward.toLocaleString()} to the inviter, plus milestone bonuses. Save and keep them on?`
        )) return;
        setSaving(true);
        try {
            await setDoc(doc(db, "platform_settings", "referrals"), {
                ...values,
                enabled: !!settings.enabled,
                milestones: milestones.sort((a, b) => a.friends - b.friends),
                updatedAt: serverTimestamp(),
            }, { merge: true });
            toast.success("Invite settings saved. They apply within a minute.");
        } catch (err) {
            console.error("Error saving referral settings:", err);
            toast.error("Failed to save the invite settings");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-white border border-gray-200 space-y-4">
                <div className="flex items-center gap-2">
                    <Gift className="w-4 h-4 text-amber-600" />
                    <p className="text-sm font-black text-gray-900">Invite-a-friend rewards</p>
                </div>
                <p className="text-[11px] text-gray-500">
                    Both people get EazyBuka credit when the friend&apos;s first qualifying order is delivered. Credit is spent at
                    checkout and can never be withdrawn. Buying from the person who invited you doesn&apos;t count.
                </p>
                <label className="flex items-center gap-2 text-xs font-bold text-gray-900 cursor-pointer">
                    <input type="checkbox" checked={!!settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                        className="accent-amber-500" />
                    On: pay rewards
                </label>
                {FIELDS.map(([key, label, min, max]) => (
                    <label key={key} className="flex items-center justify-between gap-3 text-[11px] text-gray-700">
                        {label}
                        <input type="number" min={min} max={max} value={settings[key]}
                            onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} className={`${inputClass} w-28`} />
                    </label>
                ))}

                <div className="space-y-2 pt-2 border-t border-gray-100">
                    <p className="text-xs font-black text-gray-900">Milestone bonuses for the inviter</p>
                    {(settings.milestones || []).map((m, i) => (
                        <div key={i} className="flex items-center gap-2 text-[11px] text-gray-700">
                            <input type="number" min={1} value={m.friends} onChange={(e) => setMilestone(i, "friends", e.target.value)}
                                className={`${inputClass} w-20`} aria-label="Friends" />
                            friends →
                            <input type="number" min={0} value={m.bonus} onChange={(e) => setMilestone(i, "bonus", e.target.value)}
                                className={`${inputClass} w-28`} aria-label="Bonus" />
                            ₦ bonus
                            <button type="button" onClick={() => setSettings({ ...settings, milestones: settings.milestones.filter((_, j) => j !== i) })}
                                className="p-1 text-gray-400 hover:text-red-600 cursor-pointer" title="Remove"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                    ))}
                    <button type="button"
                        onClick={() => setSettings({ ...settings, milestones: [...(settings.milestones || []), { friends: 5, bonus: 2000 }] })}
                        className="flex items-center gap-1 text-[11px] font-bold text-amber-700 cursor-pointer">
                        <Plus className="w-3.5 h-3.5" /> Add milestone
                    </button>
                </div>

                <button onClick={save} disabled={saving}
                    className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer disabled:opacity-60">
                    {saving ? "Saving…" : "Save settings"}
                </button>
            </div>

            <div className="p-5 rounded-2xl bg-white border border-gray-200 space-y-3">
                <p className="text-sm font-black text-gray-900">Invites so far</p>
                {counts ? (
                    <div className="grid grid-cols-3 gap-3 text-center">
                        <div className="p-3 rounded-xl bg-gray-50"><p className="text-xl font-black">{counts.waiting}</p><p className="text-[11px] text-gray-500">Waiting for a first order</p></div>
                        <div className="p-3 rounded-xl bg-emerald-50"><p className="text-xl font-black text-emerald-700">{counts.rewarded}</p><p className="text-[11px] text-gray-500">Rewarded</p></div>
                        <div className="p-3 rounded-xl bg-gray-50"><p className="text-xl font-black">{counts.capped}</p><p className="text-[11px] text-gray-500">Over the inviter&apos;s limit</p></div>
                    </div>
                ) : (
                    <p className="text-[11px] text-gray-500">Loading…</p>
                )}
                <p className="text-[11px] text-gray-500">
                    The credit EazyBuka owes customers is on the ledger as <span className="font-mono">platform:customer_credit</span> (Treasury).
                </p>
            </div>
        </div>
    );
}
