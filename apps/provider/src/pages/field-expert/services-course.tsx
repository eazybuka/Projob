import { useState, useEffect } from "react";
import { Header } from "@/components/ui/header.tsx";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { useAuth } from "@/context/auth-context.tsx";
import {
    Plus,
    Users,
    BookOpen,
    Clock,
    FileCheck2,
    Sparkles,
    PlayCircle
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { getProviderCourses } from "@/services/courseService";
import type { CourseDocument } from "@easybuka/shared";
import { toast } from "sonner";
import { plural } from "@/lib/utils";

function ServicesCourse() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const providerId = user?.uid || "";

    const [courses, setCourses] = useState<CourseDocument[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!providerId) return;
        loadCourses();
    }, [providerId]);

    const loadCourses = async () => {
        try {
            setLoading(true);
            setError(null);
            const data = await getProviderCourses(providerId);
            setCourses(data);
        } catch (err: any) {
            console.error("Failed to load courses:", err);
            setError(err.message || "Failed to load courses");
            toast.error("Could not fetch your courses");
        } finally {
            setLoading(false);
        }
    };

    // Loading state
    if (loading) {
        return (
            <div className="px-2.5 sm:px-4 md:px-6 pb-12">
                <Header Title={"Courses & Curriculums"} />
                <div className="flex flex-col items-center justify-center py-20">
                    <BrandLoader size="md" message="Loading your course catalog..." />
                </div>
            </div>
        );
    }

    // Error state
    if (error) {
        return (
            <div className="px-2.5 sm:px-4 md:px-6 pb-12">
                <Header Title={"Courses & Curriculums"} />
                <Alert variant="destructive" className="my-6">
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
                <Button onClick={loadCourses} variant="outline">
                    Retry
                </Button>
            </div>
        );
    }

    // Empty state - No courses
    if (courses.length === 0) {
        return (
            <div className="px-2.5 sm:px-4 md:px-6 pb-12">
                <Header Title={"Courses & Curriculums"} />
                <Card className="my-6 border-dashed border-2 border-gray-200">
                    <CardContent className="flex flex-col items-center justify-center py-16 gap-4">
                        <div className="w-16 h-16 rounded-full bg-yellow-50 flex items-center justify-center text-yellow-600">
                            <BookOpen className="h-8 w-8" />
                        </div>
                        <h2 className="text-xl font-bold text-gray-900">No Courses Published Yet</h2>
                        <p className="text-gray-500 text-center max-w-md text-sm">
                            Create Coursera-style interactive courses with video lectures, in-video checkpoint quizzes, and automated certification exams.
                        </p>
                        <Button
                            className="bg-[#E6C34F] text-gray-950 font-bold hover:bg-yellow-400 mt-2 px-6 py-5 shadow-sm"
                            onClick={() => navigate("/field-experts/service-verification/upload-course")}
                        >
                            <Plus className="w-4 h-4 mr-2" /> Upload Your First Course
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    // Courses list
    return (
        <div className="px-2.5 sm:px-4 md:px-6 space-y-6 pb-12">
            <Header Title={"Courses & Curriculums"} />

            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 my-4">
                <div>
                    <h2 className="text-xl font-extrabold text-gray-900">
                        My Courses ({courses.length})
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                        Manage your curriculum, student enrollments, exam schedules, and grading.
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <Button
                        variant="outline"
                        className="border-slate-300 text-slate-700 font-semibold"
                        onClick={() => navigate("/bookings/grade-candidate")}
                    >
                        <FileCheck2 className="w-4 h-4 mr-2 text-emerald-600" />
                        Candidate Gradebook
                    </Button>
                    <Button
                        className="bg-[#E6C34F] text-gray-950 font-bold hover:bg-yellow-400 shadow-sm"
                        onClick={() => navigate("/field-experts/service-verification/upload-course")}
                    >
                        <Plus className="w-4 h-4 mr-2" />
                        Upload New Course
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {courses.map((course) => {
                    const totalLessons = (course.modules || []).reduce(
                        (acc, m) => acc + (m.lessons?.length || 0),
                        0
                    );
                    const totalInVideoQuestions = (course.modules || []).reduce(
                        (acc, m) =>
                            acc +
                            (m.lessons || []).reduce(
                                (lAcc, l) => lAcc + (l.inVideoQuestions?.length || 0),
                                0
                            ),
                        0
                    );

                    return (
                        <Link
                            key={course.id}
                            to={`/field-experts/course-details/${course.id}`}
                            className="block group"
                        >
                            <Card className="h-full border border-gray-200 overflow-hidden hover:shadow-xl hover:border-yellow-400 transition-all rounded-2xl bg-white flex flex-col justify-between">
                                <CardContent className="p-0">
                                    {/* Video / Thumbnail Header */}
                                    <div className="relative aspect-video w-full bg-slate-900 overflow-hidden">
                                        {course.thumbnailUrl ? (
                                            <img
                                                src={course.thumbnailUrl}
                                                alt={course.title}
                                                className="object-cover w-full h-full group-hover:scale-105 transition-transform duration-300"
                                                onError={(e) => {
                                                    // Broken link: fall back to the dark header behind it.
                                                    e.currentTarget.style.display = "none";
                                                }}
                                            />
                                        ) : course.trailerVideoUrl ? (
                                            <div className="w-full h-full flex items-center justify-center bg-slate-950">
                                                <PlayCircle className="w-12 h-12 text-yellow-400 opacity-80" />
                                            </div>
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-tr from-slate-900 to-slate-800 text-yellow-400">
                                                <BookOpen className="w-12 h-12 opacity-50" />
                                            </div>
                                        )}

                                        <div className="absolute top-3 left-3 flex gap-2">
                                            <Badge className="bg-black/70 backdrop-blur-md text-yellow-400 border border-yellow-400/30 text-[10px] font-bold">
                                                {course.category}
                                            </Badge>
                                            <Badge className="bg-slate-900/80 backdrop-blur-md text-white text-[10px]">
                                                {course.level || "All Levels"}
                                            </Badge>
                                        </div>

                                        {course.status && course.status !== "published" && (
                                            <div className="absolute top-3 right-3">
                                                {course.status === "pendingReview" && (
                                                    <Badge className="bg-amber-500/90 backdrop-blur-md text-slate-950 text-[10px] font-bold">
                                                        Pending Review
                                                    </Badge>
                                                )}
                                                {course.status === "rejected" && (
                                                    <Badge className="bg-rose-600/90 backdrop-blur-md text-white text-[10px] font-bold">
                                                        Rejected
                                                    </Badge>
                                                )}
                                                {course.status === "unpublished" && (
                                                    <Badge className="bg-slate-600/90 backdrop-blur-md text-white text-[10px] font-bold">
                                                        Unpublished
                                                    </Badge>
                                                )}
                                            </div>
                                        )}

                                        {totalInVideoQuestions > 0 && (
                                            <div className="absolute bottom-3 right-3 bg-amber-500/90 backdrop-blur-md text-slate-950 text-[10px] font-extrabold px-2.5 py-1 rounded-full flex items-center gap-1 shadow">
                                                <Sparkles className="w-3 h-3" />
                                                {totalInVideoQuestions} Checkpoints
                                            </div>
                                        )}
                                    </div>

                                    {/* Course Body Details */}
                                    <div className="p-5 space-y-3 text-left">
                                        <h3 className="font-bold text-gray-900 text-base line-clamp-2 group-hover:text-yellow-600 transition-colors">
                                            {course.title}
                                        </h3>

                                        <p className="text-xs text-gray-500 line-clamp-2">
                                            {course.description || "Interactive video course with checkpoints and exam."}
                                        </p>

                                        {course.status === "rejected" && course.rejectionReason && (
                                            <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 line-clamp-2">
                                                Rejected: {course.rejectionReason}
                                            </p>
                                        )}
                                        {course.status === "unpublished" && course.unpublishReason && (
                                            <p className="text-[11px] text-slate-700 bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1.5 line-clamp-2">
                                                Unpublished: {course.unpublishReason}
                                            </p>
                                        )}

                                        {/* Course Stats row */}
                                        <div className="pt-2 border-t border-gray-100 grid grid-cols-3 gap-2 text-[11px] text-gray-600 font-medium">
                                            <div className="flex items-center gap-1.5">
                                                <BookOpen className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                                <span>{plural(totalLessons, "Lesson")}</span>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                                <span>{course.examConfig?.durationMinutes || 60}m Exam</span>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <Users className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                                <span>{course.enrolledCount || 0} Enrolled</span>
                                            </div>
                                        </div>
                                    </div>
                                </CardContent>

                                {/* Footer Price & Details CTA */}
                                <div className="p-5 pt-0 border-t border-gray-50 flex items-center justify-between text-sm">
                                    <div>
                                        <span className="text-xs text-gray-400 block">Tuition</span>
                                        <span className="text-lg font-extrabold text-gray-900">
                                            ₦{Number(course.price || 0).toLocaleString()}
                                        </span>
                                    </div>
                                    <span className="text-xs font-bold text-yellow-600 group-hover:underline">
                                        Manage Course →
                                    </span>
                                </div>
                            </Card>
                        </Link>
                    );
                })}
            </div>
        </div>
    );
}

export default ServicesCourse;