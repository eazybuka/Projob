import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Label} from "@/components/ui/label.tsx";
import {Input} from "@/components/ui/input.tsx";
import {useState} from "react";
import {Button} from "@/components/ui/button.tsx";
import {Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {StatusBadge} from "@/components/ui/table.tsx";
import {useNavigate} from "react-router-dom";
import {GoLocation} from "react-icons/go";
import {FaEyeSlash, FaPaste} from "react-icons/fa6";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger
} from "@/components/ui/sheet.tsx";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import {RadioGroup, RadioGroupItem} from "@/components/ui/radio-group.tsx";

function SettingsPage() {
    const[statusFilter, setStatusFilter] = useState<string>("all");
    const navigate = useNavigate();

    const specializations = [
        { id: 1, name: "Tailoring", type: "Services", url: "www.youtube.com", status: "verified", date: "wed 01 Aug 2024, 12:00" },
        { id: 2, name: "Web Development", type: "Field Expert", url: "www.youtube.com", status: "pending", date: "wed 01 Aug 2024, 12:00" },
        { id: 3, name: "Barbing", type: "Services", url: "www.youtube.com", status: "rejected", date: "wed 01 Aug 2024, 12:00" },
        { id: 4, name: "Mobile Development", type: "Field Expert", url: "www.youtube.com", status: "rejected", date: "wed 01 Aug 2024, 12:00" },
        { id: 5, name: "Hair Styling", type: "Services", url: "www.youtube.com", status: "verified", date: "wed 01 Aug 2024, 12:00" },
    ];

    const filteredSpecializations = statusFilter === "all"
        ? specializations
        : specializations.filter(spec => spec.status === statusFilter);

    const handleTryAgain = (type: string) => {
        if (type === "Field Expert") {
            navigate("/field-experts");
        } else if (type === "Services") {
            navigate("/service-provider");
        }
    };

    return(
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12 overflow-x-hidden">
            <Header Title={'Settings'} />
            <Tabs defaultValue="profile" className="" >
                <TabsList className={'overflow-scroll scrollbar-hide text-xs md:text-base pl-60 lg:pl-0'}>
                    <TabsTrigger value="profile">Profile Information</TabsTrigger>
                    <TabsTrigger value="specialization">My Specialization</TabsTrigger>
                    <TabsTrigger value="banks">Banks</TabsTrigger>
                    <TabsTrigger value="Refer">Refer & Earn</TabsTrigger>
                    <TabsTrigger value="Account">Account Settings</TabsTrigger>

                </TabsList>
                <TabsContent value="profile"  >
                    <div className={'flex flex-col gap-3  lg:w-[35%] py-4'}>
                        <div className={'overflow-hidden rounded-full self-start'}>
                            <img src={'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=150&h=150&fit=crop&crop=face'} alt={'img'}/>
                        </div>

                        <div className={' '}>
                            <Label className={'py-3 mt-3'}>First Name</Label>
                            <Input placeholder={'Input First Name..'} />
                        </div>

                        <div className={' '}>
                            <Label className={'py-3 mt-3'}>Last Name</Label>
                            <Input placeholder={'Input Last Name..'} />
                        </div>

                        <div className={' '}>
                            <Label className={'py-3 mt-3'}>Email</Label>
                            <Input placeholder={'Input Email..'} />
                        </div>

                        <div className={' '}>
                            <Label className={'py-3 mt-3'}>Phone Number</Label>
                            <Input placeholder={'Input Phone Number..'} />
                        </div>
                    </div>
                </TabsContent>
                <TabsContent value="specialization" >
                    <div className={'w-full '}>

                        <div className={'flex items-center justify-between w-full mb-4 mt-4'}>
                            <p>{statusFilter.toUpperCase()}</p>

                            <div>
                                <Select value={statusFilter} onValueChange={setStatusFilter}>
                                    <SelectTrigger className="w-[200px]">
                                        <SelectValue placeholder="---Select Status---"  />
                                    </SelectTrigger>

                                    <SelectContent>
                                        <SelectGroup>
                                            <SelectItem value="all">All</SelectItem>
                                            <SelectItem value="pending">Pending</SelectItem>
                                            <SelectItem value="verified">Verified</SelectItem>
                                            <SelectItem value="rejected">Rejected</SelectItem>
                                        </SelectGroup>

                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <div className={'grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1'}>
                            {filteredSpecializations.map((spec) => (
                                <Card key={spec.id} className={'p-4'}>
                                    <CardContent className={'flex items-center justify-between '}>
                                        <div className={'flex flex-col justify-between text-sm items-start gap-4'}>
                                            <div className={'flex flex-col gap-1 items-start'}>
                                                <p>Service Name</p>
                                                <p className={'text-xs'}>{spec.type}</p>
                                            </div>
                                            <div className={'flex flex-col justify-between text-sm items-start'}>
                                                <p>Uploaded URL</p>
                                                <p className={'text-xs'}>{spec.url}</p>
                                            </div>
                                        </div>

                                        <div className={'flex items-end flex-col gap-2'}>
                                            <StatusBadge status={spec.status} />
                                            <p className={'text-xs'}>{spec.date}</p>
                                            {spec.status === "rejected" && (
                                                <Button
                                                    size="sm"
                                                    className="mt-2"
                                                    onClick={() => handleTryAgain(spec.type)}
                                                >
                                                    Try Again
                                                </Button>
                                            )}
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    </div>
                </TabsContent>
                <TabsContent value="banks">
                    <div className={'flex justify-end py-4'}>
                        <Sheet>
                            <SheetTrigger asChild>
                                <Button>Add New</Button>
                            </SheetTrigger>
                            <SheetContent className={'overflow-scroll scrollbar-hide'}>
                                <SheetHeader>
                                    <SheetTitle className="text-xl font-semibold">Add Bank</SheetTitle>
                                </SheetHeader>

                                <div className="py-2 px-4 w-full flex flex-col gap-8">
                                    <div className={'w-full'}>
                                        <Label className={'mb-4 text-xs'}>Account Name</Label>
                                        <Input placeholder="Enter Account Name"
                                                />
                                    </div>

                                    <div className={'w-full'}>
                                        <Label className={'mb-4 text-xs'}>Bank Name</Label>

                                        <Select value={statusFilter} onValueChange={setStatusFilter} >
                                            <SelectTrigger className="w-full">
                                                <SelectValue placeholder="---Select Bank---"  />
                                            </SelectTrigger>

                                            <SelectContent >
                                                <SelectGroup>
                                                    <SelectItem value="all">Opay</SelectItem>
                                                    <SelectItem value="pending">Access Bank</SelectItem>
                                                    <SelectItem value="verified">First Bank</SelectItem>
                                                    <SelectItem value="rejected">Sterling Bank</SelectItem>
                                                </SelectGroup>

                                            </SelectContent>
                                        </Select>
                                    </div>


                                    <div className={'w-full'}>
                                        <Label className={'mb-4 text-xs'}>Account Number</Label>
                                        <Input placeholder="Enter Account Number"
                                        />
                                    </div>
                                </div>

                                <SheetFooter className="flex flex-col space-y-2">
                                    <Button className="w-full bg-blue-600 hover:bg-blue-700">
                                        Add Bank
                                    </Button>
                                    <SheetClose asChild>
                                        <Button variant="outline" className="w-full">
                                            Close
                                        </Button>
                                    </SheetClose>
                                </SheetFooter>
                            </SheetContent>
                        </Sheet>
                    </div>
                    <div className={'flex flex-col gap-3 w-full py-4'}>
                        <div className={'flex items-center justify-between text-sm bg-[#FFFEF9] p-4 shadow shadow-sm rounded-lg'}>
                            <p>Account Name</p>
                            <p>Bank Name</p>
                            <p>09030213142</p>

                        </div>


                        <div className={'flex items-center justify-between text-sm bg-[#FFFEF9] p-4 shadow shadow-sm rounded-lg'}>
                            <p>Account Name</p>
                            <p>Bank Name</p>
                            <p>09030213142</p>

                        </div>
                    </div>

                </TabsContent>

                <TabsContent value="Refer">
                    <div className={'flex items-start justify-between w-full py-4 flex-col md:flex-row gap-10'}>
<div className={'flex-2 '}>
    <img src={'https://placehold.co/454x343'} alt={'image'}/>
    <p className={' text-start mt-4 text-sm lg:w-[60%]'}>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Aliquam eu posuere lorem. Donec pulvinar orci at enim tincidunt convallis. Etiam consequat justo eu ultrices molestie.  </p>
</div>

                        <div className={'flex-1'}>
                            <p className={'text-lg text-start'}>Your Referral code</p>

                            <div className={'flex items-center gap-3 mt-4'}>
                                <div className={'border rounded-lg flex items-center justify-center py-2 px-20'}>
<p>12GBSU</p>
                                </div>
                            <FaPaste/>
                            </div>
                            <Button className={'flex items-center bg-[#FFDB58] gap-3 mt-20 px-26'}>
                                <p>Share Referral Code</p>
                            </Button>


                        </div>
                    </div>

                </TabsContent>

                <TabsContent value="Account">
                    <div className={'flex flex-col gap-3  lg:w-[35%] py-4 items-start pb-20'}>
<div className={'flex flex-col gap-3    items-start'}>
<p>Location Details</p>
    <p className={'text-xs text-start'}>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Aliquam eu posuere lorem. Donec pulvinar orci at enim tincidunt convallis. Etiam consequat justo eu ultrices molestie.  </p>
</div>

                        <Button className={'flex items-center w-full bg-[#FFDB58] gap-3 mt-6'}>
                            <p>update Current Location</p>
                            <GoLocation/>
                        </Button>

                        <p className={'mt-4'}>Change Password</p>

                        <div className={'w-full'}>
                            <Label className={'mb-4 text-xs'}>Current Password</Label>
                            <Input placeholder="******"
                                   rightIcon={<FaEyeSlash />}
                                   type={'password'} />
                        </div>

                        <div className={'w-full'}>
                            <Label className={'mb-4 text-xs'}>New Password</Label>
                            <Input placeholder="******"
                                   rightIcon={<FaEyeSlash />}
                                   type={'password'} />
                        </div>

                        <div className={'w-full'}>
                            <Label className={'mb-4 text-xs'}>Confirm Password</Label>
                            <Input placeholder="******"
                                   rightIcon={<FaEyeSlash />}
                                   type={'password'} />
                        </div>




                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button className={' w-full bg-red-400  mt-8'}>
                                    <p>Delete Account</p>
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                        This action cannot be undone. This will permanently delete your
                                        account and remove your data from our servers.
                                    </AlertDialogDescription>

                                    <div>

                                            <Label className={'mb-4 text-xs'}>What's your reason ?.</Label>
                                            <RadioGroup defaultValue=" "  className={'flex flex-col gap-3'}>
                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Male" id="Male" />
                                                    <Label >Reason 1</Label>
                                                </div>
                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Female" id="Female" />
                                                    <Label >Reason 2</Label>
                                                </div>

                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Femalee" id="Femalee" />
                                                    <Label >Reason 3</Label>

                                                </div>

                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Females" id="Females" />
                                                    <Label >Reason 4</Label>
                                                </div>
                                            </RadioGroup>

                                    </div>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                    <AlertDialogAction>Proceed</AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>

                    </div>

                </TabsContent>
            </Tabs>
        </div>
    )
}

export default SettingsPage;