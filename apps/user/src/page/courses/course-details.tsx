import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
    getCourseById,
    getUserCourseEnrollment,
    initializeCoursePayment
} from "@/services/courseService";
import { useAuth } from "@/context/auth-context";
import type { CourseDocument, CourseEnrollment } from "@easybuka/shared";
import {
    Loader2,
    Lock,
    PlayCircle,
    CheckCircle2,
    Star,
    Clock,
    Award,
    Sparkles,
    ShieldCheck,
    FileQuestion,
    ChevronDown,
    ChevronUp,
    ChevronRight,
    ShoppingCart
} from "lucide-react";
import { toast } from "sonner";
import { useCart } from "@/context/cart-context";

function CourseDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();

    const [course, setCourse] = useState<CourseDocument | null>(null);
    const [enrollment, setEnrollment] = useState<CourseEnrollment | null>(null);
    const [loading, setLoading] = useState(true);
    const [isCheckingOut, setIsCheckingOut] = useState(false);
    const [isAddingToCart, setIsAddingToCart] = useState(false);
    const [openModules, setOpenModules] = useState<Record<number, boolean>>({ 0: true });

    const { addToCart, isItemInCart, openCart } = useCart();
    const isInCart = course ? isItemInCart({ courseId: course.id }) : false;

    useEffect(() => {
        if (!id) return;
        loadCourseAndEnrollment(id);
    }, [id, user?.uid]);

    const loadCourseAndEnrollment = async (courseId: string) => {
        try {
            setLoading(true);
            const courseData = await getCourseById(courseId);
            setCourse(courseData);

            if (user?.uid) {
                const userEnrollment = await getUserCourseEnrollment(user.uid, courseId);
                setEnrollment(userEnrollment);
            }
        } catch (error) {
            console.error("Error loading course details:", error);
            toast.error("Failed to load course details");
        } finally {
            setLoading(false);
        }
    };

    const handleEnrollNow = async () => {
        if (!user?.uid || !user.email) {
            toast.error("Please log in to enroll in this course");
            navigate("/sign-in");
            return;
        }

        if (!course) return;

        try {
            setIsCheckingOut(true);
            toast.info("Preparing secure Paystack checkout...");
            const res = await initializeCoursePayment(course.id, user.email);

            if (res.authorization_url) {
                // Redirect to Paystack secure checkout
                window.location.href = res.authorization_url;
            } else {
                toast.error("Failed to initiate payment. Please try again.");
            }
        } catch (error: any) {
            console.error("Checkout error:", error);
            toast.error(error?.message || "Failed to initialize payment");
        } finally {
            setIsCheckingOut(false);
        }
    };

    const handleAddToCart = async () => {
        if (!user?.uid) {
            toast.error("Please log in to add courses to your cart");
            navigate("/sign-in");
            return;
        }
        if (!course) return;

        if (isInCart) {
            openCart();
            return;
        }

        try {
            setIsAddingToCart(true);
            await addToCart({
                type: "course",
                courseId: course.id,
                courseTitle: course.title,
                price: Number(course.price || 0),
                thumbnailUrl: course.thumbnailUrl || "",
                instructorName: (course as any).instructorName || (course as any).providerName || "Projob Academy",
            });
        } finally {
            setIsAddingToCart(false);
        }
    };

    const toggleModule = (index: number) => {
        setOpenModules((prev) => ({
            ...prev,
            [index]: !prev[index]
        }));
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <Loader2 className="h-10 w-10 animate-spin text-[#FFDB58]" />
                <p className="mt-4 text-sm text-gray-500 font-medium">Loading course syllabus and trailer...</p>
            </div>
        );
    }

    if (!course) {
        return (
            <div className="text-center py-20">
                <h2 className="text-xl font-bold text-gray-800">Course Not Found</h2>
                <p className="text-gray-500 mt-2">The course you requested does not exist or has been retired.</p>
                <Button className="mt-6 bg-[#FFDB58] text-gray-900 font-semibold hover:bg-yellow-400" onClick={() => navigate("/courses")}>
                    Back to Courses
                </Button>
            </div>
        );
    }

    const isEnrolled = Boolean(enrollment && enrollment.paymentStatus === "paid");
    const totalLessons = (course.modules || []).reduce(
        (acc, m) => acc + (m.lessons?.length || 0),
        0
    );

    return (
        <div className="max-w-7xl mx-auto px-2.5 sm:px-4 md:px-6 pb-20 pt-2 sm:pt-4">
            {/* Breadcrumb Navigation */}
            <div className="mb-6">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/courses">Courses</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>{course.title}</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            {/* Hero Section */}
            <div className="grid lg:grid-cols-12 gap-8 items-start">
                {/* Left Column: Trailer & Details */}
                <div className="lg:col-span-8 space-y-6">
                    {/* Enrolled Status Quick-Action Banner */}
                    {isEnrolled && (
                        <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
                            <div className="flex items-center gap-3.5">
                                <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                                    <CheckCircle2 className="w-6 h-6" />
                                </div>
                                <div>
                                    <p className="font-bold text-emerald-950 text-sm sm:text-base">
                                        You are an Active Student
                                    </p>
                                    <p className="text-xs text-emerald-700 mt-0.5">
                                        Full video lectures, in-video checkpoints, and exams are active in your Classroom.
                                    </p>
                                </div>
                            </div>
                            <Button
                                className="w-full sm:w-auto bg-emerald-600 text-white hover:bg-emerald-700 font-bold text-sm px-6 py-5 shadow-md rounded-xl transition-all"
                                onClick={() => navigate(`/courses/${course.id}/learn`)}
                            >
                                <PlayCircle className="w-5 h-5 mr-2" /> Open Classroom
                            </Button>
                        </div>
                    )}

                    {/* Free Trailer Video Player */}
                    <div className="rounded-2xl overflow-hidden shadow-xl border border-gray-200 bg-black relative">
                        {course.trailerVideoUrl ? (
                            <div className="relative aspect-video w-full bg-black">
                                <video
                                    src={course.trailerVideoUrl}
                                    controls
                                    poster={course.thumbnailUrl}
                                    className="w-full h-full object-contain"
                                    playsInline
                                />
                                <div className="absolute top-3 left-3 bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-full text-xs font-semibold text-yellow-300 flex items-center gap-1.5 border border-yellow-400/30">
                                    <PlayCircle className="w-3.5 h-3.5 text-yellow-400" /> Free Preview Trailer
                                </div>
                            </div>
                        ) : (
                            <div className="relative aspect-video w-full bg-slate-900 flex items-center justify-center">
                                <img
                                    src={course.thumbnailUrl || "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=1200"}
                                    alt={course.title}
                                    className="w-full h-full object-cover opacity-60"
                                />
                                <div className="absolute inset-0 flex flex-col items-center justify-center text-white text-center p-6 bg-black/40">
                                    <PlayCircle className="w-16 h-16 text-yellow-400 mb-2 opacity-90" />
                                    <p className="font-semibold text-lg">Interactive Masterclass Preview</p>
                                    <p className="text-xs text-gray-300">Enroll to stream full HD video modules & exams</p>
                                </div>
                            </div>
                        )}
                    </div>
                    <p className="text-center text-xs text-gray-500 italic">
                        🎬 This preview trailer introduces the course. All full-length lecture videos with in-video checkpoints are located in the Classroom.
                    </p>

                    {/* Course Headline & Overview */}
                    <div className="bg-white p-6 sm:p-8 rounded-2xl border border-gray-100 shadow-sm space-y-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200">
                                {course.category}
                            </span>
                            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">
                                {course.level || "All Levels"}
                            </span>
                            <div className="flex items-center gap-1 text-yellow-500 text-sm font-semibold ml-auto">
                                <Star className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                                <span>{course.rating || 5.0}</span>
                                <span className="text-gray-400 text-xs">({course.ratingCount || 1} reviews)</span>
                            </div>
                        </div>

                        <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight leading-tight">
                            {course.title}
                        </h1>

                        <p className="text-gray-600 leading-relaxed text-sm sm:text-base">
                            {course.description || course.bio || "In this comprehensive course, you will learn industry-standard skills with hands-on practice, mid-lecture checkpoints, and a rigorous certification exam."}
                        </p>

                        {/* Highlights Grid */}
                        <div className="grid sm:grid-cols-3 gap-4 pt-4 border-t border-gray-100 text-xs sm:text-sm text-gray-700">
                            <div className="flex items-center gap-3 bg-gray-50/70 p-3.5 rounded-xl border border-gray-100">
                                <FileQuestion className="w-5 h-5 text-amber-500 shrink-0" />
                                <div>
                                    <p className="font-bold text-gray-900">Coursera-Style</p>
                                    <p className="text-gray-500 text-xs">In-Video Questions</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-3 bg-gray-50/70 p-3.5 rounded-xl border border-gray-100">
                                <Clock className="w-5 h-5 text-blue-500 shrink-0" />
                                <div>
                                    <p className="font-bold text-gray-900">Scheduled Exam</p>
                                    <p className="text-gray-500 text-xs">{course.examConfig?.durationMinutes || 60} mins duration</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-3 bg-gray-50/70 p-3.5 rounded-xl border border-gray-100">
                                <Award className="w-5 h-5 text-emerald-500 shrink-0" />
                                <div>
                                    <p className="font-bold text-gray-900">Certificate</p>
                                    <p className="text-gray-500 text-xs">Accredited & Verifiable</p>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Course Syllabus / Curriculum Breakdown */}
                    <div className="bg-white p-6 sm:p-8 rounded-2xl border border-gray-100 shadow-sm space-y-6">
                        <div className="flex items-center justify-between">
                            <div>
                                <h2 className="text-xl font-bold text-gray-900">Course Curriculum</h2>
                                <p className="text-xs text-gray-500 mt-1">
                                    {(course.modules || []).length} Modules • {totalLessons} Lessons
                                </p>
                            </div>
                            {!isEnrolled && (
                                <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50 flex items-center gap-1">
                                    <Lock className="w-3 h-3" /> Locked
                                </Badge>
                            )}
                        </div>

                        {/* Modules Accordion */}
                        <div className="space-y-4">
                            {(course.modules || []).map((module, mIdx) => {
                                const isOpen = openModules[mIdx] ?? true;
                                return (
                                    <div
                                        key={module.id || mIdx}
                                        className="border border-gray-200 rounded-xl overflow-hidden transition-colors"
                                    >
                                        <button
                                            type="button"
                                            className="w-full px-5 py-4 flex items-center justify-between text-left bg-gray-50/80 hover:bg-gray-100/70 transition-colors"
                                            onClick={() => toggleModule(mIdx)}
                                        >
                                            <div className="flex items-center gap-3">
                                                <span className="w-7 h-7 rounded-full bg-white border border-gray-200 text-xs font-bold text-gray-700 flex items-center justify-center">
                                                    {mIdx + 1}
                                                </span>
                                                <div>
                                                    <h3 className="font-bold text-gray-900 text-sm sm:text-base">
                                                        {module.title}
                                                    </h3>
                                                    <p className="text-xs text-gray-500">
                                                        {module.lessons?.length || 0} Lessons
                                                    </p>
                                                </div>
                                            </div>
                                            {isOpen ? (
                                                <ChevronUp className="w-5 h-5 text-gray-400" />
                                            ) : (
                                                <ChevronDown className="w-5 h-5 text-gray-400" />
                                            )}
                                        </button>

                                        {isOpen && (
                                            <div className="divide-y divide-gray-100 bg-white">
                                                {(module.lessons || []).map((lesson, lIdx) => (
                                                    <div
                                                        key={lesson.id || lIdx}
                                                        className={`px-5 py-3.5 flex items-center justify-between text-sm transition-colors cursor-pointer ${
                                                            isEnrolled ? "hover:bg-emerald-50/50" : "hover:bg-amber-50/40"
                                                        }`}
                                                        onClick={() => {
                                                            if (isEnrolled) {
                                                                navigate(`/courses/${course.id}/learn`);
                                                            } else {
                                                                toast.info(
                                                                    `"${lesson.title}" is locked. Enroll now to access all interactive video lessons and exams.`,
                                                                    { id: "lesson-locked-toast" }
                                                                );
                                                            }
                                                        }}
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            {isEnrolled ? (
                                                                <PlayCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                                                            ) : (
                                                                <Lock className="w-4 h-4 text-gray-400 shrink-0" />
                                                            )}
                                                            <div>
                                                                <p className={`font-medium ${isEnrolled ? "text-gray-900" : "text-gray-600"}`}>
                                                                    {lesson.title}
                                                                </p>
                                                                {lesson.inVideoQuestions?.length > 0 && (
                                                                    <span className="text-[11px] text-amber-600 font-medium inline-flex items-center gap-1 mt-0.5">
                                                                        <Sparkles className="w-3 h-3" /> Includes in-video checkpoint
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        <div className="flex items-center gap-2 text-xs text-gray-400">
                                                            <span>{lesson.durationMinutes || 10} min</span>
                                                            {isEnrolled ? (
                                                                <span className="text-emerald-600 font-semibold text-xs flex items-center gap-1">
                                                                    Watch <ChevronRight className="w-3 h-3" />
                                                                </span>
                                                            ) : (
                                                                <span className="bg-gray-100 text-gray-500 px-2 py-0.5 rounded text-[10px] font-semibold">
                                                                    Locked
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {/* Right Column: Sticky Enrollment Box */}
                <div className="lg:col-span-4 sticky top-24 space-y-6">
                    <Card className="border border-gray-200 shadow-xl rounded-2xl overflow-hidden bg-white">
                        <CardContent className="p-6 sm:p-7 space-y-6">
                            {/* Pricing Header */}
                            <div>
                                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                                    Course Tuition & Certification
                                </p>
                                <div className="flex items-baseline gap-2 mt-1">
                                    <span className="text-3xl sm:text-4xl font-extrabold text-gray-900">
                                        ₦{Number(course.price || 0).toLocaleString()}
                                    </span>
                                    <span className="text-xs text-gray-400 font-medium">One-time payment</span>
                                </div>
                            </div>

                            {/* Status & CTA Button */}
                            {isEnrolled ? (
                                <div className="space-y-4">
                                    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                                        <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                            <span>You are enrolled in this course</span>
                                        </div>
                                        <p className="text-xs text-emerald-700 mt-1">
                                            Progress: {enrollment?.progress?.completionPercentage || 0}% Complete
                                        </p>
                                    </div>

                                    <Button
                                        className="w-full bg-[#FFDB58] text-gray-950 font-bold py-6 text-base hover:bg-yellow-400 shadow-md hover:shadow-lg transition-all rounded-xl"
                                        onClick={() => navigate(`/courses/${course.id}/learn`)}
                                    >
                                        <PlayCircle className="w-5 h-5 mr-2" />
                                        Enter Classroom & Watch
                                    </Button>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    <Button
                                        className="w-full bg-[#FFDB58] text-gray-950 font-extrabold py-5 text-sm hover:bg-yellow-400 shadow-md hover:shadow-lg transition-all rounded-xl cursor-pointer"
                                        onClick={handleEnrollNow}
                                        disabled={isCheckingOut}
                                    >
                                        {isCheckingOut ? (
                                            <>
                                                <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                                                Connecting to Paystack...
                                            </>
                                        ) : (
                                            <>
                                                <Lock className="w-4 h-4 mr-2" />
                                                Enroll Now • ₦{Number(course.price || 0).toLocaleString()}
                                            </>
                                        )}
                                    </Button>

                                    <Button
                                        variant="outline"
                                        className="w-full border-amber-300 text-gray-800 hover:bg-amber-50 font-bold py-5 text-sm rounded-xl cursor-pointer"
                                        onClick={handleAddToCart}
                                        disabled={isAddingToCart}
                                    >
                                        <ShoppingCart className="w-4 h-4 mr-2 text-amber-600" />
                                        {isInCart ? "In Your Cart • View Desk" : "Add to Cart"}
                                    </Button>

                                    <p className="text-center text-[11px] text-gray-500">
                                        🔒 Instant access to all modules, in-video quizzes, and scheduled certification exam upon payment.
                                    </p>
                                </div>
                            )}

                            {/* What's included checklist */}
                            <div className="pt-5 border-t border-gray-100 space-y-3">
                                <h4 className="font-bold text-gray-900 text-xs uppercase tracking-wider">
                                    What This Course Includes:
                                </h4>
                                <ul className="space-y-2.5 text-xs text-gray-600">
                                    <li className="flex items-start gap-2.5">
                                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                        <span>Full access to all lecture videos & interactive sessions</span>
                                    </li>
                                    <li className="flex items-start gap-2.5">
                                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                        <span>Coursera-style in-video checkpoint quizzes & explanations</span>
                                    </li>
                                    <li className="flex items-start gap-2.5">
                                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                        <span>Provider-scheduled final exam ({course.examConfig?.durationMinutes || 60} mins)</span>
                                    </li>
                                    <li className="flex items-start gap-2.5">
                                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                        <span>Accredited certificate with verifiable serial ID & QR link</span>
                                    </li>
                                </ul>
                            </div>

                            {/* Provider Info */}
                            <div className="pt-5 border-t border-gray-100 flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-slate-100 overflow-hidden flex items-center justify-center font-bold text-gray-700 text-sm">
                                    {course.providerAvatar ? (
                                        <img src={course.providerAvatar} alt={course.providerName} className="w-full h-full object-cover" />
                                    ) : (
                                        course.providerName?.slice(0, 2).toUpperCase() || "EX"
                                    )}
                                </div>
                                <div className="text-xs">
                                    <p className="font-bold text-gray-900">{course.providerName || "Verified Expert"}</p>
                                    <p className="text-gray-500 flex items-center gap-1">
                                        <ShieldCheck className="w-3.5 h-3.5 text-blue-500" /> Certified Projob Instructor
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </div>
    );
}

export default CourseDetailsPage;