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
import {   BriefcaseBusiness , GraduationCap , CalendarDays } from "lucide-react"
function HomePage() {
 const isVerified =  true;
    const [date, setDate] = useState<Date | undefined>(new Date())
    const [activeTab, setActiveTab] = useState("services");
    const navigate = useNavigate();
    const isDesktop = useMediaQuery("(min-width: 768px)");


    const tabs = [
        { id: "services", label: "Services", icon: BriefcaseBusiness  },
        { id: "events", label: "Events", icon: CalendarDays },
        { id: "experts", label: "Experts", icon: GraduationCap }
    ];


    const CalendarWidget = ({ className = "" }) => (
        <div className={`bg-white rounded-xl border shadow-lg ${className}`}>
            {/* Tab Header */}
            <div className="p-4 border-b bg-gradient-to-r from-yellow-50 to-amber-50 rounded-t-xl">
                <div className="flex space-x-1 bg-white/60 backdrop-blur-sm rounded-lg p-1">
                    {tabs.map((tab) => {
                        const Icon = tab.icon;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-all duration-200 ${
                                    activeTab === tab.id
                                        ? "bg-[#FFDB58] text-white shadow-md transform scale-[1.02]"
                                        : "text-gray-600 hover:text-[#E6C34F] hover:bg-white/80"
                                }`}
                            >
                                <Icon size={16} />
                                <p className=" hidden sm:inline text-xs ">{tab.label}</p>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Calendar */}
            <div className="p-4">
                <Calendar
                    mode="single"
                    selected={date}
                    onSelect={setDate}
                    className="rounded-md w-full [&_.rdp-day_selected]:bg-[#FFDB58] [&_.rdp-day_selected]:text-white [&_.rdp-day]:hover:bg-[#FFF4D6]"
                    captionLayout="dropdown"
                />
            </div>

            {/* Content based on active tab */}
            <div className="px-4 pb-4 pt-4">
                <div className="bg-gradient-to-br from-yellow-50 to-amber-50 rounded-lg p-4 border border-yellow-100">
                    <div className="flex items-center justify-between mb-3">
                        <h4 className="text-sm font-semibold text-gray-800">
                            {activeTab === "services" && "Upcoming Services"}
                            {activeTab === "events" && "Upcoming Events"}
                            {activeTab === "experts" && "Available Experts"}
                        </h4>

                    </div>

                    <div className="space-y-2">




                    </div>
                </div>
            </div>
        </div>
    );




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
                <div className={'pt-10  lg:block'}>
                    <h2 className={'text-lg text-start pb-4'}>Upcoming Consultation</h2>
                    <div className={'flex lg:flex-row items-start justify-between  flex-col gap-2'}>
                        <Card className={'pr-12'}>
                            <CardContent className={'flex flex-col gap-1'}>
                                <h1 className={'text-md text-start'}>Upcoming consultation by 2:00pm</h1>
                                <p className={'text-lg text-start font-semibold'}>59 min:08 secs left</p>
                                <h3 className={'py-3 text-start'}>Online</h3>
                                <h4 className={' text-start'}>1 hour</h4>

                                <div className={'flex flex-row justify-between items-center gap-2 mt-2'}>
                                    <Button variant={'outline'} className={'border-[#E6C34F] border-1 text-[#E6C34F] flex-1'}>Decline </Button>
                                    <Button variant={'default'} className={'bg-[#E6C34F]  text-white flex-1'}>Accept</Button>

                                </div>
                            </CardContent>

                        </Card>

                        <Button  className={'bg-[#FFDB58] px-8'} variant={'default'}>Join Now</Button>
                    </div>
                </div>

                {/*incoming bookings*/}
                <div className={'py-6'}>
                    <h2 className={'text-lg text-start pb-4'}>Incoming Bookings</h2>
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
                                <div className={'flex flex-row justify-between items-center gap-2 mt-3'}>
                                    <Button variant={'outline'} className={'border-[#E6C34F] border-1 text-[#E6C34F] flex-1'}>Decline </Button>
                                    <Button variant={'default'} className={'bg-[#E6C34F]  text-white flex-1'}>Accept</Button>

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
                                <div className={'flex flex-row justify-between items-center gap-2 mt-3'}>
                                    <Button variant={'outline'} className={'border-[#E6C34F] border-1 text-[#E6C34F] flex-1'}>Decline </Button>
                                    <Button variant={'default'} className={'bg-[#E6C34F]  text-white flex-1'}>Accept</Button>

                                </div>
                            </CardContent>
                        </Card>




                    </div>
                </div>

                {/*calender mobile*/}
                <div className={' lg:hidden my-8 w-full'}>
                    <CalendarWidget/>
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
                <div className={'md:flex md:flex-row md:items-center md:justify-between md:mt-7 hidden  '}>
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
        <CalendarWidget/>

    </div>
</div>
      </div>

    )
}


export default HomePage;