import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {Label} from "@/components/ui/label.tsx";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select.tsx";
import { Switch } from "@/components/ui/switch"
import {useNavigate} from "react-router-dom";

function ConsultationDetailsPage() {
const navigate = useNavigate();
    return (
        <div className="w-full py-4 pb-12 px-2.5 sm:px-4 md:px-6">
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts">Expert Field</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Consultation Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={'Details'} Buttons={
                <>
                    <Button variant={'outline'} className={'border-[#FFDB58] border-2 text-[#FFDB58] px-5'} onClick={()=> navigate('/field-experts/edit-consultation')}>Edit</Button>
                    <Button variant={'ghost'} className={'text-red-400'}>Delete</Button>
                </>
            }/>

            {/*content */}
            <div className={'lg:w-[45%]'}>
                <div className={'flex flex-col gap-3 justify-start flex-1'}>
                    <div>
                        <Card className={'text-md '}>
                            <CardContent className={''}>
                                <div className={'flex flex-col justify-start gap-5'}>
                                    {/*image*/}
                                    <div className={' overflow-hidden '}>
                                        <img src={'https://placehold.co/534x166'} alt={'img'} className={'object-contain'}/>
                                    </div>

                                    {/*content*/}
                                    <div className={'flex flex-col items-start gap-5 text-md '}>
                                        <p className={'text-lg'}>Consultation Name</p>
                                        <p className={'text-sm'}>Price</p>
                                        <p className={'text-sm'}>Ratings (4.9)</p>
                                        <h1 className={'text-lg'}>Details</h1>
                                        <p className={'text-start text-md'}>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Nulla faucibus, nunc nec pretium bibendum, nunc risus finibus mauris, id tincidunt massa leo eu orci. Phasellus efficitur posuere tristique. Etiam cursus est eget luctus tempor. Aenean tellus tortor, convallis at mi in, molestie tempor nulla. Donec tincidunt massa et nisl ultricies aliquet at id leo. Integer vel fringilla quam. Vivamus in mollis tortor. Donec condimentum, eros ornare scelerisque lobortis, neque nunc pharetra dolor, vitae sollicitudin nibh leo faucibus ante.</p>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    <div className={'pt-5'}>
                        <div className={'md:w-[65%]'}>
                            <Label className={'py-4'}>Select Services</Label>

                            <Select>
                                <SelectTrigger className=" w-full">
                                    <SelectValue placeholder="---Select Services---"  />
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


                        <div className={'py-5'}>
                            <h2 className={'text-lg pb-4 text-start'}>Sub Services</h2>

                            <div className={'flex justify-between items-center '}>
<p className={'text-sm'}>Sub Service 1</p>
                                <div className={'flex items-center gap-3'}>
                                    <Switch
                                        aria-readonly

                                    />
                                    <p className={'text-sm'}>Available Now</p>
                                </div>
                            </div>

                            <div className={'flex justify-between items-center pt-4'}>
                                <p className={'text-sm'}>Sub Service 2</p>
                                <div className={'flex items-center gap-3'}>
                                    <Switch
                                        aria-readonly

                                    />
                                    <p className={'text-sm'}>Available Now</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>


            </div>
        </div>
    )
}

export default ConsultationDetailsPage;