import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { collection, getDocs, query, where, type Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { ArrowLeft, Megaphone, Plus, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import type { Product } from "@easybuka/shared";
import { db, functions } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

// Promoter campaigns (spec 0007 §4.2): outside people share the provider's
// products with their own code and earn a commission on delivered orders.
// Every change goes through a callable that checks the limits; this page only
// reads promo_campaigns, their members and promo_invites.

type CampaignStatus = "draft" | "active" | "paused" | "ended";
type Amount = { type: "percentage" | "fixed" | "none"; value: number; maxAmount: number | null };
type Campaign = {
    id: string;
    title: string;
    status: CampaignStatus;
    joinMode: "open" | "invite_only";
    productScope: { type: "all" } | { type: "products"; productIds: string[] };
    commission: Amount;
    buyerDiscount: Amount;
    minOrderAmount: number;
    endsAt: Timestamp | null;
    budgetCap: number | null;
    afterBudget: "reject" | "discount_only";
    perBuyerLimit?: number | null;
    stats?: { promoters?: number; clicks?: number; orders?: number; revenue?: number; commissionPaid?: number; commissionPending?: number };
};
type Member = {
    promoterId: string; handle: string; displayName: string; code: string; status: "active" | "removed"; joinedVia: string;
    stats?: { clicks?: number; orders?: number; revenue?: number; commissionOwed?: number; commissionPaid?: number };
};
type Invite = { id: string; promoterHandle: string; status: string };

type Form = {
    title: string;
    joinMode: "open" | "invite_only";
    scope: "all" | "products";
    productIds: string[];
    commissionType: "percentage" | "fixed";
    commissionValue: string;
    commissionCap: string;
    discountType: "percentage" | "fixed" | "none";
    discountValue: string;
    discountCap: string;
    minOrderAmount: string;
    endsAt: string;
    budgetCap: string;
    afterBudget: "reject" | "discount_only";
    perBuyerLimit: string;
};

const inputClass = "w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400";
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;
const STATUS_STYLE: Record<CampaignStatus, string> = {
    draft: "bg-slate-100 text-slate-700",
    active: "bg-emerald-50 text-emerald-700",
    paused: "bg-amber-50 text-amber-700",
    ended: "bg-rose-50 text-rose-700",
};
const EMPTY: Form = {
    title: "", joinMode: "invite_only", scope: "all", productIds: [],
    commissionType: "percentage", commissionValue: "10", commissionCap: "",
    discountType: "none", discountValue: "", discountCap: "",
    minOrderAmount: "", endsAt: "", budgetCap: "", afterBudget: "reject", perBuyerLimit: "",
};

const describeAmount = (a: Amount) =>
    a.type === "none" ? "none" :
    a.type === "percentage" ? `${a.value}%${a.maxAmount ? ` (up to ${naira(a.maxAmount)})` : ""}` : naira(a.value);

const callError = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;

function toForm(c: Campaign): Form {
    return {
        title: c.title,
        joinMode: c.joinMode,
        scope: c.productScope.type,
        productIds: c.productScope.type === "products" ? c.productScope.productIds : [],
        commissionType: c.commission.type === "fixed" ? "fixed" : "percentage",
        commissionValue: String(c.commission.value),
        commissionCap: c.commission.maxAmount ? String(c.commission.maxAmount) : "",
        discountType: c.buyerDiscount.type,
        discountValue: c.buyerDiscount.type === "none" ? "" : String(c.buyerDiscount.value),
        discountCap: c.buyerDiscount.maxAmount ? String(c.buyerDiscount.maxAmount) : "",
        minOrderAmount: c.minOrderAmount ? String(c.minOrderAmount) : "",
        endsAt: c.endsAt?.toDate ? c.endsAt.toDate().toISOString().slice(0, 10) : "",
        budgetCap: c.budgetCap ? String(c.budgetCap) : "",
        afterBudget: c.afterBudget || "reject",
        perBuyerLimit: c.perBuyerLimit ? String(c.perBuyerLimit) : "",
    };
}

/**
 * The callable's input. The server re-checks everything, including the
 * limits (commission cap, discount + commission ≤ 90% of the cheapest product).
 */
function toRequest(f: Form, status: CampaignStatus, campaignId: string | null) {
    const num = (s: string) => (s.trim() === "" ? null : Number(s));
    return {
        campaignId,
        status,
        title: f.title.trim(),
        joinMode: f.joinMode,
        productScope: f.scope === "all" ? { type: "all" } : { type: "products", productIds: f.productIds },
        commission: { type: f.commissionType, value: Number(f.commissionValue), maxAmount: f.commissionType === "percentage" ? num(f.commissionCap) : null },
        buyerDiscount: f.discountType === "none" ? { type: "none" } :
            { type: f.discountType, value: Number(f.discountValue), maxAmount: f.discountType === "percentage" ? num(f.discountCap) : null },
        minOrderAmount: num(f.minOrderAmount) ?? 0,
        // The campaign runs through the end of the chosen day.
        endsAt: f.endsAt ? new Date(`${f.endsAt}T23:59:59`).getTime() : null,
        budgetCap: num(f.budgetCap),
        afterBudget: f.afterBudget,
        perBuyerLimit: num(f.perBuyerLimit),
    };
}

export default function ProviderPromotersPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const [campaigns, setCampaigns] = useState<Campaign[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);
    // null = list; "new" or a campaign id = editing
    const [editing, setEditing] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);

    const load = useCallback(async () => {
        if (!user?.uid) return;
        try {
            const [campaignSnap, productSnap] = await Promise.all([
                getDocs(query(collection(db, "promo_campaigns"), where("providerId", "==", user.uid))),
                getDocs(query(collection(db, "products"), where("providerId", "==", user.uid))),
            ]);
            setCampaigns(campaignSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Campaign)
                .sort((a, b) => (a.status === "ended" ? 1 : 0) - (b.status === "ended" ? 1 : 0)));
            setProducts(productSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Product));
        } catch (err) {
            console.error("Error loading campaigns:", err);
            toast.error("Failed to load your promoter campaigns");
        } finally {
            setLoading(false);
        }
    }, [user?.uid]);

    useEffect(() => {
        load();
    }, [load]);

    const setStatus = async (c: Campaign, status: CampaignStatus) => {
        if (status === "ended" && !window.confirm(`End "${c.title}"? Its codes stop working and it can't be restarted.`)) return;
        try {
            await httpsCallable(functions, "upsertPromoCampaign")(toRequest(toForm(c), status, c.id));
            toast.success(status === "active" ? "Campaign is live" : `Campaign ${status}`);
            await load();
        } catch (err) {
            console.error("Error updating campaign:", err);
            toast.error(callError(err, "Failed to update the campaign"));
        }
    };

    if (loading) {
        return (
            <div className="w-full max-w-4xl mx-auto px-4 py-8 space-y-4">
                <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
                <div className="h-64 bg-slate-100 rounded-3xl animate-pulse" />
            </div>
        );
    }

    if (editing) {
        const existing = campaigns.find((c) => c.id === editing) || null;
        return (
            <CampaignEditor
                key={editing}
                campaign={existing}
                products={products}
                onCancel={() => setEditing(null)}
                onSaved={async () => {
                    setEditing(null);
                    await load();
                }}
            />
        );
    }

    return (
        <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            <button onClick={() => navigate("/marketplace/products")} className="flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer">
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Products</span>
            </button>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-black text-gray-950 tracking-tight flex items-center gap-2.5">
                        <Megaphone className="w-7 h-7 text-amber-600" />
                        <span>Promoters</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                        Let approved promoters sell your products with their own code. You pay their commission, and any buyer discount, only on delivered orders.
                    </p>
                </div>
                <Button onClick={() => setEditing("new")} className="bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 font-bold text-xs h-10 rounded-xl">
                    <Plus className="w-4 h-4 mr-1.5" /> New campaign
                </Button>
            </div>

            {campaigns.length === 0 && (
                <div className="p-8 rounded-3xl border border-dashed border-slate-200 text-center text-xs text-gray-500">
                    No campaigns yet. Create one, then invite promoters or open it to all approved promoters.
                </div>
            )}

            <div className="space-y-4">
                {campaigns.map((c) => (
                    <div key={c.id} className="p-5 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <h2 className="font-black text-sm text-gray-900">{c.title}</h2>
                                    <Badge className={`${STATUS_STYLE[c.status]} border-0 text-[10px]`}>{c.status}</Badge>
                                    <Badge variant="outline" className="text-[10px]">{c.joinMode === "open" ? "Open to all promoters" : "Invite only"}</Badge>
                                </div>
                                <p className="text-[11px] text-gray-500">
                                    Commission {describeAmount(c.commission)} · buyer discount {describeAmount(c.buyerDiscount)} ·{" "}
                                    {c.productScope.type === "all" ? "all products" : `${c.productScope.productIds.length} product(s)`}
                                    {c.endsAt?.toDate ? ` · until ${c.endsAt.toDate().toLocaleDateString("en-NG")}` : ""}
                                    {c.budgetCap ? ` · budget ${naira(c.budgetCap)}` : ""}
                                </p>
                                <p className="text-[11px] text-gray-500">
                                    {c.stats?.promoters || 0} promoter(s) · {c.stats?.clicks || 0} click(s) · {c.stats?.orders || 0} order(s) · sales {naira(c.stats?.revenue || 0)} ·
                                    commission owed {naira(c.stats?.commissionPending || 0)} · paid {naira(c.stats?.commissionPaid || 0)}
                                </p>
                            </div>
                            {c.status !== "ended" && (
                                <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                                    <button onClick={() => setEditing(c.id)} className="text-amber-700 cursor-pointer">Edit</button>
                                    {c.status !== "active" && <button onClick={() => setStatus(c, "active")} className="text-emerald-700 cursor-pointer">{c.status === "draft" ? "Start" : "Resume"}</button>}
                                    {c.status === "active" && <button onClick={() => setStatus(c, "paused")} className="text-gray-700 cursor-pointer">Pause</button>}
                                    <button onClick={() => setStatus(c, "ended")} className="text-rose-600 cursor-pointer">End</button>
                                </div>
                            )}
                        </div>
                        <button onClick={() => setOpenId(openId === c.id ? null : c.id)} className="flex items-center gap-1.5 text-xs font-bold text-gray-700 cursor-pointer">
                            <Users className="w-3.5 h-3.5" /> {openId === c.id ? "Hide promoters" : "Promoters and invites"}
                        </button>
                        {openId === c.id && <CampaignPromoters campaign={c} providerId={user?.uid || ""} onChanged={load} />}
                    </div>
                ))}
            </div>
        </div>
    );
}

