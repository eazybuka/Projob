import React, {useRef, useState} from "react";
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
import {ChevronDownIcon, File as FileIcon, Upload} from "lucide-react"

import { Calendar } from "@/components/ui/calendar"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import {ProgressBar} from "@/components/ui/progress-bars.tsx";


function EditEventPage2 (){
    const navigate = useNavigate();
    const [open, setOpen] = useState(false)
    const [date, setDate] = useState<Date | undefined>(undefined)
    const [DocFile, setDocFile] = useState<File | string | null>('file');
    const DocInputRef = useRef<HTMLInputElement>(null);


    const handleDocClick = () => {
        DocInputRef.current?.click();
    };

    const handleGovIdChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            setDocFile(file);
        }
    };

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

            <h1 className={'lg:text-2xl text-lg text-start'}>Event Information</h1>

            <div className={'lg:w-[60%] pt-4'}>
                <ProgressBar progressValues={[100, 100, 0]} />

            </div>

            {/*form*/}

            <div className={'lg:w-[45%]'}>
                {/*upload certificate*/}
                <div className="w-full flex flex-col py-5">


                    <div
                        onClick={handleDocClick}
                        className="w-full h-32 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-gray-400 transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100"
                    >
                        {DocFile ? (
                            <div className="flex items-center gap-2 text-gray-700">
                                <FileIcon className="w-5 h-5" />
                                <span className="text-sm truncate max-w-48">
                                    {DocFile.name}
                                </span>
                            </div>
                        ) : (
                            <>
                                <Upload className="w-8 h-8 text-gray-400" />
                                <p className="text-sm text-gray-500 text-center">
                                    Upload Event Banner
                                </p>

                            </>
                        )}
                    </div>

                    <input
                        ref={DocInputRef}
                        type="file"
                        onChange={handleGovIdChange}
                        className="hidden"
                        accept="image/*,.pdf"
                    />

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
                                {date ? date.toLocaleDateString() : "02/15/2025"}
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



                {/*event type*/}
                <div className={''}>
                    <div className={'flex lg:items-center justify-between gap-2 flex-col lg:flex-row'}>
                        <div className="flex flex-col gap-3 w-full ">
                            <Label htmlFor="date" className="px-1">
                                From
                            </Label>
                            <Popover open={open} onOpenChange={setOpen}>
                                <PopoverTrigger asChild>
                                    <Button
                                        variant="outline"
                                        id="date"
                                        className="w-full justify-between font-normal"
                                    >
                                        {date ? date.toLocaleDateString() : "02/15/2025"}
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


                        <div className="flex flex-col gap-3 w-full ">
                            <Label htmlFor="date" className="px-1">
                                To
                            </Label>
                            <Popover open={open} onOpenChange={setOpen}>
                                <PopoverTrigger asChild>
                                    <Button
                                        variant="outline"
                                        id="date"
                                        className="w-full justify-between font-normal"
                                    >
                                        {date ? date.toLocaleDateString() : "02/15/2025"}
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

                    </div>

                </div>






                <div className={' '}>
                    <Label className={'py-3 mt-3'}>Event Social Links</Label>
                    <Input placeholder={'Enter Event social links (e.g. Facebook etc...)'} defaultValue={'https://www.facebook.com'}/>
                </div>







                {/*continue button*/}
                <div className={'flex w-full py-6'}>
                    <Button className={'bg-[#E6C34F] px-6 py-5 mt-4 w-full'} onClick={()=> navigate('/events/edit-event/step-3')}>Continue</Button>
                </div>
            </div>
        </div>
    )
}

export default  EditEventPage2;