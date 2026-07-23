import {  Home,  LogOut , BriefcaseBusiness , GraduationCap , CalendarDays , Wallet , Book} from "lucide-react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { useState } from "react"
import { toast } from "sonner"
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent, SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar
} from "./sidebar"

import { useAuth } from "@/context/auth-context.tsx";
import {Button} from "./button.tsx";
const items = [
    {
        title: "Home",
        url: "/dashboard",
        icon: Home,
    },
    {
        title: "Services",
        url: "/services",
        icon: BriefcaseBusiness,
    },
    {
        title: "Field Experts",
        url: "/field-experts",
        icon: GraduationCap,
    },
    {
        title: "Courses",
        url: "/courses",
        icon: Book,
    },
    {
        title: "Events",
        url: "/events",
        icon: CalendarDays,
    },

    {
        title: "Order",
        url: "/order",
        icon: Wallet,
    },




]

export function AppSidebar() {
    const location = useLocation()
    const navigate = useNavigate()
    const { signOut } = useAuth()
    const { isMobile } = useSidebar()
    const [signingOut, setSigningOut] = useState(false)

    const isActive = (url: string) => {
        if (url === "/dashboard") {
            return location.pathname === "/dashboard"
        }
        return location.pathname.startsWith(url)
    }

    const handleSignOut = async () => {
        try {
            setSigningOut(true)
            await signOut()
            toast.success("Signed out")
            // The ProtectedRoute guard will also bounce to "/" once auth clears,
            // but navigate explicitly so it's immediate.
            navigate("/", { replace: true })
        } catch (e: any) {
            console.error("Error signing out:", e)
            toast.error(e?.message || "Failed to sign out. Please try again.")
        } finally {
            setSigningOut(false)
        }
    }


    return (
        <Sidebar collapsible={'icon'}   className={'pt-15'}>
        <SidebarContent>
            <SidebarGroup>
                <SidebarGroupContent>
                    {
                        isMobile &&(
            <SidebarGroupLabel>EasyBuka</SidebarGroupLabel>
        )
}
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
    <Button
        className={'flex flex-row gap-1 item-center'}
        variant={'outline'}
        onClick={handleSignOut}
        disabled={signingOut}
    ><LogOut  color={'red'}/>
    <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span></Button>

    </SidebarMenuButton>
    </SidebarMenuItem>
    </SidebarMenu>
    </SidebarFooter>
    </Sidebar>
)
}