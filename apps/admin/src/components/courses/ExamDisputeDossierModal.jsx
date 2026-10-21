import { useState, useMemo } from "react";
import { Dialog, DialogPanel, DialogTitle, DialogBackdrop } from "@headlessui/react";
import { format, isValid } from "date-fns";
import {
    ShieldAlert,
    CheckCircle2,
    XCircle,
    RotateCcw,
    Award,
    Clock,
    FileText,
    Video,
    User,
    HelpCircle,
    X,
    Filter,
    ChevronDown,
    ChevronUp,
    AlertTriangle,
    MessageSquare,
    Eye
} from "lucide-react";
import CustomButton from "../common/CustomButton";

const formatTs = (ts) => {
    if (!ts) return "—";
    if (ts.toDate && typeof ts.toDate === "function") {
        return format(ts.toDate(), "MMM d, yyyy 'at' h:mm a");
    }
    if (ts.seconds) {
        return format(new Date(ts.seconds * 1000), "MMM d, yyyy 'at' h:mm a");
    }
    const d = new Date(ts);
    if (isValid(d)) {
        return format(d, "MMM d, yyyy 'at' h:mm a");
    }
    return "—";
};

const CATEGORY_LABELS = {
    grading_error: "Grading / Score Calculation Error",
    answer_key_error: "Incorrect Answer Key in Marking Scheme",
    ambiguous_question: "Ambiguous or Unclear Question",
    technical_issue: "Technical / Platform Glitch",
    other: "General Dispute"
};

