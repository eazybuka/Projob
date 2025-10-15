import {
    Card,
    CardContent,
} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaLocationDot, FaX} from "react-icons/fa6";
import {FaSearch, FaUserCircle, FaWallet, FaUniversity, FaCog, FaGift, FaSignOutAlt} from "react-icons/fa";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu.tsx";

function HomePage() {

    const handleSettingsClick = () => {
        console.log("Settings clicked");
    };

    const handleNotificationsClick = () => {
        console.log("Notifications clicked");
    };

    const handleThemeToggle = () => {
        console.log("Theme toggle clicked");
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
                    <DropdownMenuTrigger asChild className={'cursor-pointer'}>
                        <div className={'rounded-full hidden md:block'}><img src={'https://placehold.co/40x40'} alt={'image'} className={'rounded-full'}/></div>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuItem onClick={handleSettingsClick}>
                            <FaUserCircle className="mr-2 h-4 w-4" />
                            <span>Profile</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem onClick={handleNotificationsClick}>
                            <FaWallet className="mr-2 h-4 w-4" />
                            <span>Wallet</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem onClick={handleThemeToggle}>
                            <FaUniversity className="mr-2 h-4 w-4" />
                            <span>Banks</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem onClick={handleThemeToggle}>
                            <FaCog className="mr-2 h-4 w-4" />
                            <span>Settings</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem onClick={handleThemeToggle}>
                            <FaGift className="mr-2 h-4 w-4" />
                            <span>Refer and Earn</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem onClick={handleThemeToggle}>
                            <FaSignOutAlt className="mr-2 h-4 w-4" />
                            <span>Logout</span>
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

                    {/*our services */}
                    <div className={'mt-8'}>
                        <div className={'flex items-center justify-between'}>
                            <p className={'text-lg pb-4'}>Our services</p>
                            <Button variant={'ghost'} className={'text-[#FFDB58] text-base'}>View all</Button>
                        </div>
                        <div className={'grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1'}>
                            <Card className={'p-0 overflow-hidden hover:shadow-lg transition-shadow duration-300 cursor-pointer'}>
                                <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
                                    <div className={'relative overflow-hidden group'}>
                                        <img src={'https://placehold.co/349x136'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                                        <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
                                    </div>
                                    <p className={'text-start py-4 px-4 font-medium'}>Service Name</p>
                                </CardContent>
                            </Card>

                            <Card className={'p-0 overflow-hidden hover:shadow-lg transition-shadow duration-300 cursor-pointer'}>
                                <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
                                    <div className={'relative overflow-hidden group'}>
                                        <img src={'https://placehold.co/349x136'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                                        <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
                                    </div>
                                    <p className={'text-start py-4 px-4 font-medium'}>Service Name</p>
                                </CardContent>
                            </Card>

                            <Card className={'p-0 overflow-hidden hover:shadow-lg transition-shadow duration-300 cursor-pointer'}>
                                <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
                                    <div className={'relative overflow-hidden group'}>
                                        <img src={'https://placehold.co/349x136'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                                        <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
                                    </div>
                                    <p className={'text-start py-4 px-4 font-medium'}>Service Name</p>
                                </CardContent>
                            </Card>
                        </div>
                    </div>

                    {/*top services */}
                    <div className={'mt-8'}>
                        <div className={'flex items-center justify-between'}>
                            <p className={'text-lg pb-4'}>Top services</p>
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
                                        <p className={'text-start px-4 text-gray-600 flex items-center gap-1 mt-1'}>
                                            <span className={'text-amber-400'}>★★★★★</span>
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
                                        <p className={'text-start px-4 text-gray-600 flex items-center gap-1 mt-1'}>
                                            <span className={'text-amber-400'}>★★★★★</span>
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
                                        <p className={'text-start px-4 text-gray-600 flex items-center gap-1 mt-1'}>
                                            <span className={'text-amber-400'}>★★★★★</span>
                                        </p>
                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default HomePage;