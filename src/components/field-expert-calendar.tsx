import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Calendar } from "@/components/ui/calendar.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { CalendarDays, GraduationCap, ChevronRight } from "lucide-react";
import { subscribeToProviderConsultationOrders } from "@/services/services.tsx";
import type { Order } from "@/pages/bookings/bookings.tsx";

type FilterKey = "consultations" | "exams";

// Local YYYY-MM-DD key for an order's scheduled day (matches the Orders page).
const orderDay = (order: Order): Date | null => {
    if (order.dueDate?.toDate) return order.dueDate.toDate();
    if (order.preferredDate) {
        const d = new Date(order.preferredDate);
        if (!isNaN(d.getTime())) return d;
    }
    return null;
};

const dayKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Field-expert scheduling calendar. Shows the provider's consultations by day with a
// filter for consultations vs course exams. Exams are stubbed until Courses ship, so
// the toggle is already in place. Selecting a day lists that day's items beneath it.
export function FieldExpertCalendar({ expertId }: { expertId: string }) {
    const navigate = useNavigate();
    const [filter, setFilter] = useState<FilterKey>("consultations");
    const [date, setDate] = useState<Date | undefined>(new Date());
    const [consultations, setConsultations] = useState<Order[]>([]);

    useEffect(() => {
        if (!expertId) return;
        const unsub = subscribeToProviderConsultationOrders(expertId, setConsultations);
        return () => unsub();
    }, [expertId]);

    // Group consultation orders by their scheduled day.
    const byDay = useMemo(() => {
        const map = new Map<string, Order[]>();
        for (const o of consultations) {
            const d = orderDay(o);
            if (!d) continue;
            const key = dayKey(d);
            const list = map.get(key) ?? [];
            list.push(o);
            map.set(key, list);
        }
        return map;
    }, [consultations]);

    // Days that have consultations, to highlight on the calendar.
    const markedDays = useMemo(
        () =>
            consultations
                .map(orderDay)
                .filter((d): d is Date => d !== null),
        [consultations]
    );

    const selectedItems = filter === "exams" || !date ? [] : byDay.get(dayKey(date)) ?? [];

    const tabs: { id: FilterKey; label: string; icon: typeof CalendarDays }[] = [
        { id: "consultations", label: "Consultations", icon: CalendarDays },
        { id: "exams", label: "Exams", icon: GraduationCap },
    ];

    return (
        <div className="bg-white rounded-xl border shadow-lg overflow-hidden">
            {/* Filter header */}
            <div className="p-3 border-b bg-gradient-to-r from-yellow-50 to-amber-50">
                <div className="flex space-x-1 bg-white/60 rounded-lg p-1">
                    {tabs.map((tab) => {
                        const Icon = tab.icon;
                        const active = filter === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setFilter(tab.id)}
                                className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-all ${
                                    active
                                        ? "bg-[#FFDB58] text-white shadow-md"
                                        : "text-gray-600 hover:text-[#E6C34F] hover:bg-white/80"
                                }`}
                            >
                                <Icon size={16} />
                                <span className="text-xs">{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Calendar */}
            <div className="p-4">
                <Calendar
                    mode="single"
                    selected={date}
                    onSelect={setDate}
                    className="rounded-md w-full [&_.rdp-day_selected]:bg-[#FFDB58] [&_.rdp-day_selected]:text-white [&_.rdp-day]:hover:bg-[#FFF4D6]"
                    captionLayout="dropdown"
                    modifiers={filter === "consultations" ? { hasItems: markedDays } : {}}
                    modifiersClassNames={{
                        hasItems:
                            "relative after:absolute after:bottom-1 after:left-1/2 after:-translate-x-1/2 after:w-1.5 after:h-1.5 after:rounded-full after:bg-[#E6C34F]",
                    }}
                />
            </div>

            {/* Day list */}
            <div className="px-4 pb-4">
                <div className="bg-gradient-to-br from-yellow-50 to-amber-50 rounded-lg p-4 border border-yellow-100">
                    <h4 className="text-sm font-semibold text-gray-800 mb-3">
                        {filter === "exams"
                            ? "Exams"
                            : date
                                ? date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
                                : "Consultations"}
                    </h4>

                    {filter === "exams" ? (
                        <p className="text-sm text-gray-500">Course exams will appear here once Courses launch.</p>
                    ) : selectedItems.length === 0 ? (
                        <p className="text-sm text-gray-500">No consultations scheduled for this day.</p>
                    ) : (
                        <div className="space-y-2">
                            {selectedItems.map((o) => (
                                <Card
                                    key={o.id}
                                    className="cursor-pointer hover:shadow-md transition-shadow"
                                    onClick={() => navigate(`/bookings/consultations/${o.id}`)}
                                >
                                    <CardContent className="flex items-center justify-between gap-2 p-3">
                                        <div className="flex flex-col items-start min-w-0">
                                            <p className="text-sm font-medium truncate">
                                                {o.consultationName || o.service?.serviceName || "Consultation"}
                                            </p>
                                            <p className="text-xs text-gray-500 truncate">
                                                {o.userName || "Client"}
                                                {o.preferredTime ? ` · ${o.preferredTime}` : ""}
                                            </p>
                                        </div>
                                        <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default FieldExpertCalendar;
