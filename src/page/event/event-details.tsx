import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaX} from "react-icons/fa6";
import {FaSearch} from "react-icons/fa";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Button} from "@/components/ui/button.tsx";

function EventDetailsPage() {
    return (
        <div>
            <Header leftSide={
                <>
                    <Input placeholder={'Search..'} rightIcon={<FaX size={10}/>} leftIcon={<FaSearch size={15}/>}/>
                </>
            } EnableProfile/>


            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Service</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Event Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>


            <p className={'text-xl text-start py-6'}>Event Details</p>

            <img src={'https://placehold.co/585x160'} alt={'Event Details'} width={'585'} height={'160'}/>

            <div className={'flex flex-col gap-4 text-start md:w-[30%] py-8 text-sm'}>
<h1 className={'text-xl'}>Event Name</h1>
                <p>Event Category</p>
                <p>Event Type</p>
                <p>Price</p>
                <p>Host Name</p>
                <div className={'flex items-center justify-between w-full'}>
                    <p>Link/Address</p>
<Button className={'text-[#FFDB58]'} variant={'ghost'}>View in Map</Button>
                </div>
                <p>9:00AM - 11:00AM</p>
                <p>20 Jul, 2025</p>

                <Button className={'w-full bg-[#FFDB58] text-white my-8'} b>Buy Ticket</Button>
            </div>

        </div>
    )
}

export  default EventDetailsPage;