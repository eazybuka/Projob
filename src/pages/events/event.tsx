import {Header} from "@/components/ui/header.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Link, useNavigate} from "react-router-dom";
import {Card, CardContent} from "@/components/ui/card.tsx";
import { Calendar, Clock, Users, Tag } from "lucide-react";

function EventPage (){
    const navigate = useNavigate();
    const id ='475dgfcfch80u'
    return(
        <div className={'w-full'}>
            <Header Title={"Events"}  Buttons={
                <Button className={'bg-[#E6C34F] px-6 py-5'} onClick={
                    ()=>{
                        navigate('/events/add-event')
                    }
                }>Add Event</Button>
            }/>

            {/*card*/}
            <div className={' grid lg:grid-cols-5 md:grid-cols-3 grid-cols-1 gap-3 '}>
                {/*1st card*/}
                <Card >
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Total Events</h1>
                        <p className={'text-2xl text-start'}>12</p>
                    </CardContent>

                </Card>

                {/*2nd card*/}
                <Card >
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Amount Earned</h1>
                        <p className={'text-2xl text-start'}>₦300,000</p>
                    </CardContent>

                </Card>

                {/*3rd card*/}
                <Card className={''}>
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Upcoming Events</h1>
                        <p className={'text-2xl text-start'}>2</p>
                    </CardContent>

                </Card>

                {/*4th card*/}
                <Card className={''}>
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Completed Events</h1>
                        <p className={'text-2xl text-start'}>4</p>
                    </CardContent>

                </Card>


                {/*5th card*/}
                <Card className={''}>
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Tickets Sold</h1>
                        <p className={'text-2xl text-start'}>100</p>
                    </CardContent>

                </Card>
            </div>

            {/*upcoming event*/}
<div className={'w-full py-4 ' }>
    <h1 className={'text-xl  text-start py-4'}>Upcoming Events</h1>
    <div className={'grid lg:grid-cols-3 md:grid-cols-2 grid-cols-1 gap-3 '}>
<Link to={`/events/event-details/${id}`}>
        <Card >
            <CardContent className={'flex flex-col gap-2'}>
                <div className={'overflow-hidden '}>
                    <img src={ 'https://placehold.co/337x170'} alt={'img'} className={'object-contain'}/>
                </div>

                <div className={'flex flex-col gap-6 w-full text-start justify-start'}>
                    <h1 className={'text-lg'}>Event Name</h1>
                    <p className={'text-sm'}>Event category</p>
                    <p className={'text-sm'}>Address/Links</p>
                    <div className={'flex justify-between items-center '}>
                        <p className={'text-xs'}>9:00AM - 11:00AM</p>
                        <p className={'text-xs'}>20 Jul, 2025</p>

                    </div>
                </div>
            </CardContent>
        </Card>
</Link>
        <Card>
            <CardContent className={'flex flex-col gap-2'}>
                <div className={'overflow-hidden '}>
                    <img src={ 'https://placehold.co/337x170'} alt={'img'} className={'object-contain'}/>
                </div>

                <div className={'flex flex-col gap-6 w-full text-start justify-start'}>
                    <h1 className={'text-lg'}>Event Name</h1>
                    <p className={'text-sm'}>Event category</p>
                    <p className={'text-sm'}>Address/Links</p>
                    <div className={'flex justify-between items-center '}>
                        <p className={'text-xs'}>9:00AM - 11:00AM</p>
                        <p className={'text-xs'}>20 Jul, 2025</p>

                    </div>
                </div>
            </CardContent>
        </Card>
        <Card>
            <CardContent className={'flex flex-col gap-2'}>
                <div className={'overflow-hidden '}>
                    <img src={ 'https://placehold.co/337x170'} alt={'img'} className={'object-contain'}/>
                </div>

                <div className={'flex flex-col gap-6 w-full text-start justify-start'}>
                    <h1 className={'text-lg'}>Event Name</h1>
                    <p className={'text-sm'}>Event category</p>
                    <p className={'text-sm'}>Address/Links</p>
                    <div className={'flex justify-between items-center '}>
                        <p className={'text-xs'}>9:00AM - 11:00AM</p>
                        <p className={'text-xs'}>20 Jul, 2025</p>

                    </div>
                </div>
            </CardContent>
        </Card>
    </div>

</div>



            {/*past events*/}

            <div>
                <h1 className={'text-xl  text-start py-4'}>Past Events</h1>

                <div className={'flex flex-col gap-3 w-full'}>
                    <div className={'flex flex-col md:flex-row justify-between items-start md:items-center text-sm py-4 px-4 bg-[#FFFEF9] text-[#CCAB46] shadow-sm rounded-lg border border-yellow-100'}>

                        {/* Mobile Layout */}
                        <div className="md:hidden w-full">
                            <div className="flex items-center gap-3 mb-3">
                                <div className="flex-shrink-0">
                                    <img src={'https://placehold.co/40x40'} alt={'img'} className="rounded-full"/>
                                </div>
                                <div className="flex-1">
                                    <h3 className="font-semibold text-base text-[#CCAB46]">Event Name</h3>
                                    <div className="flex items-center gap-1 mt-1">
                                        <Tag size={12} />
                                        <span className="text-xs">Event Category</span>
                                    </div>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="flex items-center gap-1">
                                    <span className="w-2 h-2 bg-[#CCAB46] rounded-full"></span>
                                    <span>Event Type</span>
                                </div>
                                <div className="flex items-center gap-1">
                                    <Clock size={12} />
                                    <span>9:00AM - 11:00AM</span>
                                </div>
                                <div className="flex items-center gap-1">
                                    <Calendar size={12} />
                                    <span>20 Jul, 2025</span>
                                </div>
                                <div className="flex items-center gap-1">
                                    <Users size={12} />
                                    <span>108 attendees</span>
                                </div>
                            </div>
                        </div>

                        {/* Desktop Layout */}
                        <div className="hidden md:contents">
                            <div className="flex items-center">
                                <img src={'https://placehold.co/30x30'} alt={'img'} className="rounded-full"/>
                            </div>
                            <p className="font-medium">Event Name</p>
                            <p>Event Category</p>
                            <p>Event Type</p>
                            <p>9:00AM - 11:00AM</p>
                            <p>20 Jul, 2025</p>
                            <p>108 attendees</p>
                        </div>
                    </div>

                    {/* Additional event cards for demo */}
                    <div className={'flex flex-col md:flex-row justify-between items-start md:items-center text-sm py-4 px-4 bg-[#FFFEF9] text-[#CCAB46] shadow-sm rounded-lg border border-yellow-100'}>

                        {/* Mobile Layout */}
                        <div className="md:hidden w-full">
                            <div className="flex items-center gap-3 mb-3">
                                <div className="flex-shrink-0">
                                    <img src={'https://placehold.co/40x40'} alt={'img'} className="rounded-full"/>
                                </div>
                                <div className="flex-1">
                                    <h3 className="font-semibold text-base text-[#CCAB46]">Workshop Series</h3>
                                    <div className="flex items-center gap-1 mt-1">
                                        <Tag size={12} />
                                        <span className="text-xs">Education</span>
                                    </div>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="flex items-center gap-1">
                                    <span className="w-2 h-2 bg-green-500 rounded-full"></span>
                                    <span>Online</span>
                                </div>
                                <div className="flex items-center gap-1">
                                    <Clock size={12} />
                                    <span>2:00PM - 4:00PM</span>
                                </div>
                                <div className="flex items-center gap-1">
                                    <Calendar size={12} />
                                    <span>25 Jul, 2025</span>
                                </div>
                                <div className="flex items-center gap-1">
                                    <Users size={12} />
                                    <span>45 attendees</span>
                                </div>
                            </div>
                        </div>

                        {/* Desktop Layout */}
                        <div className="hidden md:contents">
                            <div className="flex items-center">
                                <img src={'https://placehold.co/30x30'} alt={'img'} className="rounded-full"/>
                            </div>
                            <p className="font-medium">Workshop Series</p>
                            <p>Education</p>
                            <p>Online</p>
                            <p>2:00PM - 4:00PM</p>
                            <p>25 Jul, 2025</p>
                            <p>45 attendees</p>
                        </div>
                    </div>
                </div>
            </div>

  </div>
    )
}

 export default EventPage;