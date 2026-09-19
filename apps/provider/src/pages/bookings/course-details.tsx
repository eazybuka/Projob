import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Badge } from "@/components/ui/badge";
import {
    Loader2,
    GraduationCap,
    BookOpen,
    ArrowRight
} from "lucide-react";
import type { CourseEnrollment } from "@easybuka/shared";

function CourseOrderDetailsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [orderData, setOrderData] = useState<any | null>(null);
    const [enrollment, setEnrollment] = useState<CourseEnrollment | null>(null);

    useEffect(() => {
        if (!id) return;

        const loadDetails = async () => {
            try {
                setLoading(true);
                // 1. Try loading from orders collection
                const orderDoc = await getDoc(doc(db, "orders", id));
                if (orderDoc.exists()) {
                    const oData = orderDoc.data();
                    setOrderData({ id: orderDoc.id, ...oData });

                    // Find associated course enrollment
                    const enrollmentId = oData.bookingId || id;
                    const enrDoc = await getDoc(doc(db, "courseEnrollments", enrollmentId));
                    if (enrDoc.exists()) {
                        setEnrollment({ id: enrDoc.id, ...enrDoc.data() } as CourseEnrollment);
                    }
                } else {
                    // 2. Try loading directly from courseEnrollments collection
                    const enrDoc = await getDoc(doc(db, "courseEnrollments", id));
                    if (enrDoc.exists()) {
                        setEnrollment({ id: enrDoc.id, ...enrDoc.data() } as CourseEnrollment);
                    }
                }
            } catch (err) {
                console.error("Error loading course order details:", err);
            } finally {
                setLoading(false);
            }
        };

        loadDetails();
    }, [id]);

    const effectiveEnrollmentId = enrollment?.id || orderData?.bookingId || id;
    const studentName = enrollment?.userName || orderData?.userName || "Enrolled Student";
    const studentEmail = enrollment?.userEmail || orderData?.userEmail || "";
    const courseTitle = enrollment?.courseTitle || orderData?.courseName || "Online Masterclass Course";
    const amountPaid = orderData?.totalAmount || enrollment?.amountPaid || 0;

    const progressPct = enrollment?.progress?.completionPercentage ?? 0;
    const isExamScheduled = enrollment?.examSchedule?.status === "scheduled" || !!enrollment?.examSchedule?.scheduledDate;
    const isExamSubmitted = enrollment?.status === "exam_submitted" || enrollment?.status === "needs_grading";
    const isPassed = enrollment?.passed;

    return (
        <div className="space-y-6 pb-12">
            <div className="py-2">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/bookings">My Bookings</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Course Enrollment Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={"Course Enrollment Details"} />

            {loading ? (
                <div className="flex flex-col items-center justify-center py-16">
                    <Loader2 className="h-8 w-8 animate-spin text-[#E6C34F]" />
                    <p className="text-xs text-gray-500 mt-2">Loading enrollment records...</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Main Student & Course Card */}
                    <div className="lg:col-span-2 space-y-6">
                        <Card className="border shadow-sm">
                            <CardContent className="p-6 space-y-6">
                                <div className="flex items-start justify-between flex-wrap gap-4 border-b pb-4">
                                    <div className="flex items-center gap-3">
                                        <div className="h-12 w-12 rounded-full bg-amber-100 flex items-center justify-center text-amber-800 font-bold text-lg">
                                            {studentName.charAt(0).toUpperCase()}
                                        </div>
                                        <div>
                                            <h2 className="text-lg font-bold text-gray-950">{studentName}</h2>
                                            {studentEmail && (
                                                <p className="text-xs text-gray-500">{studentEmail}</p>
                                            )}
                                        </div>
                                    </div>

                                    <div>
                                        {isPassed ? (
                                            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300">
                                                Certified / Passed
                                            </Badge>
                                        ) : isExamSubmitted ? (
                                            <Badge className="bg-blue-100 text-blue-800 border-blue-300">
                                                Exam Awaiting Review
                                            </Badge>
                                        ) : isExamScheduled ? (
                                            <Badge className="bg-amber-100 text-amber-800 border-amber-300">
                                                Exam Scheduled
                                            </Badge>
                                        ) : (
                                            <Badge variant="outline" className="text-gray-600">
                                                In Progress
                                            </Badge>
                                        )}
                                    </div>
                                </div>

                                {/* Course & Progress Details */}
                                <div className="space-y-4">
                                    <div>
                                        <span className="text-xs text-gray-400 font-medium uppercase tracking-wider">
                                            Course Title
                                        </span>
                                        <h3 className="text-base font-bold text-gray-900 mt-0.5">
                                            {courseTitle}
                                        </h3>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-50 border">
                                        <div>
                                            <span className="text-xs text-gray-500">Course Progress</span>
                                            <div className="flex items-center gap-2 mt-1">
                                                <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                                                    <div
                                                        className="bg-amber-500 h-full rounded-full transition-all"
                                                        style={{ width: `${progressPct}%` }}
                                                    />
                                                </div>
                                                <span className="text-xs font-bold text-gray-800">
                                                    {progressPct}%
                                                </span>
                                            </div>
                                        </div>

                                        <div>
                                            <span className="text-xs text-gray-500">Amount Paid</span>
                                            <p className="text-sm font-bold text-gray-900 mt-1">
                                                ₦{Number(amountPaid).toLocaleString()}
                                            </p>
                                        </div>

                                        <div>
                                            <span className="text-xs text-gray-500">Exam Status</span>
                                            <p className="text-sm font-semibold text-gray-900 mt-1">
                                                {isExamScheduled
                                                    ? `${enrollment?.examSchedule?.scheduledDate || "Scheduled"} at ${enrollment?.examSchedule?.scheduledTime || "Flexible"}`
                                                    : "Not Scheduled Yet"}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* Actions */}
                                <div className="pt-2 flex items-center justify-between flex-wrap gap-3">
                                    <Button
                                        variant="outline"
                                        onClick={() => navigate("/bookings")}
                                        className="text-xs"
                                    >
                                        Back to Bookings
                                    </Button>

                                    <Button
                                        className="bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400 px-6"
                                        onClick={() =>
                                            navigate(
                                                effectiveEnrollmentId
                                                    ? `/bookings/grade-candidate?enrollmentId=${effectiveEnrollmentId}`
                                                    : `/bookings/grade-candidate`
                                            )
                                        }
                                    >
                                        <GraduationCap className="w-4 h-4 mr-2" />
                                        Open Gradebook
                                        <ArrowRight className="w-4 h-4 ml-2" />
                                    </Button>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Quick Guide Card */}
                    <div className="space-y-4">
                        <Card className="border bg-amber-50/40 border-amber-200">
                            <CardContent className="p-5 space-y-3">
                                <h3 className="font-bold text-sm text-gray-900 flex items-center gap-2">
                                    <BookOpen className="w-4 h-4 text-amber-700" />
                                    Instructor Instructions
                                </h3>
                                <p className="text-xs text-gray-600 leading-relaxed">
                                    Learners submit their exams after watching all lectures and answering mid-video checkpoints.
                                </p>
                                <p className="text-xs text-gray-600 leading-relaxed">
                                    From the candidate gradebook, you can review their auto-graded multiple choice questions, score any written submissions, and instantly issue their official PDF certificate.
                                </p>
                            </CardContent>
                        </Card>
                    </div>
                </div>
            )}
        </div>
    );
}

export default CourseOrderDetailsPage;