// The EazyBuka Guarantee: the buyer protections the marketplace already has
// (payment held until delivery, delivery PIN, disputes, verified sellers),
// stated as one promise on product, cart and checkout pages. Only promise what
// the backend enforces; see docs/specs/0009-marketplace-events-courses-upgrade.md.
import { BadgeCheck, KeyRound, LifeBuoy, Lock, ShieldCheck } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";

const PROMISES = [
    {
        icon: Lock,
        title: "Your money is held until delivery",
        body: "When you pay, EazyBuka holds the money. The seller is paid only after your order is delivered.",
    },
    {
        icon: KeyRound,
        title: "Delivery PIN",
        body: "Each order has a 4-digit PIN. Give it to the seller only when the item is in your hands.",
    },
    {
        icon: LifeBuoy,
        title: "Something wrong? Open a dispute",
        body: "Report a problem from your order before it's delivered, or return it within the return window after. The payment stays held while it's sorted out.",
    },
    {
        icon: BadgeCheck,
        title: "Verified sellers",
        body: "Sellers with the Verified badge have had their identity checked by EazyBuka.",
    },
] as const;

function GuaranteeDetails() {
    return (
        <DialogContent className="max-w-md">
            <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-emerald-600" />
                    EazyBuka Guarantee
                </DialogTitle>
                <DialogDescription>Every marketplace order is protected, whoever you buy from.</DialogDescription>
            </DialogHeader>
            <ul className="space-y-4 pt-1">
                {PROMISES.map(({ icon: Icon, title, body }) => (
                    <li key={title} className="flex gap-3">
                        <Icon className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                            <p className="text-sm font-bold text-gray-900">{title}</p>
                            <p className="text-xs text-gray-600 leading-relaxed">{body}</p>
                        </div>
                    </li>
                ))}
            </ul>
        </DialogContent>
    );
}

interface EazyBukaGuaranteeProps {
    /** "banner" for product pages, "compact" for cart and checkout. */
    variant?: "banner" | "compact";
    className?: string;
}

/** The guarantee badge; tapping "How it works" explains each promise. */
export function EazyBukaGuarantee({ variant = "banner", className = "" }: EazyBukaGuaranteeProps) {
    const trigger = (
        <DialogTrigger asChild>
            <button
                type="button"
                onClick={(e) => e.stopPropagation()}
                className="font-bold text-emerald-700 underline underline-offset-2 hover:text-emerald-800 cursor-pointer"
            >
                How it works
            </button>
        </DialogTrigger>
    );

    if (variant === "compact") {
        return (
            <Dialog>
                <div className={`p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-start gap-2.5 text-[11px] text-gray-700 ${className}`}>
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>
                        <strong className="text-gray-900">EazyBuka Guarantee:</strong> the seller is paid only after delivery, and only
                        when you give your Delivery PIN. {trigger}
                    </span>
                </div>
                <GuaranteeDetails />
            </Dialog>
        );
    }

    return (
        <Dialog>
            <div className={`p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex items-start gap-3 ${className}`}>
                <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-gray-800">
                    <span className="font-black text-gray-900">EazyBuka Guarantee</span>
                    <ul className="text-[11px] text-gray-700 leading-relaxed space-y-0.5">
                        <li>Money held until your order is delivered</li>
                        <li>Delivery PIN: the seller is paid only when you hand it over</li>
                        <li>Disputes reviewed by EazyBuka before anyone is paid</li>
                    </ul>
                    <p className="text-[11px]">{trigger}</p>
                </div>
            </div>
            <GuaranteeDetails />
        </Dialog>
    );
}
