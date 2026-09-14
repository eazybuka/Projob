import {  Home,  LogOut , BriefcaseBusiness , GraduationCap , CalendarDays , CalendarCheck, Wallet , Settings, MessageSquare, Bell} from "lucide-react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { useState } from "react"
import { toast } from "sonner"
import { useAuth } from "@/context/auth-context.tsx"
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent, SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar
} from "./sidebar"



import {Button} from "./button.tsx";
import { useProviderBadges } from "@/hooks/use-provider-badges.tsx";
const items = [
    {
        title: "Home",
        url: "/dashboard",
        icon: Home,
    },
    {
        title: "Service Providers",
        url: "/service-provider",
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
        title: "Messages",
        url: "/messages",
        icon: MessageSquare,
    },
    {
        title: "Notifications",
        url: "/notifications",
        icon: Bell,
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
    const navigate = useNavigate()
    const { signOut } = useAuth()
    const [signingOut, setSigningOut] = useState(false)
  const{isMobile}= useSidebar()
    const { messagesCount, notificationsCount } = useProviderBadges()

    const handleSignOut = async () => {
        if (signingOut) return
        setSigningOut(true)
        try {
            await signOut()
            // Send the provider back to the sign-in screen and drop the app
            // history so the back button can't re-enter a protected page.
            navigate("/", { replace: true })
        } catch (error) {
            console.error("Error signing out:", error)
            toast.error("Could not sign out. Please try again.")
            setSigningOut(false)
        }
    }

    // Live unread-style counts per nav destination.
    const badgeFor = (url: string) => {
        if (url === "/messages") return messagesCount
        if (url === "/notifications") return notificationsCount
        return 0
    }

    const isActive = (url: string) => {
        if (url === "/dashboard") {
            return location.pathname === "/dashboard"
        }
        return location.pathname.startsWith(url)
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
                            {items.map((item) => {
                                const count = badgeFor(item.url)
                                return (
                                    <SidebarMenuItem key={item.title}>
                                        <SidebarMenuButton asChild isActive={isActive(item.url)}>
                                            <Link to={item.url}>
                                                <item.icon />
                                                <span>{item.title}</span>
                                            </Link>
                                        </SidebarMenuButton>
                                        {count > 0 && (
                                            <SidebarMenuBadge className="bg-red-500 text-white">
                                                {count > 9 ? "9+" : count}
                                            </SidebarMenuBadge>
                                        )}
                                    </SidebarMenuItem>
                                )
                            })}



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
                                <span>{signingOut ? 'Signing out…' : 'Sign Out'}</span></Button>

                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarFooter>
        </Sidebar>
    )
}