export default function ExamDisputeDossierModal({
    isOpen,
    onClose,
    enrollment,
    course,
    answerKey,
    onResolve,
    isResolving
}) {
    if (!isOpen || !enrollment) return null;

    const [activeFilter, setActiveFilter] = useState("all"); // "all" | "contested" | "incorrect"
    const [resolution, setResolution] = useState("uphold"); // "uphold" | "override" | "grant_retake"
    const [overrideScore, setOverrideScore] = useState(
        enrollment.finalGradePercentage !== undefined ? String(enrollment.finalGradePercentage) : "75"
    );
    const [adminNotes, setAdminNotes] = useState("");
    const [showAuditTrail, setShowAuditTrail] = useState(false);

    // Exam & Marking Scheme Data
    const questions = course?.examConfig?.questions || [];
    const passingThreshold = course?.examConfig?.passingScorePercentage || 70;
    const latestAttempt = enrollment.examAttempts?.[enrollment.examAttempts.length - 1] || null;
    const studentAnswers = latestAttempt?.answers || {};

    // Answer Key Lookup Map
    const answerKeyMap = useMemo(() => {
        const map = {};
        (answerKey?.questions || []).forEach((entry) => {
            if (entry && entry.id) {
                map[entry.id] = entry.correctOptionIndex;
            }
        });
        return map;
    }, [answerKey]);

    // Disputed questions set
    const disputedIds = useMemo(() => {
        return new Set(enrollment.disputedQuestionIds || []);
    }, [enrollment.disputedQuestionIds]);

    // Module assessment & in-video quiz stats
    const quizStats = useMemo(() => {
        const inVideoAnswers = Object.values(enrollment.progress?.inVideoAnswers || {});
        const moduleQuizAnswers = Object.values(enrollment.progress?.moduleQuizAnswers || {});

        const inVideoTotal = inVideoAnswers.length;
        const inVideoCorrect = inVideoAnswers.filter((a) => a?.isCorrect).length;

        const moduleQuizTotal = moduleQuizAnswers.length;
        const moduleQuizPassed = moduleQuizAnswers.filter((m) => m?.passed).length;

        return {
            inVideoTotal,
            inVideoCorrect,
            moduleQuizTotal,
            moduleQuizPassed
        };
    }, [enrollment.progress?.inVideoAnswers, enrollment.progress?.moduleQuizAnswers]);

    // Filter questions
    const filteredQuestions = useMemo(() => {
        return questions.filter((q) => {
            const studentAns = studentAnswers[q.id];
            const correctOptionIdx = answerKeyMap[q.id];
            const isContested = disputedIds.has(q.id);
            const isObjective = q.type !== "open_ended";
            const isIncorrect =
                isObjective &&
                (studentAns === undefined || Number(studentAns) !== Number(correctOptionIdx));

            if (activeFilter === "contested") return isContested;
            if (activeFilter === "incorrect") return isIncorrect;
            return true;
        });
    }, [questions, studentAnswers, answerKeyMap, disputedIds, activeFilter]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        const scoreNum = resolution === "override" ? Number(overrideScore) : undefined;
        await onResolve(resolution, scoreNum, adminNotes);
    };

    const isPassingOverride = Number(overrideScore) >= passingThreshold;

    return (
        <Dialog open={isOpen} as="div" className="relative z-50 focus:outline-none" onClose={onClose}>
            <DialogBackdrop className="fixed inset-0 bg-black/80 backdrop-blur-sm transition-opacity" />

            <div className="fixed inset-0 z-50 w-screen overflow-y-auto">
                <div className="flex min-h-full items-center justify-center p-2 sm:p-4 md:p-6">
                    <DialogPanel
                        transition
                        className="w-full max-w-5xl rounded-2xl bg-white shadow-2xl overflow-hidden border border-gray-200 duration-200 ease-out text-gray-900"
                    >
                        {/* Header */}
                        <div className="bg-slate-900 text-white p-5 sm:p-6 flex items-start justify-between border-b border-slate-800">
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center gap-1">
                                        <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                                        Exam Grade Dispute Dossier
                                    </span>
                                    <span className="text-xs text-slate-400">
                                        Filed: {formatTs(enrollment.disputedAt)}
                                    </span>
                                </div>
                                <DialogTitle as="h2" className="text-xl sm:text-2xl font-bold text-white">
                                    {course?.title || "Course Exam Review"}
                                </DialogTitle>
                                <p className="text-xs text-slate-300">
                                    Learner: <strong className="text-white">{enrollment.userName || "Student"}</strong> ({enrollment.userEmail || "—"}) • Instructor: <strong className="text-white">{course?.providerName || "Provider"}</strong>
                                </p>
                            </div>

                            <button
                                onClick={onClose}
                                className="text-slate-400 hover:text-white p-2 rounded-lg hover:bg-slate-800 transition-colors"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-5 sm:p-6 space-y-6 max-h-[78vh] overflow-y-auto">
                            {/* Dispute Claims & Rebuttal Grid */}
                            <div className="grid md:grid-cols-2 gap-4">
                                {/* Student Claim Card */}
                                <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/60 space-y-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                                            <AlertTriangle className="w-4 h-4 text-rose-600" />
                                            Student's Dispute Claim
                                        </span>
                                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-200 text-rose-800">
                                            {CATEGORY_LABELS[enrollment.disputeCategory] || "General Dispute"}
                                        </span>
                                    </div>
                                    <p className="text-xs text-gray-800 italic bg-white p-3 rounded-lg border border-rose-100 shadow-xs">
                                        &quot;{enrollment.disputeReason || "No explanation provided"}&quot;
                                    </p>
                                    {disputedIds.size > 0 && (
                                        <div className="text-[11px] text-rose-800">
                                            Contested Questions:{" "}
                                            <span className="font-semibold">
                                                {Array.from(disputedIds).join(", ")}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {/* Instructor Rebuttal Card */}
                                <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/60 space-y-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
                                            <MessageSquare className="w-4 h-4 text-blue-600" />
                                            Instructor Statement / Rebuttal
                                        </span>
                                        <span className="text-[10px] text-blue-700">
                                            {enrollment.providerRebuttalAt
                                                ? formatTs(enrollment.providerRebuttalAt)
                                                : "Original Feedback"}
                                        </span>
                                    </div>

                                    {enrollment.providerRebuttal ? (
                                        <p className="text-xs text-gray-800 bg-white p-3 rounded-lg border border-blue-100 shadow-xs whitespace-pre-wrap">
                                            {enrollment.providerRebuttal}
                                        </p>
                                    ) : enrollment.instructorFeedback ? (
                                        <p className="text-xs text-gray-800 bg-white p-3 rounded-lg border border-blue-100 shadow-xs">
                                            Instructor Grading Feedback: &quot;{enrollment.instructorFeedback}&quot;
                                        </p>
                                    ) : (
                                        <p className="text-xs text-gray-500 italic bg-white p-3 rounded-lg border border-blue-100 shadow-xs">
                                            No rebuttal or grading comments submitted by instructor yet.
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* Integrity & Course Engagement Signals */}
                            <div>
                                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2">
                                    Student Engagement & Academic Integrity Signals
                                </h3>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                    {/* Video Completion */}
                                    <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-1">
                                        <span className="text-[11px] text-gray-500 flex items-center gap-1">
                                            <Video className="w-3.5 h-3.5 text-gray-400" /> Course Progress
                                        </span>
                                        <p className="text-base font-bold text-gray-900">
                                            {enrollment.progress?.completionPercentage || 0}%
                                        </p>
                                        <span className="text-[10px] text-gray-500">
                                            {(enrollment.progress?.completedLessonIds || []).length} lessons finished
                                        </span>
                                    </div>

                                    {/* Quizzes & Module Assessments */}
                                    <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-1">
                                        <span className="text-[11px] text-gray-500 flex items-center gap-1">
                                            <HelpCircle className="w-3.5 h-3.5 text-gray-400" /> Module Quizzes
                                        </span>
                                        <p className="text-base font-bold text-gray-900">
                                            {quizStats.moduleQuizTotal > 0
                                                ? `${quizStats.moduleQuizPassed} / ${quizStats.moduleQuizTotal} passed`
                                                : `${quizStats.inVideoCorrect} / ${quizStats.inVideoTotal}`}
                                        </p>
                                        <span className="text-[10px] text-gray-500">
                                            {quizStats.moduleQuizTotal > 0
                                                ? `${Math.round((quizStats.moduleQuizPassed / quizStats.moduleQuizTotal) * 100)}% modules passed`
                                                : quizStats.inVideoTotal > 0
                                                ? `${Math.round((quizStats.inVideoCorrect / quizStats.inVideoTotal) * 100)}% accuracy`
                                                : "No quizzes taken"}
                                        </span>
                                    </div>

                                    {/* Exam Attempts */}
                                    <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-1">
                                        <span className="text-[11px] text-gray-500 flex items-center gap-1">
                                            <RotateCcw className="w-3.5 h-3.5 text-gray-400" /> Exam Attempts
                                        </span>
                                        <p className="text-base font-bold text-gray-900">
                                            Attempt {enrollment.examAttempts?.length || 1} of{" "}
                                            {(course?.examConfig?.maxAttempts || 3) +
                                                Number(enrollment.additionalMaxAttempts || 0)}
                                        </p>
                                        <span className="text-[10px] text-gray-500">
                                            Submitted {formatTs(latestAttempt?.submittedAt)}
                                        </span>
                                    </div>

                                    {/* Current Score */}
                                    <div
                                        className={`p-3 rounded-xl border space-y-1 ${
                                            enrollment.passed
                                                ? "bg-emerald-50 border-emerald-200"
                                                : "bg-amber-50 border-amber-200"
                                        }`}
                                    >
                                        <span className="text-[11px] font-semibold text-gray-600 flex items-center gap-1">
                                            <Award className="w-3.5 h-3.5 text-gray-500" /> Current Score
                                        </span>
                                        <p
                                            className={`text-base font-extrabold ${
                                                enrollment.passed ? "text-emerald-700" : "text-amber-700"
                                            }`}
                                        >
                                            {enrollment.finalGradePercentage !== undefined
                                                ? `${enrollment.finalGradePercentage}%`
                                                : "—"}
                                        </p>
                                        <span className="text-[10px] font-medium text-gray-500">
                                            Passing threshold: {passingThreshold}%
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Side-by-Side Exam Paper & Marking Scheme View */}
                            <div className="space-y-3">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-2">
                                    <div>
                                        <h3 className="font-bold text-sm text-gray-900 flex items-center gap-2">
                                            <FileText className="w-4 h-4 text-primary_b" />
                                            Exam Paper & Marking Scheme Comparison
                                        </h3>
                                        <p className="text-xs text-gray-500">
                                            Review candidate responses directly against the provider's official answer key and rubric.
                                        </p>
                                    </div>

                                    {/* Filters */}
                                    <div className="flex items-center gap-1.5 self-start sm:self-auto">
                                        <button
                                            type="button"
                                            onClick={() => setActiveFilter("all")}
                                            className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-all ${
                                                activeFilter === "all"
                                                    ? "bg-slate-900 text-white shadow-xs"
                                                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                                            }`}
                                        >
                                            All ({questions.length})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setActiveFilter("contested")}
                                            className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-all ${
                                                activeFilter === "contested"
                                                    ? "bg-rose-600 text-white shadow-xs"
                                                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                                            }`}
                                        >
                                            Contested ({disputedIds.size})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setActiveFilter("incorrect")}
                                            className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-all ${
                                                activeFilter === "incorrect"
                                                    ? "bg-amber-600 text-white shadow-xs"
                                                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                                            }`}
                                        >
                                            Incorrect Only
                                        </button>
                                    </div>
                                </div>

                                {/* Questions List */}
                                <div className="space-y-4">
                                    {filteredQuestions.length === 0 ? (
                                        <div className="p-8 text-center text-xs text-gray-500 bg-gray-50 rounded-xl border border-gray-100">
                                            No questions match the selected filter.
                                        </div>
                                    ) : (
                                        filteredQuestions.map((q, idx) => {
                                            const studentAns = studentAnswers[q.id];
                                            const correctOptionIdx = answerKeyMap[q.id];
                                            const isContested = disputedIds.has(q.id);
                                            const isObjective = q.type !== "open_ended";
                                            const isCorrect =
                                                isObjective &&
                                                studentAns !== undefined &&
                                                Number(studentAns) === Number(correctOptionIdx);

                                            return (
                                                <div
                                                    key={q.id || idx}
                                                    className={`p-4 rounded-xl border transition-all ${
                                                        isContested
                                                            ? "border-rose-300 bg-rose-50/20 shadow-xs"
                                                            : "border-gray-200 bg-white"
                                                    }`}
                                                >
                                                    {/* Question Header */}
                                                    <div className="flex items-start justify-between gap-3 mb-2">
                                                        <div className="flex items-center gap-2">
                                                            <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-800 text-xs font-bold flex items-center justify-center">
                                                                {idx + 1}
                                                            </span>
                                                            <h4 className="text-xs sm:text-sm font-bold text-gray-900">
                                                                {q.question}
                                                            </h4>
                                                        </div>

                                                        <div className="flex items-center gap-2 shrink-0">
                                                            <span className="text-[10px] text-gray-500 font-semibold bg-gray-100 px-2 py-0.5 rounded">
                                                                {q.points || 10} pts
                                                            </span>
                                                            {isContested && (
                                                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                                                    Contested
                                                                </span>
                                                            )}
                                                            {isObjective && (
                                                                <span
                                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                                                        isCorrect
                                                                            ? "bg-emerald-100 text-emerald-800"
                                                                            : "bg-rose-100 text-rose-800"
                                                                    }`}
                                                                >
                                                                    {isCorrect ? "Correct (+pts)" : "Incorrect (0 pts)"}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Content: Objective vs Subjective */}
                                                    {q.type === "open_ended" ? (
                                                        <div className="grid md:grid-cols-2 gap-3 mt-3">
                                                            {/* Provider Rubric / Scheme */}
                                                            <div className="p-3 bg-blue-50/60 rounded-lg border border-blue-200 text-xs space-y-1">
                                                                <p className="font-bold text-blue-900 text-[11px]">
                                                                    Provider Marking Scheme / Rubric:
                                                                </p>
                                                                <p className="text-gray-700 whitespace-pre-wrap">
                                                                    {q.explanation ||
                                                                        "Instructor evaluated response based on course curriculum standards."}
                                                                </p>
                                                            </div>

                                                            {/* Student Written Response */}
                                                            <div className="p-3 bg-gray-50 rounded-lg border border-gray-200 text-xs space-y-1">
                                                                <p className="font-bold text-gray-700 text-[11px]">
                                                                    Candidate's Submitted Response:
                                                                </p>
                                                                <p className="text-gray-900 whitespace-pre-wrap font-mono text-[11px]">
                                                                    {studentAns || "No response submitted."}
                                                                </p>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="space-y-1.5 mt-3">
                                                            {(q.options || []).map((opt, oIdx) => {
                                                                const isThisCorrect = oIdx === correctOptionIdx;
                                                                const isStudentChoice =
                                                                    studentAns !== undefined && Number(studentAns) === oIdx;

                                                                let itemStyle = "bg-white border-gray-200 text-gray-700";
                                                                if (isThisCorrect && isStudentChoice) {
                                                                    itemStyle =
                                                                        "bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold ring-1 ring-emerald-300";
                                                                } else if (isThisCorrect) {
                                                                    itemStyle =
                                                                        "bg-emerald-50/70 border-emerald-300 text-emerald-900 font-semibold";
                                                                } else if (isStudentChoice) {
                                                                    itemStyle =
                                                                        "bg-rose-50 border-rose-400 text-rose-950 font-semibold";
                                                                }

                                                                return (
                                                                    <div
                                                                        key={oIdx}
                                                                        className={`p-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${itemStyle}`}
                                                                    >
                                                                        <div className="flex items-center gap-2">
                                                                            <span className="font-bold">
                                                                                {String.fromCharCode(65 + oIdx)}.
                                                                            </span>
                                                                            <span>{opt}</span>
                                                                        </div>

                                                                        <div className="flex items-center gap-1.5 shrink-0">
                                                                            {isThisCorrect && (
                                                                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                                                                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                                                                    Official Answer
                                                                                </span>
                                                                            )}
                                                                            {isStudentChoice && (
                                                                                <span
                                                                                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded ${
                                                                                        isThisCorrect
                                                                                            ? "text-emerald-700 bg-emerald-200"
                                                                                            : "text-rose-700 bg-rose-100"
                                                                                    }`}
                                                                                >
                                                                                    {isThisCorrect ? (
                                                                                        <CheckCircle2 className="w-3 h-3" />
                                                                                    ) : (
                                                                                        <XCircle className="w-3 h-3" />
                                                                                    )}
                                                                                    Student Choice
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}

                                                            {/* Provider Answer Explanation */}
                                                            {q.explanation && (
                                                                <div className="mt-2 p-2.5 rounded-lg bg-emerald-50/50 border border-emerald-100 text-[11px] text-emerald-900">
                                                                    <span className="font-bold">Marking Scheme Explanation: </span>
                                                                    {q.explanation}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </div>

                            {/* Audit Trail Toggle */}
                            {enrollment.gradeHistory && enrollment.gradeHistory.length > 0 && (
                                <div className="border border-gray-200 rounded-xl overflow-hidden">
                                    <button
                                        type="button"
                                        onClick={() => setShowAuditTrail(!showAuditTrail)}
                                        className="w-full p-3 bg-gray-50 flex items-center justify-between text-xs font-semibold text-gray-700 hover:bg-gray-100"
                                    >
                                        <span>Grade History & Modification Audit Trail ({enrollment.gradeHistory.length})</span>
                                        {showAuditTrail ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                    </button>

                                    {showAuditTrail && (
                                        <div className="p-3 bg-white space-y-2 text-xs divide-y divide-gray-100">
                                            {enrollment.gradeHistory.map((item, hIdx) => (
                                                <div key={hIdx} className="pt-2 first:pt-0 flex items-start justify-between">
                                                    <div>
                                                        <span className="font-bold">{item.finalScorePercentage}%</span> —{" "}
                                                        <span className={item.passed ? "text-emerald-600 font-semibold" : "text-gray-500"}>
                                                            {item.passed ? "Passed" : "Failed"}
                                                        </span>
                                                        {item.feedback && <p className="text-[11px] text-gray-500 italic mt-0.5">&quot;{item.feedback}&quot;</p>}
                                                    </div>
                                                    <span className="text-[10px] text-gray-400">
                                                        {formatTs(item.gradedAt)} by {item.gradedBy}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Resolution Action Form */}
                            <form onSubmit={handleSubmit} className="p-5 rounded-2xl border border-blue-200 bg-blue-50/40 space-y-4">
                                <div>
                                    <h3 className="font-bold text-sm text-gray-900">Admin Dispute Resolution Decision</h3>
                                    <p className="text-xs text-gray-500">
                                        Select an outcome based on the marking scheme evidence. Both the learner and instructor will receive instant notification.
                                    </p>
                                </div>

                                {/* 3 Resolution Options */}
                                <div className="grid sm:grid-cols-3 gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setResolution("uphold")}
                                        className={`p-3.5 rounded-xl border cursor-pointer text-left flex flex-col justify-between transition-all ${
                                            resolution === "uphold"
                                                ? "border-slate-800 bg-slate-900 text-white shadow-md ring-2 ring-slate-700"
                                                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                                        }`}
                                    >
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="radio"
                                                name="resolution"
                                                value="uphold"
                                                checked={resolution === "uphold"}
                                                onChange={() => setResolution("uphold")}
                                                className="accent-slate-900 cursor-pointer"
                                            />
                                            <span className="font-bold text-xs">1. Uphold Grade</span>
                                        </div>
                                        <p className={`text-[10px] mt-1.5 ${resolution === "uphold" ? "text-slate-300" : "text-gray-500"}`}>
                                            Marking was correct. Retain current score of {enrollment.finalGradePercentage || 0}%.
                                        </p>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setResolution("override")}
                                        className={`p-3.5 rounded-xl border cursor-pointer text-left flex flex-col justify-between transition-all ${
                                            resolution === "override"
                                                ? "border-emerald-600 bg-emerald-700 text-white shadow-md ring-2 ring-emerald-500"
                                                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                                        }`}
                                    >
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="radio"
                                                name="resolution"
                                                value="override"
                                                checked={resolution === "override"}
                                                onChange={() => setResolution("override")}
                                                className="accent-emerald-600 cursor-pointer"
                                            />
                                            <span className="font-bold text-xs">2. Override Score</span>
                                        </div>
                                        <p className={`text-[10px] mt-1.5 ${resolution === "override" ? "text-emerald-100" : "text-gray-500"}`}>
                                            Correct grading error and set a revised score percentage.
                                        </p>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setResolution("grant_retake")}
                                        className={`p-3.5 rounded-xl border cursor-pointer text-left flex flex-col justify-between transition-all ${
                                            resolution === "grant_retake"
                                                ? "border-amber-600 bg-amber-600 text-white shadow-md ring-2 ring-amber-400"
                                                : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                                        }`}
                                    >
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="radio"
                                                name="resolution"
                                                value="grant_retake"
                                                checked={resolution === "grant_retake"}
                                                onChange={() => setResolution("grant_retake")}
                                                className="accent-amber-500 cursor-pointer"
                                            />
                                            <span className="font-bold text-xs">3. Grant Free Retake</span>
                                        </div>
                                        <p className={`text-[10px] mt-1.5 ${resolution === "grant_retake" ? "text-amber-100" : "text-gray-500"}`}>
                                            Unlock extra attempt (+1) so learner can retake fairly.
                                        </p>
                                    </button>
                                </div>

                                {/* Contextual Option Details Box (Never shows blank) */}
                                {resolution === "grant_retake" && (
                                    <div className="p-4 bg-amber-50/90 rounded-xl border border-amber-300 space-y-3">
                                        <div className="flex items-center justify-between flex-wrap gap-2">
                                            <div className="flex items-center gap-2">
                                                <span className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
                                                    <RotateCcw className="w-4 h-4 text-amber-700" />
                                                </span>
                                                <div>
                                                    <p className="text-xs font-bold text-amber-950">Free Retake Grant Configuration</p>
                                                    <p className="text-[11px] text-amber-800">Unlocks a new exam attempt and resets exam status for the learner.</p>
                                                </div>
                                            </div>
                                            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-200 text-amber-900 border border-amber-300">
                                                +1 Free Retake Attempt
                                            </span>
                                        </div>

                                        <div className="grid sm:grid-cols-2 gap-2 text-xs">
                                            <div className="p-2.5 bg-white rounded-lg border border-amber-200">
                                                <span className="text-[10px] text-gray-500 font-semibold block">Retake Policy</span>
                                                <p className="text-xs font-medium text-gray-800 mt-0.5">
                                                    Current score ({enrollment.finalGradePercentage || 0}%) is archived in Grade History audit trail. Learner can take exam again.
                                                </p>
                                            </div>
                                            <div className="p-2.5 bg-white rounded-lg border border-amber-200">
                                                <span className="text-[10px] text-gray-500 font-semibold block">Notifications</span>
                                                <p className="text-xs font-medium text-gray-800 mt-0.5">
                                                    Both the learner ({enrollment.userName || "Student"}) and instructor will receive instant notification of the granted retake.
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {resolution === "uphold" && (
                                    <div className="p-4 bg-slate-100 rounded-xl border border-slate-300 space-y-2">
                                        <div className="flex items-center justify-between flex-wrap gap-2">
                                            <div className="flex items-center gap-2">
                                                <span className="p-1.5 rounded-lg bg-slate-200 text-slate-800">
                                                    <ShieldAlert className="w-4 h-4 text-slate-700" />
                                                </span>
                                                <div>
                                                    <p className="text-xs font-bold text-slate-900">Uphold Grade Confirmation</p>
                                                    <p className="text-[11px] text-slate-600">Confirms the instructor's grading and marking scheme was accurate.</p>
                                                </div>
                                            </div>
                                            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-200 text-slate-800 border border-slate-300">
                                                Current Grade: {enrollment.finalGradePercentage || 0}% ({enrollment.passed ? "Passed" : "Failed"})
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200">
                                            The dispute will be resolved and closed. The learner's current grade of <strong>{enrollment.finalGradePercentage || 0}%</strong> will remain final, and your explanation below will be shared with both parties.
                                        </p>
                                    </div>
                                )}

                                {resolution === "override" && (
                                    <div className="p-4 bg-emerald-50/80 rounded-xl border border-emerald-300 space-y-3">
                                        <div className="flex items-center justify-between flex-wrap gap-2">
                                            <div>
                                                <label className="text-xs font-bold text-emerald-950 block">
                                                    New Score Percentage (0 - 100%)
                                                </label>
                                                <p className="text-[11px] text-emerald-700">Enter the corrected exam score based on the marking scheme.</p>
                                            </div>
                                            <span
                                                className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${
                                                    isPassingOverride
                                                        ? "bg-emerald-200 text-emerald-900 border border-emerald-300"
                                                        : "bg-rose-100 text-rose-800 border border-rose-200"
                                                }`}
                                            >
                                                {isPassingOverride ? "Meets Passing Threshold (Mints Certificate)" : "Below Passing Threshold (No Certificate)"}
                                            </span>
                                        </div>
                                        <input
                                            type="number"
                                            min={0}
                                            max={100}
                                            value={overrideScore}
                                            onChange={(e) => setOverrideScore(e.target.value)}
                                            className="w-full text-base font-bold p-2.5 bg-white border border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                            required
                                        />
                                    </div>
                                )}

                                {/* Admin Notes */}
                                <div className="space-y-1.5">
                                    <label className="text-xs font-bold text-gray-900">
                                        Admin Resolution Notes & Explanation (Sent to student & instructor)
                                    </label>
                                    <textarea
                                        rows={3}
                                        value={adminNotes}
                                        onChange={(e) => setAdminNotes(e.target.value)}
                                        placeholder="Explain the rationale behind this decision based on the question rubric..."
                                        className="w-full text-xs p-3 bg-white border border-gray-300 rounded-xl focus:outline-none focus:border-blue-500"
                                    />
                                </div>

                                {/* Buttons */}
                                <div className="flex justify-end items-center gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={onClose}
                                        disabled={isResolving}
                                        className="px-4 py-2 border border-gray-300 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-100 cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <CustomButton
                                        type="submit"
                                        showAnimation={isResolving}
                                        disabled={isResolving}
                                        className={`px-6 py-2 rounded-lg text-xs font-bold text-white shadow-md cursor-pointer transition-colors ${
                                            resolution === "grant_retake"
                                                ? "bg-amber-600 hover:bg-amber-700"
                                                : resolution === "override"
                                                ? "bg-emerald-600 hover:bg-emerald-700"
                                                : "bg-slate-900 hover:bg-slate-800"
                                        }`}
                                    >
                                        {resolution === "grant_retake"
                                            ? "Grant Retake & Close Dispute"
                                            : resolution === "override"
                                            ? "Override Score & Issue Resolution"
                                            : "Uphold Grade & Close Dispute"}
                                    </CustomButton>
                                </div>
                            </form>
                        </div>
                    </DialogPanel>
                </div>
            </div>
        </Dialog>
    );
}
