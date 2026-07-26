import * as React from "react";
import { format } from "date-fns";
import { Clock, User, ChevronRight, CalendarDays } from "lucide-react";

import { Calendar, CalendarDayButton } from "@/components/ui/calendar";
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/components/ui/tooltip";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * A single service scheduled for a given day. Intentionally generic (not tied to
 * the Order shape) so this calendar can be reused for consultations, events, etc.
 */
export interface ScheduledService {
    /** Stable id used for navigation / React keys. */
    id: string;
    /** The day (and optionally time) the service is due. */
    date: Date;
    /** Primary label, e.g. the service or sub-service name. */
    title: string;
    /** Who the service is for. */
    clientName?: string;
    /** Human-readable time, e.g. "10:00 AM". */
    time?: string;
    /** Amount in the smallest sensible unit already (rendered as ₦). */
    amount?: number;
    /** Machine status, kept for callers that want to branch on it. */
    status?: string;
    /** Friendly status label shown in the summary, e.g. "Confirmed". */
    statusLabel?: string;
}

interface ServicesCalendarProps {
    services: ScheduledService[];
    /** Called when the provider drills into one specific service. */
    onSelectService: (service: ScheduledService) => void;
    /**
     * Optional handler for a day that has more than one service. When provided,
     * clicking such a day defers to the caller (e.g. deep-link to a filtered
     * list) instead of opening the built-in picker panel.
     */
    onSelectDay?: (date: Date, services: ScheduledService[]) => void;
    className?: string;
}

// Local-time day key so services land on the calendar cell the provider expects,
// regardless of timezone offset in the stored timestamp.
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

const formatAmount = (n?: number) =>
    typeof n === "number" ? `₦${n.toLocaleString("en-NG")}` : undefined;

