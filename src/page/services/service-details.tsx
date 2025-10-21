import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaX} from "react-icons/fa6";
import {FaCog, FaGift, FaSearch, FaSignOutAlt, FaUniversity, FaUserCircle, FaWallet} from "react-icons/fa";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem, DropdownMenuSeparator,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu.tsx";

import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
function ServiceDetailsPage() {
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

            <div className={'py-3 flex items-center justify-between'}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/services">Service</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Service name</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>

                <Button className={'bg-[#FFDB58] text-white px-8'}>Book service</Button>
            </div>

            <div className={'py-6'}>
               <Card className={'p-0 lg:w-[40%] w-full'}>
                   <CardContent className={'p-0'}>
                       <div>
                           <img src={'https://placehold.co/534x166'} alt={'img'} className={'w-full'}/>
                       </div>

                       <div className={'flex flex-col items-start gap-4 p-4'}>
                           <p className={'text-lg'}>Service Name</p>
                           <p>Ratings (4.9)</p>
                           <p>Service Provider Name</p>
                           <p>Duration: 3 hrs</p>
                          <div className={'text-start text-sm'}>
                              <p>About the Service</p>
                              <p>Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium doloremque laudantium, totam rem aperiam, eaque ipsa quae ab illo inventore veritatis et quasi architecto beatae vitae dicta sunt explicabo.</p>
                          </div>

                       </div>
                   </CardContent>
               </Card> 
            </div>
        </div>
    )
}

export default ServiceDetailsPage;