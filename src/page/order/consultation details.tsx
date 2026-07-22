import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaX} from "react-icons/fa6";
import {FaSearch} from "react-icons/fa";
import {Button} from "@/components/ui/button.tsx";

function ConsultationDetailsPage() {
    return(
        <div>
            <Header leftSide={
                <>
                    <Input placeholder={'Search..'} rightIcon={<FaX size={10}/>} leftIcon={<FaSearch size={15}/>}/>
                </> }
                    EnableProfile
            />

            <div className={'py-3'}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/bookings">My Orders</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Consultation Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

<div className={'space-y-3 text-start text-sm py-4'}>
    <p>Consultation Name</p>
    <p>Online</p>
    <p>1 hour</p>
    <p>7:00PM | 02/08/2025</p>

</div>

<Button variant={'outline'} className={'border-[#FFDB58] text-[#E6C34F] flex mt-4'}>Message Consultant</Button>
        </div>
    )
}

export default ConsultationDetailsPage;