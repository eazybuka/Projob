import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select.tsx";
import {Button} from "@/components/ui/button.tsx";
import {useNavigate} from "react-router-dom";
import {Label} from "@/components/ui/label.tsx";

function SelectExpertisePage(){
    const navigate = useNavigate() ;
    return(
        <div className={'py-4'}>
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts/service-verification">Service Verification</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Select Expertise</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={'Select Expertise'}/>

            <div>
                <Label className={'py-4'}>What is your expertise?</Label>

                <Select>
                    <SelectTrigger className="lg:w-[500px] w-full">
                        <SelectValue placeholder="---Select Option---"  />
                    </SelectTrigger>

    <SelectContent>
        <SelectGroup>
            <SelectLabel>What is your expertise?</SelectLabel>

                        <SelectItem value="passport">Tailoring</SelectItem>
                        <SelectItem value="drivers_license">Barbing</SelectItem>
                        <SelectItem value="national_id">Development</SelectItem>
                        <SelectItem value="voter_card">Mechanic</SelectItem>
        </SelectGroup>

    </SelectContent>
                </Select>

            </div>

            <div className={'py-6'}>
                <p className={'text-md text-start py-4'}>Select category</p>

                <div className={'grid lg:grid-cols-6 gap-2 grid-cols-2 md:grid-cols-3'} >
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 1</p>
                    </div>
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 2</p>
                    </div>
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 3</p>
                    </div>
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 4</p>
                    </div>
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 5</p>
                    </div>
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 6</p>
                    </div>
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 7</p>
                    </div>
                </div>

            </div>





            <div className={'py-6'}>
                <p className={'text-md text-start py-4'}>Select Sub-services</p>

                <div className={'grid lg:grid-cols-6 gap-2 grid-cols-2 md:grid-cols-3'} >
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 1</p>
                    </div>
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 2</p>
                    </div>
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 3</p>
                    </div>
                    <div className={'group rounded-3xl py-3 px-6 border border-1 border-[#E6C34F] hover:bg-[#E6C34F] cursor-pointer transition-colors duration-200'}>
                        <p className="group-hover:text-gray-800">Category 4</p>
                    </div>

                </div>





            </div>

            {/*button*/}
            <div className={'flex justify-start lg:max-w-[400px] py-4 w-full'}>
                <Button className={'bg-[#E6C34F] px-15 py-5 w-full'} onClick={()=> navigate('/field-experts/service-verification/add-details')}>Continue</Button>
            </div>

        </div>
    )
}


export default SelectExpertisePage;