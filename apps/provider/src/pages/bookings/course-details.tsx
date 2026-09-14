import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Card, CardAction, CardContent} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Header} from "@/components/ui/header.tsx";
import {useNavigate} from "react-router-dom";

function CourseDetailsPage() {
    const navigate = useNavigate();
    return(
        <div>
            <div className={'py-3'}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/bookings">My Bookings</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Course Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={'Course Details'} />
            <div className={'lg:w-[40%]'}>
                <Card >
                    <CardContent className={'flex flex-col gap-3 items-start w-full'}>
                        <div className="flex-shrink-0">
                            <img src={'https://placehold.co/40x40'} alt={'img'} className="rounded-full"/>
                        </div>
                        <p>Clients Name</p>
                        <p>Course Name</p>
                        <p className={'text-sm'}>Virtual</p>
                        <div className={'flex items-center justify-between text-sm w-full'}>
                            <p>08/02/2025</p>
                            <p>5:00 PM</p>
                        </div>
                        <p className={'lg:text-xl text-xl font-bold'}>ungraded</p>
                    </CardContent>
                    <CardAction className={'flex items-start px-5'}>
                        <Button className={'bg-[#FFDB58] px-15'} onClick={()=> navigate('/bookings/grade-candidate')}>Grade Now</Button>
                    </CardAction>
                </Card>
            </div>
        </div>
    )
}

export default CourseDetailsPage;