import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, doc, getDoc, getDocs, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { httpsCallable } from "@/lib/callable";
import { Copy, Link2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { db, functions } from "@/config/firebase";
import { PayoutNameNote } from "@/components/payout-name-note";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Promoter } from "./promoter-apply";

// The approved promoter's side of spec 0007 (build step 6). Reads only what
// firestore.rules lets a promoter read: their codes, the campaigns they're in
// or can join, their invites and attributions, and their own wallet. Every
// change goes through a callable.

type Amount = { type: "percentage" | "fixed" | "none"; value: number; maxAmount?: number | null };
type Campaign = {
    id: string;
    title: string;
    providerId: string;
    providerName: string;
    status: string;
    productScope: { type: "all" } | { type: "products"; productIds: string[] };
    commission: Amount;
    buyerDiscount: Amount;
    endsAt?: Timestamp | null;
};
type MyCode = { code: string; campaign: Campaign | null; memberStatus: string; clicks: number; orders: number };
type Invite = { id: string; campaignTitle: string; providerName: string; commission: Amount; buyerDiscount: Amount };
type Attribution = { id: string; code: string; commissionAmount: number; status: string; createdAt?: Timestamp };
type BankAccount = { id: string; bankName: string; bankCode: string; accountNumber: string; accountName: string; isDefault?: boolean };

const naira = (n: number) => `₦${(Number(n) || 0).toLocaleString("en-NG")}`;
const describe = (a: Amount) =>
    !a || a.type === "none" ? "none" :
    a.type === "percentage" ? `${a.value}%${a.maxAmount ? ` (up to ${naira(a.maxAmount)})` : ""}` : naira(a.value);
const callError = (err: unknown, fallback: string) => (err as { message?: string })?.message || fallback;
const STATUS_LABEL: Record<string, string> = {
    awaiting_payment: "Waiting for payment",
    pending: "Waiting for delivery",
    held: "Held 48 hours",
    paid: "Paid to your wallet",
    reversed: "Cancelled",
};
// Used until platform_settings/promoters.minWithdrawal is read.
const DEFAULT_MIN_WITHDRAWAL = 1000;

async function copy(text: string, what: string) {
    try {
        await navigator.clipboard.writeText(text);
        toast.success(`${what} copied`);
    } catch (err) {
        console.error("Clipboard error:", err);
        toast.error(`Couldn't copy. ${what}: ${text}`);
    }
}

