import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {Calendar} from "@/components/ui/calendar.tsx";
import {useState} from "react";

function CourseDetailsPage() {
    const [date, setDate] = useState<Date | undefined>(new Date())

    return (
        <div className={'w-full py-4'}>
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts">Expert Field</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Course Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={'Course Details'} Buttons={
                <>
                    <Button variant={'outline'} className={'border-[#FFDB58] border-2 text-[#FFDB58] px-5'}>Edit</Button>
                    <Button variant={'ghost'} className={'text-red-400'}>Delete</Button>
                </>
            }/>

            {/*content */}
            <div className={'flex justify-between items-start gap-4 flex-col lg:flex-row'}>
                <div className={'flex flex-col gap-3 justify-start flex-1'}>
                    <div>
                        <Card className={'text-md '}>
                            <CardContent className={''}>
                                <div className={'flex flex-col justify-start gap-5'}>
                                    {/*video player*/}
                                    <div className={'overflow-hidden rounded-lg'}>
                                        <video
                                            className="w-full h-auto object-cover rounded-lg"
                                            controls
                                            poster="https://placehold.co/534x300/FFDB58/white?text=Course+Preview"
                                        >
                                            <source src="https://www.w3schools.com/html/mov_bbb.mp4" type="video/mp4" />
                                            <source src="https://www.w3schools.com/html/mov_bbb.ogg" type="video/ogg" />
                                        </video>
                                    </div>

                                    {/*content*/}
                                    <div className={'flex flex-col items-start gap-5 text-md '}>
                                        <p className={'text-lg'}>Course Name</p>
                                        <p className={'text-sm'}>Course Category</p>
                                        <p className={'text-sm'}>Course Price</p>

                                        <p className={'text-sm'}>1000 copies sold</p>
                                        <p className={'text-sm'}>Ratings (4.9)</p>
                                        <h1 className={'text-lg'}>Course Details</h1>
                                        <p className={'text-start text-md'}>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Nulla faucibus, nunc nec pretium bibendum, nunc risus finibus mauris, id tincidunt massa leo eu orci. Phasellus efficitur posuere tristique. Etiam cursus est eget luctus tempor. Aenean tellus tortor, convallis at mi in, molestie tempor nulla. Donec tincidunt massa et nisl ultricies aliquet at id leo. Integer vel fringilla quam. Vivamus in mollis tortor. Donec condimentum, eros ornare scelerisque lobortis, neque nunc pharetra dolor, vitae sollicitudin nibh leo faucibus ante.</p>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    <div className={'lg:w-[50%]'}>
                        <Card>
                            <CardContent className={'flex flex-col gap-3 '}>
                                <p className={'text-md'}>Completed Exams</p>
                                <p className={'text-2xl'}>402</p>
                                <Button variant={'link'} className={'text-[#FFDB58]'}>View</Button>
                            </CardContent>
                        </Card>
                    </div>
                </div>

                <div className={'flex flex-col gap-4 flex-1 lg:justify-end w-full'}>
                    {/* Calendar */}
                    <div className="p-4 shadow-lg rounded-lg lg:w-[60%] md:self-end ">
                        <Calendar
                            mode="single"
                            selected={date}
                            onSelect={setDate}
                            className="rounded-md  [&_.rdp-day_selected]:bg-[#FFDB58] [&_.rdp-day_selected]:text-white [&_.rdp-day]:hover:bg-[#FFF4D6] w-full"
                            captionLayout="dropdown"
                        />
                    </div>

                    <div className={'flex flex-col gap-3 md:justify-end text-sm pt-10'}>
                        {/* Appointment Cards */}
                        <h1 className={'text-lg text-start md:w-[70%] md:self-end'}>Upcoming Exams</h1>
                        <div className="flex self-end w-full md:w-[70%] flex-col md:flex-row justify-between items-start md:items-center text-sm py-4 px-4 bg-[#FFFEF9] text-[#CCAB46] shadow-sm rounded-lg border border-yellow-100">
                            <div className="flex gap-3 items-center mb-2 md:mb-0">
                                <div className="">
                                    <img src={'https://placehold.co/30x30'} alt={'img'} className="rounded-full"/>
                                </div>
                                <p className="font-medium">Felix Nwachukwu</p>
                            </div>
                            <div className="flex gap-3 md:gap-5 text-xs md:text-sm">
                                <p>20/06/2025</p>
                                <p>9:00 AM</p>
                            </div>
                        </div>

                        <div className="flex md:self-end w-full md:w-[70%] flex-col md:flex-row justify-between  md:items-center text-sm py-4 px-4 bg-[#FFFEF9] text-[#CCAB46] shadow-sm rounded-lg border border-yellow-100">
                            <div className="flex gap-3 items-center mb-2 md:mb-0">
                                <div className="">
                                    <img src={'https://placehold.co/30x30'} alt={'img'} className="rounded-full"/>
                                </div>
                                <p className="font-medium">Felix Nwachukwu</p>
                            </div>
                            <div className="flex gap-3 md:gap-5 text-xs md:text-sm">
                                <p>20/06/2025</p>
                                <p>9:00 AM</p>
                            </div>
                        </div>

                        <div className="flex md:self-end w-full md:w-[70%] flex-col md:flex-row justify-between items-start md:items-center text-sm py-4 px-4 bg-[#FFFEF9] text-[#CCAB46] shadow-sm rounded-lg border border-yellow-100">
                            <div className="flex gap-3 items-center mb-2 md:mb-0">
                                <div className="">
                                    <img src={'https://placehold.co/30x30'} alt={'img'} className="rounded-full"/>
                                </div>
                                <p className="font-medium">Felix Nwachukwu</p>
                            </div>
                            <div className="flex gap-3 md:gap-5 text-xs md:text-sm">
                                <p>20/06/2025</p>
                                <p>9:00 AM</p>
                            </div>
                        </div>

                        <div className="flex self-end w-full md:w-[70%] flex-col md:flex-row justify-between items-start md:items-center text-sm py-4 px-4 bg-[#FFFEF9] text-[#CCAB46] shadow-sm rounded-lg border border-yellow-100">
                            <div className="flex gap-3 items-center mb-2 md:mb-0">
                                <div className="">
                                    <img src={'https://placehold.co/30x30'} alt={'img'} className="rounded-full"/>
                                </div>
                                <p className="font-medium">Felix Nwachukwu</p>
                            </div>
                            <div className="flex gap-3 md:gap-5 text-xs md:text-sm">
                                <p>20/06/2025</p>
                                <p>9:00 AM</p>
                            </div>
                        </div>

                        <div className="flex self-end w-full md:w-[70%] flex-col md:flex-row justify-between items-start md:items-center text-sm py-4 px-4 bg-[#FFFEF9] text-[#CCAB46] shadow-sm rounded-lg border border-yellow-100">
                            <div className="flex gap-3 items-center mb-2 md:mb-0">
                                <div className="">
                                    <img src={'https://placehold.co/30x30'} alt={'img'} className="rounded-full"/>
                                </div>
                                <p className="font-medium">Felix Nwachukwu</p>
                            </div>
                            <div className="flex gap-3 md:gap-5 text-xs md:text-sm">
                                <p>20/06/2025</p>
                                <p>9:00 AM</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default CourseDetailsPage;