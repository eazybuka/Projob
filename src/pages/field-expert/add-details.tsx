import React, {useRef, useState} from "react"
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {useNavigate} from "react-router-dom";

import {CalendarIcon, File as FileIcon, Upload} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"

import {formatDate} from "@/lib/utils.ts";
import {isValidDate} from "@/lib/utils.ts";
import {Textarea} from "@/components/ui/textarea.tsx";
function AddDetailsPage() {
   const navigate = useNavigate()
    const [open, setOpen] = useState(false)
    const [date, setDate] = useState<Date | undefined>(
        new Date("2025-06-01")
    )
    const [month, setMonth] = useState<Date | undefined>(date)
    const [value, setValue] = useState(formatDate(date))
    const [DocFile, setDocFile] = useState<File | null>(null);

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
        <div className={'py-4 lg:w-[45%]'}>
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts/service-verification">Service Verification</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts/service-verification">Select Expertise</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Add Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <div className={' '}>
                <Label className={'py-3 mt-3'}>Certification Name</Label>
                <Input placeholder={'Input Certification Name'} />
            </div>


            {/*calendar*/}
            <div className="flex flex-col gap-3  ">
                <Label htmlFor="date" className="px-1 mt-5">
                    Subscription Date
                </Label>
                <div className="  ">
                    <Input
                        id="date"
                        value={value}
                        placeholder="June 01, 2025"
                        className="bg-background pr-10"
                        onChange={(e) => {
                            const date = new Date(e.target.value)
                            setValue(e.target.value)
                            if (isValidDate(date)) {
                                setDate(date)
                                setMonth(date)
                            }
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "ArrowDown") {
                                e.preventDefault()
                                setOpen(true)
                            }
                        }}

                        rightIcon={ <Popover open={open} onOpenChange={setOpen}>
                            <PopoverTrigger asChild>
                                <Button
                                    id="date-picker"
                                    variant="ghost"
                                    className="absolute top-1/2 right-2 size-6 -translate-y-1/2"
                                >
                                    <CalendarIcon className="size-3.5" />
                                    <span className="sr-only">Select date</span>
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent
                                className="w-auto overflow-hidden p-0"
                                align="end"
                                alignOffset={-8}
                                sideOffset={10}
                            >
                                <Calendar
                                    mode="single"
                                    selected={date}
                                    captionLayout="dropdown"
                                    month={month}
                                    onMonthChange={setMonth}
                                    onSelect={(date) => {
                                        setDate(date)
                                        setValue(formatDate(date))
                                        setOpen(false)
                                    }}
                                />
                            </PopoverContent>
                        </Popover>}
                    />

                </div>
            </div>


            {/*upload certificate*/}
            <div className="w-full flex flex-col mt-5 ">
                <Label className="block text-sm mb-3 text-start">
                    Upload Document
                </Label>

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
                                Click to upload a file
                            </p>
                            <p className="text-xs text-gray-400">
                                PNG, JPG, PDF up to 10MB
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

                <Button className={'bg-[#FFEA99] px-6 py-5 mt-4 text-[#CCAB46]'}>Add Another Certification</Button>
            </div>



            <div className={' '}>
                <Label className={'py-3 mt-3'}>Education (optional)</Label>
                <Input placeholder={'Education'} />
            </div>


            <div className={' '}>
                <Label className={'py-3 mt-3'}>Write a bio</Label>
                <Textarea placeholder={'Write Something...'} className={'h-[120px]'}/>

            </div>
<div className={'flex w-full py-10'}>
            <Button className={'bg-[#E6C34F] px-6 py-5 mt-4 w-full'} onClick={()=> navigate('/field-experts/service-verification/upload-course')}>Continue</Button>
</div>
        </div>
    )
}

export default AddDetailsPage;