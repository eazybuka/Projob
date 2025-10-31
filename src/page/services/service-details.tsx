import { useState } from 'react';
import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaLocationDot, FaX} from "react-icons/fa6";
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Star, Clock, ChevronDown, ChevronUp, Plus } from 'lucide-react';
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
import {FaCog, FaGift, FaSearch, FaSignOutAlt, FaUniversity, FaUserCircle, FaWallet} from "react-icons/fa";
import {useNavigate} from "react-router-dom";

function ServiceDetailsPage() {
    const [expandedSubService, setExpandedSubService] = useState(null);
    const service = {
        name: "Hairstyle Lists",
        description: "Professional hairstyling services including wigs, weaves, braiding, barbing, and dreadlocks",
        rating: 4.9,
        reviews: 768,
        image: "https://placehold.co/800x400/FF6B6B/white?text=Hairstyle+Services",
        subServices: [
            {
                id: 1,
                name: "Wig revamping and styling",
                description: "Wig revamping and styling for all types of wigs",
                miniSubServices: [
                    { name: "Wig revamping and styling long lengths", price: 10000, duration: "2h" },
                    { name: "Short lengths wigs", price: 7000, duration: "1h 30min" }
                ]
            },
            {
                id: 2,
                name: "Weaves",
                description: "Hairstyles made with human hair or synthetic hair weaves",
                miniSubServices: [
                    { name: "Crochet weave in", desc: "Crochet in weaves human hair or synthetic in any colour", price: 17500, duration: "3h 45min" },
                    { name: "Tape ins", desc: "Tape in weave extensions, human hair or synthetic in any colour", price: 17500, duration: "5h" },
                    { name: "Clip ins", desc: "Clip in weave extensions human hair or synthetic in any colour", price: 10000, duration: "2h 15min" },
                    { name: "Sew ins", desc: "Sew in weave extensions human hair or synthetic in any colour", price: 17500, duration: "5h" },
                    { name: "Ponytail with extensions", desc: "Ponytail with extensions human hair or synthetic in any colour", price: 10000, duration: "2h 45min" }
                ]
            },
            {
                id: 3,
                name: "Braiding with extension",
                description: "Braids and knotless braids with extensions from boho braids, French curls, Fulani braid, Lemonade braids + knotless boho or non boho or sew in/ crochet/French curls",
                miniSubServices: [
                    { name: "Lemonade braids in any color extensions", desc: "Lemonade braids + knotless boho or non boho braids or half sew in or crochet of any colour", price: 15000, duration: "3h 30min" },
                    { name: "Faux locs", desc: "Faux locs in any color loc extensions", price: 15000, duration: "5h" },
                    { name: "Pick and drop", desc: "Pick and drop with any color extension", price: 12500, duration: "3h 30min" },
                    { name: "Ghana weaving", desc: "Ghana weaving in any color extensions", price: 10000, duration: "2h 30min" },
                    { name: "Stitch braids Ghana weaving", desc: "Stitch braids Ghana weaving in any color extensions", price: 12500, duration: "3h" },
                    { name: "Bantu knots", desc: "Bantu knot with boho curls or no boho curls", price: 10000, duration: "2h 30min" },
                    { name: "Half braids/half sew in or crochet", desc: "Half braid or stitch braids/ half sew in or crochet weave or knotless braids boho or no boho", price: 15000, duration: "3h 30min" },
                    { name: "Long Knotless braids or twists 22\" to 30\"", desc: "Boho or non-boho, French curls or non", price: 35000, duration: "3h 45min" },
                    { name: "Short length 10\" to 20\"", desc: "Knotless braids or twists", price: 25000, duration: "2h 45min" },
                    { name: "Small partings", desc: "Additional service", price: 5000, duration: "1h" },
                    { name: "Long Fulani braids or twists 22\" to 30\"", desc: "Boho or non-boho, French curls or non", price: 30000, duration: "3h 15min" },
                    { name: "Short length Fulani", desc: "Fulani braids or twists", price: 20000, duration: "2h 45min" }
                ]
            },
            {
                id: 4,
                name: "Barbing styles",
                description: "Professional haircut services for men",
                miniSubServices: [
                    { name: "Low Cut", price: 2000, duration: "30min" },
                    { name: "Fade Cuts", desc: "Skin Fade, High Fade, Low Fade, Mid Fade, Burst Fade, Drop Fade, Temple Fade", price: 3500, duration: "45min" },
                    { name: "Buzz Cut", price: 1500, duration: "20min" },
                    { name: "Crew Cut", price: 2500, duration: "35min" },
                    { name: "Frohawk", price: 4000, duration: "1h" },
                    { name: "Afro Cut", price: 3000, duration: "45min" },
                    { name: "Taper Cut", price: 3000, duration: "40min" },
                    { name: "Design Cut", price: 5000, duration: "1h 15min" },
                    { name: "Hair Coloring", price: 8000, duration: "1h 30min" }
                ]
            },
            {
                id: 5,
                name: "Dreadlock Styling Services",
                description: "Professional dreadlock styling and maintenance",
                miniSubServices: [
                    { name: "Freeform Dreads", price: 15000, duration: "2h" },
                    { name: "Twist Dreads", price: 18000, duration: "3h" },
                    { name: "Palm Roll Dreads", price: 16000, duration: "2h 30min" },
                    { name: "Interlocked Dreads", price: 20000, duration: "3h 30min" },
                    { name: "Semi-Freeform Dreads", price: 17000, duration: "2h 45min" },
                    { name: "Wick Dreads", price: 22000, duration: "4h" },
                    { name: "Braided Dreads", price: 19000, duration: "3h 15min" },
                    { name: "Dyed Dreads", price: 25000, duration: "4h 30min" },
                    { name: "High Top Dreads", price: 21000, duration: "3h 30min" },
                    { name: "Bantu Knot Dreads", price: 18000, duration: "3h" },
                    { name: "Crinkle Dreads", price: 23000, duration: "4h" }
                ]
            }
        ]
    };

    const toggleSubService = (subServiceId:any) => {
        setExpandedSubService(expandedSubService === subServiceId ? null : subServiceId);
    };

    const navigate = useNavigate()
    return(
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

                <Button
                    className={'bg-[#FFDB58] text-white px-8'}
                    onClick={() => navigate('/services/book-service')}
                >
                    Book service
                </Button>            </div>

            <div className="max-w-5xl mx-auto">
                <Card className="overflow-hidden hover:shadow-2xl transition-all duration-300 border-2 border-amber-200">
                    <CardContent className="p-0">
                        {/* Main Service Header */}
                        <div className="relative overflow-hidden group">
                            <img
                                src={service.image}
                                alt={service.name}
                                className="w-full h-72 md:h-96 object-cover transform group-hover:scale-105 transition-transform duration-500"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent"></div>
                            <div className="absolute bottom-0 left-0 right-0 p-6 md:p-8 text-white">
                                <h1 className="text-3xl md:text-4xl font-bold mb-3">{service.name}</h1>
                                <p className="text-base md:text-lg opacity-90 mb-3">{service.description}</p>
                                <div className="flex items-center gap-2">
                                    <div className="flex items-center gap-1 bg-white/20 backdrop-blur-sm px-3 py-1.5 rounded-full">
                                        <Star className="w-5 h-5 fill-yellow-400 text-yellow-400" />
                                        <span className="font-semibold text-lg">{service.rating}</span>
                                        <span className="text-sm opacity-90">({service.reviews} reviews)</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Sub-services Section */}
                        <div className="p-4 md:p-6 bg-white">
                            <h2 className="text-2xl font-bold text-gray-800 mb-6">Service Categories</h2>

                            <div className="space-y-4">
                                {service.subServices.map((subService) => (
                                    <Card key={subService.id} className="overflow-hidden border-2 border-amber-100 hover:border-amber-300 transition-all duration-300">
                                        <CardContent className="p-0">
                                            {/* Sub-service Header */}
                                            <div
                                                className="p-4 md:p-5 bg-gradient-to-r from-amber-50 to-yellow-50 cursor-pointer hover:from-amber-100 hover:to-yellow-100 transition-all duration-300"
                                                onClick={() => toggleSubService(subService.id)}
                                            >
                                                <div className="flex justify-between items-start gap-4">
                                                    <div className="flex-1">
                                                        <h3 className="text-xl font-bold text-gray-800 mb-2">{subService.name}</h3>
                                                        <p className="text-sm text-gray-600 leading-relaxed">{subService.description}</p>
                                                    </div>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="text-amber-600 hover:text-amber-700 hover:bg-amber-100 shrink-0"
                                                    >
                                                        {expandedSubService === subService.id ? (
                                                            <ChevronUp className="w-5 h-5" />
                                                        ) : (
                                                            <ChevronDown className="w-5 h-5" />
                                                        )}
                                                    </Button>
                                                </div>
                                            </div>

                                            {/* Mini Sub-services Grid */}
                                            {expandedSubService === subService.id && (
                                                <div className="p-4 md:p-5 bg-white grid gap-3 md:gap-4 grid-cols-1 lg:grid-cols-2">
                                                    {subService.miniSubServices.map((miniSub, index) => (
                                                        <Card
                                                            key={index}
                                                            className="overflow-hidden border border-amber-200 hover:border-amber-400 hover:shadow-lg transition-all duration-300"
                                                        >
                                                            <CardContent className="p-4">
                                                                <div className="mb-3">
                                                                    <h4 className="font-semibold text-gray-800 mb-1.5 text-base">
                                                                        {miniSub.name}
                                                                    </h4>
                                                                    {miniSub.desc && (
                                                                        <p className="text-xs text-gray-500 leading-relaxed">{miniSub.desc}</p>
                                                                    )}
                                                                </div>

                                                                <div className="flex flex-wrap items-center gap-2 mb-3">
                                                                    <Badge variant="secondary" className="bg-green-50 text-green-700 border-green-200 text-xs">
                                                                        ₦ {miniSub.price.toLocaleString()}
                                                                    </Badge>
                                                                    <Badge variant="secondary" className="bg-blue-50 text-blue-700 border-blue-200 text-xs">
                                                                        <Clock className="w-3 h-3 mr-1" />
                                                                        {miniSub.duration}
                                                                    </Badge>
                                                                </div>

                                                                <Button
                                                                    className="w-full bg-gradient-to-r from-amber-400 to-yellow-500 hover:from-amber-500 hover:to-yellow-600 text-white font-semibold shadow-md hover:shadow-xl transition-all duration-300 text-sm"
                                                                >
                                                                    <Plus className="w-4 h-4 mr-2" />
                                                                    Add Service
                                                                </Button>
                                                            </CardContent>
                                                        </Card>
                                                    ))}
                                                </div>
                                            )}
                                        </CardContent>
                                    </Card>
                                ))}
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

        </div>
    )
}

export default ServiceDetailsPage;