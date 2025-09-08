import {useState} from "react";
import {
    Card,

    CardContent,

} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Separator} from "@/components/ui/separator.tsx";
import { Calendar } from "@/components/ui/calendar"
import {useNavigate} from "react-router-dom";
import {useMediaQuery} from "@/hooks/use-media-query.ts";
import {BriefcaseBusiness, CalendarCheck, CalendarDays, GraduationCap, Wallet} from "lucide-react";
function HomePage() {
 const [isVerified , setIsVerified ] = useState(true);
    const [date, setDate] = useState<Date | undefined>(new Date())
    const navigate = useNavigate();
    const isDesktop = useMediaQuery("(min-width: 768px)");

    return (
      <div>
         <h1 className={'text-md text-start py-3'}>Hello,</h1>
          <h2 className={'text-2xl text-start mb-8'}>Username</h2>

<div className={'flex flex-row justify-between gap-4 w-full'}>

    <div className={'flex flex-col '}>
        {/*top card*/}
        <div className={' grid lg:grid-cols-4 md:grid-cols-3 grid-cols-2 gap-3 '}>
            {/*1st card*/}
            <Card >
                <CardContent className={'flex flex-col gap-2'}>
                    <h1 className={'text-xs text-start'}>Upcoming Consultation</h1>
                    <p className={'text-2xl text-start'}>5</p>
                </CardContent>

            </Card>

            {/*2nd card*/}
            <Card >
                <CardContent className={'flex flex-col gap-2'}>
                    <h1 className={'text-xs text-start'}>Upcoming Events</h1>
                    <p className={'text-2xl text-start'}>3</p>
                </CardContent>

            </Card>

            {/*3rd card*/}
            <Card className={''}>
                <CardContent className={'flex flex-col gap-2'}>
                    <h1 className={'text-xs text-start'}>Upcoming Services</h1>
                    <p className={'text-2xl text-start'}>10</p>
                </CardContent>

            </Card>

            {/*3rd card*/}
            <Card className={''}>
                <CardContent className={'flex flex-col gap-2'}>
                    <h1 className={'text-xs text-start'}>Wallet Balance</h1>
                    <p className={'text-2xl text-start'}># 50,000</p>
                </CardContent>

            </Card>
        </div>

        {
            isVerified  ? (<>
                {/*upcoming consultation*/}
                <div className={'pt-10 hidden lg:block'}>
                    <h2 className={'text-lg text-start pb-4'}>Upcoming Consultation</h2>
                    <div className={'flex flex-row items-start justify-between'}>
                        <Card className={'pr-12'}>
                            <CardContent className={'flex flex-col gap-1'}>
                                <h1 className={'text-md text-start'}>Upcoming consultation by 2:00pm</h1>
                                <p className={'text-lg text-start font-semibold'}>59 min:08 secs left</p>
                                <h3 className={'py-3 text-start'}>Online</h3>
                                <h4 className={' text-start'}>1 hour</h4>

                            </CardContent>

                        </Card>

                        <Button  className={'bg-[#FFDB58] px-8'} variant={'default'}>Join Now</Button>
                    </div>
                </div>

                {/*pending consultation*/}
                <div className={'py-6'}>
                    <h2 className={'text-lg text-start pb-4'}>Pending Bookings</h2>
                    <div className={'grid lg:grid-cols-2 gap-2 grid-cols-1'}>
                        <Card className={'text-md '}>
                            <CardContent className={''}>
                                <div className={'flex flex-row items-center gap-3'}>
                                    {/*image*/}
                                    <div className={'rounded-full overflow-hidden '}>
                                        <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
                                    </div>

                                    {/*content*/}
                                    <div className={'flex flex-col items-start gap-2 text-md flex-1'}>
                                        <p>Client's Name</p>
                                        <p>Service Required</p>
                                        <p>10:00 mins</p>
                                        <div className={'flex flex-row justify-between w-full'}>
                                            <p>08/02/2025</p>
                                            <p>5:00 PM</p>
                                        </div>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>



                        <Card className={'text-md '}>
                            <CardContent className={''}>
                                <div className={'flex flex-row items-center gap-3'}>
                                    {/*image*/}
                                    <div className={'rounded-full overflow-hidden '}>
                                        <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
                                    </div>

                                    {/*content*/}
                                    <div className={'flex flex-col items-start gap-2 text-md flex-1'}>
                                        <p>Client's Name</p>
                                        <p>Service Required</p>
                                        <p>10:00 mins</p>
                                        <div className={'flex flex-row justify-between w-full'}>
                                            <p>08/02/2025</p>
                                            <p>5:00 PM</p>
                                        </div>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>




                    </div>
                </div>

                {/*for mobile view */}
                <div className={'grid grid-cols-3 gap-2 lg:hidden mb-8'}>
                    <div className={'flex flex-col gap-1 '}>
                        <Card className={'text-md '}>
                            <CardContent className={'flex justify-center items-center w-full'}>
                                <BriefcaseBusiness/>
                            </CardContent>
                        </Card>
                        <p className={'text-xs'}>Service Provider</p>
                    </div>

                    <div className={'flex flex-col gap-1 '}>

                    <Card className={'text-md '}>
                        <CardContent className={'flex justify-center items-center'}>
<GraduationCap/>
                        </CardContent>
                    </Card>

                        <p className={'text-xs'}>Field Expert</p>

                    </div>

                    <div className={'flex flex-col gap-1 '}>

                    <Card className={'text-md '}>
                        <CardContent className={'flex justify-center items-center'}>
<CalendarDays/>

                        </CardContent>
                    </Card>

                        <p className={'text-xs'}>Events</p>

                    </div>

                    <div className={'flex flex-col gap-1 '}>

                    <Card className={'text-md '}>
                        <CardContent className={'flex justify-center items-center'}>
<CalendarCheck/>
                        </CardContent>
                    </Card>
                        <p className={'text-xs'}>Bookings</p>

                    </div>


                    <div className={'flex flex-col gap-1 '}>


                    <Card className={'text-md '}>
                        <CardContent className={'flex justify-center items-center'}>
<Wallet/>
                        </CardContent>
                    </Card>
                        <p className={'text-xs'}>Wallet</p>

                    </div>
                </div>

                {/* upcoming bookings*/}
                <div className={''}>
                    <div className={'flex items-center justify-between pb-4'}>
                        <h4 className={'text-lg text-start '}>Upcoming Bookings </h4>
<Button variant={'link'} className={'text-yellow-500'}>View all</Button>
                    </div>
                    {
                        isDesktop ?(<>
                            <Separator className={'mb-4 py-4'}/>
                            <div className={'flex flex-col gap-2'}>
                                <div className={'flex flex-row justify-between items-center '}>
                                    <div className={'rounded-full overflow-hidden '}>
                                        <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
                                    </div>
                                    <p>Client’s Name</p>
                                    <p>Service Required</p>
                                    <p>08/02/2025</p>
                                    <p>5:00 PM</p>

                                </div>

                                <div className={'flex flex-row justify-between items-center '}>
                                    <div className={'rounded-full overflow-hidden '}>
                                        <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
                                    </div>
                                    <p>Client’s Name</p>
                                    <p>Service Required</p>
                                    <p>08/02/2025</p>
                                    <p>5:00 PM</p>

                                </div>
                                <div className={'flex flex-row justify-between items-center '}>
                                    <div className={'rounded-full overflow-hidden '}>
                                        <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
                                    </div>
                                    <p>Client’s Name</p>
                                    <p>Service Required</p>
                                    <p>08/02/2025</p>
                                    <p>5:00 PM</p>

                                </div>
                            </div>
                        </>):(<>
                            <div className={'flex flex-col gap-2'}>
                                <div className={'flex flex-row justify-between items-center '}>
                                    <div className={'flex flex-row items-center gap-2'}>
                                        <div className={'rounded-full overflow-hidden '}>
                                            <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
                                        </div>

                                      <div className={'flex flex-col items-start'}>  <p>Client’s Name</p>
                                          <p>Service Required</p></div>
                                    </div>

                                    <div className={'flex flex-col items-start'}>
                                        <p>08/02/2025</p>
                                        <p>5:00 PM</p>
                                    </div>


                                </div>


                            </div>
                        </>)
                    }

                </div>
                {/*buttons*/}
                <div className={'lg:flex lg:flex-row lg:items-center lg:justify-between lg:mt-7 hidden  '}>
                    <Button  className={' border-1 border-[#FFDB58] text-[#FFDB58] py-10 px-15'} variant={'outline'}>

                        Add Service
                    </Button>

                    <Button  className={' border-1 border-[#FFDB58] text-[#FFDB58] py-10 px-15'} variant={'outline'}>

                        Be a Field Expert
                    </Button>


                    <Button  className={' border-1 border-[#FFDB58] text-[#FFDB58] py-10 px-15'} variant={'outline'}>

                        Host an Event            </Button>
                </div>
            </>) :(<>
                <div className={'p-24  border-2 rounded-lg mt-8 bg-gray-50 border-dashed cursor-pointer'} onClick={()=>{
                    navigate('/dashboard/verify')

                }}>
                    <p>Verify your identity</p>
                </div>

            </>)
        }

    </div>
    {/*calender*/}
    <div className={'hidden lg:block'}>
        <Calendar
            mode="single"
            selected={date}
            onSelect={setDate}
            className="rounded-md border shadow-sm "
            captionLayout="dropdown"
        />
    </div>
</div>
      </div>

    )
}


export default HomePage;