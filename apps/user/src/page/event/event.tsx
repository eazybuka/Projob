import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaX} from "react-icons/fa6";
import {FaSearch} from "react-icons/fa";
import {Button} from "@/components/ui/button.tsx";
import {Card , CardContent} from "@/components/ui/card.tsx";
import {Calendar, Clock, Image, Tag} from 'lucide-react';
import {useNavigate} from "react-router-dom";

function EventPage() {
    const navigate = useNavigate()

    return(
        <div>
            <Header leftSide={
                <>
                    <Input placeholder={'Search..'} rightIcon={<FaX size={10}/>} leftIcon={<FaSearch size={15}/>}/>
                </>
            } EnableProfile/>

            <div className={'w-full flex items-center justify-between'}>
                <p className={'text-xl '}>Upcoming Event</p>
                <Button variant={'ghost'} className={'text-[#FFDB58] '}>View all</Button>
            </div>

            {/*card widget*/}
            <div className={'flex items-center gap-5 md:flex-row flex-col'}>
                <Card className="w-full max-w-md bg-white shadow-sm">
                    <CardContent className="p-0">
                        <div className="flex items-center gap-4 px-4">
                            {/* Image Placeholder */}
                            <div className="w-20 h-20 bg-gray-100 rounded-lg flex items-center justify-center flex-shrink-0">
                                <img src={'https://placehold.co/80x80'} alt={'img'} className="w-full h-full object-cover rounded-lg" />
                            </div>

                            {/* Event Details */}
                            <div className="flex-1 min-w-0">
                                <h3 className="text-lg font-semibold text-gray-900 mb-1 text-start">
                                    Event Name
                                </h3>
                                <p className="text-sm text-gray-600 mb-1 text-start">
                                    Event Category
                                </p>
                                <div className="flex items-center justify-between gap-4">
                                    <p className="text-sm text-gray-900 ">
                                        9:00AM - 11:00AM
                                    </p>
                                    <p className="text-sm text-gray-900 whitespace-nowrap">
                                        20 Jul, 2025
                                    </p>
                                </div>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="w-full max-w-md bg-white shadow-sm">
                    <CardContent className="p-0">
                        <div className="flex items-center gap-4 px-4">
                            {/* Image Placeholder */}
                            <div className="w-20 h-20 bg-gray-100 rounded-lg flex items-center justify-center flex-shrink-0">
                                <img src={'https://placehold.co/80x80'} alt={'img'} className="w-full h-full object-cover rounded-lg" />
                            </div>

                            {/* Event Details */}
                            <div className="flex-1 min-w-0">
                                <h3 className="text-lg font-semibold text-gray-900 mb-1 text-start">
                                    Event Name
                                </h3>
                                <p className="text-sm text-gray-600 mb-1 text-start">
                                    Event Category
                                </p>
                                <div className="flex items-center justify-between gap-4">
                                    <p className="text-sm text-gray-900">
                                        9:00AM - 11:00AM
                                    </p>
                                    <p className="text-sm text-gray-900 whitespace-nowrap">
                                        20 Jul, 2025
                                    </p>
                                </div>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/*popular events*/}
            <div className={'py-8'}>
                <p className={'text-xl text-start pb-8'}>Popular events</p>
                <div className={'grid lg:grid-cols-3 md:grid-cols-2 grid-cols-1 gap-4'}>
                    {[1, 2, 3, 4, 5].map((_item, index) => (
                        <Card key={index} className="w-full max-w-sm bg-white shadow-lg hover:shadow-xl transition-all duration-300 hover:-translate-y-1 overflow-hidden group">
                            {/* Image Header */}
                            <div className="relative w-full h-48 bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center overflow-hidden">
                                <div className="absolute inset-0 bg-gradient-to-br from-blue-50/50 to-purple-50/50 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                                <Image className="w-16 h-16 text-gray-300 relative z-10 group-hover:scale-110 transition-transform duration-300" />
                                <div className="absolute top-3 right-3 bg-white/90 backdrop-blur-sm px-3 py-1 rounded-full text-xs font-medium text-gray-700 shadow-sm">
                                    Upcoming
                                </div>
                            </div>

                            <CardContent className="p-6">
                                {/* Event Name */}
                                <h3 className="text-xl font-bold text-gray-900 mb-2 group-hover:text-blue-600 transition-colors duration-300">
                                    Event Name
                                </h3>

                                {/* Event Category */}
                                <div className="flex items-center gap-2 mb-4">
                                    <Tag className="w-4 h-4 text-gray-400" />
                                    <p className="text-sm text-gray-600 font-medium">
                                        Event Category
                                    </p>
                                </div>

                                {/* Time and Date */}
                                <div className="space-y-2">
                                    <div className="flex items-center gap-2 text-gray-700">
                                        <Clock className="w-4 h-4 text-blue-500" />
                                        <p className="text-sm font-medium">
                                            9:00AM - 11:00AM
                                        </p>
                                    </div>

                                    <div className="flex items-center gap-2 text-gray-700">
                                        <Calendar className="w-4 h-4 text-purple-500" />
                                        <p className="text-sm font-medium">
                                            20 Jul, 2025
                                        </p>
                                    </div>
                                </div>

                                {/* Action Button */}
                                <button className="w-full mt-6 bg-[#FFDB58] hover:bg-[#FFD700] text-gray-900 py-2.5 rounded-lg font-medium transition-all duration-300 shadow-md hover:shadow-lg" onClick={()=> navigate('event:id')}>
                                    View Details
                                </button>
                            </CardContent>
                        </Card>
                    ))}
                </div>
            </div>
        </div>
    )
}

export default EventPage;