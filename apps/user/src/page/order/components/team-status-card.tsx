import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { Share2, Users } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/config/firebase";
import { Button } from "@/components/ui/button";
import { useNow } from "@/hooks/use-now";
import { formatCountdown, toMs } from "@/lib/marketplace/flash-sale";
import { teamShareUrl, type GroupBuy } from "@/lib/marketplace/team-buy";

/** A team order's progress (spec 0009): who's joined, the deadline, and the link to invite friends. */
export function TeamStatusCard({ groupId }: { groupId: string }) {
    const [group, setGroup] = useState<GroupBuy | null>(null);
    const now = useNow(1000);

    useEffect(() => {
        const unsub = onSnapshot(
            doc(db, "group_buys", groupId),
            (snap) => setGroup(snap.exists() ? ({ id: snap.id, ...snap.data() } as GroupBuy) : null),
            (err) => console.warn("Could not load the team:", err)
        );
        return () => unsub();
    }, [groupId]);

    if (!group) return null;
    const url = teamShareUrl(window.location.origin, group.productId, group.id);
    const share = async () => {
        const text = `Join my team on EazyBuka: ${group.productTitle} for ₦${group.teamPrice.toLocaleString("en-NG")} each.`;
        if (navigator.share) {
            try {
                await navigator.share({ title: "Team up on EazyBuka", text, url });
                return;
            } catch {
                // Cancelled: copy instead.
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            toast.success("Team link copied");
        } catch {
            toast.error("Couldn't copy the link");
        }
    };

    const forming = group.status === "forming" && toMs(group.expiresAt) > now;
    return (
        <div className="p-4 rounded-2xl bg-violet-50 border border-violet-200 space-y-3" aria-label="Team status">
            <p className="flex items-center gap-2 font-black text-violet-900 text-sm">
                <Users className="w-4 h-4" />
                {group.status === "complete" ? "Your team is full" : forming ? "Waiting for your team" : "Your team didn't fill"}
            </p>
            <div className="h-2 rounded-full bg-violet-100 overflow-hidden">
                <div className="h-full bg-violet-500 rounded-full" style={{ width: `${Math.min(100, (group.paid / group.size) * 100)}%` }} />
            </div>
            <p className="text-xs text-violet-900/80">
                {group.paid} of {group.size} paid
                {forming && <> · ends in <strong className="tabular-nums">{formatCountdown(toMs(group.expiresAt) - now)}</strong></>}
            </p>
            {forming && (
                <>
                    <Button onClick={share} className="w-full bg-violet-600 hover:bg-violet-700 text-white font-black gap-2">
                        <Share2 className="w-4 h-4" /> Invite friends to join
                    </Button>
                    <p className="text-[11px] text-violet-900/70">
                        The seller starts on your order when the team is full. If it doesn't fill in time, you're refunded automatically, the way you paid (card or wallet).
                    </p>
                </>
            )}
            {!forming && group.status !== "complete" && (
                <p className="text-[11px] text-violet-900/70">Your payment has been (or is being) refunded the way you paid: card refunds can take a few days to show.</p>
            )}
        </div>
    );
}
