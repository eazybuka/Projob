import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
    Award,
    CheckCircle2,
    XCircle,
    ArrowLeft,
    RotateCcw,
    FileText,
    Sparkles
} from "lucide-react";

function ExamResultPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();

    const resultState = location.state as {
        result?: {
            score: number;
            passed: boolean;
            hasSubjectiveQuestions: boolean;
            certificateId?: string;
        };
        courseTitle?: string;
        courseId?: string;
        passingScore?: number;
    } | null;

    const score = resultState?.result?.score ?? 80;
    const passed = resultState?.result?.passed ?? true;
    const hasSubjective = resultState?.result?.hasSubjectiveQuestions ?? false;
    const certificateId = resultState?.result?.certificateId;
    const passingScore = resultState?.passingScore ?? 70;
    const courseTitle = resultState?.courseTitle || "Course";
    const courseId = id || resultState?.courseId || "";

    return (
        <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
            <Card className="max-w-lg w-full bg-white rounded-3xl shadow-xl border border-gray-200 overflow-hidden">
                <CardContent className="p-8 text-center space-y-6">
                    {/* Status Badge & Icon */}
                    {hasSubjective ? (
                        <div className="space-y-3">
                            <div className="w-20 h-20 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mx-auto shadow-inner">
                                <FileText className="w-10 h-10" />
                            </div>
                            <h2 className="text-2xl font-extrabold text-gray-900">
                                Exam Submitted for Instructor Review
                            </h2>
                            <p className="text-sm text-gray-500">
                                Your objective questions have been scored ({score}%). Your written responses are now with
                                the instructor for final grading.
                            </p>
                        </div>
                    ) : passed ? (
                        <div className="space-y-3">
                            <div className="w-20 h-20 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner ring-8 ring-emerald-50">
                                <Sparkles className="w-10 h-10 text-emerald-600" />
                            </div>
                            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Passed Certification
                            </span>
                            <h2 className="text-2xl sm:text-3xl font-extrabold text-gray-900">
                                Congratulations! You Passed!
                            </h2>
                            <p className="text-sm text-gray-500">
                                You demonstrated mastery of <span className="font-semibold text-gray-800">{courseTitle}</span>.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="w-20 h-20 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto shadow-inner ring-8 ring-rose-50">
                                <XCircle className="w-10 h-10" />
                            </div>
                            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-rose-100 text-rose-800">
                                Did Not Pass
                            </span>
                            <h2 className="text-2xl font-extrabold text-gray-900">
                                Keep Going! Practice Makes Perfect.
                            </h2>
                            <p className="text-sm text-gray-500">
                                You needed {passingScore}% to pass this certification exam. Review the lecture modules and
                                try again.
                            </p>
                        </div>
                    )}

                    {/* Score Card Display */}
                    <div className="p-6 bg-slate-900 text-white rounded-2xl flex items-center justify-around">
                        {hasSubjective ? (
                            <>
                                <div>
                                    <p className="text-xs text-slate-400 font-medium">Objective Section Score</p>
                                    <p className="text-2xl sm:text-3xl font-extrabold mt-1 text-amber-400">
                                        {score}%
                                    </p>
                                </div>
                                <div className="h-10 w-px bg-slate-700" />
                                <div>
                                    <p className="text-xs text-slate-400 font-medium">Evaluation Status</p>
                                    <p className="text-sm sm:text-base font-extrabold text-blue-300 mt-2">
                                        Instructor Marking
                                    </p>
                                </div>
                            </>
                        ) : (
                            <>
                                <div>
                                    <p className="text-xs text-slate-400 font-medium">Your Score</p>
                                    <p className={`text-3xl font-extrabold mt-1 ${passed ? "text-emerald-400" : "text-rose-400"}`}>
                                        {score}%
                                    </p>
                                </div>
                                <div className="h-10 w-px bg-slate-700" />
                                <div>
                                    <p className="text-xs text-slate-400 font-medium">Passing Threshold</p>
                                    <p className="text-3xl font-extrabold text-white mt-1">
                                        {passingScore}%
                                    </p>
                                </div>
                            </>
                        )}
                    </div>

                    {/* CTAs */}
                    <div className="space-y-3 pt-2">
                        {passed && (
                            <Button
                                className="w-full bg-[#FFDB58] hover:bg-yellow-400 text-gray-950 font-bold py-6 text-base rounded-xl shadow-md"
                                onClick={() =>
                                    navigate(
                                        certificateId
                                            ? `/verify-certificate/${certificateId}`
                                            : `/courses/${courseId}/certificate`
                                    )
                                }
                            >
                                <Award className="w-5 h-5 mr-2" />
                                View Your Verified Certificate
                            </Button>
                        )}

                        {!passed && (
                            <Button
                                className="w-full bg-[#FFDB58] hover:bg-yellow-400 text-gray-950 font-bold py-6 text-base rounded-xl shadow-md"
                                onClick={() => navigate(`/courses/${courseId}/exam`)}
                            >
                                <RotateCcw className="w-5 h-5 mr-2" />
                                Retake Exam
                            </Button>
                        )}

                        <Button
                            variant="outline"
                            className="w-full border-gray-200 text-gray-700 font-medium"
                            onClick={() => navigate(`/courses/${courseId}/learn`)}
                        >
                            <ArrowLeft className="w-4 h-4 mr-2" />
                            Return to Classroom
                        </Button>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}

export default ExamResultPage;
