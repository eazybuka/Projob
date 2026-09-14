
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
import { Calendar } from "@/components/ui/calendar.tsx";
import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/auth-context.tsx";
import { useCourseDetails } from "@/hooks/use-course-details.tsx";
import { Loader2, PackageOpen, CalendarX } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toast } from "sonner";
import { deleteCourse } from "@/services/services.tsx";
import { Plyr } from 'plyr-react';
import 'plyr-react/plyr.css';
import { Timestamp } from 'firebase/firestore';

const formatExamDate = (date: Date | Timestamp) =>
    (date instanceof Timestamp ? date.toDate() : date).toLocaleDateString();

function CourseDetailsPage() {
    const [date, setDate] = useState<Date | undefined>(new Date());
    const [isDeleting, setIsDeleting] = useState(false);

    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();

    const userId = user?.uid || "";
    const {
        course,
        upcomingExams,
        completedExams,
        copiesSold,
        rating,
        loading,
        error,

    } = useCourseDetails(userId, id || "");

    const handleDelete = async () => {
        if (!window.confirm('Are you sure you want to delete this course? This action cannot be undone.')) {
            return;
        }

        try {
            setIsDeleting(true);
            await deleteCourse(userId, id || "");
            toast.success('Course deleted successfully');
            navigate('/field-experts/courses');
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Failed to delete course');
        } finally {
            setIsDeleting(false);
        }
    };



    const handleEdit = () => {
        // Navigate to edit page or open edit modal
        navigate(`/field-experts/edit-course/${id}`);
    };

    // Loading state
    if (loading) {
        return (
            <div className="w-full py-4">
                <Header Title="Course Details" />
                <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
                </div>
            </div>
        );
    }

    // Error state
    if (error || !course) {
        return (
            <div className="w-full py-4">
                <Header Title="Course Details" />
                <Alert variant="destructive" className="my-6">
                    <AlertDescription>{error || 'Course not found'}</AlertDescription>
                </Alert>
                <Button onClick={() => navigate('/field-experts/courses')}>
                    Back to Courses
                </Button>
            </div>
        );
    }


    // Plyr video source
    const videoSrc = {
        type: 'video' as const,
        sources: [
            {
                src: course.videoUrl,
                type: 'video/mp4',
            },
        ],
    };



    return (
        <div className="w-full py-4">
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts">Expert Field</BreadcrumbLink>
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
                Title="Course Details"
                Buttons={
                    <>
                        <Button
                            variant="outline"
                            className="border-[#FFDB58] border-2 text-[#FFDB58] px-5"
                            onClick={handleEdit}
                        >
                            Edit
                        </Button>
                        <Button
                            variant="ghost"
                            className="text-red-400"
                            onClick={handleDelete}
                            disabled={isDeleting}
                        >
                            {isDeleting ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Deleting...
                                </>
                            ) : (
                                'Delete'
                            )}
                        </Button>
                    </>
                }
            />

            {/* Content */}
            <div className="flex justify-between items-start gap-4 flex-col lg:flex-row">
                <div className="flex flex-col gap-3 justify-start flex-1">
                    <div>
                        <Card className="text-md">
                            <CardContent>
                                <div className="flex flex-col justify-start gap-5">
                                    {/* Video player */}
                                    <div className="w-full rounded-t-lg overflow-hidden">
                                        <div className="relative w-full" style={{ paddingTop: '56.25%', maxHeight: '600px' }}>
                                            <div className="absolute top-0 left-0 w-full h-full">
                                                <Plyr
                                                    source={videoSrc}
                                                    options={{
                                                        controls: [
                                                            'play-large',
                                                            'play',
                                                            'progress',
                                                            'current-time',
                                                            'mute',
                                                            'volume',
                                                            'settings',
                                                            'fullscreen',
                                                        ],
                                                        ratio: '16:9',
                                                    }}
                                                />
                                            </div>
                                        </div>
                                    </div>



                                    {/* Content */}
                                    <div className="flex flex-col items-start gap-5 text-md">
                                        <p className="text-lg font-semibold">{course.title}</p>
                                        <p className="text-sm text-gray-600 capitalize">
                                            Category: {course.category}
                                        </p>
                                        <p className="text-sm font-bold text-[#FFDB58]">
                                            ₦{course.price.toLocaleString()}
                                        </p>
                                        <p className="text-sm text-gray-600">
                                            {copiesSold} {copiesSold === 1 ? 'copy' : 'copies'} sold
                                        </p>
                                        <p className="text-sm text-gray-600">
                                            Rating: {rating > 0 ? `⭐ ${rating}/5` : 'No ratings yet'}
                                        </p>
                                        <h1 className="text-lg font-semibold">Course Description</h1>
                                        <p className="text-start text-md text-gray-700">
                                            {course.bio}
                                        </p>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    <div className="lg:w-[50%]">
                        <Card>
                            <CardContent className="flex flex-col gap-3">
                                <p className="text-md">Completed Exams</p>
                                <p className="text-2xl font-bold">{completedExams.length}</p>
                                <Button
                                    variant="link"
                                    className="text-[#FFDB58]"
                                    onClick={() => {
                                        // Scroll to completed exams section or navigate
                                        document.getElementById('completed-exams')?.scrollIntoView({ behavior: 'smooth' });
                                    }}
                                >
                                    View
                                </Button>
                            </CardContent>
                        </Card>
                    </div>
                </div>

                <div className="flex flex-col gap-4 flex-1 lg:justify-end w-full">
                    {/* Calendar */}
                    <div className="p-4 shadow-lg rounded-lg lg:w-[60%] md:self-end">
                        <Calendar
                            mode="single"
                            selected={date}
                            onSelect={setDate}
                            className="rounded-md [&_.rdp-day_selected]:bg-[#FFDB58] [&_.rdp-day_selected]:text-white [&_.rdp-day]:hover:bg-[#FFF4D6] w-full"
                            captionLayout="dropdown"
                        />
                    </div>

                    {/* Upcoming Exams */}
                    <div className="flex flex-col gap-3 md:justify-end text-sm pt-10">
                        <h1 className="text-lg text-start md:w-[70%] md:self-end font-semibold">
                            Upcoming Exams ({upcomingExams.length})
                        </h1>

                        {upcomingExams.length === 0 ? (
                            <Card className="md:w-[70%] md:self-end">
                                <CardContent className="flex flex-col items-center justify-center py-8 gap-2">
                                    <CalendarX className="h-12 w-12 text-gray-400" />
                                    <p className="text-gray-600 text-center">
                                        No upcoming exams scheduled
                                    </p>
                                </CardContent>
                            </Card>
                        ) : (
                            upcomingExams.map((exam) => (
                                <div
                                    key={exam.id}
                                    className="flex self-end w-full md:w-[70%] flex-col md:flex-row justify-between items-start md:items-center text-sm py-4 px-4 bg-[#FFFEF9] text-[#CCAB46] shadow-sm rounded-lg border border-yellow-100"
                                >
                                    <div className="flex gap-3 items-center mb-2 md:mb-0">
                                        <div>
                                            <img
                                                src={exam.studentAvatar || 'https://placehold.co/30x30'}
                                                alt={exam.studentName}
                                                className="rounded-full w-8 h-8"
                                            />
                                        </div>
                                        <p className="font-medium">{exam.studentName}</p>
                                    </div>
                                    <div className="flex gap-3 md:gap-5 text-xs md:text-sm">
                                        <p>{formatExamDate(exam.scheduledDate)}</p>
                                        <p>{exam.scheduledTime}</p>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Completed Exams */}
                    <div id="completed-exams" className="flex flex-col gap-3 md:justify-end text-sm pt-10">
                        <h1 className="text-lg text-start md:w-[70%] md:self-end font-semibold">
                            Completed Exams ({completedExams.length})
                        </h1>

                        {completedExams.length === 0 ? (
                            <Card className="md:w-[70%] md:self-end">
                                <CardContent className="flex flex-col items-center justify-center py-8 gap-2">
                                    <PackageOpen className="h-12 w-12 text-gray-400" />
                                    <p className="text-gray-600 text-center">
                                        No completed exams yet
                                    </p>
                                </CardContent>
                            </Card>
                        ) : (
                            completedExams.slice(0, 5).map((exam) => (
                                <div
                                    key={exam.id}
                                    className="flex self-end w-full md:w-[70%] flex-col md:flex-row justify-between items-start md:items-center text-sm py-4 px-4 bg-gray-50 text-gray-700 shadow-sm rounded-lg border border-gray-200"
                                >
                                    <div className="flex gap-3 items-center mb-2 md:mb-0">
                                        <div>
                                            <img
                                                src={exam.studentAvatar || 'https://placehold.co/30x30'}
                                                alt={exam.studentName}
                                                className="rounded-full w-8 h-8"
                                            />
                                        </div>
                                        <p className="font-medium">{exam.studentName}</p>
                                    </div>
                                    <div className="flex gap-3 md:gap-5 text-xs md:text-sm items-center">
                                        <p>{formatExamDate(exam.scheduledDate)}</p>
                                        {exam.score && (
                                            <p className="font-semibold text-green-600">
                                                Score: {exam.score}/100
                                            </p>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default CourseDetailsPage;