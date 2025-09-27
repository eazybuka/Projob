
import {Label} from "@/components/ui/label.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Button} from "@/components/ui/button.tsx";
import { File as FileIcon, Upload} from "lucide-react";
import {Textarea} from "@/components/ui/textarea.tsx";
import React, {useRef, useState} from "react";
import {useNavigate} from "react-router-dom";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select.tsx";
import {Header} from "@/components/ui/header.tsx";
import { FaInfoCircle} from "react-icons/fa";

function UploadCoursePage (){
    const [DocFile, setDocFile] = useState<File | null>(null);
 const navigate = useNavigate()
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

<Header Title={'Upload Course'}/>
            <div className={' '}>
                <Label className={'py-3 mt-3'}>Course Title </Label>
                <Input placeholder={'Input Course Title'} />
            </div>

            {/*course categories*/}
            <div>
                <Label className={'py-4'}>Course Category</Label>

                <Select>
                    <SelectTrigger className=" w-full">
                        <SelectValue placeholder="---Select Course Category---"  />
                    </SelectTrigger>

                    <SelectContent>
                        <SelectGroup>
                            <SelectItem value="passport">Tailoring</SelectItem>
                            <SelectItem value="drivers_license">Barbing</SelectItem>
                            <SelectItem value="national_id">Development</SelectItem>
                            <SelectItem value="voter_card">Mechanic</SelectItem>
                        </SelectGroup>

                    </SelectContent>
                </Select>
<div className={'flex items-center gap-3 mt-2'}> <FaInfoCircle size={'15'}/><p className={'text-xs'}>if you dont find the service, kindly add it.</p></div>
            </div>


            <div className={' '}>
                <Label className={'py-3 mt-3'}>Price Of Course </Label>
                <Input placeholder={'Input Price'} />
            </div>


            {/*upload certificate*/}
            <div className="w-full flex flex-col mt-5 ">
                <Label className="block text-sm mb-3 text-start">
                    Upload Video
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
                                Click to upload a Video
                            </p>
                            <p className="text-xs text-gray-400">
                                MP4 up to 10MB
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





            <div className={' '}>
                <Label className={'py-3 mt-3'}>Write a bio</Label>
                <Textarea placeholder={'Write Something...'} className={'h-[120px]'}/>

            </div>
            <div className={'flex w-full py-10'}>
                <Button className={'bg-[#E6C34F] px-6 py-5 mt-4 w-full'} onClick={()=> navigate('/field-experts')}>Continue</Button>
            </div>
        </div>
    )
}

export default  UploadCoursePage;