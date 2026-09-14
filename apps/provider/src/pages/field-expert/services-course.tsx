import { Header } from "@/components/ui/header.tsx";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useAuth } from "@/context/auth-context.tsx";
import { PackageOpen, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {useFieldExpert} from "@/hooks/use-field-expert.tsx";
function ServicesCourse() {
    const navigate = useNavigate();
    const { user } = useAuth();

    const providerId = user?.uid || "";

    const {
        fieldExpert,
        loading,
        error,
    } = useFieldExpert(providerId);

    console.log(fieldExpert?.courses)
    // Loading state
    if (loading) {
        return (
            <div>
                <Header Title={"Services"} />
                <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
                </div>
            </div>
        );
    }

    // Error state
    if (error) {
        return (
            <div>
                <Header Title={"Services"} />
                <Alert variant="destructive" className="my-6">
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            </div>
        );
    }

    // Empty state - No courses
    if (!fieldExpert?.courses || fieldExpert?.courses.length === 0) {
        return (
            <div>
                <Header Title={"Services"} />
                <Card className="my-6">
                    <CardContent className="flex flex-col items-center justify-center py-12 gap-4">
                        <PackageOpen className="h-16 w-16 text-gray-400" />
                        <h2 className="text-xl font-semibold">No Courses Available</h2>
                        <p className="text-gray-600 text-center max-w-md">
                            You haven't uploaded any courses yet. Upload your first course to start earning.
                        </p>
                        <Button
                            className="bg-[#E6C34F] mt-4"
                            onClick={() => navigate('/field-experts/upload-course')}
                        >
                            Upload Course
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    // Courses list
    return (
        <div>
            <Header Title={"Services"} />

            <div className="flex justify-between items-center my-4">
                <p className="text-xl font-bold">My Courses ({fieldExpert?.courses.length})</p>
                <Button
                    className="bg-[#E6C34F]"
                    onClick={() => navigate('/field-experts/upload-course')}
                >
                    Upload New Course
                </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {fieldExpert?.courses?.map((course) => (
                    <Link
                        key={course.id}
                        to={`/field-experts/course-details/${course.id}`}
                        className="block hover:opacity-80 transition-opacity"

                    >
                        <Card className="h-full p-0">
                            <CardContent className="p-0">
                                <div className="flex flex-col gap-2">
                                    {/* Video Thumbnail */}
                                    <div className="overflow-hidden rounded-t-lg h-48 bg-gray-200">
                                        {course.videoUrl ? (
                                            <video
                                                src={course.videoUrl}
                                                className="object-cover w-full h-full"
                                                preload="metadata"
                                            >
                                                <source src={course.videoUrl} type="video/mp4" />
                                            </video>
                                        ) : (
                                            <img
                                                src="https://placehold.co/534x200/E6C34F/333333?text=Course+Video"
                                                alt={course.title}
                                                className="object-cover w-full h-full"
                                            />
                                        )}
                                    </div>

                                    {/* Course Details */}
                                    <div className="flex flex-col gap-3 p-4">
                                        <h2 className="text-lg font-semibold text-start line-clamp-2">
                                            {course.title}
                                        </h2>

                                        <p className="text-start text-sm text-gray-600 capitalize">
                                            {course.category}
                                        </p>

                                        <p className="text-start text-sm text-gray-500 line-clamp-2">
                                            {course.bio}
                                        </p>

                                        <div className="flex justify-between items-center mt-2">
                                            <p className="text-start text-lg font-bold text-[#E6C34F]">
                                                ₦{course.price.toLocaleString()}
                                            </p>


                                            <p className="text-xs text-gray-500">
                                                {course.createdAt instanceof Date
                                                    ? course.createdAt.toLocaleDateString()
                                                    : course.createdAt.toDate().toLocaleDateString()
                                                }
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </Link>
                ))}
            </div>
        </div>
    );
}

export default ServicesCourse;