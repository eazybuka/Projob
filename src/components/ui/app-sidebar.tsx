import {  Home,  LogOut , BriefcaseBusiness , GraduationCap , CalendarDays , CalendarCheck, Wallet , Settings} from "lucide-react"
import { Link, useLocation } from "react-router-dom"
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,

} from "./sidebar"



import {Button} from "./button.tsx";
const items = [
    {
        title: "Home",
        url: "/dashboard",
        icon: Home,
    },
    {
        title: "Service Providers",
        url: "/service-providers",
        icon: BriefcaseBusiness,
    },
    {
        title: "Field Experts",
        url: "/field-experts",
        icon: GraduationCap,
    },
    {
        title: "Events",
        url: "/events",
        icon: CalendarDays,
    },
    {
        title: "Bookings",
        url: "/bookings",
        icon: CalendarCheck,
    },
    {
        title: "Wallet",
        url: "/wallet",
        icon: Wallet,
    },
    {
        title: "Settings",
        url: "/settings",
        icon: Settings,
    },



]

export function AppSidebar() {
    const location = useLocation()


    const isActive = (url: string) => {
        if (url === "/dashboard") {
            return location.pathname === "/dashboard"
        }
        return location.pathname.startsWith(url)
    }


    return (
        <Sidebar collapsible={'icon'} variant={'sidebar'}>
            <SidebarContent>
                <SidebarGroup>
                    <SidebarGroupLabel>Easybuka</SidebarGroupLabel>
                    <SidebarGroupContent>
                        <SidebarMenu>
                            {/* Regular menu items */}
                            {items.map((item) => (
                                <SidebarMenuItem key={item.title}>
                                    <SidebarMenuButton asChild isActive={isActive(item.url)}>
                                        <Link to={item.url}>
                                            <item.icon />
                                            <span>{item.title}</span>
                                        </Link>
                                    </SidebarMenuButton>
                                </SidebarMenuItem>
                            ))}



                        </SidebarMenu>
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>

            <SidebarFooter>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton asChild>
                            <Button className={'flex flex-row gap-1 item-center'} variant={'outline'} ><LogOut  color={'red'}/>
                                <span>Sign Out</span></Button>

                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarFooter>
        </Sidebar>
    )
}