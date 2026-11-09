import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { useAuth } from "@/context/auth-context.tsx";
import {
    getCourseById,
    getProviderEnrollments,
    deleteCourseDocument
} from "@/services/courseService";
import type { CourseDocument, CourseEnrollment } from "@easybuka/shared";
import {
    PlayCircle,
    Users,
    Award,
    Sparkles,
    ChevronDown,
    ChevronUp,
    FileCheck2,
    Trash2
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toast } from "sonner";
import { plural } from "@/lib/utils";

function CourseDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();
    const providerId = user?.uid || "";

    const [course, setCourse] = useState<CourseDocument | null>(null);
    const [enrollments, setEnrollments] = useState<CourseEnrollment[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [openModules, setOpenModules] = useState<Record<string, boolean>>({ "0": true });

    useEffect(() => {
        if (!id) return;
        loadCourseAndEnrollments(id);
    }, [id, providerId]);

    const loadCourseAndEnrollments = async (courseId: string) => {
        try {
            setLoading(true);
            setError(null);
            const courseData = await getCourseById(courseId);
            if (!courseData) {
                setError("Course not found or has been removed.");
                return;
            }
            setCourse(courseData);

            if (providerId) {
                const enrollData = await getProviderEnrollments(providerId, courseId);
                setEnrollments(enrollData);
            }
        } catch (err: any) {
            console.error("Error loading course details:", err);
            setError(err.message || "Failed to load course details");
            toast.error("Failed to load course data");
        } finally {
            setLoading(false);
        }
    };

    const handleDeleteCourse = async () => {
        if (!id) return;
        if (!window.confirm("Are you sure you want to delete this course? This action cannot be undone.")) {
            return;
        }

        try {
            setIsDeleting(true);
            await deleteCourseDocument(id);
            toast.success("Course deleted successfully");
            navigate("/field-experts/courses");
        } catch (err: any) {
            console.error("Failed to delete course:", err);
            toast.error(err?.message || "Failed to delete course");
        } finally {
            setIsDeleting(false);
        }
    };

    const toggleModule = (idx: number) => {
        setOpenModules((prev) => ({
            ...prev,
            [idx]: !prev[idx]
        }));
    };

    if (loading) {
        return (
            <div className="w-full py-12">
                <Header Title="Course Details" />
                <div className="flex flex-col items-center justify-center py-20">
                    <BrandLoader size="md" message="Loading course curriculum and examinees..." />
                </div>
            </div>
        );
    }

    if (error || !course) {
        return (
            <div className="w-full py-6">
                <Header Title="Course Details" />
                <Alert variant="destructive" className="my-6">
                    <AlertDescription>{error || "Course not found"}</AlertDescription>
                </Alert>
                <Button onClick={() => navigate("/field-experts/courses")}>
                    Back to Courses
                </Button>
            </div>
        );
    }

    const totalLessons = (course.modules || []).reduce(
        (acc, m) => acc + (m.lessons?.length || 0),
        0
    );
    const totalInVideoQuestions = (course.modules || []).reduce(
        (acc, m) =>
            acc +
            (m.lessons || []).reduce((lAcc, l) => lAcc + (l.inVideoQuestions?.length || 0), 0),
        0
    );

    const pendingReviewEnrollments = enrollments.filter(
        (e) => e.examSchedule?.status === "submitted" || e.examSchedule?.status === "needs_review"
    );

    return (
        <div className="w-full pb-16 space-y-6 px-2.5 sm:px-4 md:px-6">
            {/* Breadcrumb Navigation */}
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts">Field Expert</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts/courses">Courses</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>{course.title}</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header
                Title="Course Management"
                Buttons={
                    <div className="flex items-center gap-3">
                        <Button
                            variant="destructive"
                            className="bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200"
                            onClick={handleDeleteCourse}
                            disabled={isDeleting}
                        >
                            {isDeleting ? (
                                <MiniSpinner size="sm" className="mr-2" />
                            ) : (
                                <Trash2 className="w-4 h-4 mr-2" />
                            )}
                            Delete Course
                        </Button>
                    </div>
                }
            />

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <Card className="bg-white border-gray-200">
                    <CardContent className="p-4 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                            <Users className="w-5 h-5" />
                        </div>
                        <div>
                            <p className="text-xs text-gray-500 font-medium">Total Enrolled</p>
                            <p className="text-xl font-extrabold text-gray-900">{enrollments.length || course.enrolledCount || 0}</p>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-white border-gray-200">
                    <CardContent className="p-4 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                            <Sparkles className="w-5 h-5" />
                        </div>
                        <div>
                            <p className="text-xs text-gray-500 font-medium">Checkpoints</p>
                            <p className="text-xl font-extrabold text-gray-900">{totalInVideoQuestions}</p>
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
                            <p className="text-xl font-extrabold text-gray-900">
                                {enrollments.filter((e) => e.passed).length}
                            </p>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-white border-gray-200">
                    <CardContent className="p-4 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                            <FileCheck2 className="w-5 h-5" />
                        </div>
                        <div>
                            <p className="text-xs text-gray-500 font-medium">Pending Grading</p>
                            <p className="text-xl font-extrabold text-gray-900">
                                {pendingReviewEnrollments.length}
                            </p>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Main Layout: Left = Media & Curriculum, Right = Examinees & Exam Settings */}
            <div className="grid lg:grid-cols-12 gap-8 items-start">
                {/* Left Column: Media & Syllabus */}
                <div className="lg:col-span-7 space-y-6">
                    {/* Trailer Video / Preview Player */}
                    <Card className="overflow-hidden border-gray-200 shadow-sm">
                        <div className="relative aspect-video w-full bg-black">
                            {course.trailerVideoUrl ? (
                                <video
                                    src={course.trailerVideoUrl}
                                    controls
                                    poster={course.thumbnailUrl}
                                    className="w-full h-full object-contain"
                                    playsInline
                                />
                            ) : (
                                <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 bg-slate-900 p-6 text-center">
                                    <PlayCircle className="w-12 h-12 text-yellow-400 mb-2 opacity-80" />
                                    <p className="font-semibold text-sm">No Preview Trailer Uploaded</p>
                                    <p className="text-xs text-slate-500">Add a trailer video to boost course sales.</p>
                                </div>
                            )}
                        </div>
                        <CardContent className="p-5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <Badge className="bg-amber-100 text-amber-800 border-amber-300 font-semibold">
                                        {course.category}
                                    </Badge>
                                    <Badge variant="outline" className="text-gray-600">
                                        {course.level || "All Levels"}
                                    </Badge>
                                </div>
                                <span className="text-2xl font-extrabold text-gray-900">
                                    ₦{Number(course.price || 0).toLocaleString()}
                                </span>
                            </div>

                            <h1 className="text-xl font-bold text-gray-900">{course.title}</h1>
                            <p className="text-sm text-gray-600 leading-relaxed">
                                {course.description || "In this course, learners watch modular videos, answer checkpoint questions, and write a timed certification exam."}
                            </p>
                        </CardContent>
                    </Card>

                    {/* Curriculum & In-Video Checkpoint List */}
                    <Card className="border-gray-200 shadow-sm">
                        <CardContent className="p-6 space-y-4">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h2 className="text-lg font-bold text-gray-900">Curriculum Structure</h2>
                                    <p className="text-xs text-gray-500">
                                        {plural((course.modules || []).length, "Module")} • {plural(totalLessons, "Lesson")} • {totalInVideoQuestions} Checkpoints
                                    </p>
                                </div>
                            </div>

                            <div className="space-y-3">
                                {(course.modules || []).map((module, mIdx) => {
                                    const isOpen = openModules[mIdx] ?? true;
                                    return (
                                        <div
                                            key={module.id || mIdx}
                                            className="border border-gray-200 rounded-xl overflow-hidden"
                                        >
                                            <button
                                                type="button"
                                                className="w-full px-4 py-3 bg-gray-50 hover:bg-gray-100/80 flex items-center justify-between text-left transition-colors"
                                                onClick={() => toggleModule(mIdx)}
                                            >
                                                <div className="flex items-center gap-2.5">
                                                    <span className="w-6 h-6 rounded-full bg-white border text-xs font-bold text-gray-700 flex items-center justify-center">
                                                        {mIdx + 1}
                                                    </span>
                                                    <span className="font-bold text-sm text-gray-800">
                                                        {module.title}
                                                    </span>
                                                </div>
                                                {isOpen ? (
                                                    <ChevronUp className="w-4 h-4 text-gray-400" />
                                                ) : (
                                                    <ChevronDown className="w-4 h-4 text-gray-400" />
                                                )}
                                            </button>

                                            {isOpen && (
                                                <div className="divide-y divide-gray-100 bg-white">
                                                    {(module.lessons || []).map((lesson, lIdx) => (
                                                        <div
                                                            key={lesson.id || lIdx}
                                                            className="p-3.5 px-4 flex items-center justify-between text-xs sm:text-sm"
                                                        >
                                                            <div className="flex items-center gap-2.5">
                                                                <PlayCircle className="w-4 h-4 text-yellow-600 shrink-0" />
                                                                <div>
                                                                    <p className="font-medium text-gray-900">
                                                                        {lesson.title}
                                                                    </p>
                                                                    {lesson.inVideoQuestions?.length > 0 && (
                                                                        <span className="text-[11px] text-amber-600 font-semibold flex items-center gap-1 mt-0.5">
                                                                            <Sparkles className="w-3 h-3" />
                                                                            {lesson.inVideoQuestions.length} in-video checkpoint(s)
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            <span className="text-gray-400 text-xs">
                                                                {lesson.durationMinutes || 10} mins
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Right Column: Exam Rules & Enrolled Candidates */}
                <div className="lg:col-span-5 space-y-6">
                    {/* Exam Configuration Card */}
                    <Card className="border-gray-200 shadow-sm bg-white">
                        <CardContent className="p-6 space-y-4">
                            <div className="flex items-center gap-2">
                                <Award className="w-5 h-5 text-amber-500" />
                                <h3 className="font-bold text-gray-900 text-base">
                                    Exam & Certification Rules
                                </h3>
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-xs">
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <p className="text-gray-400 font-medium">Duration</p>
                                    <p className="font-bold text-gray-800 text-sm mt-0.5">
                                        {course.examConfig?.durationMinutes || 60} minutes
                                    </p>
                                </div>
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <p className="text-gray-400 font-medium">Passing Threshold</p>
                                    <p className="font-bold text-emerald-700 text-sm mt-0.5">
                                        {course.examConfig?.passingScorePercentage || 70}%
                                    </p>
                                </div>
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <p className="text-gray-400 font-medium">Schedule Policy</p>
                                    <p className="font-bold text-gray-800 text-sm mt-0.5 capitalize">
                                        {course.examConfig?.scheduleType === "specific_days"
                                            ? `Specific (${(course.examConfig?.allowedDaysOfWeek || course.examConfig?.availableDays || []).join(", ")})`
                                            : "Anytime On-Demand"}
                                    </p>
                                </div>
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <p className="text-gray-400 font-medium">Exam Questions</p>
                                    <p className="font-bold text-gray-800 text-sm mt-0.5">
                                        {course.examConfig?.questions?.length || 0} Questions
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Enrolled Students & Examinees */}
                    <Card className="border-gray-200 shadow-sm bg-white">
                        <CardContent className="p-6 space-y-4">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="font-bold text-gray-900 text-base">
                                        Enrolled Students ({enrollments.length})
                                    </h3>
                                    <p className="text-xs text-gray-500">
                                        Manage student progress and grade submitted certification exams.
                                    </p>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-xs border-slate-300"
                                    onClick={() => navigate("/bookings/grade-candidate")}
                                >
                                    Gradebook →
                                </Button>
                            </div>

                            {enrollments.length === 0 ? (
                                <div className="py-10 text-center space-y-2">
                                    <Users className="w-8 h-8 text-gray-400 mx-auto" />
                                    <p className="text-sm font-semibold text-gray-700">No students enrolled yet</p>
                                    <p className="text-xs text-gray-500">
                                        When students enroll via Paystack, their progress will appear here.
                                    </p>
                                </div>
                            ) : (
                                <div className="divide-y divide-gray-100">
                                    {enrollments.map((enr) => {
                                        const needsReview =
                                            enr.examSchedule?.status === "submitted" ||
                                            enr.examSchedule?.status === "needs_review";

                                        return (
                                            <div
                                                key={enr.id}
                                                className="py-3.5 flex items-center justify-between gap-3 text-xs"
                                            >
                                                <div className="flex items-center gap-2.5">
                                                    <div className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 flex items-center justify-center shrink-0">
                                                        {enr.userName?.slice(0, 2).toUpperCase() || "ST"}
                                                    </div>
                                                    <div>
                                                        <p className="font-bold text-gray-900">{enr.userName || "Student"}</p>
                                                        <p className="text-[11px] text-gray-400">
                                                            Progress: {enr.progress?.completionPercentage || 0}%
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2">
                                                    {enr.passed ? (
                                                        <Badge className="bg-emerald-600 text-white font-bold text-[10px]">
                                                            Passed ({enr.finalGradePercentage}%)
                                                        </Badge>
                                                    ) : needsReview ? (
                                                        <Button
                                                            size="sm"
                                                            className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs py-1 px-3 h-auto"
                                                            onClick={() =>
                                                                navigate(`/bookings/grade-candidate?enrollmentId=${enr.id}`)
                                                            }
                                                        >
                                                            Grade Exam
                                                        </Button>
                                                    ) : (
                                                        <Badge variant="outline" className="text-gray-500 text-[10px]">
                                                            {enr.examSchedule?.status || "Enrolled"}
                                                        </Badge>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
            </div>
        </div>
    );
}

export default CourseDetailsPage;