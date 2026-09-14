import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Label} from "@/components/ui/label.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Button} from "@/components/ui/button.tsx";

function MoveFundsPage() {
    return(
        <div className={'md:w-[40%]'}>
            <div className={'pb-3'}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/wallet">Wallet</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Move funds</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>


            <Header Title={'Move Funds'}/>

            <div className={'flex flex-col gap-2'}>









                <div>
                    <Label className={'py-3 mt-3'}>Transfer From</Label>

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
                    <p className={'text-gray-200 text-xs text-start mt-3'}>Wallet balance</p>
                </div>


                <div className={' '}>
                    <Label className={'py-3 mt-3'}>Amount</Label>
                    <Input placeholder={'Input Amount..'} />
                </div>



                <div>
                    <Label className={'py-3 mt-3'}>Transfer To</Label>

                    <Select>
                        <SelectTrigger className=" w-full">
                            <SelectValue placeholder="---Select Type---"  />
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

                <Button className={'bg-[#FFDB58]  mt-12'}>
                   Move Funds
                </Button>
            </div>

        </div>
    )
}

 export default MoveFundsPage;