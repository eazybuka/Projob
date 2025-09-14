import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Button} from "@/components/ui/button.tsx";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet"
import {Badge} from "@/components/ui/badge.tsx";
import {CheckCircle} from "lucide-react";
import {useState} from "react";

function BookingDetailsPage() {
    // Order tracking states
    const [orderSteps] = useState([
        { id: 1, title: "Order Confirmed", time: "5:00 PM", completed: true },
        { id: 2, title: "Provider Approved", time: "5:00 PM", completed: true },
        { id: 3, title: "Service Completed", time: "5:00 PM", completed: false },
        { id: 4, title: "Service Approved", time: "5:00 PM", completed: false },
    ]);

    const OrderTracker = () => {
        return (
            <div className="flex flex-col space-y-4  px-4">
                {orderSteps.map((step, index) => (
                    <div key={step.id} className="flex items-start space-x-4">
                        {/* Circle indicator */}
                        <div className="flex flex-col items-center">
                            <div
                                className={`w-8 h-8 rounded-full flex items-center justify-center border-2 ${
                                    step.completed
                                        ? 'bg-green-500 border-green-500'
                                        : 'bg-gray-200 border-gray-300'
                                }`}
                            >
                                {step.completed && (
                                    <CheckCircle className="w-5 h-5 text-white" />
                                )}
                            </div>
                            {/* Connecting line */}
                            {index < orderSteps.length - 1 && (
                                <div
                                    className={`w-px h-12 mt-2 ${
                                        step.completed ? 'bg-green-500' : 'bg-gray-300'
                                    }`}
                                />
                            )}
                        </div>

                        {/* Step content */}
                        <div className="flex-1 pb-8">
                            <div className="flex flex-col space-y-1">
                                <h4 className={`font-medium ${
                                    step.completed ? 'text-gray-900' : 'text-gray-500'
                                }`}>
                                    {step.title}
                                </h4>
                                <p className="text-sm text-gray-500">{step.time}</p>
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        );
    };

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
                            <BreadcrumbPage>Booking Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={'Booking Details'} Buttons={
                <Sheet>
                    <SheetTrigger asChild>
                        <Button variant={'outline'} className={'border-[#FFDB58] border-2 text-[#FFDB58]'}>
                            Track Order
                        </Button>
                    </SheetTrigger>
                    <SheetContent className={'overflow-scroll scrollbar-hide'}>
                        <SheetHeader>
                            <SheetTitle className="text-xl font-semibold">Track Order</SheetTitle>
                        </SheetHeader>

                        <div className="py-2">
                            <OrderTracker />
                        </div>

                        <SheetFooter className="flex flex-col space-y-2">
                            <Button className="w-full bg-blue-600 hover:bg-blue-700">
                                CTA Button to change Status
                            </Button>
                            <SheetClose asChild>
                                <Button variant="outline" className="w-full">
                                    Close
                                </Button>
                            </SheetClose>
                        </SheetFooter>
                    </SheetContent>
                </Sheet>
            }/>

            <div className={'flex flex-col gap-10 lg:w-[65%] text-sm md:text-md lg:text-md'}>
                {/* first rows*/}
                <div className={'flex flex-col gap-2'}>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p> Booking ID </p>
                        <p>24823bdiaeu02</p>
                    </div>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p> Date Created</p>
                        <p>February 05, 2025</p>
                    </div>
                </div>

                {/*second rows */}
                <div className={'flex flex-col gap-2'}>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p>Status</p>
                        <Badge variant="secondary" className="bg-yellow-100 text-yellow-800">
                            Upcoming
                        </Badge>
                    </div>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p>Delivery ID</p>
                        <p>iashodijad742098u24</p>
                    </div>
                </div>

                {/*third rows */}
                <div className={'flex flex-col gap-2'}>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p>Services</p>
                        <p>Service Name</p>
                    </div>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p>Sub Categories</p>
                        <p>Select a subcategory</p>
                    </div>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p>Price</p>
                        <p className="font-semibold"># 20,000</p>
                    </div>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p>Service Date</p>
                        <p>February 05, 2025</p>
                    </div>
                </div>

                {/*fourth rows */}
                <div className={'flex flex-col gap-2'}>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p>Client Name</p>
                        <p>Name Of Client </p>
                    </div>
                    <div className={'flex items-center justify-between gap-2 py-4 px-2 bg-[#FFFEF9] shadow-sm rounded-md'}>
                        <p>Service Location</p>
                        <p>Location To Offer The Service</p>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default BookingDetailsPage;