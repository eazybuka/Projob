import { useEffect, useState } from "react";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { Clock } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";

/**
 * How many days the seller needs to ship after accepting an order (spec 0009 lifecycle).
 * The server reads users/{uid}.handlingDays when they accept, capped at the admin's
 * maximum, and sets the order's ship-by date from it.
 */
export function HandlingTimeCard() {
    const { user } = useAuth();
    const [days, setDays] = useState<number | null>(null);
    const [saved, setSaved] = useState<number | null>(null);
    const [limits, setLimits] = useState({ defaultHandlingDays: 2, maxHandlingDays: 5 });
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!user?.uid) return;
        let live = true;
        (async () => {
            try {
                const [me, settings] = await Promise.all([
                    getDoc(doc(db, "users", user.uid)),
                    getDoc(doc(db, "platform_settings", "orders")),
                ]);
                if (!live) return;
                const s = settings.data() || {};
                const max = Number.isInteger(s.maxHandlingDays) ? Number(s.maxHandlingDays) : 5;
                const def = Number.isInteger(s.defaultHandlingDays) ? Math.min(Number(s.defaultHandlingDays), max) : 2;
                setLimits({ defaultHandlingDays: def, maxHandlingDays: max });
                const mine = me.data()?.handlingDays;
                const value = Number.isInteger(mine) ? Math.min(Number(mine), max) : def;
                setDays(value);
                setSaved(value);
            } catch (error) {
                console.error("Could not load handling time:", error);
            }
        })();
        return () => {
            live = false;
        };
    }, [user?.uid]);

    const save = async () => {
        if (!user?.uid || days === null) return;
        setSaving(true);
        try {
            await updateDoc(doc(db, "users", user.uid), { handlingDays: days });
            setSaved(days);
            toast.success("Handling time saved. It applies to orders you accept from now on.");
        } catch (error) {
            console.error("Could not save handling time:", error);
            toast.error("Couldn't save your handling time");
        } finally {
            setSaving(false);
        }
    };

    if (days === null) return null;
    const options = Array.from({ length: limits.maxHandlingDays }, (_, i) => i + 1);

    return (
        <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                </div>
                <div>
                    <h2 className="font-black text-gray-950 text-sm">Handling time</h2>
                    <p className="text-xs text-gray-500">
                        How many days you need to pack and hand an order to the courier after you accept it. Buyers see the ship-by date, and can
                        cancel for a full refund if you miss it.
                    </p>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                {options.map((n) => (
                    <button
                        key={n}
                        type="button"
                        onClick={() => setDays(n)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                            days === n ? "bg-[#FFDB58] border-amber-500 text-gray-950" : "bg-white border-slate-200 text-gray-600 hover:bg-slate-50"
                        }`}
                    >
                        {n} {n === 1 ? "day" : "days"}
                    </button>
                ))}
                <Button
                    size="sm"
                    onClick={save}
                    disabled={saving || days === saved}
                    className="ml-auto bg-gray-950 hover:bg-black text-white font-bold text-xs rounded-xl cursor-pointer"
                >
                    {saving ? "Saving..." : "Save"}
                </Button>
            </div>
        </div>
    );
}
