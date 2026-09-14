import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Label} from "@/components/ui/label.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
import {RadioGroup, RadioGroupItem} from "@/components/ui/radio-group.tsx";
import {Button} from "@/components/ui/button.tsx";
import {useNavigate} from "react-router-dom";
import {ProgressBar} from "@/components/ui/progress-bars.tsx";

function EditEventPage (){
    const navigate = useNavigate();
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
                <ProgressBar progressValues={[100, 0, 0]} />

            </div>
            <div className={'lg:w-[45%]'}>
                {/*form*/}
                <div className={' '}>
                    <Label className={'py-3 mt-3'}>Event Name</Label>
                    <Input placeholder={'Enter Event Name'} defaultValue={'Event Name'} />
                </div>

                {/*event type*/}
                <div>
                    <Label className={'py-4'}>Event Type</Label>

                    <Select>
                        <SelectTrigger className=" w-full">
                            <SelectValue placeholder="---Select Type---"  defaultValue={'passport'} />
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

                </div>


                <div className={' '}>
                    <Label className={'py-3 mt-3'}>Event Host</Label>
                    <Input placeholder={'Enter Event Host'} defaultValue={'Host Name'}/>
                </div>

                <div className={' '}>
                    <Label className={'py-3 mt-3'}>Event Description</Label>
                    <Textarea placeholder={'Enter Description'}  className={'h-[100px]'} defaultValue={'The description about the event'}/>
                </div>
                {/*type*/}

                <div className={'py-4'}>
                    <Label className={'mb-4'}>Type</Label>
                    <RadioGroup  value={'virtual'} className={'flex '}
                    >
                        <div className="flex items-center space-x-2">
                            <RadioGroupItem value="physical" id="physical" />
                            <Label >Physical</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                            <RadioGroupItem value="virtual" id="virtual" />
                            <Label >Virtual</Label>
                        </div>
                    </RadioGroup>
                </div>

                {/*event link*/}
                <div className={'py-4'}>
                    <Input placeholder={'Enter Event Link'} defaultValue={'https://uysicubcbi429823j'}/>
                </div>

                {/*continue button*/}
                <div className={'flex w-full py-6'}>
                    <Button className={'bg-[#E6C34F] px-6 py-5 mt-4 w-full'} onClick={()=> navigate('/events/edit-event/step-2')}>Continue</Button>
                </div>
            </div>
        </div>
    )
}

export default EditEventPage;