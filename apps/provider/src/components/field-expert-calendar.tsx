import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Calendar } from "@/components/ui/calendar.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import { CalendarDays, GraduationCap, ChevronRight, Clock } from "lucide-react";
import { subscribeToProviderConsultationOrders } from "@/services/services.tsx";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import type { Order } from "@/pages/bookings/bookings.tsx";
import type { CourseEnrollment } from "@easybuka/shared";

type FilterKey = "consultations" | "exams";

// Local YYYY-MM-DD key for a consultation order's scheduled day
const orderDay = (order: Order): Date | null => {
    if (order.dueDate?.toDate) return order.dueDate.toDate();
    if (order.preferredDate) {
        const d = new Date(order.preferredDate);
        if (!isNaN(d.getTime())) return d;
    }
    return null;
};

// Local YYYY-MM-DD key for a course exam's scheduled day
const examDay = (enr: CourseEnrollment): Date | null => {
    const raw = enr.examSchedule?.scheduledDate;
    if (!raw) return null;
    if ((raw as any)?.toDate) return (raw as any).toDate();
    const d = new Date(raw);
    if (!isNaN(d.getTime())) return d;
    return null;
};

const dayKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function FieldExpertCalendar({ expertId }: { expertId: string }) {
    const navigate = useNavigate();
    const [filter, setFilter] = useState<FilterKey>("consultations");
    const [date, setDate] = useState<Date | undefined>(new Date());
    const [consultations, setConsultations] = useState<Order[]>([]);
    const [enrollments, setEnrollments] = useState<CourseEnrollment[]>([]);
    const [detailsModalOpen, setDetailsModalOpen] = useState(false);

    useEffect(() => {
        if (!expertId) return;

        // 1. Subscribe to consultation orders
        const unsubConsultations = subscribeToProviderConsultationOrders(expertId, setConsultations);

        // 2. Subscribe to course enrollments & scheduled exams
        const enrollmentsRef = collection(db, "courseEnrollments");
        const qExams = query(enrollmentsRef, where("providerId", "==", expertId));
        const unsubExams = onSnapshot(qExams, (snap) => {
            const list: CourseEnrollment[] = [];
            snap.forEach((d) => {
                list.push({ ...(d.data() as CourseEnrollment), id: d.id });
            });
            setEnrollments(list);
        });

        return () => {
            unsubConsultations();
            unsubExams();
        };
    }, [expertId]);

    // Group consultation orders by their scheduled day
    const consultationsByDay = useMemo(() => {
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

    // Group course exam enrollments by their scheduled day
    const examsByDay = useMemo(() => {
        const map = new Map<string, CourseEnrollment[]>();
        for (const e of enrollments) {
            const d = examDay(e);
            if (!d) continue;
            const key = dayKey(d);
            const list = map.get(key) ?? [];
            list.push(e);
            map.set(key, list);
        }
        return map;
    }, [enrollments]);

    // Days that have consultations, to highlight on the calendar
    const markedConsultationDays = useMemo(
        () =>
            consultations
                .map(orderDay)
                .filter((d): d is Date => d !== null),
        [consultations]
    );

    // Days that have scheduled course exams, to highlight on the calendar
    const markedExamDays = useMemo(
        () =>
            enrollments
                .map(examDay)
                .filter((d): d is Date => d !== null),
        [enrollments]
    );

    const selectedConsultations = !date ? [] : consultationsByDay.get(dayKey(date)) ?? [];
    const selectedExams = !date ? [] : examsByDay.get(dayKey(date)) ?? [];

    const tabs: { id: FilterKey; label: string; icon: typeof CalendarDays }[] = [
        { id: "consultations", label: "Consultations", icon: CalendarDays },
        { id: "exams", label: "Exams", icon: GraduationCap },
    ];

    return (
        <div className="bg-white rounded-xl border shadow-lg overflow-hidden max-w-md w-full">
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
                                className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-all cursor-pointer ${
                                    active
                                        ? "bg-[#FFDB58] text-white shadow-md font-semibold"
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
                    modifiers={{
                        hasItems: filter === "consultations" ? markedConsultationDays : markedExamDays
                    }}
                    modifiersClassNames={{
                        hasItems:
                            "relative after:absolute after:bottom-1 after:left-1/2 after:-translate-x-1/2 after:w-1.5 after:h-1.5 after:rounded-full after:bg-[#E6C34F]",
                    }}
                />
            </div>

            {/* Day list */}
            <div className="px-4 pb-4">
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 text-left">
                    {/* Header */}
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200/60">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <CalendarDays className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <h4 className="text-xs font-semibold text-gray-900 truncate">
                                {date
                                    ? date.toLocaleDateString("en-GB", {
                                          weekday: "short",
                                          day: "numeric",
                                          month: "short",
                                          year: "numeric",
                                      })
                                    : "Selected Date"}
                            </h4>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[10px] font-semibold text-amber-800 bg-amber-100/90 px-2 py-0.5 rounded-full">
                                {filter === "consultations"
                                    ? `${selectedConsultations.length} booking${selectedConsultations.length === 1 ? "" : "s"}`
                                    : `${selectedExams.length} exam${selectedExams.length === 1 ? "" : "s"}`}
                            </span>
                            {((filter === "consultations" && selectedConsultations.length > 2) ||
                                (filter === "exams" && selectedExams.length > 2)) && (
                                <button
                                    type="button"
                                    onClick={() => setDetailsModalOpen(true)}
                                    className="text-[10px] font-medium text-amber-700 hover:text-amber-800 hover:underline cursor-pointer"
                                >
                                    View All
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Content */}
                    <div className="pt-2">
                        {filter === "consultations" ? (
                            selectedConsultations.length === 0 ? (
                                <p className="text-[11px] text-gray-400 py-1.5 text-center">
                                    No consultations scheduled for this date.
                                </p>
                            ) : (
                                <div className="space-y-1.5">
                                    {selectedConsultations.slice(0, 2).map((o) => {
                                        const title = o.consultationName || o.service?.serviceName || "Consultation";
                                        return (
                                            <div
                                                key={o.id}
                                                className="group p-2 bg-white hover:bg-amber-50/70 rounded-lg border border-slate-200/80 hover:border-amber-300 transition-all cursor-pointer shadow-2xs"
                                                onClick={() => navigate(`/bookings/consultations/${o.id}`)}
                                                title={`Click to view: ${title}`}
                                            >
                                                {/* Top line: icon + title */}
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <div className="w-5 h-5 rounded-md bg-amber-100/80 text-amber-800 flex items-center justify-center shrink-0">
                                                        <CalendarDays className="w-3 h-3 text-amber-700" />
                                                    </div>
                                                    <p className="text-xs font-semibold text-gray-900 truncate flex-1 leading-snug">
                                                        {title}
                                                    </p>
                                                    <ChevronRight className="w-3.5 h-3.5 text-gray-400 group-hover:text-amber-600 transition-colors shrink-0" />
                                                </div>

                                                {/* Bottom line: user & time */}
                                                <div className="flex items-center gap-2 mt-1 pl-7 text-[10px] text-gray-500">
                                                    <span className="truncate text-gray-600 font-medium">
                                                        {o.userName || "Client"}
                                                    </span>
                                                    {o.preferredTime && (
                                                        <>
                                                            <span className="text-gray-300">•</span>
                                                            <span className="text-amber-700 font-medium flex items-center gap-1 shrink-0">
                                                                <Clock className="w-2.5 h-2.5" />
                                                                {o.preferredTime}
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}

                                    {selectedConsultations.length > 2 && (
                                        <button
                                            type="button"
                                            onClick={() => setDetailsModalOpen(true)}
                                            className="w-full text-center py-1.5 bg-amber-50 hover:bg-amber-100/80 text-amber-800 border border-amber-200/70 rounded-lg text-[11px] font-medium transition-colors cursor-pointer"
                                        >
                                            + {selectedConsultations.length - 2} more booking{selectedConsultations.length - 2 === 1 ? "" : "s"} · View All
                                        </button>
                                    )}
                                </div>
                            )
                        ) : (
                            /* Exam Items for selected day */
                            selectedExams.length === 0 ? (
                                <p className="text-[11px] text-gray-400 py-1.5 text-center">
                                    No course exams scheduled for this date.
                                </p>
                            ) : (
                                <div className="space-y-1.5">
                                    {selectedExams.slice(0, 2).map((enr) => {
                                        const title = enr.courseTitle || "Course Certification Exam";
                                        return (
                                            <div
                                                key={enr.id}
                                                className="group p-2 bg-white hover:bg-amber-50/70 rounded-lg border border-slate-200/80 hover:border-amber-300 transition-all cursor-pointer shadow-2xs"
                                                onClick={() => navigate(`/bookings/grade-candidate?enrollmentId=${enr.id}`)}
                                                title={`Click to grade: ${title}`}
                                            >
                                                {/* Top line: icon + title + status */}
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <div className="w-5 h-5 rounded-md bg-amber-100/80 text-amber-800 flex items-center justify-center shrink-0">
                                                        <GraduationCap className="w-3 h-3 text-amber-700" />
                                                    </div>
                                                    <p className="text-xs font-semibold text-gray-900 truncate flex-1 leading-snug">
                                                        {title}
                                                    </p>
                                                    {enr.passed ? (
                                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shrink-0">
                                                            Passed
                                                        </span>
                                                    ) : enr.examSchedule?.status === "submitted" || enr.examSchedule?.status === "needs_review" ? (
                                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                                                            Needs Grade
                                                        </span>
                                                    ) : null}
                                                    <ChevronRight className="w-3.5 h-3.5 text-gray-400 group-hover:text-amber-600 transition-colors shrink-0" />
                                                </div>

                                                {/* Bottom line: candidate & time */}
                                                <div className="flex items-center gap-2 mt-1 pl-7 text-[10px] text-gray-500">
                                                    <span className="truncate text-gray-600 font-medium">
                                                        {enr.userName || "Student"}
                                                    </span>
                                                    {enr.examSchedule?.scheduledTime && (
                                                        <>
                                                            <span className="text-gray-300">•</span>
                                                            <span className="text-amber-700 font-medium flex items-center gap-1 shrink-0">
                                                                <Clock className="w-2.5 h-2.5" />
                                                                {enr.examSchedule.scheduledTime}
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}

                                    {selectedExams.length > 2 && (
                                        <button
                                            type="button"
                                            onClick={() => setDetailsModalOpen(true)}
                                            className="w-full text-center py-1.5 bg-amber-50 hover:bg-amber-100/80 text-amber-800 border border-amber-200/70 rounded-lg text-[11px] font-medium transition-colors cursor-pointer"
                                        >
                                            + {selectedExams.length - 2} more exam{selectedExams.length - 2 === 1 ? "" : "s"} · View All
                                        </button>
                                    )}
                                </div>
                            )
                        )}
                    </div>
                </div>
            </div>

            {/* Modal Dialog for complete scheduled item list */}
            <Dialog open={detailsModalOpen} onOpenChange={setDetailsModalOpen}>
                <DialogContent className="max-w-md w-[92vw] max-h-[80vh] flex flex-col p-0 overflow-hidden">
                    <DialogHeader className="p-4 pb-3 border-b bg-gradient-to-r from-amber-50/90 to-yellow-50/80">
                        <div className="flex items-center gap-2 text-amber-700 font-semibold text-xs tracking-wide uppercase">
                            {filter === "consultations" ? (
                                <>
                                    <CalendarDays className="w-4 h-4" /> Consultation Schedule
                                </>
                            ) : (
                                <>
                                    <GraduationCap className="w-4 h-4" /> Certification Exam Schedule
                                </>
                            )}
                        </div>
                        <DialogTitle className="text-base font-bold text-gray-900 mt-1">
                            {date
                                ? date.toLocaleDateString("en-GB", {
                                      weekday: "long",
                                      day: "numeric",
                                      month: "long",
                                      year: "numeric",
                                  })
                                : "Scheduled Items"}
                        </DialogTitle>
                        <DialogDescription className="text-xs text-gray-500">
                            {filter === "consultations"
                                ? `${selectedConsultations.length} consultation${selectedConsultations.length === 1 ? "" : "s"} scheduled for this date.`
                                : `${selectedExams.length} certification exam${selectedExams.length === 1 ? "" : "s"} scheduled for this date.`}
                        </DialogDescription>
                    </DialogHeader>

                    {/* Scrollable list inside Dialog */}
                    <div className="p-4 overflow-y-auto space-y-2.5 max-h-[55vh]">
                        {filter === "consultations" ? (
                            selectedConsultations.map((o) => {
                                const title = o.consultationName || o.service?.serviceName || "Consultation";
                                return (
                                    <div
                                        key={o.id}
                                        className="p-3 bg-white hover:bg-amber-50/60 rounded-xl border border-slate-200 transition-all flex flex-col gap-2"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                <p className="text-xs font-bold text-gray-900 leading-snug break-words">
                                                    {title}
                                                </p>
                                                <p className="text-[11px] text-gray-600 mt-0.5">
                                                    Client: <span className="font-semibold text-gray-800">{o.userName || "Anonymous Client"}</span>
                                                </p>
                                            </div>
                                            {o.preferredTime && (
                                                <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 flex items-center gap-1 border border-amber-200">
                                                    <Clock className="w-3 h-3" />
                                                    {o.preferredTime}
                                                </span>
                                            )}
                                        </div>

                                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                                            <span className="text-[10px] text-gray-400 capitalize">
                                                Status: {(o as any).status || "Pending"}
                                            </span>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-7 px-2.5 text-xs text-amber-700 hover:bg-amber-50 border-amber-300"
                                                onClick={() => {
                                                    setDetailsModalOpen(false);
                                                    navigate(`/bookings/consultations/${o.id}`);
                                                }}
                                            >
                                                View Booking &rarr;
                                            </Button>
                                        </div>
                                    </div>
                                );
                            })
                        ) : (
                            selectedExams.map((enr) => {
                                const title = enr.courseTitle || "Course Certification Exam";
                                return (
                                    <div
                                        key={enr.id}
                                        className="p-3 bg-white hover:bg-amber-50/60 rounded-xl border border-slate-200 transition-all flex flex-col gap-2"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <p className="text-xs font-bold text-gray-900 leading-snug break-words">
                                                        {title}
                                                    </p>
                                                    {enr.passed ? (
                                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                            Passed
                                                        </span>
                                                    ) : enr.examSchedule?.status === "submitted" || enr.examSchedule?.status === "needs_review" ? (
                                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                                            Needs Grade
                                                        </span>
                                                    ) : (
                                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                                            Scheduled
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[11px] text-gray-600 mt-0.5">
                                                    Candidate: <span className="font-semibold text-gray-800">{enr.userName || "Enrolled Student"}</span>
                                                </p>
                                            </div>
                                            {enr.examSchedule?.scheduledTime && (
                                                <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 flex items-center gap-1 border border-amber-200">
                                                    <Clock className="w-3 h-3" />
                                                    {enr.examSchedule.scheduledTime}
                                                </span>
                                            )}
                                        </div>

                                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                                            <span className="text-[10px] text-gray-400">
                                                Score: {enr.examScore != null ? `${enr.examScore}%` : "Not graded"}
                                            </span>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-7 px-2.5 text-xs text-amber-700 hover:bg-amber-50 border-amber-300"
                                                onClick={() => {
                                                    setDetailsModalOpen(false);
                                                    navigate(`/bookings/grade-candidate?enrollmentId=${enr.id}`);
                                                }}
                                            >
                                                Grade Candidate &rarr;
                                            </Button>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}

export default FieldExpertCalendar;

