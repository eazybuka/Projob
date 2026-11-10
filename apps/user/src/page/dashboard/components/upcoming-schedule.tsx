import { Link } from "react-router-dom";
import { CalendarPlus, ChevronRight, ClipboardCheck, Video } from "lucide-react";
import type { DashboardSummary, ScheduleItem } from "@/hooks/use-dashboard-summary";
import { SectionHeader } from "./dashboard-section";

const KIND_META: Record<ScheduleItem["kind"], { label: string; icon: typeof Video; block: string; badge: string }> = {
    consultation: {
        label: "Consultation",
        icon: Video,
        block: "bg-emerald-50 text-emerald-700",
        badge: "bg-emerald-50 text-emerald-700",
    },
    exam: {
        label: "Exam",
        icon: ClipboardCheck,
        block: "bg-sky-50 text-sky-700",
        badge: "bg-sky-50 text-sky-700",
    },
};

const isToday = (d: Date) => d.toDateString() === new Date().toDateString();

/** Upcoming consultations and course exams, soonest first. */
export function UpcomingSchedule({ summary }: { summary: DashboardSummary }) {
    if (summary.loading) return null;
    const { schedule } = summary;

    return (
        <section aria-labelledby="schedule-title">
            <SectionHeader id="schedule-title" title="Your schedule" actionHref="/order" actionLabel="All bookings" />

            {schedule.length === 0 ? (
                <div className="flex flex-col gap-4 rounded-2xl bg-card p-5 ring-1 ring-border sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFF7D6] text-amber-700">
                            <CalendarPlus className="h-5 w-5" aria-hidden />
                        </span>
                        <div>
                            <p className="text-sm font-medium text-foreground">Nothing scheduled yet</p>
                            <p className="text-xs text-muted-foreground">Your upcoming consultations and course exams will show up here.</p>
                        </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Link
                            to="/field-experts"
                            className="inline-flex h-9 items-center rounded-xl bg-[#FFDB58] px-4 text-sm font-semibold text-gray-900 hover:bg-[#E6C34F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                        >
                            Book a consultation
                        </Link>
                        <Link
                            to="/courses"
                            className="inline-flex h-9 items-center rounded-xl px-4 text-sm font-medium text-foreground ring-1 ring-border hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                        >
                            Browse courses
                        </Link>
                    </div>
                </div>
            ) : (
                <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {schedule.map((item) => {
                        const meta = KIND_META[item.kind];
                        return (
                            <li key={item.id} className="min-w-0">
                                <Link
                                    to={item.href}
                                    className="group flex items-center gap-4 rounded-2xl bg-card p-3 ring-1 ring-border transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                                >
                                    <span className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl ${meta.block}`}>
                                        {item.date ? (
                                            <>
                                                <span className="text-[10px] font-semibold uppercase">
                                                    {isToday(item.date) ? "Today" : item.date.toLocaleString("en-US", { month: "short" })}
                                                </span>
                                                <span className="text-xl font-bold leading-none">{item.date.getDate()}</span>
                                            </>
                                        ) : (
                                            <meta.icon className="h-5 w-5" aria-hidden />
                                        )}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                                        <p className="truncate text-xs text-muted-foreground">
                                            {[item.subtitle, item.date ? item.date.toLocaleString("en-US", { weekday: "long" }) : item.dateLabel, item.timeLabel]
                                                .filter(Boolean)
                                                .join(" · ")}
                                        </p>
                                    </div>
                                    <span className={`hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium sm:inline ${meta.badge}`}>
                                        {meta.label}
                                    </span>
                                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" aria-hidden />
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
