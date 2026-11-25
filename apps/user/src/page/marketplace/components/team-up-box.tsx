import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { collection, doc, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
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
    // Teams other buyers have started on this product, soonest to close first, so
    // anyone can join one (as on Pinduoduo) instead of only friends with the link.
    const [openTeams, setOpenTeams] = useState<GroupBuy[]>([]);

    useEffect(() => {
        if (!product.teamBuy || product.hasVariants) return;
        const q = query(
            collection(db, "group_buys"),
            where("productId", "==", product.id),
            where("status", "==", "forming"),
            orderBy("expiresAt", "asc"),
            limit(6)
        );
        const unsub = onSnapshot(
            q,
            (snap) => setOpenTeams(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as GroupBuy)),
            (err) => console.warn("Could not load open teams:", err)
        );
        return () => unsub();
    }, [product.id, product.teamBuy, product.hasVariants]);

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
                <p className="text-[11px] text-violet-900/70">If the team doesn't fill in time, you're refunded automatically, the way you paid (card or wallet).</p>
            </div>
        );
    }

    if (!offer || product.hasVariants) return null;
    const joinableTeams = openTeams.filter((t) => canJoin(t, now)).slice(0, 3);
    return (
        <div className="p-4 rounded-2xl bg-violet-50 border border-violet-200 space-y-2.5" aria-label="Team up">
            <p className="flex items-center gap-2 font-black text-violet-900 text-sm">
                <Users className="w-4 h-4" /> Team up: {naira(offer.price)} each with {offer.size} people
            </p>
            <p className="text-xs text-violet-900/80">
                Start a team, share the link, and when {offer.size - 1 === 1 ? "one more person joins" : `${offer.size - 1} more people join`} in
                time everyone pays the team price. If not, you're refunded automatically.
            </p>
            {joinableTeams.length > 0 && (
                <div className="space-y-1.5" aria-label="Open teams">
                    <p className="text-[11px] font-bold text-violet-900">Join a team that's already started</p>
                    {joinableTeams.map((t) => {
                        const left = t.size - t.reserved;
                        return (
                            <div key={t.id} className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white border border-violet-100 text-xs">
                                <span className="min-w-0 truncate text-gray-700">
                                    <strong className="text-gray-900">{t.leaderName}</strong> needs {left} more ·{" "}
                                    <span className="tabular-nums">{formatCountdown(toMs(t.expiresAt) - now)}</span>
                                </span>
                                <Button size="sm" onClick={() => go(t.id)} className="h-7 shrink-0 bg-violet-600 hover:bg-violet-700 text-white font-bold">
                                    Join
                                </Button>
                            </div>
                        );
                    })}
                </div>
            )}
            <Button
                onClick={() => go("start")}
                variant={joinableTeams.length ? "outline" : "default"}
                className={joinableTeams.length ? "w-full border-violet-300 text-violet-800 font-black" : "w-full bg-violet-600 hover:bg-violet-700 text-white font-black"}
            >
                Start a new team for {naira(offer.price)}
            </Button>
        </div>
    );
}
