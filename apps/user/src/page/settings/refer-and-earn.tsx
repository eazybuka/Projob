// "Refer & Earn" (spec 0009): the user's own invite code, progress towards the
// next milestone and their EazyBuka credit. Everything comes from the
// getMyReferralCode callable; the amounts are the admin's
// (platform_settings/referrals), never fixed here.
import { useEffect, useState } from "react";
import { Check, Copy, Gift, Share2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { functions } from "@/config/firebase";
import { httpsCallable } from "@/lib/callable";
import { nextMilestone, type ReferralSummary } from "@/lib/referrals";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

export function ReferAndEarn() {
    const [summary, setSummary] = useState<ReferralSummary | null>(null);
    const [failed, setFailed] = useState(false);
    const [copied, setCopied] = useState<"code" | "link" | null>(null);

    useEffect(() => {
        let cancelled = false;
        httpsCallable<Record<string, never>, ReferralSummary>(functions, "getMyReferralCode")({})
            .then(({ data }) => { if (!cancelled) setSummary(data); })
            .catch((err) => {
                console.error("Could not load invite details:", err);
                if (!cancelled) setFailed(true);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    if (failed) {
        return <p className="text-sm text-gray-500 py-8 text-center">We couldn't load your invite code. Please try again later.</p>;
    }
    if (!summary) {
        return <div className="py-12 flex justify-center"><MiniSpinner /></div>;
    }

    const { code, terms } = summary;
    const shareUrl = `${window.location.origin}/sign-up?ref=${code}`;
    const flash = (what: "code" | "link") => {
        setCopied(what);
        setTimeout(() => setCopied(null), 2500);
    };
    const copy = async (text: string, what: "code" | "link") => {
        try {
            await navigator.clipboard.writeText(text);
            flash(what);
            toast.success(what === "code" ? "Invite code copied" : "Invite link copied");
        } catch {
            toast.error("Couldn't copy. Please copy it by hand.");
        }
    };
    const share = async () => {
        const text = terms.enabled && terms.friendReward > 0
            ? `Join me on EazyBuka with my code ${code}. You get ${naira(terms.friendReward)} credit when your first order arrives.`
            : `Join me on EazyBuka with my code ${code}.`;
        if (navigator.share) {
            try {
                await navigator.share({ title: "Join me on EazyBuka", text, url: shareUrl });
                return;
            } catch {
                // Cancelled: fall back to copying the link.
            }
        }
        await copy(shareUrl, "link");
    };

    const next = nextMilestone(summary);
    const capReached = summary.rewarded >= terms.maxRewardedFriends;

    return (
        <div className="space-y-6">
            <Card className="border-0 bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-300 text-black overflow-hidden shadow-sm">
                <CardContent className="p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-6">
                    <div className="space-y-3 max-w-xl text-center md:text-left">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/10 text-xs font-semibold">
                            <Sparkles className="h-3.5 w-3.5" />
                            Invite friends
                        </div>
                        <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
                            {terms.enabled ? `Give ${naira(terms.friendReward)}, get ${naira(terms.inviterReward)}` : "Invite friends to EazyBuka"}
                        </h2>
                        <p className="text-sm text-black/80">
                            {terms.enabled
                                ? `When a friend you invite gets their first marketplace order of ${naira(terms.minOrderAmount)} or more, you both get EazyBuka credit to spend at checkout.`
                                : "Rewards for inviting friends aren't running right now. You can still share your code."}
                        </p>
                    </div>
                    <div className="w-24 h-24 md:w-32 md:h-32 bg-white/30 rounded-2xl flex items-center justify-center shrink-0 shadow-inner">
                        <Gift className="h-12 w-12 md:h-16 md:w-16 text-black" />
                    </div>
                </CardContent>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <Card className="md:col-span-2 border">
                    <CardHeader>
                        <CardTitle className="text-lg">Your invite code</CardTitle>
                        <CardDescription>Friends enter it when they sign up, or open your link.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                            <div className="flex-1 bg-gray-50 border-2 border-dashed border-gray-300 rounded-xl px-4 py-3 flex items-center justify-between font-mono text-xl font-bold tracking-widest text-gray-800">
                                <span>{code}</span>
                                <Button type="button" size="sm" variant="ghost" onClick={() => copy(code, "code")} className="h-8 gap-1 text-xs">
                                    {copied === "code" ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                                    <span>{copied === "code" ? "Copied" : "Copy"}</span>
                                </Button>
                            </div>
                            <Button onClick={share} className="bg-primary text-black hover:bg-primary/90 gap-2 h-12 px-6">
                                <Share2 className="h-4 w-4" />
                                <span>{copied === "link" ? "Link copied" : "Share invite link"}</span>
                            </Button>
                        </div>

                        <div className="space-y-3 pt-4 border-t border-gray-100">
                            <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">How it works</h4>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-gray-600">
                                <div className="p-3 bg-gray-50 rounded-lg space-y-1">
                                    <p className="font-semibold text-gray-900">1. Share your code</p>
                                    <p>Send your code or link to friends who aren't on EazyBuka yet.</p>
                                </div>
                                <div className="p-3 bg-gray-50 rounded-lg space-y-1">
                                    <p className="font-semibold text-gray-900">2. Their first order arrives</p>
                                    <p>Rewards are paid when it's delivered, not when they sign up.</p>
                                </div>
                                <div className="p-3 bg-gray-50 rounded-lg space-y-1">
                                    <p className="font-semibold text-gray-900">3. You both get credit</p>
                                    <p>
                                        Spend it at checkout on up to {terms.maxCreditPercent}% of an order. Credit can't be
                                        withdrawn to a bank.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="border">
                    <CardHeader>
                        <CardTitle className="text-lg">Your progress</CardTitle>
                        <CardDescription>Invites and credit</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                            <div className="p-3 bg-gray-50 rounded-xl space-y-1">
                                <p className="text-xs text-gray-500">Friends joined</p>
                                <p className="text-2xl font-bold text-gray-900">{summary.invited}</p>
                            </div>
                            <div className="p-3 bg-gray-50 rounded-xl space-y-1">
                                <p className="text-xs text-gray-500">Rewarded</p>
                                <p className="text-2xl font-bold text-gray-900">{summary.rewarded}</p>
                            </div>
                        </div>
                        <div className="p-3 bg-emerald-50 rounded-xl space-y-1">
                            <p className="text-xs text-gray-600">EazyBuka credit to spend</p>
                            <p className="text-2xl font-bold text-emerald-700">{naira(summary.creditBalance)}</p>
                            <p className="text-[11px] text-gray-500">Earned from invites so far: {naira(summary.earned)}</p>
                        </div>
                        {terms.enabled && next && !capReached && (
                            <div className="space-y-1.5" aria-label="Next milestone">
                                <div className="flex justify-between text-xs">
                                    <span className="font-semibold text-gray-800">
                                        {next.friends} friends → {naira(next.bonus)} bonus
                                    </span>
                                    <span className="text-gray-500">{summary.rewarded}/{next.friends}</span>
                                </div>
                                <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                                    <div
                                        className="h-full bg-amber-400 rounded-full"
                                        style={{ width: `${Math.min(100, (summary.rewarded / next.friends) * 100)}%` }}
                                    />
                                </div>
                            </div>
                        )}
                        {terms.enabled && capReached && (
                            <p className="text-[11px] text-gray-500">
                                You've reached the most friends we reward ({terms.maxRewardedFriends}). Thank you for spreading the word!
                            </p>
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
