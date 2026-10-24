import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { CheckCircle2, Clock, Megaphone, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { db, functions } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { Header } from "@/components/ui/header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BrandLoader } from "@/components/auth/BrandLoader";

// Become a promoter (spec 0007 §4.1): apply with a handle, then wait for an
// admin to approve. The profile is created by registerPromoter; this page only
// reads promoters/{uid}, which updates live when the admin decides.

type Promoter = {
    status: "pending" | "active" | "suspended";
    handle: string;
    displayName: string;
    suspendedReason?: string | null;
};
type Social = { platform: string; url: string };

const applySchema = z.object({
    handle: z.string().trim().regex(/^[A-Za-z0-9]{3,15}$/, "Handles are 3–15 letters or numbers, e.g. TOLU"),
    displayName: z.string().trim().min(2, "Add your name").max(60, "Names are at most 60 characters"),
    socials: z.array(z.object({
        platform: z.string().trim().min(1, "Name the platform, e.g. Instagram").max(20),
        url: z.string().trim().regex(/^https:\/\/\S{3,200}$/, "Links start with https://"),
    })).max(5),
});

export default function PromoteJoinPage() {
    const { user } = useAuth();
    const [promoter, setPromoter] = useState<Promoter | null | undefined>(undefined);
    const [handle, setHandle] = useState("");
    const [displayName, setDisplayName] = useState(user?.displayName || "");
    const [socials, setSocials] = useState<Social[]>([{ platform: "", url: "" }]);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!user?.uid) return;
        return onSnapshot(
            doc(db, "promoters", user.uid),
            (snap) => setPromoter(snap.exists() ? (snap.data() as Promoter) : null),
            (err) => {
                console.error("Error loading promoter profile:", err);
                setPromoter(null);
            }
        );
    }, [user?.uid]);

    const handleApply = async (e: React.FormEvent) => {
        e.preventDefault();
        const parsed = applySchema.safeParse({
            handle,
            displayName,
            // An empty row is just an unused slot.
            socials: socials.filter((s) => s.platform.trim() || s.url.trim()),
        });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || "Please check your details");
            return;
        }
        setSubmitting(true);
        try {
            const res = await httpsCallable<z.infer<typeof applySchema>, { status: string; handle: string }>(functions, "registerPromoter")(parsed.data);
            toast.success(res.data.status === "active" ? "You're a promoter!" : "Application sent. We'll let you know once it's reviewed.");
        } catch (err) {
            console.error("Error applying as promoter:", err);
            toast.error((err as { message?: string })?.message || "Couldn't send your application");
        } finally {
            setSubmitting(false);
        }
    };

    const updateSocial = (i: number, patch: Partial<Social>) =>
        setSocials(socials.map((s, j) => (j === i ? { ...s, ...patch } : s)));

    return (
        <div className="w-full flex flex-col gap-6 pb-20 px-2.5 sm:px-4 md:px-6">
            <Header
                leftSide={
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900">Become a Promoter</h1>
                        <p className="text-sm text-gray-500">Share providers&apos; products with your own code and earn a commission on every delivered order.</p>
                    </div>
                }
                EnableProfile
            />

            {promoter === undefined && <BrandLoader size="md" message="Loading..." />}

            {promoter && (
                <Card className="max-w-xl">
                    <CardContent className="p-5 space-y-3">
                        {promoter.status === "pending" && (
                            <StatusLine icon={<Clock className="h-5 w-5 text-amber-600" />} title="Your application is being reviewed">
                                We check every promoter by hand. You'll get a notification when it's decided.
                            </StatusLine>
                        )}
                        {promoter.status === "active" && (
                            <StatusLine icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />} title="You're an approved promoter">
                                Campaigns from providers will appear here soon. Your codes will start with <span className="font-mono font-bold">{promoter.handle}</span>.
                            </StatusLine>
                        )}
                        {promoter.status === "suspended" && (
                            <StatusLine icon={<ShieldAlert className="h-5 w-5 text-rose-600" />} title="Your promoter account isn't active">
                                {promoter.suspendedReason || "Contact support to find out more."}
                            </StatusLine>
                        )}
                        <p className="text-xs text-gray-500">Handle: <span className="font-mono font-bold text-gray-800">{promoter.handle}</span></p>
                    </CardContent>
                </Card>
            )}

            {promoter === null && (
                <Card className="max-w-xl">
                    <CardContent className="p-5">
                        <form onSubmit={handleApply} className="space-y-4">
                            <div className="flex items-start gap-3 p-3 rounded-xl bg-amber-50 text-xs text-amber-900">
                                <Megaphone className="h-4 w-4 shrink-0 mt-0.5" />
                                <span>You don't need to be a customer or a provider. Providers can promote other providers' products too, but not their own.</span>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="handle">Handle</Label>
                                <Input id="handle" value={handle} onChange={(e) => setHandle(e.target.value.toUpperCase())} placeholder="e.g. TOLU" className="uppercase font-mono" maxLength={15} />
                                <p className="text-[11px] text-gray-500">The start of every code you share, e.g. {handle || "TOLU"}-AMAKA. It can't be changed later.</p>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="displayName">Your name</Label>
                                <Input id="displayName" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={60} />
                            </div>
                            <div className="space-y-1.5">
                                <Label>Where you'll share (optional, helps approval)</Label>
                                {socials.map((s, i) => (
                                    <div key={i} className="flex gap-2">
                                        <Input value={s.platform} onChange={(e) => updateSocial(i, { platform: e.target.value })} placeholder="Instagram" className="w-32" maxLength={20} />
                                        <Input value={s.url} onChange={(e) => updateSocial(i, { url: e.target.value })} placeholder="https://instagram.com/you" className="flex-1" />
                                        {socials.length > 1 && (
                                            <button type="button" onClick={() => setSocials(socials.filter((_, j) => j !== i))} className="text-rose-600 cursor-pointer" title="Remove">
                                                <Trash2 className="h-4 w-4" />
                                            </button>
                                        )}
                                    </div>
                                ))}
                                {socials.length < 5 && (
                                    <button type="button" onClick={() => setSocials([...socials, { platform: "", url: "" }])} className="flex items-center gap-1 text-xs font-bold text-amber-700 cursor-pointer">
                                        <Plus className="h-3.5 w-3.5" /> Add another
                                    </button>
                                )}
                            </div>
                            <Button type="submit" disabled={submitting} className="w-full bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 font-bold">
                                {submitting ? "Sending…" : "Apply to be a promoter"}
                            </Button>
                        </form>
                    </CardContent>
                </Card>
            )}
        </div>
    );
}

function StatusLine({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
    return (
        <div className="flex items-start gap-3">
            {icon}
            <div>
                <p className="font-bold text-sm text-gray-900">{title}</p>
                <p className="text-xs text-gray-600">{children}</p>
            </div>
        </div>
    );
}