function CampaignPromoters({ campaign, providerId, onChanged }: { campaign: Campaign; providerId: string; onChanged: () => Promise<void> }) {
    const [members, setMembers] = useState<Member[]>([]);
    const [invites, setInvites] = useState<Invite[]>([]);
    const [who, setWho] = useState("");
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try {
            const [memberSnap, inviteSnap] = await Promise.all([
                getDocs(collection(db, "promo_campaigns", campaign.id, "members")),
                getDocs(query(collection(db, "promo_invites"), where("providerId", "==", providerId), where("campaignId", "==", campaign.id))),
            ]);
            setMembers(memberSnap.docs.map((d) => d.data() as Member));
            setInvites(inviteSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Invite).filter((i) => i.status === "pending"));
        } catch (err) {
            console.error("Error loading campaign promoters:", err);
            toast.error("Failed to load promoters");
        }
    }, [campaign.id, providerId]);

    useEffect(() => {
        load();
    }, [load]);

    const handleInvite = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!who.trim()) return;
        setBusy(true);
        try {
            const res = await httpsCallable<{ campaignId: string; promoter: string }, { handle: string }>(functions, "invitePromoter")({ campaignId: campaign.id, promoter: who.trim() });
            toast.success(`Invite sent to ${res.data.handle}`);
            setWho("");
            await load();
        } catch (err) {
            console.error("Error inviting promoter:", err);
            toast.error(callError(err, "Failed to send the invite"));
        } finally {
            setBusy(false);
        }
    };

    const handleRemove = async (m: Member) => {
        if (!window.confirm(`Remove ${m.handle}? Their code ${m.code} stops working straight away.`)) return;
        try {
            await httpsCallable(functions, "removePromoterFromCampaign")({ campaignId: campaign.id, promoterId: m.promoterId });
            toast.success(`${m.handle} removed`);
            await load();
            await onChanged();
        } catch (err) {
            console.error("Error removing promoter:", err);
            toast.error(callError(err, "Failed to remove the promoter"));
        }
    };

    return (
        <div className="space-y-3 pt-2 border-t border-slate-100">
            {campaign.status !== "ended" && (
                <form onSubmit={handleInvite} className="flex gap-2">
                    <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="Promoter handle, email or phone" className={inputClass} />
                    <Button type="submit" disabled={busy || !who.trim()} variant="outline" className="text-xs font-bold h-9 rounded-xl shrink-0">
                        <UserPlus className="w-3.5 h-3.5 mr-1" /> Invite
                    </Button>
                </form>
            )}
            <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl">
                {members.length === 0 && invites.length === 0 && <p className="px-3 py-2.5 text-xs text-gray-500">No promoters yet.</p>}
                {members.map((m) => (
                    <div key={m.promoterId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div>
                            <span className="font-black font-mono text-gray-900">{m.code}</span>
                            <span className="text-gray-600"> · {m.displayName || m.handle}</span>
                            {m.status === "removed" && <span className="ml-2 text-[10px] font-bold text-rose-600">REMOVED</span>}
                            <p className="text-[11px] text-gray-500">
                                {m.stats?.clicks || 0} click(s) · {m.stats?.orders || 0} order(s) · sales {naira(m.stats?.revenue || 0)} ·
                                commission owed {naira(m.stats?.commissionOwed || 0)} · paid {naira(m.stats?.commissionPaid || 0)}
                            </p>
                        </div>
                        {m.status === "active" && campaign.status !== "ended" && (
                            <button onClick={() => handleRemove(m)} className="text-xs font-bold text-rose-600 cursor-pointer">Remove</button>
                        )}
                    </div>
                ))}
                {invites.map((i) => (
                    <div key={i.id} className="px-3 py-2 text-xs text-gray-500">
                        <span className="font-mono font-bold">{i.promoterHandle}</span> · invite waiting for a reply
                    </div>
                ))}
            </div>
        </div>
    );
}

