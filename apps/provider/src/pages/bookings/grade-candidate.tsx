import { useState, useEffect } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { useAuth } from "@/context/auth-context.tsx";
import { gradeStudentExam, getProviderEnrollments, submitCourseDisputeRebuttal } from "@/services/courseService";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter
} from "@/components/ui/dialog.tsx";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import type { CourseEnrollment, CourseDocument, CourseExamQuestion } from "@easybuka/shared";
import {
    User,
    CheckCircle2,
    XCircle,
    Award,
    FileCheck2,
    ArrowLeft,
    Clock,
    Users,
    Search,
    ShieldAlert
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

const gradeSchema = z.object({
    score: z.string().trim().min(1, "Please input a valid grade between 0 and 100").transform(Number)
        .pipe(z.number({ error: "Please input a valid grade between 0 and 100" }).min(0, "Please input a valid grade between 0 and 100").max(100, "Please input a valid grade between 0 and 100")),
    feedback: z.string().trim().max(2000, "Feedback must be at most 2,000 characters"),
});

function GradeCandidatePage() {
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const { user } = useAuth();
    const providerId = user?.uid || "";

    const activeEnrollmentId =
        (location.state as any)?.enrollmentId || searchParams.get("enrollmentId") || "";

    // Candidate Grading State
    const [enrollment, setEnrollment] = useState<CourseEnrollment | null>(
        (location.state as any)?.enrollment || null
    );
    const [course, setCourse] = useState<CourseDocument | null>(null);
    const [answerKeyMap, setAnswerKeyMap] = useState<Record<string, number>>({});

    // Gradebook List State (when no candidate is active or viewing all)
    const [allEnrollments, setAllEnrollments] = useState<CourseEnrollment[]>([]);
    const [filterTab, setFilterTab] = useState<"needs_review" | "disputed" | "all" | "passed">("needs_review");
    const [searchQuery, setSearchQuery] = useState("");

    const [loading, setLoading] = useState(true);
    const [score, setScore] = useState<string>("85");
    const [feedback, setFeedback] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Rebuttal state
    const [isRebuttalModalOpen, setIsRebuttalModalOpen] = useState(false);
    const [rebuttalText, setRebuttalText] = useState("");
    const [isSubmittingRebuttal, setIsSubmittingRebuttal] = useState(false);

    const handleSubmitRebuttal = async () => {
        const targetId = activeEnrollmentId || enrollment?.id;
        if (!targetId || !rebuttalText.trim()) {
            toast.error("Please enter your rebuttal explanation");
            return;
        }
        try {
            setIsSubmittingRebuttal(true);
            await submitCourseDisputeRebuttal(targetId, rebuttalText.trim());
            toast.success("Instructor statement submitted to dispute review dossier!");
            setEnrollment((prev) =>
                prev
                    ? {
                          ...prev,
                          providerRebuttal: rebuttalText.trim(),
                          providerRebuttalAt: new Date()
                      }
                    : prev
            );
            setIsRebuttalModalOpen(false);
        } catch (err: any) {
            toast.error(err?.message || "Failed to submit rebuttal");
        } finally {
            setIsSubmittingRebuttal(false);
        }
    };

    useEffect(() => {
        if (!providerId) return;

        if (activeEnrollmentId) {
            loadSingleEnrollment(activeEnrollmentId);
        } else {
            loadAllEnrollments();
        }
    }, [activeEnrollmentId, providerId]);

    const loadAllEnrollments = async () => {
        try {
            setLoading(true);
            const data = await getProviderEnrollments(providerId);
            setAllEnrollments(data);
        } catch (error) {
            console.error("Error loading gradebook enrollments:", error);
            toast.error("Failed to load candidate examinees");
        } finally {
            setLoading(false);
        }
    };

    const loadSingleEnrollment = async (id: string) => {
        try {
            setLoading(true);
            const ref = doc(db, "courseEnrollments", id);
            const snap = await getDoc(ref);
            if (snap.exists()) {
                const data = snap.data() as CourseEnrollment;
                setEnrollment(data);
                if (data.finalGradePercentage !== undefined) {
                    setScore(String(data.finalGradePercentage));
                }
                await loadCourse(data.courseId);
            } else {
                toast.error("Enrollment record not found");
                setEnrollment(null);
            }
        } catch (error) {
            console.error("Error loading enrollment:", error);
            toast.error("Failed to load candidate details");
        } finally {
            setLoading(false);
        }
    };

    const loadCourse = async (courseId: string) => {
        try {
            const courseRef = doc(db, "courses", courseId);
            const courseSnap = await getDoc(courseRef);
            if (courseSnap.exists()) {
                setCourse(courseSnap.data() as CourseDocument);
            }

            // Load answer key securely stored in courseAnswerKeys collection
            try {
                const keyRef = doc(db, "courseAnswerKeys", courseId);
                const keySnap = await getDoc(keyRef);
                if (keySnap.exists()) {
                    const keyData = keySnap.data();
                    const map: Record<string, number> = {};
                    (keyData.questions || []).forEach((q: any) => {
                        if (q && q.id !== undefined && q.correctOptionIndex !== undefined) {
                            map[q.id] = Number(q.correctOptionIndex);
                        }
                    });
                    setAnswerKeyMap(map);
                }
            } catch (keyErr) {
                console.warn("Could not load courseAnswerKeys:", keyErr);
            }
        } catch (error) {
            console.error("Error loading course:", error);
        }
    };

    const handleSelectCandidate = (enr: CourseEnrollment) => {
        setEnrollment(enr);
        setScore(String(enr.finalGradePercentage || 80));
        setFeedback(enr.instructorFeedback || "");
        setSearchParams({ enrollmentId: enr.id }, { replace: true });
        loadCourse(enr.courseId);
    };

    const handleBackToGradebook = () => {
        setEnrollment(null);
        setCourse(null);
        setSearchParams({}, { replace: true });
        loadAllEnrollments();
    };

    const handleApproveGrade = async () => {
        const parsedGrade = gradeSchema.safeParse({ score, feedback });
        if (!parsedGrade.success) {
            toast.error(parsedGrade.error.issues[0].message);
            return;
        }
        const numericScore = parsedGrade.data.score;

        const targetId = activeEnrollmentId || enrollment?.id;
        if (!targetId) {
            toast.error("No enrollment identified to grade");
            return;
        }

        try {
            setIsSubmitting(true);
            toast.info("Finalizing student grade...");

            const res = await gradeStudentExam(targetId, numericScore, feedback);

            if (res.certificateId) {
                toast.success(`Grade approved! Certificate ${res.certificateId} has been issued.`);
            } else {
                toast.success("Grade submitted successfully.");
            }

            handleBackToGradebook();
        } catch (err: any) {
            console.error("Grading failed:", err);
            toast.error(err?.message || "Failed to submit grade");
        } finally {
            setIsSubmitting(false);
        }
    };

    const latestAttempt = enrollment?.examAttempts?.[enrollment.examAttempts.length - 1];
    const studentAnswers = latestAttempt?.answers || {};
    const questions = course?.examConfig?.questions || [];
    const passingThreshold = course?.examConfig?.passingScorePercentage || 70;

    // Filter examinees for the gradebook view
    const filteredEnrollments = allEnrollments.filter((e) => {
        const matchesSearch =
            !searchQuery ||
            e.userName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
            e.courseTitle?.toLowerCase().includes(searchQuery.toLowerCase());

        if (!matchesSearch) return false;

        const isNeedsReview =
            e.examSchedule?.status === "submitted" ||
            e.examSchedule?.status === "needs_review" ||
            (e.examAttempts?.length > 0 && !e.passed);

        if (filterTab === "needs_review") return isNeedsReview;
        if (filterTab === "disputed") return e.disputeStatus === "open";
        if (filterTab === "passed") return e.passed;
        return true;
    });

    const needsReviewCount = allEnrollments.filter(
        (e) =>
            e.examSchedule?.status === "submitted" ||
            e.examSchedule?.status === "needs_review" ||
            (e.examAttempts?.length > 0 && !e.passed)
    ).length;
    const disputedCount = allEnrollments.filter((e) => e.disputeStatus === "open").length;
    const passedCount = allEnrollments.filter((e) => e.passed).length;

    return (
        <div className="py-4 max-w-5xl mx-auto px-2.5 sm:px-4 md:px-6 space-y-6 pb-16">
            {/* Breadcrumb Navigation */}
            <div className="py-2">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/bookings">My Bookings</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts/courses">Courses</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>
                                {enrollment ? `Grading ${enrollment.userName || "Candidate"}` : "Candidate Gradebook"}
                            </BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <Header Title={enrollment ? "Grade Candidate Submission" : "Candidate Gradebook"} />
                    <p className="text-xs text-gray-500 mt-1">
                        {enrollment
                            ? "Review examinee responses, enter final score, and issue accredited certificates."
                            : "Manage all student exam submissions, schedule dates, and issue accredited certificates."}
                    </p>
                </div>
                {enrollment && (
                    <Button
                        variant="outline"
                        onClick={handleBackToGradebook}
                        className="text-xs border-slate-300 font-semibold"
                    >
                        <ArrowLeft className="w-3.5 h-3.5 mr-1.5" /> Back to Gradebook
                    </Button>
                )}
            </div>

            {loading ? (
                <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-gray-100 shadow-sm">
                    <BrandLoader size="md" />
                    <p className="mt-4 text-sm text-gray-500 font-medium">
                        {enrollment ? "Loading candidate submission..." : "Loading examinees gradebook..."}
                    </p>
                </div>
            ) : enrollment ? (
                /* ========================================================================= */
                /* MODE A: SINGLE CANDIDATE GRADING VIEW                                    */
                /* ========================================================================= */
                <div className="space-y-6">
                    {/* Candidate Profile Card */}
                    <Card className="p-6 rounded-2xl border border-gray-200 bg-white shadow-sm">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-center gap-4">
                                <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-lg">
                                    <User className="w-7 h-7 text-amber-700" />
                                </div>
                                <div>
                                    <h2 className="text-lg font-bold text-gray-900">
                                        {enrollment?.userName || "Candidate Student"}
                                    </h2>
                                    <p className="text-xs text-gray-500">{enrollment?.userEmail || "Learner"}</p>
                                    <p className="text-xs font-semibold text-amber-700 mt-1">
                                        Course: {enrollment?.courseTitle || course?.title || "Professional Course"}
                                    </p>
                                </div>
                            </div>

                            <div className="text-right">
                                <span className="text-xs text-gray-400 block">Exam Status:</span>
                                <Badge className="bg-amber-100 text-amber-800 mt-1 capitalize">
                                    {enrollment?.examSchedule?.status || "Submitted"}
                                </Badge>
                                {enrollment?.examAttempts?.length > 0 && (
                                    <span className="block text-[11px] text-gray-500 mt-1">
                                        Attempt {enrollment.examAttempts.length} of {course?.examConfig?.maxAttempts || 3}
                                    </span>
                                )}
                            </div>
                        </div>
                    </Card>

                    {/* Active Exam Dispute Alert Card */}
                    {enrollment?.disputeStatus === "open" && (
                        <Card className="p-5 rounded-2xl border border-rose-200 bg-rose-50/50 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
                                    <h3 className="font-bold text-sm text-rose-950">
                                        Exam Grade Disputed by Candidate
                                    </h3>
                                </div>
                                <span className="text-[11px] font-semibold text-rose-800 bg-rose-100 px-2.5 py-0.5 rounded-full self-start sm:self-auto">
                                    Under Admin Review
                                </span>
                            </div>

                            <div className="p-3 bg-white rounded-xl border border-rose-100 text-xs space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-semibold text-gray-700">
                                    <span>Candidate&apos;s Claim ({enrollment.disputeCategory || "Dispute"}):</span>
                                    {enrollment.disputedQuestionIds && enrollment.disputedQuestionIds.length > 0 && (
                                        <span className="text-rose-700">
                                            Questions: {enrollment.disputedQuestionIds.join(", ")}
                                        </span>
                                    )}
                                </div>
                                <p className="text-gray-900 italic">
                                    &quot;{enrollment.disputeReason || "No explanation provided"}&quot;
                                </p>
                            </div>

                            {/* Provider Rebuttal Display or Prompt */}
                            <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                {enrollment.providerRebuttal ? (
                                    <div className="text-xs text-blue-950 flex-1">
                                        <span className="font-bold text-blue-900">Your Submitted Statement: </span>
                                        <span className="text-gray-800">{enrollment.providerRebuttal}</span>
                                    </div>
                                ) : (
                                    <p className="text-xs text-gray-600">
                                        The admin is inspecting your marking scheme to resolve this dispute. You can submit an instructor explanation to support your evaluation.
                                    </p>
                                )}

                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        setRebuttalText(enrollment.providerRebuttal || "");
                                        setIsRebuttalModalOpen(true);
                                    }}
                                    className="border-rose-300 text-rose-900 hover:bg-rose-100 shrink-0 text-xs font-bold"
                                >
                                    {enrollment.providerRebuttal ? "Edit Rebuttal" : "Submit Rebuttal / Clarification"}
                                </Button>
                            </div>
                        </Card>
                    )}

                    {/* Question by Question Review */}
                    <div className="space-y-4">
                        <h3 className="font-bold text-base text-gray-900">
                            Candidate Responses ({questions.length || "Standard"} Questions)
                        </h3>

                        {questions.length === 0 ? (
                            <Card className="p-6 rounded-xl text-center text-gray-500 text-xs bg-gray-50">
                                Objective questions auto-evaluated. Candidate recorded an initial score of{" "}
                                <strong className="text-gray-900">{latestAttempt?.objectiveScore || score}%</strong>.
                            </Card>
                        ) : (
                            questions.map((q: CourseExamQuestion, idx: number) => {
                                const studentAns = studentAnswers[q.id];
                                const effectiveCorrectIndex =
                                    answerKeyMap[q.id] !== undefined
                                        ? answerKeyMap[q.id]
                                        : q.correctOptionIndex;
                                const isCorrect =
                                    studentAns !== undefined &&
                                    effectiveCorrectIndex !== undefined &&
                                    Number(studentAns) === Number(effectiveCorrectIndex);

                                return (
                                    <Card key={q.id || idx} className="p-5 rounded-xl border border-gray-200 bg-white space-y-3">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <span className="w-6 h-6 rounded-full bg-gray-100 text-xs font-bold flex items-center justify-center">
                                                    {idx + 1}
                                                </span>
                                                <h4 className="text-sm font-bold text-gray-900">{q.question}</h4>
                                            </div>
                                            {q.type !== "open_ended" && (
                                                <Badge
                                                    className={
                                                        isCorrect
                                                            ? "bg-emerald-100 text-emerald-800"
                                                            : "bg-rose-100 text-rose-800"
                                                    }
                                                >
                                                    {isCorrect ? "Correct" : "Incorrect"}
                                                </Badge>
                                            )}
                                        </div>

                                        {q.type === "open_ended" ? (
                                            <div className="p-3 bg-gray-50 rounded-lg text-xs text-gray-800 border border-gray-100">
                                                <p className="font-semibold text-gray-500 text-[11px] mb-1">
                                                    Candidate's Written Response:
                                                </p>
                                                <p className="whitespace-pre-wrap">
                                                    {studentAns || "No response provided."}
                                                </p>
                                            </div>
                                        ) : (
                                            <div className="text-xs space-y-1.5 pt-1">
                                                {(q.options || []).map((opt: string, oIdx: number) => {
                                                    const isCorrectOption = effectiveCorrectIndex !== undefined && oIdx === effectiveCorrectIndex;
                                                    const isStudentPick = studentAns !== undefined && Number(studentAns) === oIdx;

                                                    return (
                                                        <div
                                                            key={oIdx}
                                                            className={`p-2 rounded-lg border text-xs flex items-center justify-between ${
                                                                isCorrectOption
                                                                    ? "bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold"
                                                                    : isStudentPick
                                                                    ? "bg-rose-50 border-rose-300 text-rose-900"
                                                                    : "bg-white border-gray-100 text-gray-600"
                                                            }`}
                                                        >
                                                            <span>
                                                                {String.fromCharCode(65 + oIdx)}. {opt}
                                                            </span>
                                                            <div className="flex items-center gap-1.5">
                                                                {isCorrectOption && (
                                                                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                                                                        Official Correct Answer
                                                                    </span>
                                                                )}
                                                                {isStudentPick && (
                                                                    <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                                                        isCorrectOption ? "text-emerald-800" : "text-rose-800 bg-rose-100"
                                                                    }`}>
                                                                        Student Choice
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </Card>
                                );
                            })
                        )}
                    </div>

                    {/* Grading Form & Approval */}
                    <Card className="p-6 rounded-2xl border border-gray-200 bg-white shadow-sm space-y-4">
                        <h3 className="font-bold text-base text-gray-900">Final Grade & Certificate Decision</h3>
                        <p className="text-xs text-gray-500">
                            Course passing threshold is <strong className="text-gray-900">{passingThreshold}%</strong>.
                            Scores at or above this threshold will automatically mint and issue an accredited certificate.
                        </p>

                        <div className="grid sm:grid-cols-2 gap-4 pt-2">
                            <div className="space-y-1.5">
                                <Label>Input Final Score Percentage (0 - 100%)</Label>
                                <Input
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={score}
                                    onChange={(e) => setScore(e.target.value)}
                                    className="font-bold text-lg"
                                />
                            </div>

                            <div className="flex items-center gap-3 pt-6">
                                {Number(score) >= passingThreshold ? (
                                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-100 px-3 py-2 rounded-xl">
                                        <Award className="w-4 h-4 text-emerald-600" />
                                        Passes Threshold • Issues Certificate
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700 bg-rose-100 px-3 py-2 rounded-xl">
                                        <XCircle className="w-4 h-4 text-rose-600" />
                                        Below Threshold • Retake Required
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <Label>Instructor Feedback & Remarks for Candidate</Label>
                            <Textarea
                                rows={3}
                                value={feedback}
                                onChange={(e) => setFeedback(e.target.value)}
                                placeholder="Well done! Excellent grasp of safety protocols and core methodology..."
                            />
                        </div>

                        <div className="flex justify-between items-center pt-4">
                            <Button
                                variant="outline"
                                onClick={handleBackToGradebook}
                                className="border-slate-300"
                            >
                                Cancel
                            </Button>
                            <Button
                                className="bg-[#FFDB58] text-gray-950 font-extrabold hover:bg-yellow-400 py-6 px-8 rounded-xl shadow-md cursor-pointer"
                                onClick={handleApproveGrade}
                                disabled={isSubmitting}
                            >
                                {isSubmitting ? (
                                    <>
                                        <MiniSpinner size="sm" className="mr-2" />
                                        Submitting Grade...
                                    </>
                                ) : (
                                    <>
                                        <CheckCircle2 className="w-5 h-5 mr-2" />
                                        Approve Grade & Issue Certificate
                                    </>
                                )}
                            </Button>
                        </div>
                    </Card>
                </div>
            ) : (
                /* ========================================================================= */
                /* MODE B: GRADEBOOK LIST OF ALL CANDIDATES                                  */
                /* ========================================================================= */
                <div className="space-y-6">
                    {/* Metrics Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <Card className="bg-white border-gray-200">
                            <CardContent className="p-4 flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                                    <Clock className="w-5 h-5" />
                                </div>
                                <div>
                                    <p className="text-xs text-gray-500 font-medium">Awaiting Review</p>
                                    <p className="text-xl font-extrabold text-gray-900">{needsReviewCount}</p>
                                </div>
                            </CardContent>
                        </Card>

                        <Card className="bg-white border-gray-200">
                            <CardContent className="p-4 flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                                    <Award className="w-5 h-5" />
                                </div>
                                <div>
                                    <p className="text-xs text-gray-500 font-medium">Certified Learners</p>
                                    <p className="text-xl font-extrabold text-gray-900">{passedCount}</p>
                                </div>
                            </CardContent>
                        </Card>

                        <Card className="bg-white border-gray-200">
                            <CardContent className="p-4 flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                                    <Users className="w-5 h-5" />
                                </div>
                                <div>
                                    <p className="text-xs text-gray-500 font-medium">Total Examinees</p>
                                    <p className="text-xl font-extrabold text-gray-900">{allEnrollments.length}</p>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Filter Tabs & Search Bar */}
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                        <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-xl">
                            <button
                                type="button"
                                onClick={() => setFilterTab("needs_review")}
                                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    filterTab === "needs_review"
                                        ? "bg-white text-gray-900 shadow-sm"
                                        : "text-gray-600 hover:text-gray-900"
                                }`}
                            >
                                Needs Grading ({needsReviewCount})
                            </button>
                            <button
                                type="button"
                                onClick={() => setFilterTab("disputed")}
                                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                                    filterTab === "disputed"
                                        ? "bg-rose-600 text-white shadow-sm"
                                        : "text-rose-700 hover:text-rose-900"
                                }`}
                            >
                                Disputed ({disputedCount})
                            </button>
                            <button
                                type="button"
                                onClick={() => setFilterTab("passed")}
                                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    filterTab === "passed"
                                        ? "bg-white text-gray-900 shadow-sm"
                                        : "text-gray-600 hover:text-gray-900"
                                }`}
                            >
                                Certified ({passedCount})
                            </button>
                            <button
                                type="button"
                                onClick={() => setFilterTab("all")}
                                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    filterTab === "all"
                                        ? "bg-white text-gray-900 shadow-sm"
                                        : "text-gray-600 hover:text-gray-900"
                                }`}
                            >
                                All Examinees ({allEnrollments.length})
                            </button>
                        </div>

                        <div className="relative w-full sm:w-64">
                            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <Input
                                placeholder="Search student or course..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="pl-9 text-xs h-9 bg-white"
                            />
                        </div>
                    </div>

                    {/* Examinees Table / List */}
                    {filteredEnrollments.length === 0 ? (
                        <Card className="p-12 text-center rounded-2xl border-dashed border-2 border-gray-200 bg-white">
                            <FileCheck2 className="w-12 h-12 text-gray-400 mx-auto mb-3 opacity-80" />
                            <h3 className="font-bold text-gray-800 text-base">No Examinees Found</h3>
                            <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                                {filterTab === "needs_review"
                                    ? "All student exam submissions have been evaluated."
                                    : "When learners enroll and submit exams, they will appear here."}
                            </p>
                        </Card>
                    ) : (
                        <div className="space-y-3">
                            {filteredEnrollments.map((enr) => {
                                const needsReview =
                                    enr.examSchedule?.status === "submitted" ||
                                    enr.examSchedule?.status === "needs_review" ||
                                    (enr.examAttempts?.length > 0 && !enr.passed);

                                return (
                                    <Card
                                        key={enr.id}
                                        className="p-4 sm:p-5 rounded-xl border border-gray-200 bg-white hover:border-amber-300 hover:shadow-md transition-all"
                                    >
                                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                                            <div className="flex items-center gap-3.5">
                                                <div className="w-10 h-10 rounded-full bg-slate-100 font-bold text-slate-800 flex items-center justify-center shrink-0">
                                                    {enr.userName?.slice(0, 2).toUpperCase() || "ST"}
                                                </div>
                                                <div>
                                                    <h4 className="font-bold text-gray-900 text-sm">
                                                        {enr.userName || "Student"}
                                                    </h4>
                                                    <p className="text-xs text-gray-500">
                                                        {enr.courseTitle || "Course"} • Progress: {enr.progress?.completionPercentage || 0}%
                                                    </p>
                                                    {enr.examSchedule?.scheduledDate && (
                                                        <p className="text-[11px] text-amber-700 mt-0.5 flex items-center gap-1">
                                                            <Clock className="w-3 h-3" />
                                                            Scheduled: {enr.examSchedule.scheduledDate} at {enr.examSchedule.scheduledTime}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                                                <div>
                                                    {enr.disputeStatus === "open" ? (
                                                        <Badge className="bg-rose-100 text-rose-800 font-bold text-xs border border-rose-300 flex items-center gap-1">
                                                            <ShieldAlert className="w-3 h-3 text-rose-600" />
                                                            Grade Disputed
                                                        </Badge>
                                                    ) : enr.passed ? (
                                                        <Badge className="bg-emerald-100 text-emerald-800 font-bold text-xs">
                                                            Passed ({enr.finalGradePercentage}%)
                                                        </Badge>
                                                    ) : needsReview ? (
                                                        <Badge className="bg-amber-100 text-amber-800 font-bold text-xs">
                                                            Needs Grading
                                                        </Badge>
                                                    ) : (
                                                        <Badge variant="outline" className="text-gray-500 text-xs capitalize">
                                                            {enr.examSchedule?.status || "Enrolled"}
                                                        </Badge>
                                                    )}
                                                </div>

                                                <Button
                                                    size="sm"
                                                    className={`text-xs font-bold px-4 py-2 rounded-xl shadow-sm ${
                                                        enr.disputeStatus === "open"
                                                            ? "bg-rose-600 text-white hover:bg-rose-700"
                                                            : needsReview
                                                            ? "bg-[#FFDB58] text-gray-950 hover:bg-yellow-400"
                                                            : "bg-slate-900 text-white hover:bg-slate-800"
                                                    }`}
                                                    onClick={() => handleSelectCandidate(enr)}
                                                >
                                                    {enr.disputeStatus === "open"
                                                        ? "View Dispute & Rebuttal →"
                                                        : needsReview
                                                        ? "Grade Exam →"
                                                        : "View Record"}
                                                </Button>
                                            </div>
                                        </div>
                                    </Card>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Instructor Dispute Rebuttal Modal */}
            <Dialog open={isRebuttalModalOpen} onOpenChange={setIsRebuttalModalOpen}>
                <DialogContent className="max-w-lg w-full bg-white rounded-2xl p-6">
                    <DialogHeader className="text-left space-y-1.5">
                        <DialogTitle className="text-lg font-bold text-gray-900">
                            Instructor Clarification / Rebuttal
                        </DialogTitle>
                        <DialogDescription className="text-xs text-gray-500">
                            Provide your academic evaluation rationale to the admin reviewing this dispute.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-3 pt-2">
                        <div className="p-3 bg-rose-50 rounded-xl border border-rose-100 text-xs space-y-1">
                            <span className="font-bold text-rose-900">Student Claim: </span>
                            <p className="text-rose-800 italic">&quot;{enrollment?.disputeReason}&quot;</p>
                        </div>

                        <div className="space-y-1.5">
                            <Label className="text-xs font-bold text-gray-800">
                                Instructor Evaluation Rationale & Rubric Notes
                            </Label>
                            <Textarea
                                rows={4}
                                value={rebuttalText}
                                onChange={(e) => setRebuttalText(e.target.value)}
                                placeholder="Explain why the candidate's answer was marked down, referring to specific question rubrics or course concepts..."
                                className="text-xs"
                            />
                        </div>
                    </div>

                    <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-3">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setIsRebuttalModalOpen(false)}
                            disabled={isSubmittingRebuttal}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            className="bg-rose-600 text-white font-bold hover:bg-rose-700"
                            onClick={handleSubmitRebuttal}
                            disabled={isSubmittingRebuttal}
                        >
                            {isSubmittingRebuttal ? "Submitting..." : "Submit to Review Dossier"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

export default GradeCandidatePage;