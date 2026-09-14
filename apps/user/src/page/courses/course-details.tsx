import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Calendar } from "@/components/ui/calendar";
import { useState } from "react";

function CourseDetailsPage() {
    const [isClicked, setIsClicked] = useState(false);
    const [isExamScheduled, setIsExamScheduled] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);

    const handleFixSchedule = () => {
        if (selectedDate) {
            console.log("Exam scheduled for:", selectedDate);
            setIsExamScheduled(true);
            setIsModalOpen(false);
        }
    };

    const handleViewResult = () => {
        console.log("Viewing exam results...");
        // Add your logic here to view exam results
    };

    return (
        <div>
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Course</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Course Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <p className={'text-xl text-start py-6'}>Course Details</p>

            <img src={'https://placehold.co/585x160'} alt={'Event Details'} width={'585'} height={'160'} />

            <div className={'flex flex-col gap-4 text-start md:w-[50%] py-8 text-sm'}>
                <h1 className={'text-xl'}>Course Name</h1>
                <p>Course Category</p>
                <p>Course Price</p>
                <p>Price</p>
                <p>1000 student enrolled</p>
                <p>Ratings (4.9)</p>
                <p>Course Details</p>
                <p>
                    Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.
                </p>

                {!isClicked ? (
                    <Button
                        className={'bg-[#FFDB58] text-white my-8 flex hover:bg-[#FFDB58]/90'}
                        onClick={() => setIsClicked(true)}
                    >
                        Buy Course
                    </Button>
                ) : isExamScheduled ? (
                    <Button
                        className={'bg-[#FFDB58] text-white my-8 flex hover:bg-[#FFDB58]/90'}
                        onClick={handleViewResult}
                    >
                        View Result
                    </Button>
                ) : (
                    <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
                        <DialogTrigger asChild>
                            <Button
                                className={'bg-[#FFDB58] text-white my-8 flex hover:bg-[#FFDB58]/90'}
                            >
                                Take Exam
                            </Button>
                        </DialogTrigger>
                        <DialogContent className="h-[95%]">
                            <DialogHeader>
                                <DialogTitle className="text-center text-lg">
                                    Choose a date you want to take your exam
                                </DialogTitle>
                            </DialogHeader>

                            <div className="flex flex-col items-center gap-6 py-4">
                                <div className="w-full bg-gray-100 rounded-lg p-8 flex items-center justify-center min-h-[200px]">
                                    <Calendar
                                        mode="single"
                                        selected={selectedDate}
                                        onSelect={setSelectedDate}
                                        disabled={(date) => date < new Date()}
                                        className="rounded-md"
                                    />
                                </div>

                                <div className="flex gap-4 w-full">
                                    <Button
                                        variant="outline"
                                        className="flex-1 text-[#FFDB58] border-[#FFDB58] hover:bg-[#FFDB58]/10"
                                        onClick={() => setIsModalOpen(false)}
                                    >
                                        Cancel
                                    </Button>
                                    <Button
                                        className="flex-1 bg-[#FFDB58] hover:bg-[#FFDB58]/50 text-white"
                                        onClick={handleFixSchedule}
                                        disabled={!selectedDate}
                                    >
                                        Fix schedule
                                    </Button>
                                </div>
                            </div>
                        </DialogContent>
                    </Dialog>
                )}
            </div>
        </div>
    );
}

export default CourseDetailsPage;