function CampaignEditor({ campaign, products, onCancel, onSaved }: {
    campaign: Campaign | null;
    products: Product[];
    onCancel: () => void;
    onSaved: () => Promise<void>;
}) {
    const [form, setForm] = useState<Form>(campaign ? toForm(campaign) : EMPTY);
    const [saving, setSaving] = useState(false);
    // Shown under the field it's about (UI-04), and cleared as soon as that field changes.
    const [errors, setErrors] = useState<{ title?: string; productIds?: string }>({});
    const set = (patch: Partial<Form>) => {
        setForm({ ...form, ...patch });
        if ("title" in patch) setErrors((e) => ({ ...e, title: undefined }));
        if ("productIds" in patch || "scope" in patch) setErrors((e) => ({ ...e, productIds: undefined }));
    };
    const onSale = products.filter((p) => !["draft", "suspended", "archived"].includes(String(p.status)));

    const save = async (status: CampaignStatus) => {
        const problems: typeof errors = {};
        if (form.title.trim().length < 3) problems.title = "Give the campaign a title (at least 3 characters).";
        if (form.scope === "products" && form.productIds.length === 0) problems.productIds = "Choose at least one product.";
        if (problems.title || problems.productIds) {
            setErrors(problems);
            document.getElementById(problems.title ? "campaign-title" : "campaign-products")?.focus();
            return;
        }
        setSaving(true);
        try {
            await httpsCallable(functions, "upsertPromoCampaign")(toRequest(form, status, campaign?.id || null));
            toast.success(status === "active" ? "Campaign is live" : "Campaign saved");
            await onSaved();
        } catch (err) {
            console.error("Error saving campaign:", err);
            toast.error(callError(err, "Failed to save the campaign"));
        } finally {
            setSaving(false);
        }
    };

    const toggleProduct = (id: string) =>
        set({ productIds: form.productIds.includes(id) ? form.productIds.filter((p) => p !== id) : [...form.productIds, id] });

    return (
        <div className="w-full max-w-3xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-5">
            <button onClick={onCancel} className="flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer">
                <ArrowLeft className="w-4 h-4" />
                <span>Back to campaigns</span>
            </button>
            <h1 className="text-xl font-black text-gray-950">{campaign ? "Edit campaign" : "New campaign"}</h1>

            <div className="p-5 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-4">
                <Field label="Title (promoters see this)">
                    <input id="campaign-title" value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={60} placeholder="e.g. Festive sale" aria-invalid={!!errors.title} aria-describedby={errors.title ? "campaign-title-error" : undefined} className={`${inputClass} ${errors.title ? "border-red-400" : ""}`} />
                    {errors.title && <p id="campaign-title-error" className="mt-1 text-[11px] font-semibold text-red-600">{errors.title}</p>}
                </Field>

                <Field label="Who can join">
                    <select value={form.joinMode} onChange={(e) => set({ joinMode: e.target.value as Form["joinMode"] })} className={`${inputClass} cursor-pointer`}>
                        <option value="invite_only">Only promoters I invite</option>
                        <option value="open">Any approved promoter</option>
                    </select>
                </Field>

                <Field label="Products">
                    <select value={form.scope} onChange={(e) => set({ scope: e.target.value as Form["scope"] })} className={`${inputClass} cursor-pointer`}>
                        <option value="all">All my products</option>
                        <option value="products">Only the ones I choose</option>
                    </select>
                    {form.scope === "products" && (
                        <div id="campaign-products" tabIndex={-1} className={`mt-2 max-h-48 overflow-y-auto space-y-1 p-2 rounded-xl border ${errors.productIds ? "border-red-400" : "border-slate-200"}`}>
                            {onSale.length === 0 && <p className="text-xs text-gray-500">You have no products on sale.</p>}
                            {onSale.map((p) => (
                                <label key={p.id} className="flex items-center gap-2 text-xs cursor-pointer">
                                    <input type="checkbox" checked={form.productIds.includes(p.id)} onChange={() => toggleProduct(p.id)} className="accent-amber-500" />
                                    <span className="flex-1">{p.title}</span>
                                    <span className="text-gray-500">{naira(Number(p.price) || 0)}</span>
                                </label>
                            ))}
                        </div>
                    )}
                    {errors.productIds && <p className="mt-1 text-[11px] font-semibold text-red-600">{errors.productIds}</p>}
                </Field>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="Promoter commission">
                        <select value={form.commissionType} onChange={(e) => set({ commissionType: e.target.value as Form["commissionType"] })} className={`${inputClass} cursor-pointer`}>
                            <option value="percentage">Percentage of the sale</option>
                            <option value="fixed">Fixed amount per order (₦)</option>
                        </select>
                    </Field>
                    <Field label={form.commissionType === "percentage" ? "Percent" : "Amount (₦)"}>
                        <input type="number" min={1} value={form.commissionValue} onChange={(e) => set({ commissionValue: e.target.value })} className={inputClass} />
                    </Field>
                    {form.commissionType === "percentage" && (
                        <Field label="Cap per order (₦, optional)">
                            <input type="number" min={0} value={form.commissionCap} onChange={(e) => set({ commissionCap: e.target.value })} placeholder="No cap" className={inputClass} />
                        </Field>
                    )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="Buyer discount">
                        <select value={form.discountType} onChange={(e) => set({ discountType: e.target.value as Form["discountType"] })} className={`${inputClass} cursor-pointer`}>
                            <option value="none">No discount</option>
                            <option value="percentage">Percentage off</option>
                            <option value="fixed">Fixed amount off (₦)</option>
                        </select>
                    </Field>
                    {form.discountType !== "none" && (
                        <Field label={form.discountType === "percentage" ? "Percent off" : "Amount off (₦)"}>
                            <input type="number" min={1} value={form.discountValue} onChange={(e) => set({ discountValue: e.target.value })} className={inputClass} />
                        </Field>
                    )}
                    {form.discountType === "percentage" && (
                        <Field label="Max discount (₦, optional)">
                            <input type="number" min={0} value={form.discountCap} onChange={(e) => set({ discountCap: e.target.value })} placeholder="No cap" className={inputClass} />
                        </Field>
                    )}
                </div>
                <p className="text-[11px] text-gray-500">
                    Commission is worked out after the buyer&apos;s discount and never on delivery. Both come out of your payout, so together they must stay under 90% of your cheapest product in the campaign.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Minimum order (₦, optional)">
                        <input type="number" min={0} value={form.minOrderAmount} onChange={(e) => set({ minOrderAmount: e.target.value })} placeholder="None" className={inputClass} />
                    </Field>
                    <Field label="Last day (optional)">
                        <input type="date" value={form.endsAt} onChange={(e) => set({ endsAt: e.target.value })} className={inputClass} />
                    </Field>
                    <Field label="Orders per buyer (optional)">
                        <input type="number" min={1} value={form.perBuyerLimit} onChange={(e) => set({ perBuyerLimit: e.target.value })} placeholder="No limit" className={inputClass} />
                    </Field>
                    <Field label="Total commission budget (₦, optional)">
                        <input type="number" min={0} value={form.budgetCap} onChange={(e) => set({ budgetCap: e.target.value })} placeholder="No limit" className={inputClass} />
                    </Field>
                    {form.budgetCap.trim() !== "" && (
                        <Field label="When the budget runs out">
                            <select value={form.afterBudget} onChange={(e) => set({ afterBudget: e.target.value as Form["afterBudget"] })} className={`${inputClass} cursor-pointer`}>
                                <option value="reject">Codes stop working</option>
                                <option value="discount_only">Buyers keep the discount, no more commission</option>
                            </select>
                        </Field>
                    )}
                </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={onCancel} className="text-xs font-bold rounded-xl">Cancel</Button>
                {(!campaign || campaign.status === "draft") && (
                    <Button variant="outline" disabled={saving} onClick={() => save("draft")} className="text-xs font-bold rounded-xl">Save as draft</Button>
                )}
                <Button disabled={saving} onClick={() => save(campaign && campaign.status !== "draft" ? campaign.status : "active")} className="bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 text-xs font-bold rounded-xl">
                    {saving ? "Saving…" : campaign && campaign.status !== "draft" ? "Save changes" : "Save and start"}
                </Button>
            </div>
        </div>
    );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="space-y-1">
            <label className="text-xs font-bold text-gray-700">{label}</label>
            {children}
        </div>
    );
}