export function PromoterDashboard({ uid, promoter }: { uid: string; promoter: Promoter }) {
    const [codes, setCodes] = useState<MyCode[]>([]);
    const [openCampaigns, setOpenCampaigns] = useState<Campaign[]>([]);
    const [invites, setInvites] = useState<Invite[]>([]);
    const [attributions, setAttributions] = useState<Attribution[]>([]);
    const [balance, setBalance] = useState(0);
    const [busy, setBusy] = useState<string | null>(null);

    // Codes and joinable campaigns change only when this promoter acts, so
    // they're reloaded after each action rather than listened to.
    const loadCampaigns = useCallback(async () => {
        try {
            const codeSnap = await getDocs(query(collection(db, "promo_codes"), where("promoterId", "==", uid)));
            const mine = await Promise.all(codeSnap.docs.map(async (d) => {
                const c = d.data();
                const [campaign, member] = await Promise.all([
                    getDoc(doc(db, "promo_campaigns", c.campaignId)),
                    getDoc(doc(db, "promo_campaigns", c.campaignId, "members", uid)),
                ]);
                return {
                    code: d.id,
                    campaign: campaign.exists() ? ({ id: campaign.id, ...campaign.data() } as Campaign) : null,
                    memberStatus: c.isActive ? String(member.data()?.status || "active") : "removed",
                    clicks: Number(member.data()?.stats?.clicks) || 0,
                    orders: Number(member.data()?.stats?.orders) || 0,
                };
            }));
            setCodes(mine);
            const joined = new Set(mine.map((m) => m.campaign?.id));
            const open = await getDocs(query(collection(db, "promo_campaigns"), where("status", "==", "active"), where("joinMode", "==", "open")));
            setOpenCampaigns(open.docs.map((d) => ({ id: d.id, ...d.data() }) as Campaign)
                .filter((c) => c.providerId !== uid && !joined.has(c.id)));
        } catch (err) {
            console.error("Error loading campaigns:", err);
            toast.error("Failed to load your campaigns");
        }
    }, [uid]);

    useEffect(() => {
        loadCampaigns();
    }, [loadCampaigns]);

    useEffect(() => {
        const unsubs = [
            onSnapshot(query(collection(db, "promo_invites"), where("promoterId", "==", uid), where("status", "==", "pending")),
                (snap) => setInvites(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Invite)),
                (err) => console.error("Error loading invites:", err)),
            onSnapshot(query(collection(db, "promo_attributions"), where("promoterId", "==", uid)),
                (snap) => setAttributions(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Attribution)
                    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))),
                (err) => console.error("Error loading earnings:", err)),
            onSnapshot(doc(db, "wallets", uid),
                (snap) => setBalance(Number(snap.data()?.balance) || 0),
                (err) => console.error("Error loading wallet:", err)),
        ];
        return () => unsubs.forEach((u) => u());
    }, [uid]);

    const join = async (c: Campaign) => {
        setBusy(c.id);
        try {
            const res = await httpsCallable<{ campaignId: string }, { code: string }>(functions, "joinPromoCampaign")({ campaignId: c.id });
            toast.success(`You joined "${c.title}". Your code is ${res.data.code}`);
            await loadCampaigns();
        } catch (err) {
            console.error("Error joining campaign:", err);
            toast.error(callError(err, "Couldn't join this campaign"));
        } finally {
            setBusy(null);
        }
    };

    const respond = async (invite: Invite, accept: boolean) => {
        setBusy(invite.id);
        try {
            const res = await httpsCallable<{ inviteId: string; accept: boolean }, { code: string | null }>(functions, "respondPromoInvite")({ inviteId: invite.id, accept });
            toast.success(accept ? `Invite accepted. Your code is ${res.data.code}` : "Invite declined");
            if (accept) await loadCampaigns();
        } catch (err) {
            console.error("Error answering invite:", err);
            toast.error(callError(err, "Couldn't answer this invite"));
        } finally {
            setBusy(null);
        }
    };

    const stats = promoter.stats || {};
    const shareBase = `${window.location.origin}/marketplace`;

    return (
        <Tabs defaultValue="overview" className="w-full">
            <TabsList className="w-full justify-start overflow-x-auto scrollbar-hide bg-transparent p-0 h-auto gap-2 mb-4">
                {[
                    ["overview", "Overview"],
                    ["codes", `My codes (${codes.length})`],
                    ["invites", `Invites${invites.length ? ` (${invites.length})` : ""}`],
                    ["find", "Find campaigns"],
                    ["earnings", "Earnings"],
                    ["withdraw", "Withdraw"],
                ].map(([value, label]) => (
                    <TabsTrigger key={value} value={value}
                        className="data-[state=active]:bg-[#FFDB58] data-[state=active]:text-gray-950 font-semibold text-gray-600 rounded-lg px-3 py-2 text-xs border border-transparent">
                        {label}
                    </TabsTrigger>
                ))}
            </TabsList>

            <TabsContent value="overview">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    <Stat label="Link clicks" value={String(stats.clicks || 0)} hint="People who opened your links" />
                    <Stat label="Earned" value={naira(stats.earned || 0)} hint="Paid into your wallet" />
                    <Stat label="On hold" value={naira(stats.pending || 0)} hint="Waiting for delivery or the 48-hour hold" />
                    <Stat label="Orders" value={String(stats.orders || 0)} hint={`${stats.deliveredOrders || 0} delivered`} />
                    <Stat label="Wallet balance" value={naira(balance)} />
                </div>
                <p className="text-xs text-gray-500 mt-4">
                    Share your code or link. When a buyer uses it and their order is delivered, your commission is held for 48 hours and then paid into your wallet.
                    Your handle is <span className="font-mono font-bold">{promoter.handle}</span>.
                </p>
            </TabsContent>

            <TabsContent value="codes" className="space-y-3">
                {codes.length === 0 && <Empty>No codes yet. Join a campaign under &ldquo;Find campaigns&rdquo; or accept an invite.</Empty>}
                {codes.map(({ code, campaign, memberStatus, clicks, orders }) => {
                    const live = memberStatus === "active" && campaign?.status === "active";
                    const productLinks = campaign?.productScope.type === "products" ? campaign.productScope.productIds : [];
                    return (
                        <Card key={code}>
                            <CardContent className="p-4 space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono font-black text-gray-900">{code}</span>
                                    <Badge variant="outline" className="text-[10px]">
                                        {memberStatus === "removed" ? "Removed by the provider" : live ? "Working" : `Campaign ${campaign?.status || "unavailable"}`}
                                    </Badge>
                                    <span className="text-[11px] text-gray-500">{clicks} link click(s) · {orders} order(s)</span>
                                </div>
                                {campaign && (
                                    <p className="text-xs text-gray-600">
                                        {campaign.title} · {campaign.providerName} · you earn {describe(campaign.commission)} · buyers get {describe(campaign.buyerDiscount)} off
                                        {campaign.endsAt?.toDate ? ` · until ${campaign.endsAt.toDate().toLocaleDateString("en-NG")}` : ""}
                                    </p>
                                )}
                                {live && (
                                    <div className="flex flex-wrap gap-2">
                                        <Button size="sm" variant="outline" className="text-xs h-8" onClick={() => copy(code, "Code")}>
                                            <Copy className="w-3.5 h-3.5 mr-1" /> Copy code
                                        </Button>
                                        <Button size="sm" variant="outline" className="text-xs h-8" onClick={() => copy(`${shareBase}?ref=${code}`, "Link")}>
                                            <Link2 className="w-3.5 h-3.5 mr-1" /> Copy shop link
                                        </Button>
                                        {productLinks.map((id, i) => (
                                            <Button key={id} size="sm" variant="ghost" className="text-xs h-8" onClick={() => copy(`${shareBase}/product/${id}?ref=${code}`, "Product link")}>
                                                Product {i + 1} link
                                            </Button>
                                        ))}
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    );
                })}
            </TabsContent>

            <TabsContent value="invites" className="space-y-3">
                {invites.length === 0 && <Empty>No invites waiting.</Empty>}
                {invites.map((i) => (
                    <Card key={i.id}>
                        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <p className="font-bold text-sm text-gray-900">{i.campaignTitle}</p>
                                <p className="text-xs text-gray-600">{i.providerName} · you earn {describe(i.commission)} · buyers get {describe(i.buyerDiscount)} off</p>
                            </div>
                            <div className="flex gap-2">
                                <Button size="sm" disabled={busy === i.id} onClick={() => respond(i, true)} className="bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 text-xs font-bold">Accept</Button>
                                <Button size="sm" variant="outline" disabled={busy === i.id} onClick={() => respond(i, false)} className="text-xs">Decline</Button>
                            </div>
                        </CardContent>
                    </Card>
                ))}
            </TabsContent>

            <TabsContent value="find" className="space-y-3">
                {openCampaigns.length === 0 && <Empty>No open campaigns to join right now.</Empty>}
                {openCampaigns.map((c) => (
                    <Card key={c.id}>
                        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <p className="font-bold text-sm text-gray-900">{c.title}</p>
                                <p className="text-xs text-gray-600">
                                    {c.providerName} · you earn {describe(c.commission)} · buyers get {describe(c.buyerDiscount)} off ·{" "}
                                    {c.productScope.type === "all" ? "all their products" : `${c.productScope.productIds.length} product(s)`}
                                </p>
                            </div>
                            <Button size="sm" disabled={busy === c.id} onClick={() => join(c)} className="bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 text-xs font-bold">Join</Button>
                        </CardContent>
                    </Card>
                ))}
            </TabsContent>

            <TabsContent value="earnings">
                {attributions.length === 0 ? <Empty>No orders with your codes yet.</Empty> : (
                    <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl bg-white">
                        {attributions.map((a) => (
                            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                                <div>
                                    <span className="font-mono font-bold text-gray-900">{a.code}</span>
                                    <span className="text-gray-500"> · {a.createdAt?.toDate ? a.createdAt.toDate().toLocaleDateString("en-NG") : ""}</span>
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className="text-gray-600">{STATUS_LABEL[a.status] || a.status}</span>
                                    <span className={`font-bold ${a.status === "reversed" ? "text-gray-400 line-through" : "text-gray-900"}`}>{naira(a.commissionAmount)}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </TabsContent>

            <TabsContent value="withdraw">
                <WithdrawCommission uid={uid} earned={Number(stats.earned) || 0} balance={balance} />
            </TabsContent>
        </Tabs>
    );
}

function WithdrawCommission({ uid, earned, balance }: { uid: string; earned: number; balance: number }) {
    const [banks, setBanks] = useState<BankAccount[]>([]);
    const [withdrawn, setWithdrawn] = useState(0);
    const [bankId, setBankId] = useState("");
    const [amount, setAmount] = useState("");
    const [sending, setSending] = useState(false);
    const [minWithdrawal, setMinWithdrawal] = useState(DEFAULT_MIN_WITHDRAWAL);

    const load = useCallback(async () => {
        try {
            const [bankSnap, withdrawalSnap, settingsSnap] = await Promise.all([
                getDocs(collection(db, "wallets", uid, "bankAccounts")),
                getDocs(collection(db, "wallets", uid, "withdrawal")),
                getDoc(doc(db, "platform_settings", "promoters")),
            ]);
            const min = Number(settingsSnap.data()?.minWithdrawal);
            setMinWithdrawal(Number.isInteger(min) && min >= DEFAULT_MIN_WITHDRAWAL ? min : DEFAULT_MIN_WITHDRAWAL);
            const list = bankSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as BankAccount);
            setBanks(list);
            setBankId((current) => current || list.find((b) => b.isDefault)?.id || list[0]?.id || "");
            // Same rule as requestWithdrawal: rejected or failed withdrawals don't count.
            setWithdrawn(withdrawalSnap.docs
                .filter((d) => !["rejected", "failed", "reversed"].includes(d.data().status))
                .reduce((sum, d) => sum + (Number(d.data().amount) || 0), 0));
        } catch (err) {
            console.error("Error loading bank accounts:", err);
            toast.error("Failed to load your bank accounts");
        }
    }, [uid]);

    useEffect(() => {
        load();
    }, [load]);

    // The server has the final say (providers aren't limited to commission).
    const withdrawable = Math.max(0, Math.min(earned - withdrawn, balance));

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        const n = Number(amount);
        const bank = banks.find((b) => b.id === bankId);
        if (!Number.isInteger(n) || n < minWithdrawal) {
            toast.error(`Withdraw at least ${naira(minWithdrawal)}, in whole naira`);
            return;
        }
        if (!bank) {
            toast.error("Choose a bank account");
            return;
        }
        setSending(true);
        try {
            const res = await httpsCallable<
                { amount: number; bankDetails: Omit<BankAccount, "id" | "isDefault"> },
                { message: string }
            >(functions, "requestWithdrawal")({
                amount: n,
                bankDetails: { bankName: bank.bankName, bankCode: bank.bankCode, accountNumber: bank.accountNumber, accountName: bank.accountName },
            });
            toast.success(res.data.message || "Withdrawal requested");
            setAmount("");
            await load();
        } catch (err) {
            console.error("Error requesting withdrawal:", err);
            toast.error(callError(err, "Couldn't request the withdrawal"));
        } finally {
            setSending(false);
        }
    };

    return (
        <Card className="max-w-xl">
            <CardContent className="p-5 space-y-4">
                <div className="flex items-center gap-3">
                    <Wallet className="h-5 w-5 text-amber-600" />
                    <div>
                        <p className="font-bold text-sm text-gray-900">You can withdraw up to {naira(withdrawable)}</p>
                        <p className="text-xs text-gray-500">The commission you&apos;ve earned and not yet withdrawn. Money you added to your wallet stays for shopping.</p>
                    </div>
                </div>
                {banks.length === 0 ? (
                    <p className="text-xs text-gray-600">
                        Add your bank account first, in <Link to="/settings?tab=banks" className="font-bold text-amber-700 underline">Settings &gt; Bank accounts</Link>.
                    </p>
                ) : (
                    <form onSubmit={submit} className="space-y-3">
                        <PayoutNameNote />
                        <div className="space-y-1.5">
                            <Label htmlFor="bank">Bank account</Label>
                            <select id="bank" value={bankId} onChange={(e) => setBankId(e.target.value)}
                                className="w-full h-9 px-3 rounded-md border border-slate-200 bg-white text-sm cursor-pointer">
                                {banks.map((b) => (
                                    <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber} · {b.accountName}</option>
                                ))}
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="amount">Amount (₦)</Label>
                            <Input id="amount" type="number" min={minWithdrawal} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`At least ${minWithdrawal}`} />
                        </div>
                        <Button type="submit" disabled={sending || withdrawable < minWithdrawal} className="w-full bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 font-bold">
                            {sending ? "Sending…" : "Withdraw to bank"}
                        </Button>
                    </form>
                )}
            </CardContent>
        </Card>
    );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
    return (
        <Card>
            <CardContent className="p-4">
                <p className="text-[11px] font-semibold text-gray-500">{label}</p>
                <p className="text-lg font-black text-gray-900">{value}</p>
                {hint && <p className="text-[10px] text-gray-400">{hint}</p>}
            </CardContent>
        </Card>
    );
}

function Empty({ children }: { children: React.ReactNode }) {
    return <div className="p-6 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-gray-500">{children}</div>;
}