export function ServicesCalendar({
    services,
    onSelectService,
    onSelectDay,
    className,
}: ServicesCalendarProps) {
    // Group the flat list into a map keyed by day for O(1) lookups while rendering
    // each calendar cell.
    const byDay = React.useMemo(() => {
        const map = new Map<string, ScheduledService[]>();
        for (const s of services) {
            if (!s.date || isNaN(s.date.getTime())) continue;
            const key = dayKey(s.date);
            const list = map.get(key) ?? [];
            list.push(s);
            map.set(key, list);
        }
        // Sort each day's services by time-of-day so summaries read chronologically.
        for (const list of map.values()) {
            list.sort((a, b) => a.date.getTime() - b.date.getTime());
        }
        return map;
    }, [services]);

    // Default the month to the soonest upcoming service so the provider lands on
    // something useful instead of an empty current month.
    const [month, setMonth] = React.useState<Date>(() => {
        const upcoming = services
            .map((s) => s.date)
            .filter((d) => d && !isNaN(d.getTime()))
            .sort((a, b) => a.getTime() - b.getTime());
        return upcoming[0] ?? new Date();
    });

    const [selectedKey, setSelectedKey] = React.useState<string | null>(null);
    const selectedServices = selectedKey ? byDay.get(selectedKey) ?? [] : [];

    const handleDayClick = React.useCallback(
        (date: Date) => {
            const list = byDay.get(dayKey(date)) ?? [];
            if (list.length === 0) return;
            // Single service → jump straight to its details, as requested.
            if (list.length === 1) {
                onSelectService(list[0]);
                return;
            }
            // Multiple services that day → defer to the caller if it wants to
            // handle the day itself (e.g. deep-link), else reveal the picker panel.
            if (onSelectDay) {
                onSelectDay(date, list);
                return;
            }
            setSelectedKey(dayKey(date));
        },
        [byDay, onSelectService, onSelectDay]
    );

    // Custom day cell: keeps the shadcn styling, adds a marker dot + hover summary
    // for days that actually have services.
    const DayButton = React.useCallback(
        (props: React.ComponentProps<typeof CalendarDayButton>) => {
            const list = byDay.get(dayKey(props.day.date)) ?? [];
            const isSelected = selectedKey === dayKey(props.day.date);

            if (list.length === 0) {
                return <CalendarDayButton {...props} />;
            }

            return (
                <Tooltip>
                    <TooltipTrigger asChild>
                        <span className="relative block h-full w-full">
                            <CalendarDayButton
                                {...props}
                                className={cn(
                                    "font-semibold text-gray-900",
                                    "bg-[#E6C34F]/15 hover:bg-[#E6C34F]/30",
                                    isSelected &&
                                        "ring-2 ring-[#E6C34F] ring-offset-1",
                                    props.className
                                )}
                            />
                            {/* Marker dots — up to three, capped for tidiness.
                                Gradient + inner highlight + drop shadow read as raised beads. */}
                            <span className="pointer-events-none absolute inset-x-0 bottom-1 flex items-center justify-center gap-0.5">
                                {list.slice(0, 3).map((s) => (
                                    <span
                                        key={s.id}
                                        className="h-1.5 w-1.5 rounded-full bg-gradient-to-br from-[#F7DE86] to-[#C08F1F] shadow-[0_1px_1.5px_rgba(120,90,10,0.55)] ring-[0.5px] ring-white/70"
                                    />
                                ))}
                            </span>
                        </span>
                    </TooltipTrigger>
                    <TooltipContent
                        side="top"
                        className="w-64 space-y-2 p-3 text-left"
                    >
                        <p className="text-[11px] font-medium uppercase tracking-wide opacity-70">
                            {format(props.day.date, "EEEE, d MMM")} ·{" "}
                            {list.length}{" "}
                            {list.length === 1 ? "service" : "services"}
                        </p>

                        {list.slice(0, 3).map((s) => {
                            const amount = formatAmount(s.amount);
                            return (
                                <div
                                    key={s.id}
                                    className="rounded-md bg-white/10 p-2"
                                >
                                    <p className="text-sm font-semibold leading-tight">
                                        {s.title}
                                    </p>
                                    <div className="mt-1 flex items-center justify-between gap-2 text-xs opacity-80">
                                        {s.clientName && (
                                            <span className="flex items-center gap-1 truncate">
                                                <User className="h-3 w-3 shrink-0" />
                                                <span className="truncate">
                                                    {s.clientName}
                                                </span>
                                            </span>
                                        )}
                                        {s.time && (
                                            <span className="flex shrink-0 items-center gap-1">
                                                <Clock className="h-3 w-3" />
                                                {s.time}
                                            </span>
                                        )}
                                    </div>
                                    {(amount || s.statusLabel) && (
                                        <div className="mt-1 flex items-center justify-between text-xs">
                                            {amount && (
                                                <span className="font-medium">
                                                    {amount}
                                                </span>
                                            )}
                                            {s.statusLabel && (
                                                <span className="opacity-80">
                                                    {s.statusLabel}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}

                        {list.length > 3 && (
                            <p className="text-xs opacity-70">
                                +{list.length - 3} more
                            </p>
                        )}
                        <p className="pt-1 text-[11px] opacity-60">
                            Click to view{" "}
                            {list.length > 1 ? "the day's services" : "details"}
                        </p>
                    </TooltipContent>
                </Tooltip>
            );
        },
        [byDay, selectedKey]
    );

    const selectedDate = selectedServices[0]?.date;

    return (
        <div className={cn("flex flex-col gap-6 lg:flex-row", className)}>
            <div className="flex flex-col gap-3">
                <Calendar
                    month={month}
                    onMonthChange={setMonth}
                    onDayClick={handleDayClick}
                    components={{ DayButton }}
                    className="bg-transparent p-0"
                />
                <div className="flex items-center gap-2 px-1 text-xs text-gray-500">
                    <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-br from-[#F7DE86] to-[#C08F1F] shadow-[0_1px_2px_rgba(120,90,10,0.55)] ring-1 ring-white/70" />
                    Days with scheduled services
                </div>
            </div>

            {/* Picker panel — shown when a day has more than one service */}
            {selectedServices.length > 1 && selectedDate && (
                <Card className="w-full lg:max-w-sm">
                    <CardContent className="p-4">
                        <div className="mb-4 flex items-center gap-2">
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#E6C34F]/15">
                                <CalendarDays className="h-4 w-4 text-[#b8912f]" />
                            </div>
                            <div>
                                <p className="text-sm font-semibold text-gray-900">
                                    {format(selectedDate, "EEEE, d MMM yyyy")}
                                </p>
                                <p className="text-xs text-gray-500">
                                    {selectedServices.length} services scheduled
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-col gap-2">
                            {selectedServices.map((s) => {
                                const amount = formatAmount(s.amount);
                                return (
                                    <button
                                        key={s.id}
                                        type="button"
                                        onClick={() => onSelectService(s)}
                                        className="group flex w-full items-center gap-3 rounded-xl border border-gray-200 p-3 text-left transition-all hover:border-[#E6C34F] hover:bg-[#E6C34F]/5"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm font-semibold text-gray-900">
                                                {s.title}
                                            </p>
                                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                                                {s.clientName && (
                                                    <span className="flex items-center gap-1">
                                                        <User className="h-3 w-3" />
                                                        {s.clientName}
                                                    </span>
                                                )}
                                                {s.time && (
                                                    <span className="flex items-center gap-1">
                                                        <Clock className="h-3 w-3" />
                                                        {s.time}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="mt-1.5 flex items-center gap-2">
                                                {amount && (
                                                    <span className="text-sm font-semibold text-green-700">
                                                        {amount}
                                                    </span>
                                                )}
                                                {s.statusLabel && (
                                                    <Badge
                                                        variant="secondary"
                                                        className="text-[10px]"
                                                    >
                                                        {s.statusLabel}
                                                    </Badge>
                                                )}
                                            </div>
                                        </div>
                                        <ChevronRight className="h-4 w-4 shrink-0 text-gray-400 transition-colors group-hover:text-[#b8912f]" />
                                    </button>
                                );
                            })}
                        </div>
                    </CardContent>
                </Card>
            )}
        </div>
    );
}

export default ServicesCalendar;
