import  { useState} from "react";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Label} from "@/components/ui/label.tsx";
import {Input} from "@/components/ui/input.tsx";

import {Button} from "@/components/ui/button.tsx";
import {useNavigate} from "react-router-dom";
import {ChevronDownIcon} from "lucide-react"

import { Calendar } from "@/components/ui/calendar"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import {Textarea} from "@/components/ui/textarea.tsx";
import {RadioGroup, RadioGroupItem} from "@/components/ui/radio-group.tsx";
import {ProgressBar} from "@/components/ui/progress-bars.tsx";


function EditEventPage3 (){
    const navigate = useNavigate();
    const [open, setOpen] = useState(false)
    const [date, setDate] = useState<Date | undefined>(undefined)

    const [visible , setVisible]= useState(false)


    return(
        <div className={'py-4 '}>
            <div className={'pb-3'}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Events</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Edit Event</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <h1 className={'lg:text-2xl text-lg text-start'}>Create Event Ticket</h1>

            <div className={'lg:w-[60%] pt-4'}>
                <ProgressBar progressValues={[100, 100, 100]} />

            </div>

            {/*form*/}
            <div className={'lg:w-[45%]'}>
                <div className={' '}>
                    <Label className={'py-3 mt-3'}>Ticket Name</Label>
                    <Input placeholder={'Enter Ticket Name'} defaultValue={'ticket name'}/>
                </div>

                <div className={' '}>
                    <Label className={'py-3 mt-3'}>Ticket Description</Label>
                    <Textarea placeholder={'Enter Description'}  className={'h-[100px]'} defaultValue={'description'}/>
                </div>


                <div className={'py-4'}>
                    <Label className={'mb-4'}>Fee Type</Label>
                    <RadioGroup  value={'free'} className={'flex '}
                    >
                        <div className="flex items-center space-x-2">
                            <RadioGroupItem value="free" id="free" />
                            <Label >Free</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                            <RadioGroupItem value="paid" id="paid" />
                            <Label >Paid</Label>
                        </div>
                    </RadioGroup>
                </div>


                <div className={'py-4'}>
                    <Label className={'mb-4'}>Ticket Sales</Label>
                    <RadioGroup value="free"  className={'flex '}
                    >
                        <div className="flex items-center space-x-2">
                            <RadioGroupItem value="free" id="free" onChange={()=>setVisible(false)}/>
                            <Label >In App Sales</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                            <RadioGroupItem value="paid" id="paid"  onChange={()=>setVisible(true)}/>
                            <Label >At the event</Label>
                        </div>
                    </RadioGroup>
                </div>
                {
                    visible && (
                        <p className={'text-xs'}>You will pay a one time fee.</p>
                    )
                }


                <div className={' '}>
                    <Label className={'py-3 mt-3'}>Price</Label>
                    <Input placeholder={'Enter Price'} defaultValue={'#5000'}/>
                </div>

                <div className={' '}>
                    <Label className={'py-3 mt-3'}>Ticket Stock</Label>
                    <Input placeholder={'Enter Total purchasable tickets for your guest'}  type={'number'} defaultValue={'200'}/>
                </div>

                {/*event type*/}
                <div className="flex flex-col gap-3 w-full py-5">
                    <Label htmlFor="date" className="px-1">
                        Date of birth
                    </Label>
                    <Popover open={open} onOpenChange={setOpen}>
                        <PopoverTrigger asChild>
                            <Button
                                variant="outline"
                                id="date"
                                className="w-full justify-between font-normal"
                            >
                                {date ? date.toLocaleDateString() : "12/08/2025"}
                                <ChevronDownIcon />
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



                {/*event start*/}
                <div className="flex gap-4  justify-between">
                    <div className="flex flex-col gap-3 flex-1">
                        <Label htmlFor="date-picker" className="px-1">
                            Ticket Start Date
                        </Label>
                        <Popover open={open} onOpenChange={setOpen}>
                            <PopoverTrigger asChild>
                                <Button
                                    variant="outline"
                                    id="date-picker"
                                    className="w-full justify-between font-normal"
                                >
                                    {date ? date.toLocaleDateString() : "12/08/2025"}
                                    <ChevronDownIcon />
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
                            Ticket Start Time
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



                {/*event end*/}
                <div className="flex gap-4  justify-between py-4">
                    <div className="flex flex-col gap-3 flex-1">
                        <Label htmlFor="date-picker" className="px-1">
                            Ticket End Date
                        </Label>
                        <Popover open={open} onOpenChange={setOpen}>
                            <PopoverTrigger asChild>
                                <Button
                                    variant="outline"
                                    id="date-picker"
                                    className="w-full justify-between font-normal"
                                >
                                    {date ? date.toLocaleDateString() : "12/08/2025"}
                                    <ChevronDownIcon />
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
                            Ticket End Time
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











                <div className={'flex w-full pt-6'} >
                    <Button className={'border-[#E6C34F] text-[#E6C34F] border-1 px-6 py-5 mt-4 w-full'} onClick={()=> navigate('/events')}  variant={'outline'}>Add Another Ticket</Button>
                </div>

                {/*continue button*/}
                <div className={'flex w-full py-6'}>
                    <Button className={'bg-[#E6C34F] px-6 py-5 mt-4 w-full'} onClick={()=> navigate('/events')}>Create Event</Button>
                </div>
            </div>
        </div>
    )
}

export default  EditEventPage3;