import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
    getCourseById,
    getUserCourseEnrollment,
    submitExamAnswers
} from "@/services/courseService";
import { useAuth } from "@/context/auth-context";
import type { CourseDocument, CourseExamQuestion } from "@easybuka/shared";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter
} from "@/components/ui/dialog";
import {
    Clock,
    Flag,
    CheckCircle2,
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

const EXAM_ANSWER_MAX = 5000;
const examAnswerSchema = z.string().max(EXAM_ANSWER_MAX, `Answers can be at most ${EXAM_ANSWER_MAX.toLocaleString("en-NG")} characters`);
import { BrandLoader } from "@/components/auth/BrandLoader";

function CourseExamPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();

    const [course, setCourse] = useState<CourseDocument | null>(null);
    const [loading, setLoading] = useState(true);

    // Exam State
    const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
    const [answers, setAnswers] = useState<Record<string, any>>({});
    const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<Set<string>>(new Set());
    const [timeLeftSeconds, setTimeLeftSeconds] = useState(3600); // default 60 mins
    const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const timerRef = useRef<any>(null);
    const hasAutoSubmittedRef = useRef(false);
    const answersRef = useRef<Record<string, any>>({});
    const courseRef = useRef<CourseDocument | null>(null);
    const isSubmittingRef = useRef(false);

    // Keep answersRef fresh for timer interval callback without stale closure
    useEffect(() => {
        answersRef.current = answers;
    }, [answers]);

    useEffect(() => {
        if (!id) return;
        loadExamData(id);

        return () => {
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }
        };
    }, [id, user?.uid]);

    const loadExamData = async (courseId: string) => {
        try {
            setLoading(true);
            const courseData = await getCourseById(courseId);
            setCourse(courseData);
            courseRef.current = courseData;

            if (!user?.uid) {
                toast.error("Please log in to take this exam");
                navigate(`/courses/${courseId}`);
                return;
            }

            const enrollData = await getUserCourseEnrollment(user.uid, courseId);
            if (!enrollData || enrollData.paymentStatus !== "paid") {
                toast.error("You must enroll in this course to take the exam");
                navigate(`/courses/${courseId}`);
                return;
            }

            // Check if already passed or max attempts exceeded
            const attempts = enrollData.examAttempts || [];
            const baseMaxAttempts = courseData?.examConfig?.maxAttempts || 3;
            const additionalAttempts = Number(enrollData.additionalMaxAttempts || 0);
            const maxAttempts = baseMaxAttempts + additionalAttempts;

            if (enrollData.passed) {
                toast.success("You have already passed this certification exam! View your certificate.");
                navigate(
                    enrollData.certificateId
                        ? `/verify-certificate/${enrollData.certificateId}`
                        : `/courses/${courseId}/certificate`
                );
                return;
            }

            if (attempts.length >= maxAttempts) {
                toast.error(`You have reached the maximum allowed attempts (${maxAttempts}) for this exam.`);
                navigate(`/courses/${courseId}/learn`);
                return;
            }

            // Check cooldown period between failed attempts
            const cooldownHours = Number(courseData?.examConfig?.cooldownHours || 0);
            if (cooldownHours > 0 && attempts.length > 0) {
                const lastAttempt = attempts[attempts.length - 1];
                const lastSubmittedAt = lastAttempt.submittedAt?.toDate
                    ? lastAttempt.submittedAt.toDate()
                    : lastAttempt.submittedAt ? new Date(lastAttempt.submittedAt) : null;
                if (lastSubmittedAt) {
                    const hoursElapsed = (Date.now() - lastSubmittedAt.getTime()) / (1000 * 60 * 60);
                    if (hoursElapsed < cooldownHours && !lastAttempt.passed) {
                        const hoursRemaining = Math.max(1, Math.ceil(cooldownHours - hoursElapsed));
                        toast.error(`Cooldown in effect. Please wait ${hoursRemaining} hour(s) before attempting again.`);
                        navigate(`/courses/${courseId}/learn`);
                        return;
                    }
                }
            }

            // Enforce the instructor's exam schedule: for "specific_days" /
            // "date_range" courses, the exam can only be entered on the day the
            // student scheduled it.
            const scheduleType = courseData?.examConfig?.scheduleType || "anytime";
            if (scheduleType !== "anytime") {
                const todayStr = new Date().toISOString().split("T")[0];
                const schedule = enrollData.examSchedule;
                if (schedule?.status !== "scheduled" || schedule.scheduledDate !== todayStr) {
                    toast.error("This exam requires a scheduled date. Please schedule your exam from the course page.");
                    navigate(`/courses/${courseId}/learn`);
                    return;
                }
            }

            // Set duration from config
            const durationMins = courseData?.examConfig?.durationMinutes || 60;
            const totalSecs = Math.max(60, durationMins * 60);
            setTimeLeftSeconds(totalSecs);

            // Start countdown timer
            startTimer(totalSecs);
        } catch (error) {
            console.error("Error loading exam:", error);
            toast.error("Failed to load exam");
        } finally {
            setLoading(false);
        }
    };

    const startTimer = (initialSeconds: number) => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }

        let remaining = Math.max(0, initialSeconds);
        setTimeLeftSeconds(remaining);

        timerRef.current = setInterval(() => {
            remaining -= 1;
            const clamped = Math.max(0, remaining);
            setTimeLeftSeconds(clamped);

            if (remaining <= 0) {
                if (timerRef.current) {
                    clearInterval(timerRef.current);
                    timerRef.current = null;
                }
                if (!hasAutoSubmittedRef.current) {
                    hasAutoSubmittedRef.current = true;
                    toast.warning("Time has expired! Submitting your exam automatically...", {
                        id: "exam-time-expired"
                    });
                    executeSubmit(answersRef.current);
                }
            }
        }, 1000);
    };

    const questions: CourseExamQuestion[] = course?.examConfig?.questions || [];
    const currentQuestion = questions[currentQuestionIndex];

    const handleSelectOption = (questionId: string, optionIndex: number) => {
        setAnswers((prev) => ({
            ...prev,
            [questionId]: optionIndex
        }));
    };

    const handleTextAnswer = (questionId: string, text: string) => {
        const parsedAnswer = examAnswerSchema.safeParse(text);
        if (!parsedAnswer.success) toast.error(parsedAnswer.error.issues[0].message);
        setAnswers((prev) => ({
            ...prev,
            [questionId]: parsedAnswer.success ? text : text.slice(0, EXAM_ANSWER_MAX)
        }));
    };

    const toggleFlagQuestion = (questionId: string) => {
        setFlaggedQuestionIds((prev) => {
            const next = new Set(prev);
            if (next.has(questionId)) {
                next.delete(questionId);
            } else {
                next.add(questionId);
            }
            return next;
        });
    };

    const executeSubmit = async (submissionAnswers: Record<string, any>) => {
        const targetCourse = courseRef.current || course;
        if (!targetCourse || isSubmittingRef.current) return;

        try {
            isSubmittingRef.current = true;
            setIsSubmitting(true);
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }

            const result = await submitExamAnswers(targetCourse.id, submissionAnswers);

            toast.success("Exam submitted successfully!");
            navigate(`/courses/${targetCourse.id}/exam/result`, {
                replace: true,
                state: {
                    result,
                    courseTitle: targetCourse.title,
                    courseId: targetCourse.id,
                    passingScore: targetCourse.examConfig?.passingScorePercentage || 70
                }
            });
        } catch (error: any) {
            console.error("Exam submission error:", error);
            toast.error(error?.message || "Failed to submit exam. Please try again.");
            setIsSubmitting(false);
            isSubmittingRef.current = false;
            hasAutoSubmittedRef.current = false; // Allow manual retry if request failed
        }
    };

    const handleFinalSubmit = () => {
        executeSubmit(answers);
    };

    const formatTimer = (totalSeconds: number) => {
        const clamped = Math.max(0, Math.floor(totalSeconds));
        const m = Math.floor(clamped / 60);
        const s = clamped % 60;
        return `${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[70vh]">
                <BrandLoader size="md" message="Entering secure exam environment..." />
            </div>
        );
    }

    if (!course || questions.length === 0) {
        return (
            <div className="text-center py-20">
                <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-3" />
                <h3 className="text-lg font-bold text-gray-800">No Exam Questions Available</h3>
                <p className="text-gray-500 text-sm mt-1">The instructor is currently preparing the question bank.</p>
                <Button className="mt-6 bg-[#FFDB58] text-gray-950 font-bold" onClick={() => navigate(`/courses/${id}/learn`)}>
                    Return to Classroom
                </Button>
            </div>
        );
    }

    const answeredCount = Object.keys(answers).length;
    const isFlagged = currentQuestion ? flaggedQuestionIds.has(currentQuestion.id) : false;

    return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
            {/* Top Exam Status Bar */}
            <header className="h-16 border-b border-slate-800 bg-slate-900 px-6 flex items-center justify-between sticky top-0 z-30">
                <div className="flex items-center gap-3">
                    <span className="bg-amber-400/20 text-amber-400 font-bold text-xs px-2.5 py-1 rounded-md border border-amber-400/30 uppercase">
                        Certification Exam
                    </span>
                    <h2 className="text-sm sm:text-base font-bold text-white truncate max-w-sm sm:max-w-md">
                        {course.title}
                    </h2>
                </div>

                {/* Countdown Timer */}
                <div className="flex items-center gap-4">
                    <div
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl border text-sm font-mono font-bold ${
                            timeLeftSeconds < 300
                                ? "bg-rose-950/80 border-rose-500 text-rose-300 animate-pulse"
                                : "bg-slate-800 border-slate-700 text-amber-400"
                        }`}
                    >
                        <Clock className="w-4 h-4" />
                        <span>{formatTimer(timeLeftSeconds)}</span>
                    </div>

                    <Button
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                        onClick={() => setIsSubmitModalOpen(true)}
                    >
                        Finish & Submit Exam
                    </Button>
                </div>
            </header>

            {/* Exam Workspace */}
            <div className="flex-1 grid lg:grid-cols-12 max-w-7xl w-full mx-auto p-4 sm:p-6 gap-6">
                {/* Left: Question Box (8 cols) */}
                <div className="lg:col-span-8 flex flex-col justify-between bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
                    <div className="space-y-6">
                        {/* Question Meta & Flag Button */}
                        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                                Question {currentQuestionIndex + 1} of {questions.length} • {currentQuestion.points || 1} Pt
                            </span>

                            <button
                                type="button"
                                onClick={() => toggleFlagQuestion(currentQuestion.id)}
                                className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                                    isFlagged
                                        ? "bg-amber-500/20 border-amber-400 text-amber-300"
                                        : "border-slate-700 text-slate-400 hover:text-slate-200"
                                }`}
                            >
                                <Flag className={`w-3.5 h-3.5 ${isFlagged ? "fill-amber-400" : ""}`} />
                                {isFlagged ? "Flagged for Review" : "Flag for Review"}
                            </button>
                        </div>

                        {/* Question Text */}
                        <h3 className="text-lg sm:text-xl font-bold text-white leading-relaxed">
                            {currentQuestion.question}
                        </h3>

                        {/* Answer Options */}
                        {currentQuestion.type === "open_ended" ? (
                            <div className="space-y-2">
                                <label className="text-xs text-slate-400">Your written answer / explanation:</label>
                                <textarea
                                    rows={6}
                                    value={answers[currentQuestion.id] || ""}
                                    onChange={(e) => handleTextAnswer(currentQuestion.id, e.target.value)}
                                    placeholder="Type your response here..."
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-4 text-sm text-slate-100 focus:outline-none focus:border-amber-400"
                                />
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {(currentQuestion.options || []).map((optText, optIdx) => {
                                    const isSelected = answers[currentQuestion.id] === optIdx;
                                    return (
                                        <button
                                            key={optIdx}
                                            type="button"
                                            onClick={() => handleSelectOption(currentQuestion.id, optIdx)}
                                            className={`w-full text-left p-4 rounded-xl border text-sm flex items-center gap-3.5 transition-all cursor-pointer ${
                                                isSelected
                                                    ? "bg-[#FFDB58]/15 border-[#FFDB58] text-[#FFDB58] font-bold shadow-md"
                                                    : "bg-slate-950/60 border-slate-800 text-slate-300 hover:bg-slate-800"
                                            }`}
                                        >
                                            <span
                                                className={`w-7 h-7 rounded-full border flex items-center justify-center text-xs font-bold shrink-0 ${
                                                    isSelected
                                                        ? "border-[#FFDB58] bg-[#FFDB58] text-gray-950"
                                                        : "border-slate-700 text-slate-400"
                                                }`}
                                            >
                                                {String.fromCharCode(65 + optIdx)}
                                            </span>
                                            <span className="leading-snug">{optText}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Bottom Question Nav buttons */}
                    <div className="pt-6 border-t border-slate-800 flex items-center justify-between">
                        <Button
                            variant="outline"
                            className="border-slate-700 text-slate-300 hover:bg-slate-800"
                            onClick={() => setCurrentQuestionIndex((prev) => Math.max(0, prev - 1))}
                            disabled={currentQuestionIndex === 0}
                        >
                            <ArrowLeft className="w-4 h-4 mr-2" />
                            Previous
                        </Button>

                        {currentQuestionIndex < questions.length - 1 ? (
                            <Button
                                className="bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400"
                                onClick={() => setCurrentQuestionIndex((prev) => Math.min(questions.length - 1, prev + 1))}
                            >
                                Next
                                <ArrowRight className="w-4 h-4 ml-2" />
                            </Button>
                        ) : (
                            <Button
                                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                                onClick={() => setIsSubmitModalOpen(true)}
                            >
                                Review & Submit →
                            </Button>
                        )}
                    </div>
                </div>

                {/* Right: Question Palette (4 cols) */}
                <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6">
                    <div>
                        <h4 className="text-sm font-bold text-white uppercase tracking-wider">
                            Question Palette
                        </h4>
                        <p className="text-xs text-slate-400 mt-1">
                            {answeredCount} of {questions.length} Answered
                        </p>
                    </div>

                    {/* Legend */}
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                        <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full bg-emerald-500" /> Answered
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full bg-amber-400" /> Flagged
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full bg-slate-800 border border-slate-700" /> Unanswered
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full border-2 border-[#FFDB58]" /> Current
                        </div>
                    </div>

                    {/* Question Buttons Grid */}
                    <div className="grid grid-cols-5 gap-2.5 pt-2">
                        {questions.map((q, idx) => {
                            const isAnswered = answers[q.id] !== undefined && answers[q.id] !== "";
                            const isQFlagged = flaggedQuestionIds.has(q.id);
                            const isCurrent = idx === currentQuestionIndex;

                            let btnColor = "bg-slate-800 border-slate-700 text-slate-400";
                            if (isAnswered) {
                                btnColor = "bg-emerald-600 text-white border-emerald-500 font-bold";
                            }
                            if (isQFlagged) {
                                btnColor = "bg-amber-400 text-gray-950 border-amber-300 font-bold";
                            }

                            return (
                                <button
                                    key={q.id || idx}
                                    type="button"
                                    onClick={() => setCurrentQuestionIndex(idx)}
                                    className={`h-10 rounded-xl border text-xs font-mono transition-all cursor-pointer flex items-center justify-center ${btnColor} ${
                                        isCurrent ? "ring-2 ring-[#FFDB58] ring-offset-2 ring-offset-slate-900" : ""
                                    }`}
                                >
                                    {idx + 1}
                                </button>
                            );
                        })}
                    </div>

                    {/* Submit Box */}
                    <div className="pt-4 border-t border-slate-800 space-y-3">
                        <Button
                            className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-5"
                            onClick={() => setIsSubmitModalOpen(true)}
                        >
                            <CheckCircle2 className="w-4 h-4 mr-2" />
                            Submit Exam
                        </Button>
                        <p className="text-[11px] text-center text-slate-500">
                            You can review flagged questions before final submission.
                        </p>
                    </div>
                </div>
            </div>

            {/* Submit Confirmation Dialog */}
            <Dialog open={isSubmitModalOpen} onOpenChange={setIsSubmitModalOpen}>
                <DialogContent className="max-w-md w-full bg-slate-900 border border-slate-800 text-slate-100 rounded-2xl p-6">
                    <DialogHeader className="text-left space-y-2">
                        <DialogTitle className="text-xl font-bold text-white">
                            Ready to Submit Your Exam?
                        </DialogTitle>
                        <DialogDescription className="text-xs text-slate-400">
                            Once submitted, your answers will be locked and graded automatically.
                        </DialogDescription>
                    </DialogHeader>

                    {/* Summary Stats */}
                    <div className="grid grid-cols-2 gap-3 py-3 text-xs">
                        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-center">
                            <p className="text-slate-400">Answered</p>
                            <p className="text-lg font-bold text-emerald-400 mt-1">
                                {answeredCount} / {questions.length}
                            </p>
                        </div>
                        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-center">
                            <p className="text-slate-400">Flagged for Review</p>
                            <p className="text-lg font-bold text-amber-400 mt-1">
                                {flaggedQuestionIds.size}
                            </p>
                        </div>
                    </div>

                    {answeredCount < questions.length && (
                        <div className="p-3 bg-amber-950/50 border border-amber-400/40 rounded-xl text-xs text-amber-300 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <p>
                                You have {questions.length - answeredCount} unanswered questions. Unanswered questions will
                                receive 0 points.
                            </p>
                        </div>
                    )}

                    <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-2">
                        <Button
                            variant="outline"
                            className="w-full sm:w-1/2 border-slate-700 text-slate-300 hover:bg-slate-800"
                            onClick={() => setIsSubmitModalOpen(false)}
                            disabled={isSubmitting}
                        >
                            Keep Working
                        </Button>
                        <Button
                            className="w-full sm:w-1/2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                            onClick={() => handleFinalSubmit()}
                            disabled={isSubmitting}
                        >
                            {isSubmitting ? "Grading..." : "Confirm & Submit"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

export default CourseExamPage;
