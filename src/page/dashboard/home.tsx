import React , {useState} from 'react'
import {
    Card,
    CardContent,
} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaLocationDot, FaX} from "react-icons/fa6";
import {FaSearch, FaUserCircle, FaWallet, FaUniversity, FaCog, FaGift, FaSignOutAlt} from "react-icons/fa";
import {ChevronDown, Star} from "lucide-react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu.tsx";
import {ChevronRightIcon} from "lucide-react";
import Autoplay from "embla-carousel-autoplay"
import {
    Carousel,
    CarouselContent,
    CarouselItem,
    CarouselNext,
    CarouselPrevious,
} from "@/components/ui/carousel"
function HomePage() {

    const plugin = React.useRef(
        Autoplay({ delay: 3000, stopOnInteraction: true })
    )

    const handleSettingsClick = () => {
        console.log("Settings clicked");
    };

    const handleNotificationsClick = () => {
        console.log("Notifications clicked");
    };

    const handleThemeToggle = () => {
        console.log("Theme toggle clicked");
    };


    const testimonials = [
        {
            id: 1,
            name: "Sarah Johnson",
            role: "Marketing Director",
            avatar: "https://i.pravatar.cc/150?img=1",
            rating: 5,
            comment: "Absolutely fantastic service! The team went above and beyond to ensure our needs were met. I highly recommend them to anyone looking for quality and professionalism.",
            date: "2 weeks ago"
        },
        {
            id: 2,
            name: "Michael Chen",
            role: "Business Owner",
            avatar: "https://i.pravatar.cc/150?img=13",
            rating: 5,
            comment: "Best decision we made for our business. The platform is intuitive, the support is excellent, and the results speak for themselves. Worth every penny!",
            date: "1 month ago"
        },
        {
            id: 3,
            name: "Emily Rodriguez",
            role: "Freelance Designer",
            avatar: "https://i.pravatar.cc/150?img=5",
            rating: 4,
            comment: "Great experience overall. The courses are well-structured and the instructors are knowledgeable. Would love to see more advanced topics in the future.",
            date: "3 weeks ago"
        },
        {
            id: 4,
            name: "David Thompson",
            role: "Software Engineer",
            avatar: "https://i.pravatar.cc/150?img=12",
            rating: 5,
            comment: "Outstanding platform! The community is supportive, the content is top-notch, and I've learned so much. This has truly transformed my career path.",
            date: "1 week ago"
        },
        {
            id: 5,
            name: "Aisha Patel",
            role: "Entrepreneur",
            avatar: "https://i.pravatar.cc/150?img=9",
            rating: 5,
            comment: "I can't say enough good things about this service. From the initial consultation to the ongoing support, everything has been seamless and professional.",
            date: "2 months ago"
        }
    ];

    const [, setHoveredCard] = useState(null);

    const courses   :{id:any}[] = [
        { id: 1 },
        { id: 2 },
        { id: 3 }
    ];

    const renderStars = (rating:number) => {
        return (
            <div className="flex gap-1">
                {[...Array(5)].map((_, index) => (
                    <Star
                        key={index}
                        size={18}
                        className={`${
                            index < rating
                                ? "fill-amber-400 text-amber-400"
                                : "fill-gray-200 text-gray-200"
                        }`}
                    />
                ))}
            </div>
        );
    };
    return (
        <div>
            <Header leftSide={
                <>
                    <Input placeholder={'Search..'} rightIcon={<FaX size={10}/>} leftIcon={<FaSearch size={15}/>}/>
                </>
            } rightSide={<>
                <FaLocationDot/>
                <p>Current Location</p>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild className="cursor-pointer">
                        <div className="hidden md:flex items-center gap-2 px-3 py-2 rounded-full bg-gradient-to-r from-amber-50 to-yellow-50 hover:from-amber-100 hover:to-yellow-100 border border-amber-200 hover:border-amber-300 transition-all duration-300 hover:shadow-md group">
                            <div className="relative">
                                <img
                                    src="https://placehold.co/40x40"
                                    alt="Profile"
                                    className="w-10 h-10 rounded-full object-cover ring-2 ring-amber-400 group-hover:ring-amber-500 transition-all duration-300"
                                />
                                <div className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 rounded-full border-2 border-white"></div>
                            </div>



                            <ChevronDown
                                className="w-4 h-4 text-amber-600 group-hover:text-amber-700 transition-all duration-300 group-hover:translate-y-0.5"
                            />
                        </div>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent
                        align="end"
                        className="w-64 p-2 bg-white border border-gray-200 shadow-xl rounded-xl animate-in fade-in slide-in-from-top-2 duration-200"
                    >
                        <div className="px-3 py-3 mb-2 bg-gradient-to-r from-amber-50 to-yellow-50 rounded-lg">
                            <div className="flex items-center gap-3">
                                <img
                                    src="https://placehold.co/50x50"
                                    alt="Profile"
                                    className="w-12 h-12 rounded-full object-cover ring-2 ring-amber-400"
                                />
                                <div>
                                    <p className="font-semibold text-gray-900">John Doe</p>
                                    <p className="text-xs text-gray-600">john.doe@email.com</p>
                                </div>
                            </div>
                        </div>

                        <DropdownMenuItem
                            onClick={handleSettingsClick}
                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg bg-blue-100 flex items-center justify-center">
                                    <FaUserCircle className="h-5 w-5 text-blue-600" />
                                </div>
                                <div>
                                    <p className="font-medium text-gray-900">Profile</p>
                                    <p className="text-xs text-gray-500">View and edit profile</p>
                                </div>
                            </div>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator className="my-2" />

                        <DropdownMenuItem
                            onClick={handleNotificationsClick}
                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg bg-green-100 flex items-center justify-center">
                                    <FaWallet className="h-5 w-5 text-green-600" />
                                </div>
                                <div>
                                    <p className="font-medium text-gray-900">Wallet</p>
                                    <p className="text-xs text-gray-500">Manage your balance</p>
                                </div>
                            </div>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator className="my-2" />

                        <DropdownMenuItem
                            onClick={handleThemeToggle}
                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg bg-purple-100 flex items-center justify-center">
                                    <FaUniversity className="h-5 w-5 text-purple-600" />
                                </div>
                                <div>
                                    <p className="font-medium text-gray-900">Banks</p>
                                    <p className="text-xs text-gray-500">Connected accounts</p>
                                </div>
                            </div>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator className="my-2" />

                        <DropdownMenuItem
                            onClick={handleThemeToggle}
                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center">
                                    <FaCog className="h-5 w-5 text-gray-600" />
                                </div>
                                <div>
                                    <p className="font-medium text-gray-900">Settings</p>
                                    <p className="text-xs text-gray-500">Preferences & privacy</p>
                                </div>
                            </div>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator className="my-2" />

                        <DropdownMenuItem
                            onClick={handleThemeToggle}
                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg bg-amber-100 flex items-center justify-center">
                                    <FaGift className="h-5 w-5 text-amber-600" />
                                </div>
                                <div>
                                    <p className="font-medium text-gray-900">Refer and Earn</p>
                                    <p className="text-xs text-gray-500">Invite friends & earn</p>
                                </div>
                            </div>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator className="my-2" />

                        <DropdownMenuItem
                            onClick={handleThemeToggle}
                            className="cursor-pointer rounded-lg hover:bg-red-50 transition-colors duration-200 py-3"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg bg-red-100 flex items-center justify-center">
                                    <FaSignOutAlt className="h-5 w-5 text-red-600" />
                                </div>
                                <div>
                                    <p className="font-medium text-red-600">Logout</p>
                                    <p className="text-xs text-gray-500">Sign out of account</p>
                                </div>
                            </div>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>

            </>}/>

            <div className={'flex items-center gap-3'}>
                <h1 className={'text-2xl text-start mb-8'}>Hello,</h1>
                <h2 className={'text-2xl text-start mb-8'}>Username</h2>
            </div>

            <div className={'gap-4 w-full'}>
                <div className={'flex flex-col'}>
                    {/*top card*/}
                    <div className={'grid lg:grid-cols-5 md:grid-cols-3 grid-cols-1 gap-3'}>
                        {/*1st card*/}
                        <Card>
                            <CardContent className={'flex flex-col gap-2'}>
                                <h1 className={'text-xs text-start'}>Upcoming Consultation</h1>
                                <p className={'text-2xl text-start'}>5</p>
                            </CardContent>
                        </Card>

                        {/*2nd card*/}
                        <Card>
                            <CardContent className={'flex flex-col gap-2'}>
                                <h1 className={'text-xs text-start'}>Upcoming Events</h1>
                                <p className={'text-2xl text-start'}>3</p>
                            </CardContent>
                        </Card>

                        {/*3rd card*/}
                        <Card>
                            <CardContent className={'flex flex-col gap-2'}>
                                <h1 className={'text-xs text-start'}>Upcoming Services</h1>
                                <p className={'text-2xl text-start'}>10</p>
                            </CardContent>
                        </Card>

                        {/*4th card*/}
                        <Card>
                            <CardContent className={'flex flex-col gap-2'}>
                                <h1 className={'text-xs text-start'}>Courses</h1>
                                <p className={'text-2xl text-start'}># 50,000</p>
                            </CardContent>
                        </Card>

                        {/*5th card*/}
                        <Card>
                            <CardContent className={'flex flex-col gap-2'}>
                                <h1 className={'text-xs text-start'}>Wallet Balance</h1>
                                <p className={'text-2xl text-start'}># 50,000</p>
                            </CardContent>
                        </Card>
                    </div>

                    {/*upcoming consultation*/}
                    <div className={'pt-10 w-full'}>
                        <h2 className={'text-lg text-start pb-4'}>Incoming Services</h2>
                        <Card className={'pr-12 lg:w-[30%]'}>
                            <CardContent className={'flex flex-col gap-1'}>
                                <h1 className={'text-md text-start'}>Service Name</h1>
                                <p className={'text-md text-start'}>Service Provider Name</p>
                                <h3 className={'py-3 text-start'}>7:00 PM | 08/07/2025</h3>
                                <h4 className={'text-start'}>1 hour</h4>
                            </CardContent>
                        </Card>
                    </div>



                    {/*top services */}
                    <div className={'mt-8'}>
                        <div className={'flex items-center justify-between pb-4'}>
                            <p className={'text-lg '}>Top services</p>
                            <Button variant={'ghost'} className={'text-[#FFDB58] text-base'}>View all</Button>
                        </div>
                        <div className={'grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1'}>
                            <Card className={'p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer'}>
                                <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
                                    <div className={'relative overflow-hidden group'}>
                                        <img src={'https://placehold.co/350x157'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                                        <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
                                    </div>
                                    <p className={'text-start py-3 px-4 font-semibold text-lg'}>Service Name</p>
                                    <div className={'flex-col gap-2 text-sm pb-4'}>
                                        <p className={'text-start px-4 text-gray-600 flex items-center gap-1'}>
                                            <FaLocationDot className={'text-amber-500'} size={12}/>
                                            Location
                                        </p>

                                    </div>
                                </CardContent>
                            </Card>

                            <Card className={'p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer'}>
                                <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
                                    <div className={'relative overflow-hidden group'}>
                                        <img src={'https://placehold.co/350x157'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                                        <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
                                    </div>
                                    <p className={'text-start py-3 px-4 font-semibold text-lg'}>Service Name</p>
                                    <div className={'flex-col gap-2 text-sm pb-4'}>
                                        <p className={'text-start px-4 text-gray-600 flex items-center gap-1'}>
                                            <FaLocationDot className={'text-amber-500'} size={12}/>
                                            Location
                                        </p>

                                    </div>
                                </CardContent>
                            </Card>

                            <Card className={'p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer'}>
                                <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
                                    <div className={'relative overflow-hidden group'}>
                                        <img src={'https://placehold.co/350x157'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                                        <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
                                    </div>
                                    <p className={'text-start py-3 px-4 font-semibold text-lg'}>Service Name</p>
                                    <div className={'flex-col gap-2 text-sm pb-4'}>
                                        <p className={'text-start px-4 text-gray-600 flex items-center gap-1'}>
                                            <FaLocationDot className={'text-amber-500'} size={12}/>
                                            Location
                                        </p>

                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                    </div>

                    {/*Popular Event*/}
                    <div className={'mt-8'}>
                        <div className={'flex items-center justify-between pb-4'}>
                            <p className={'text-lg '}>Popular Event</p>
                            <Button variant={'ghost'} className={'text-[#FFDB58] text-base'}>View all</Button>
                        </div>
                        <div className={'grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1'}>
                            <Card className={'p-0 overflow-hidden hover:shadow-2xl transition-all duration-500 hover:-translate-y-2 cursor-pointer border-0 bg-gradient-to-br from-white via-amber-50/30 to-yellow-50/50'}>
                                <CardContent className={'p-0 relative'}>
                                    <div className={'relative overflow-hidden group h-48'}>
                                        <img src={'https://placehold.co/350x157'} alt={'image'} className={'w-full h-full object-cover transform group-hover:scale-110 transition-transform duration-700'}/>
                                        <div className={'absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent opacity-80 group-hover:opacity-90 transition-opacity duration-500'}></div>
                                        <div className={'absolute top-4 right-4 bg-white/95 backdrop-blur-sm px-3 py-1.5 rounded-full shadow-lg'}>
                                            <span className={'text-xs font-bold text-amber-600'}>20 JUL</span>
                                        </div>
                                    </div>
                                    <div className={'p-6 space-y-4'}>
                                        <h3 className={'text-xl font-bold text-gray-900 group-hover:text-amber-600 transition-colors duration-300'}>Event Name</h3>
                                        <div className={'space-y-3'}>
                                            <div className={'flex items-center gap-2'}>
                                                <div className={'w-1.5 h-1.5 rounded-full bg-amber-500'}></div>
                                                <p className={'text-sm font-medium text-gray-700'}>Event Category</p>
                                            </div>
                                            <div className={'flex items-center gap-2 bg-amber-50/50 px-3 py-2 rounded-lg'}>
                                                <div className={'w-1.5 h-1.5 rounded-full bg-amber-500'}></div>
                                                <p className={'text-sm font-semibold text-amber-700'}>9:00AM - 11:00AM</p>
                                            </div>
                                            <div className={'flex items-center gap-2'}>
                                                <div className={'w-1.5 h-1.5 rounded-full bg-amber-500'}></div>
                                                <p className={'text-sm text-gray-600'}>20 Jul, 2025</p>
                                            </div>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            <Card className={'p-0 overflow-hidden hover:shadow-2xl transition-all duration-500 hover:-translate-y-2 cursor-pointer border-0 bg-gradient-to-br from-white via-amber-50/30 to-yellow-50/50'}>
                                <CardContent className={'p-0 relative'}>
                                    <div className={'relative overflow-hidden group h-48'}>
                                        <img src={'https://placehold.co/350x157'} alt={'image'} className={'w-full h-full object-cover transform group-hover:scale-110 transition-transform duration-700'}/>
                                        <div className={'absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent opacity-80 group-hover:opacity-90 transition-opacity duration-500'}></div>
                                        <div className={'absolute top-4 right-4 bg-white/95 backdrop-blur-sm px-3 py-1.5 rounded-full shadow-lg'}>
                                            <span className={'text-xs font-bold text-amber-600'}>20 JUL</span>
                                        </div>
                                    </div>
                                    <div className={'p-6 space-y-4'}>
                                        <h3 className={'text-xl font-bold text-gray-900 group-hover:text-amber-600 transition-colors duration-300'}>Event Name</h3>
                                        <div className={'space-y-3'}>
                                            <div className={'flex items-center gap-2'}>
                                                <div className={'w-1.5 h-1.5 rounded-full bg-amber-500'}></div>
                                                <p className={'text-sm font-medium text-gray-700'}>Event Category</p>
                                            </div>
                                            <div className={'flex items-center gap-2 bg-amber-50/50 px-3 py-2 rounded-lg'}>
                                                <div className={'w-1.5 h-1.5 rounded-full bg-amber-500'}></div>
                                                <p className={'text-sm font-semibold text-amber-700'}>9:00AM - 11:00AM</p>
                                            </div>
                                            <div className={'flex items-center gap-2'}>
                                                <div className={'w-1.5 h-1.5 rounded-full bg-amber-500'}></div>
                                                <p className={'text-sm text-gray-600'}>20 Jul, 2025</p>
                                            </div>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            <Card className={'p-0 overflow-hidden hover:shadow-2xl transition-all duration-500 hover:-translate-y-2 cursor-pointer border-0 bg-gradient-to-br from-white via-amber-50/30 to-yellow-50/50'}>
                                <CardContent className={'p-0 relative'}>
                                    <div className={'relative overflow-hidden group h-48'}>
                                        <img src={'https://placehold.co/350x157'} alt={'image'} className={'w-full h-full object-cover transform group-hover:scale-110 transition-transform duration-700'}/>
                                        <div className={'absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent opacity-80 group-hover:opacity-90 transition-opacity duration-500'}></div>
                                        <div className={'absolute top-4 right-4 bg-white/95 backdrop-blur-sm px-3 py-1.5 rounded-full shadow-lg'}>
                                            <span className={'text-xs font-bold text-amber-600'}>20 JUL</span>
                                        </div>
                                    </div>
                                    <div className={'p-6 space-y-4'}>
                                        <h3 className={'text-xl font-bold text-gray-900 group-hover:text-amber-600 transition-colors duration-300'}>Event Name</h3>
                                        <div className={'space-y-3'}>
                                            <div className={'flex items-center gap-2'}>
                                                <div className={'w-1.5 h-1.5 rounded-full bg-amber-500'}></div>
                                                <p className={'text-sm font-medium text-gray-700'}>Event Category</p>
                                            </div>
                                            <div className={'flex items-center gap-2 bg-amber-50/50 px-3 py-2 rounded-lg'}>
                                                <div className={'w-1.5 h-1.5 rounded-full bg-amber-500'}></div>
                                                <p className={'text-sm font-semibold text-amber-700'}>9:00AM - 11:00AM</p>
                                            </div>
                                            <div className={'flex items-center gap-2'}>
                                                <div className={'w-1.5 h-1.5 rounded-full bg-amber-500'}></div>
                                                <p className={'text-sm text-gray-600'}>20 Jul, 2025</p>
                                            </div>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                    </div>
                    {/*field expert */}
                    <Card className={'p-0 mt-6 overflow-hidden hover:shadow-2xl transition-all duration-500 group border-0'}>
                        <CardContent className={'w-full p-0 relative'}>
                            <div className={'relative overflow-hidden'}>
                                <img src={'/Banner.svg'} alt={'img'} className={'rounded-t-xl w-full transform group-hover:scale-105 transition-transform duration-700'}/>
                                <div className={'absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500'}></div>
                            </div>
                            <div className={'flex items-center justify-between md:px-6 md:py-4 bg-gradient-to-r from-amber-50 to-yellow-50'}>
                                <Button
                                    variant={'ghost'}
                                    className={'hover:bg-[#FFDB58] hover:text-white hover:shadow-lg hover:scale-105 transition-all duration-300 cursor-pointer font-semibold text-base px-6'}
                                >
                                    View Experts
                                    <ChevronRightIcon className={'ml-1 group-hover:translate-x-1 transition-transform duration-300'}/>
                                </Button>
                            </div>
                        </CardContent>
                    </Card>

                    <div className="mt-8">
                        <div className="flex items-center justify-between pb-6">
                            <div>
                                <p className="text-2xl font-bold text-start bg-gradient-to-r from-gray-900 to-gray-700 bg-clip-text text-transparent">
                                    Top Courses
                                </p>
                                <p className="text-sm text-gray-500 mt-1">Expand your knowledge with expert-led courses</p>
                            </div>
                            <Button
                                variant="ghost"
                                className="text-[#FFDB58] text-base hover:bg-amber-50 hover:text-amber-600 transition-all duration-300 font-semibold group"
                            >
                                View all
                                <span className="ml-1 group-hover:translate-x-1 transition-transform duration-300">→</span>
                            </Button>
                        </div>

                        <div className="grid lg:grid-cols-3 gap-6 md:grid-cols-2 grid-cols-1">
                            {courses.map((course) => (
                                <Card
                                    key={course.id}
                                    onMouseEnter={() => setHoveredCard(course.id)}
                                    onMouseLeave={() => setHoveredCard(null)}
                                    className="group relative p-0 overflow-hidden cursor-pointer border-0 bg-white transition-all duration-500 hover:shadow-2xl hover:-translate-y-2"
                                >
                                    <CardContent className="p-0 relative">
                                        {/* Animated gradient background */}
                                        <div className="absolute inset-0 bg-gradient-to-br from-amber-400/10 via-yellow-300/10 to-orange-400/10 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />

                                        {/* Floating orbs effect */}
                                        <div className="absolute top-0 right-0 w-32 h-32 bg-amber-400/20 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-700 -translate-y-16 translate-x-16" />
                                        <div className="absolute bottom-0 left-0 w-40 h-40 bg-yellow-400/20 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-700 translate-y-20 -translate-x-20" />

                                        {/* Image container with multiple layers */}
                                        <div className="relative overflow-hidden h-48">
                                            <img
                                                src="https://placehold.co/350x157"
                                                alt="image"
                                                className="w-full h-full object-cover transform group-hover:scale-110 transition-transform duration-700 ease-out"
                                            />

                                            {/* Gradient overlay */}
                                            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent opacity-40 group-hover:opacity-60 transition-opacity duration-500" />

                                            {/* Shimmer effect on hover */}
                                            <div className="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-1000 bg-gradient-to-r from-transparent via-white/30 to-transparent" />

                                            {/* Floating badge */}
                                            <div className="absolute top-4 right-4 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-full shadow-lg transform group-hover:scale-110 transition-transform duration-300">
                  <span className="text-xs font-bold bg-gradient-to-r from-amber-600 to-orange-600 bg-clip-text text-transparent">
                    Popular
                  </span>
                                            </div>

                                            {/* Bottom quick action bar */}
                                            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-4 transform translate-y-full group-hover:translate-y-0 transition-transform duration-500">
                                                <div className="flex items-center justify-between text-white">

                                                    <span className="text-xs font-medium flex items-center gap-1">
                      <svg className="w-4 h-4 fill-amber-400" viewBox="0 0 20 20">
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                      </svg>
                      4.8
                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Content section with enhanced styling */}
                                        <div className="relative p-6 bg-gradient-to-br from-amber-50/50 via-white to-yellow-50/50 group-hover:from-amber-50 group-hover:to-yellow-50 transition-colors duration-500">
                                            {/* Decorative corner accent */}
                                            <div className="absolute top-0 left-0 w-20 h-20 bg-gradient-to-br from-amber-400/10 to-transparent rounded-br-full transform -translate-x-10 -translate-y-10 group-hover:translate-x-0 group-hover:translate-y-0 transition-transform duration-500" />

                                            <p className="relative text-start font-bold text-xl mb-4 text-gray-900 group-hover:text-amber-700 transition-colors duration-300">
                                                Course Title
                                            </p>

                                            <div className="relative space-y-3 text-sm">
                                                {/* Course Category with icon */}
                                                <div className="flex items-center gap-3 group/item hover:translate-x-2 transition-transform duration-300">
                                                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-400 to-orange-400 flex items-center justify-center shadow-md group-hover:shadow-lg transition-shadow duration-300">
                                                        <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                            <path d="M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" />
                                                        </svg>
                                                    </div>
                                                    <p className="text-gray-700 font-medium">Course Category</p>
                                                </div>

                                                {/* Course Sub-category */}
                                                <div className="flex items-center gap-3 group/item hover:translate-x-2 transition-transform duration-300">
                                                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-yellow-400 to-amber-400 flex items-center justify-center shadow-md group-hover:shadow-lg transition-shadow duration-300">
                                                        <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                            <path fillRule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clipRule="evenodd" />
                                                        </svg>
                                                    </div>
                                                    <p className="text-gray-700 font-medium">Course Subcategory</p>
                                                </div>

                                                {/* Course Provider */}
                                                <div className="flex items-center gap-3 group/item hover:translate-x-2 transition-transform duration-300">
                                                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-400 to-red-400 flex items-center justify-center shadow-md group-hover:shadow-lg transition-shadow duration-300">
                                                        <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                            <path d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" />
                                                        </svg>
                                                    </div>
                                                    <p className="text-gray-700 font-medium">Course Provider</p>
                                                </div>

                                                {/* Price with special styling */}
                                                <div className="flex items-center gap-3 pt-2 group/item hover:translate-x-2 transition-transform duration-300">
                                                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-green-400 to-emerald-500 flex items-center justify-center shadow-md group-hover:shadow-lg transition-shadow duration-300">
                                                        <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                            <path d="M8.433 7.418c.155-.103.346-.196.567-.267v1.698a2.305 2.305 0 01-.567-.267C8.07 8.34 8 8.114 8 8c0-.114.07-.34.433-.582zM11 12.849v-1.698c.22.071.412.164.567.267.364.243.433.468.433.582 0 .114-.07.34-.433.582a2.305 2.305 0 01-.567.267z" />
                                                            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-13a1 1 0 10-2 0v.092a4.535 4.535 0 00-1.676.662C6.602 6.234 6 7.009 6 8c0 .99.602 1.765 1.324 2.246.48.32 1.054.545 1.676.662v1.941c-.391-.127-.68-.317-.843-.504a1 1 0 10-1.51 1.31c.562.649 1.413 1.076 2.353 1.253V15a1 1 0 102 0v-.092a4.535 4.535 0 001.676-.662C13.398 13.766 14 12.991 14 12c0-.99-.602-1.765-1.324-2.246A4.535 4.535 0 0011 9.092V7.151c.391.127.68.317.843.504a1 1 0 101.511-1.31c-.563-.649-1.413-1.076-2.354-1.253V5z" clipRule="evenodd" />
                                                        </svg>
                                                    </div>
                                                    <p className="text-xl font-bold bg-gradient-to-r from-green-600 to-emerald-600 bg-clip-text text-transparent">
                                                        Price
                                                    </p>
                                                </div>
                                            </div>

                                            {/* Hover CTA Button */}
                                            <div className="mt-6 pt-4 border-t border-amber-200/50 transform translate-y-4 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-500">
                                                <button className="w-full py-3 px-4 bg-gradient-to-r from-amber-400 to-orange-500 text-white font-semibold rounded-lg shadow-md hover:shadow-xl hover:scale-105 transition-all duration-300 flex items-center justify-center gap-2">
                                                    <span>Enroll Now</span>
                                                    <svg className="w-5 h-5 group-hover:translate-x-1 transition-transform duration-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                                                    </svg>
                                                </button>
                                            </div>
                                        </div>

                                        {/* Animated border effect */}
                                        <div className="absolute inset-0 border-2 border-amber-400/0 group-hover:border-amber-400/50 rounded-lg transition-all duration-500" />
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    </div>



                    {/*carousel */}
                    <div className="w-full py-8">
                        <div className="mb-6">
                            <h2 className="text-2xl font-bold text-start mb-2">What our customers say</h2>
                            <p className="text-gray-600 text-start">Real feedback from our amazing community</p>
                        </div>

                        <Carousel
                            plugins={[plugin.current]}
                            className="w-full"
                            onMouseEnter={plugin.current.stop}
                            onMouseLeave={plugin.current.reset}
                            opts={{
                                align: "start",
                                loop: true,
                            }}
                        >
                            <CarouselContent className="-ml-2 md:-ml-4">
                                {testimonials.map((testimonial) => (
                                    <CarouselItem key={testimonial.id} className="pl-2 md:pl-4 md:basis-1/2 lg:basis-1/3">
                                        <Card className="h-full border-0 shadow-lg hover:shadow-2xl transition-all duration-300 hover:-translate-y-1 bg-gradient-to-br from-white via-amber-50/20 to-yellow-50/30">
                                            <CardContent className="p-6 flex flex-col h-full min-h-[320px]">
                                                {/* Header with avatar and name */}
                                                <div className="flex items-start gap-4 mb-4">
                                                    <div className="relative">
                                                        <img
                                                            src={testimonial.avatar}
                                                            alt={testimonial.name}
                                                            className="w-14 h-14 rounded-full object-cover ring-2 ring-amber-200"
                                                        />
                                                        <div className="absolute -bottom-1 -right-1 bg-amber-400 rounded-full p-1">
                                                            <Star size={12} className="fill-white text-white" />
                                                        </div>
                                                    </div>
                                                    <div className="flex-1">
                                                        <h3 className="font-bold text-lg text-gray-900">
                                                            {testimonial.name}
                                                        </h3>
                                                        <p className="text-sm text-gray-600">{testimonial.role}</p>
                                                        <p className="text-xs text-gray-400 mt-1">{testimonial.date}</p>
                                                    </div>
                                                </div>

                                                {/* Rating */}
                                                <div className="mb-4">
                                                    {renderStars(testimonial.rating)}
                                                </div>

                                                {/* Comment */}
                                                <div className="flex-1">
                                                    <p className="text-gray-700 text-sm leading-relaxed">
                                                        "{testimonial.comment}"
                                                    </p>
                                                </div>

                                                {/* Decorative quote mark */}
                                                <div className="absolute top-4 right-4 text-6xl text-amber-200 opacity-20 font-serif">
                                                    "
                                                </div>
                                            </CardContent>
                                        </Card>
                                    </CarouselItem>
                                ))}
                            </CarouselContent>
                            <div className="flex justify-center gap-2 mt-6">
                                <CarouselPrevious className="static translate-y-0 hover:bg-amber-100 hover:text-amber-700" />
                                <CarouselNext className="static translate-y-0 hover:bg-amber-100 hover:text-amber-700" />
                            </div>
                        </Carousel>
                    </div>

                </div>
            </div>
        </div>
    )
}

export default HomePage;