import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaLocationDot, FaX} from "react-icons/fa6";
import {FaCog, FaGift, FaSearch, FaSignOutAlt, FaUniversity, FaUserCircle, FaWallet} from "react-icons/fa";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem, DropdownMenuSeparator,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu.tsx";

import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import {Card, CardContent} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {useNavigate} from "react-router-dom";
function ServicesPage() {

    const navigate = useNavigate();
    return(
        <div>
            <Header leftSide={
                <>
                    <Input placeholder={'Search..'} rightIcon={<FaX size={10}/>} leftIcon={<FaSearch size={15}/>}/>
                </>
            } rightSide={<>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild className={'cursor-pointer'}>
                        <div className={'rounded-full hidden md:block'}><img src={'https://placehold.co/40x40'} alt={'image'} className={'rounded-full'}/></div>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuItem >
                            <FaUserCircle className="mr-2 h-4 w-4" />
                            <span>Profile</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem >
                            <FaWallet className="mr-2 h-4 w-4" />
                            <span>Wallet</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem >
                            <FaUniversity className="mr-2 h-4 w-4" />
                            <span>Banks</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem >
                            <FaCog className="mr-2 h-4 w-4" />
                            <span>Settings</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem >
                            <FaGift className="mr-2 h-4 w-4" />
                            <span>Refer and Earn</span>
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem >
                            <FaSignOutAlt className="mr-2 h-4 w-4" />
                            <span>Logout</span>
                        </DropdownMenuItem>

                    </DropdownMenuContent>
                </DropdownMenu>
            </>}/>

            <Header leftSide={<p className={'text-xl'}>Services</p>} rightSide={<>
                <Select>
                    <SelectTrigger className="lg:w-[280px] w-full">
                        <SelectValue placeholder="---All Services---"  />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="passport">All services</SelectItem>
                        <SelectItem value="drivers_license">Single Service</SelectItem>
                        <SelectItem value="national_id">Multiple Service</SelectItem>
                    </SelectContent>
                </Select>
            </>}/>

<div className={'grid lg:grid-cols-3 gap-5 mt-4 md:grid-cols-2 grid-cols-1'}>
    <Card className={'p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer'}>
        <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
            <div className={'relative overflow-hidden group'}>
                <img src={'https://placehold.co/362x139'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
            </div>
            <div className={'p-4'}>
                <p className={'text-start font-semibold text-lg mb-2'}>Service name</p>
                <div className={'flex-col gap-2 text-sm mb-3'}>
                    <p className={'text-start text-gray-600 flex items-center gap-1 mb-2'}>
                        <FaLocationDot className={'text-amber-500'} size={12}/>
                        Location
                    </p>
                    <p className={'text-start text-gray-600'}>Price: ₦2800</p>
                    <p className={'text-start text-gray-600'}>Duration: 2hrs</p>
                </div>
                <Button className={'bg-[#FFDB58] text-white w-full cursor-pointer'} onClick={()=> navigate('service:id')}>Book Service</Button>
            </div>
        </CardContent>
    </Card>


    <Card className={'p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer'}>
        <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
            <div className={'relative overflow-hidden group'}>
                <img src={'https://placehold.co/362x139'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
            </div>
            <div className={'p-4'}>
                <p className={'text-start font-semibold text-lg mb-2'}>Service name</p>
                <div className={'flex-col gap-2 text-sm mb-3'}>
                    <p className={'text-start text-gray-600 flex items-center gap-1 mb-2'}>
                        <FaLocationDot className={'text-amber-500'} size={12}/>
                        Location
                    </p>
                    <p className={'text-start text-gray-600'}>Price: ₦2800</p>
                    <p className={'text-start text-gray-600'}>Duration: 2hrs</p>
                </div>
                <Button className={'bg-[#FFDB58] text-white w-full cursor-pointer'} onClick={()=> navigate('service:id')}>Book Service</Button>
            </div>
        </CardContent>
    </Card>

    <Card className={'p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer'}>
        <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
            <div className={'relative overflow-hidden group'}>
                <img src={'https://placehold.co/362x139'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
            </div>
            <div className={'p-4'}>
                <p className={'text-start font-semibold text-lg mb-2'}>Service name</p>
                <div className={'flex-col gap-2 text-sm mb-3'}>
                    <p className={'text-start text-gray-600 flex items-center gap-1 mb-2'}>
                        <FaLocationDot className={'text-amber-500'} size={12}/>
                        Location
                    </p>
                    <p className={'text-start text-gray-600'}>Price: ₦2800</p>
                    <p className={'text-start text-gray-600'}>Duration: 2hrs</p>
                </div>
                <Button className={'bg-[#FFDB58] text-white w-full cursor-pointer'} onClick={()=> navigate('service:id')}>Book Service</Button>
            </div>
        </CardContent>
    </Card>

    <Card className={'p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer'}>
        <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
            <div className={'relative overflow-hidden group'}>
                <img src={'https://placehold.co/362x139'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
            </div>
            <div className={'p-4'}>
                <p className={'text-start font-semibold text-lg mb-2'}>Service name</p>
                <div className={'flex-col gap-2 text-sm mb-3'}>
                    <p className={'text-start text-gray-600 flex items-center gap-1 mb-2'}>
                        <FaLocationDot className={'text-amber-500'} size={12}/>
                        Location
                    </p>
                    <p className={'text-start text-gray-600'}>Price: ₦2800</p>
                    <p className={'text-start text-gray-600'}>Duration: 2hrs</p>
                </div>
                <Button className={'bg-[#FFDB58] text-white w-full cursor-pointer'} onClick={()=> navigate('service:id')}>Book Service</Button>
            </div>
        </CardContent>
    </Card>

    <Card className={'p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer'}>
        <CardContent className={'p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg'}>
            <div className={'relative overflow-hidden group'}>
                <img src={'https://placehold.co/362x139'} alt={'image'} className={'w-full rounded-t-lg transform group-hover:scale-105 transition-transform duration-300'}/>
                <div className={'absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300'}></div>
            </div>
            <div className={'p-4'}>
                <p className={'text-start font-semibold text-lg mb-2'}>Service name</p>
                <div className={'flex-col gap-2 text-sm mb-3'}>
                    <p className={'text-start text-gray-600 flex items-center gap-1 mb-2'}>
                        <FaLocationDot className={'text-amber-500'} size={12}/>
                        Location
                    </p>
                    <p className={'text-start text-gray-600'}>Price: ₦2800</p>
                    <p className={'text-start text-gray-600'}>Duration: 2hrs</p>
                </div>
                <Button className={'bg-[#FFDB58] text-white w-full cursor-pointer'} onClick={()=> navigate('service:id')}>Book Service</Button>
            </div>
        </CardContent>
    </Card>
</div>
        </div>
    )
}

export default ServicesPage;