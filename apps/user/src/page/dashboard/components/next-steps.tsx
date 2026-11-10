import { Link } from "react-router-dom";
import { ChevronRight, Package, PlayCircle, Ticket, Video } from "lucide-react";
import type { DashboardSummary, NextStepKind } from "@/hooks/use-dashboard-summary";
import { SectionHeader } from "./dashboard-section";

const KIND_META: Record<NextStepKind, { icon: typeof Package; tint: string }> = {
    product: { icon: Package, tint: "bg-orange-50 text-orange-600" },
    event: { icon: Ticket, tint: "bg-violet-50 text-violet-600" },
    consultation: { icon: Video, tint: "bg-emerald-50 text-emerald-600" },
    course: { icon: PlayCircle, tint: "bg-sky-50 text-sky-600" },
};

/** The user's live orders, tickets, sessions and courses. Renders nothing until there is something to continue. */
export function NextSteps({ summary }: { summary: DashboardSummary }) {
    if (summary.loading || summary.nextSteps.length === 0) return null;

    return (
        <section aria-labelledby="next-steps-title">
            <SectionHeader id="next-steps-title" title="Continue where you left off" actionHref="/order" actionLabel="All orders" />
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {summary.nextSteps.map((step) => {
                    const meta = KIND_META[step.kind];
                    return (
                        <li key={step.id} className="min-w-0">
                            <Link
                                to={step.href}
                                className="group flex items-center gap-3 rounded-2xl bg-card p-3 ring-1 ring-border transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                            >
                                {step.image ? (
                                    <img src={step.image} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                                ) : (
                                    <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${meta.tint}`}>
                                        <meta.icon className="h-5 w-5" aria-hidden />
                                    </span>
                                )}
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium text-foreground">{step.title}</p>
                                    <p className="truncate text-xs text-muted-foreground">{step.detail}</p>
                                </div>
                                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" aria-hidden />
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
