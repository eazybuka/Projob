import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";
import {FaUser} from "react-icons/fa";
import {Label} from "@/components/ui/label.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
function GradeCandidatePage() {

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
                            <BreadcrumbLink href="course/133">Course Details</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Grade Course</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>   
        <Header Title={'Grade Course'}/>

            <div className={'flex flex-col lg:flex-row gap-4 items-start lg:items-center'}>
                <div className={'p-7 rounded-full bg-gray-100 '}>
<FaUser color={'gray'} size={20}/>
                </div>
                <h1>Felix Nwachukwu</h1>
            </div>

            <div className={'pt-4 flex flex-col gap-3 lg:w-[30%]'}>
                <Label>Input Grade</Label>
                <Textarea className={'h-[100px]'}/>
                <Button className={'bg-[#FFDB58]'}>Submit</Button>
            </div>

        </div>
    )
}

export default GradeCandidatePage