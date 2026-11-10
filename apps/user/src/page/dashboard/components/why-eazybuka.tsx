import { Award, BadgeCheck, ShieldCheck, Truck } from "lucide-react";

const REASONS = [
    { icon: ShieldCheck, title: "Escrow protection", desc: "Sellers are paid only after delivery" },
    { icon: BadgeCheck, title: "Verified sellers", desc: "Sellers, hosts and experts are vetted" },
    { icon: Truck, title: "Tracked delivery", desc: "Confirm receipt with a delivery PIN" },
    { icon: Award, title: "Real certificates", desc: "Verifiable online by anyone" },
];

/** A slim trust strip: what makes buying on EazyBuka safe. */
export function WhyEazyBuka() {
    return (
        <section aria-label="Why EazyBuka" className="grid grid-cols-2 gap-x-4 gap-y-5 rounded-2xl bg-muted/60 px-5 py-6 lg:grid-cols-4">
            {REASONS.map((reason) => (
                <div key={reason.title} className="flex items-start gap-3">
                    <reason.icon className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
                    <div>
                        <p className="text-sm font-medium text-foreground">{reason.title}</p>
                        <p className="text-xs text-muted-foreground">{reason.desc}</p>
                    </div>
                </div>
            ))}
        </section>
    );
}
