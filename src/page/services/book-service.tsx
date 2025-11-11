import {useState} from "react";
import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaX} from "react-icons/fa6";
import {FaSearch} from "react-icons/fa";
import { Calendar } from "@/components/ui/calendar"
import {Button} from "@/components/ui/button.tsx";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Label} from "@/components/ui/label.tsx";

import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import {ChevronDownIcon} from "lucide-react";
import {useNavigate} from "react-router-dom";

function BookServicePage() {
    const [open, setOpen] = useState(false)
    const [date, setDate] = useState<Date | undefined>(undefined)
    const navigate = useNavigate()

    return(
        <div>
            <Header leftSide={
                <>
                    <Input placeholder={'Search..'} rightIcon={<FaX size={10}/>} leftIcon={<FaSearch size={15}/>} className={''}/>
                </>} EnableProfile/>

            <div className={'py-3 flex items-center justify-between'}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/services">Service</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Book Service</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>

                     </div>


            <div>
                <div className={'flex flex-col gap-2 items-start pt-4'}>
                    <h1 className={'text-xl font-bold '}>Service Name</h1>
                    <p className={'text-sm text-black/100'}>Price : ₦ 7000</p>
                    <p className={'text-sm text-black/100'}>Duration: 3hrs</p>
                </div>


                {/*form*/}
                <div className={'md:max-w-[35%] py-8 flex flex-col gap-3'}>
                    {/*select date*/}
                    <div className="flex gap-4  justify-between">
                        <div className="flex flex-col gap-3 flex-1">
                            <Label htmlFor="date-picker" className="px-1">
                                Select Date
                            </Label>
                            <Popover open={open} onOpenChange={setOpen}>
                                <PopoverTrigger asChild>
                                    <Button
                                        variant="outline"
                                        id="date-picker"
                                        className="w-full justify-between font-normal"
                                    >
                                        {date ? date.toLocaleDateString() : "Select date"}
                                        <ChevronDownIcon/>
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto overflow-hidden p-0" align="start">
                                    <Calendar
                                        mode="single"
                                        selected={date}
                                        captionLayout="dropdown"
                                        onSelect={(date) => {
                                            setDate(date)
                                            setOpen(false)
                                        }}
                                    />
                                </PopoverContent>
                            </Popover>
                        </div>
                        <div className="flex flex-col gap-3 flex-1">
                            <Label htmlFor="time-picker" className="px-1">
                                Select Time
                            </Label>
                            <Input
                                type="time"
                                id="time-picker"
                                step="1"
                                defaultValue="10:30:00"
                                className="bg-background appearance-none [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none w-full"
                            />
                        </div>
                    </div>


                    {/*default address*/}
                    <div>
                        <div className={'flex justify-between items-center '}>
                            <Label>Service Address</Label>
                            <Button variant={'ghost'} className={'text-[#FFDB58]'}>Change</Button>
                        </div>

                        <Input
                            defaultValue="oluwatayodavid@gmail.com"
                            className="bg-background  w-full"
                            placeholder={'oluwatayodavid@gmail.com'}
                        />
                    </div>

                    <div>
                            <Label className={'pb-2'}>Contact Number</Label>

                        <Input
                            className="bg-background  w-full"
                            placeholder={'Enter Contact Phone Number'}
                        />
                    </div>
 <Button className={'text-white bg-[#FFDB58] my-10'} onClick={()=> navigate('/services/payment-summary')}>Proceed To Checkout</Button>
                </div>
            </div>
        </div>
    )
}


export default BookServicePage;