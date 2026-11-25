import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { Users } from "lucide-react";
import type { Product } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { formatCountdown, toMs } from "@/lib/marketplace/flash-sale";
import { canJoin, teamCheckoutPath, type GroupBuy } from "@/lib/marketplace/team-buy";

interface TeamUpBoxProps {
    product: Product;
    now: number;
}

/**
 * "Team up" on a product page (spec 0009): start a team at the team price, or
 * join the team in the link (?team=<id>). The team has a set time to fill;
 * if it doesn't, everyone is refunded automatically.
 */
export function TeamUpBox({ product, now }: TeamUpBoxProps) {
    const navigate = useNavigate();
    const requireAuth = useRequireAuth();
    const [params] = useSearchParams();
    const groupId = params.get("team");
    const [group, setGroup] = useState<GroupBuy | null>(null);

    useEffect(() => {
        if (!groupId) return;
        const unsub = onSnapshot(
            doc(db, "group_buys", groupId),
            (snap) => setGroup(snap.exists() ? ({ id: snap.id, ...snap.data() } as GroupBuy) : null),
            (err) => console.warn("Could not load the team:", err)
        );
        return () => unsub();
    }, [groupId]);

    const offer = product.teamBuy;
    const joinable = group && group.productId === product.id && canJoin(group, now) ? group : null;
    if (!offer && !joinable) return null;

    const go = (target: string | "start") => {
        if (!requireAuth(target === "start" ? "start a team" : "join this team")) return;
        navigate(teamCheckoutPath(product.id, target));
    };
    const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

    if (joinable) {
        const left = joinable.size - joinable.reserved;
        return (
            <div className="p-4 rounded-2xl bg-violet-50 border border-violet-200 space-y-2.5" aria-label="Join a team">
                <p className="flex items-center gap-2 font-black text-violet-900 text-sm">
                    <Users className="w-4 h-4" /> Join {joinable.leaderName}'s team
                </p>
                <p className="text-xs text-violet-900/80">
                    {joinable.reserved} of {joinable.size} joined · {left} place{left === 1 ? "" : "s"} left · ends in{" "}
                    <strong className="tabular-nums">{formatCountdown(toMs(joinable.expiresAt) - now)}</strong>
                </p>
                <Button onClick={() => go(joinable.id)} className="w-full bg-violet-600 hover:bg-violet-700 text-white font-black">
                    Join for {naira(joinable.teamPrice)} (save {naira(joinable.regularPrice - joinable.teamPrice)})
                </Button>
                <p className="text-[11px] text-violet-900/70">If the team doesn't fill in time, you're refunded to your EazyBuka wallet automatically.</p>
            </div>
        );
    }

    if (!offer || product.hasVariants) return null;
    return (
        <div className="p-4 rounded-2xl bg-violet-50 border border-violet-200 space-y-2.5" aria-label="Team up">
            <p className="flex items-center gap-2 font-black text-violet-900 text-sm">
                <Users className="w-4 h-4" /> Team up: {naira(offer.price)} each with {offer.size} people
            </p>
            <p className="text-xs text-violet-900/80">
                Start a team, share the link, and when {offer.size - 1 === 1 ? "one more person joins" : `${offer.size - 1} more people join`} in
                time everyone pays the team price. If not, you're refunded automatically.
            </p>
            <Button onClick={() => go("start")} className="w-full bg-violet-600 hover:bg-violet-700 text-white font-black">
                Start a team for {naira(offer.price)}
            </Button>
        </div>
    );
}
