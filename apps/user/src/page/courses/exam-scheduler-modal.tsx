import { useState } from "react";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select";
import type { CourseDocument } from "@easybuka/shared";
import { scheduleCourseExam } from "@/services/courseService";
import { toast } from "sonner";
import { CalendarDays, Clock, AlertCircle } from "lucide-react";

interface ExamSchedulerModalProps {
    isOpen: boolean;
    onClose: () => void;
    course: CourseDocument;
    userId: string;
    onScheduledSuccess: (date: string, time: string) => void;
}

export function ExamSchedulerModal({
    isOpen,
    onClose,
    course,
    userId,
    onScheduledSuccess
}: ExamSchedulerModalProps) {
    const examConfig = course.examConfig || {};
    const allowedDays = examConfig.availableDays || [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday"
    ];
    const allowedSlots = examConfig.availableTimeSlots || [
        "10:00 AM",
        "01:00 PM",
        "04:00 PM",
        "07:00 PM"
    ];

    const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
    const [selectedTime, setSelectedTime] = useState<string>(allowedSlots[0] || "10:00 AM");
    const [isSaving, setIsSaving] = useState(false);

    // Day of week check: only allow days configured by the provider
    const isDayDisabled = (date: Date): boolean => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (date < today) return true;

        if (examConfig.scheduleType === "specific_days" && allowedDays.length > 0) {
            const dayNames = [
                "Sunday",
                "Monday",
                "Tuesday",
                "Wednesday",
                "Thursday",
                "Friday",
                "Saturday"
            ];
            const dayName = dayNames[date.getDay()];
            return !allowedDays.includes(dayName);
        }

        return false;
    };

    const handleConfirmSchedule = async () => {
        if (!selectedDate) {
            toast.error("Please choose an exam date");
            return;
        }

        const dateStr = selectedDate.toISOString().split("T")[0];

        try {
            setIsSaving(true);
            await scheduleCourseExam(userId, course.id, dateStr, selectedTime);
            toast.success(`Exam scheduled for ${selectedDate.toLocaleDateString()} at ${selectedTime}!`);
            onScheduledSuccess(dateStr, selectedTime);
            onClose();
        } catch (err: any) {
            console.error("Failed to schedule exam:", err);
            toast.error(err?.message || "Failed to schedule exam. Please try again.");
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent className="max-w-md w-full bg-white rounded-2xl p-6 sm:p-7">
                <DialogHeader className="text-left space-y-2">
                    <div className="flex items-center gap-2 text-amber-600 font-semibold text-xs tracking-wider uppercase">
                        <CalendarDays className="w-4 h-4" /> Provider Exam Schedule
                    </div>
                    <DialogTitle className="text-xl font-bold text-gray-900">
                        Schedule Your Certification Exam
                    </DialogTitle>
                    <DialogDescription className="text-xs text-gray-500">
                        Choose a date and time slot from the instructor's allowed exam schedule. The exam is timed for{" "}
                        <span className="font-bold text-gray-700">{examConfig.durationMinutes || 60} minutes</span>.
                    </DialogDescription>
                </DialogHeader>

                {/* Days of week guidance */}
                {examConfig.scheduleType === "specific_days" && (
                    <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl p-3 text-xs text-amber-800 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                            <p className="font-semibold">Instructor Active Exam Days:</p>
                            <p className="text-amber-700 mt-0.5">{allowedDays.join(", ")}</p>
                        </div>
                    </div>
                )}

                {/* Calendar Picker */}
                <div className="flex justify-center p-2 bg-gray-50 rounded-xl border border-gray-100">
                    <Calendar
                        mode="single"
                        selected={selectedDate}
                        onSelect={setSelectedDate}
                        disabled={isDayDisabled}
                        className="rounded-md"
                    />
                </div>

                {/* Time Slot Picker */}
                <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-gray-500" />
                        Available Time Slot
                    </label>
                    <Select value={selectedTime} onValueChange={setSelectedTime}>
                        <SelectTrigger className="w-full bg-white">
                            <SelectValue placeholder="Select Time Slot" />
                        </SelectTrigger>
                        <SelectContent>
                            {allowedSlots.map((slot) => (
                                <SelectItem key={slot} value={slot}>
                                    {slot}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                {/* Footer Buttons */}
                <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-2">
                    <Button
                        type="button"
                        variant="outline"
                        className="w-full sm:w-1/2"
                        onClick={onClose}
                        disabled={isSaving}
                    >
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        className="w-full sm:w-1/2 bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400"
                        onClick={handleConfirmSchedule}
                        disabled={!selectedDate || isSaving}
                    >
                        {isSaving ? "Saving..." : "Confirm Schedule"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
