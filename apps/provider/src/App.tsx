import { BrowserRouter as Router, Navigate, Outlet, Route, Routes, Link, useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import {SignInPage} from "@/pages/auth/sign-in.tsx";
import SignUpPage from "@/pages/auth/sign-up.tsx";
import ForgotPasswordPage from "@/pages/auth/forgot-password.tsx";
import './App.css'
import { Toaster } from "@/components/ui/sonner.tsx";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar.tsx";
import { AppSidebar } from "@/components/ui/app-sidebar.tsx";
import {Suspense, useEffect} from "react";
import HomePage from "@/pages/dashboard/home.tsx";
import VerifyPage from "@/pages/dashboard/verify.tsx";
import {
    RiMenuLine,
    RiCloseLine,
    RiMore2Line,
     RiAddLine, RiGraduationCapFill,  RiCalendar2Fill
} from "react-icons/ri";
import { Button } from "@/components/ui/button.tsx";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,

} from "@/components/ui/dropdown-menu.tsx";
import ServiceProviderPage from "@/pages/service-provider/service-provider.tsx";
import SelectServices from "@/pages/service-provider/select-services.tsx";
import UploadWorkProof from "@/pages/service-provider/upload-work-proof.tsx";
import ServiceDetails from "@/pages/service-provider/service-details.tsx";
import FieldExpertPage from "@/pages/field-expert/field-expert.tsx";
import SelectExpertise from "@/pages/field-expert/select-expertise.tsx";
import AddDetailsPage from "@/pages/field-expert/add-details.tsx";
import UploadCoursePage from "@/pages/field-expert/upload-course.tsx";
import EventPage from "@/pages/events/event.tsx";
import AddEvent from "@/pages/events/add-event.tsx";
import AddEventPage2 from "@/pages/events/add-event2.tsx";
import AddEventPage3 from "@/pages/events/add-event3.tsx";
import EventDetails from "@/pages/events/event-details.tsx";
import CheckInGuest from "@/pages/events/check-in-guest.tsx";
import CourseDetailsPage from "@/pages/field-expert/course-details.tsx";
import ConsultationDetailsPage from "@/pages/field-expert/consultation-details.tsx";
import ConsultationDetails from "@/pages/bookings/consultation-details.tsx";
import BookingsPage from "@/pages/bookings/bookings.tsx";
import BookingDetailsPage from "@/pages/bookings/booking-details.tsx";
import CourseDetails from "@/pages/bookings/course-details.tsx";
import GradeCandidatePage from "@/pages/bookings/grade-candidate.tsx";
import MessageClientPage from "@/pages/bookings/message-client.tsx";
import ConsultationCallPage from "@/pages/bookings/consultation-call.tsx";
import AllConsultationsPage from "@/pages/field-expert/consultations.tsx";
import MessagesInboxPage from "@/pages/messages/inbox.tsx";
import NotificationsPage from "@/pages/notifications/notifications.tsx";
import ServicesCourse from "@/pages/field-expert/services-course.tsx";
import CreateConsultation from "@/pages/field-expert/create-consultation.tsx";
import CreateTicket from "@/pages/events/create-ticket.tsx";
import { EventCreationProvider } from "@/context/event-creation-context.tsx";
import EditEventPage from "@/pages/events/edit-event1.tsx";
import EditEventPage2 from "@/pages/events/edit-event2.tsx";
import EditEventPage3 from "@/pages/events/edit-event3.tsx";
import EditConsultation from "@/pages/field-expert/edit-consultation.tsx";
import WalletPage from "@/pages/wallet/wallet.tsx";
import MoveFundsPage from "@/pages/wallet/move-funds.tsx";
import WithdrawFundsPage from "@/pages/wallet/withdraw-funds.tsx";
import TopUpPage from "@/pages/wallet/top-up.tsx";
import PaymentCallback from "@/pages/payment/payment-callback.tsx";
import SettingsPage from "@/pages/settings/setings.tsx";
import {useAuth} from "@/context/auth-context.tsx";
import ProtectedRoute from "@/components/protected-route.tsx";
import PublicRoute from "@/components/public-route.tsx";
import {requestNotificationPermission , listenToForegroundMessages} from "@/services/fcmServices.ts";
import { useProviderBadges } from "@/hooks/use-provider-badges.tsx";
function DashboardHeader() {

    const { user } = useAuth();
    const { notificationsCount } = useProviderBadges();
    const navigate = useNavigate();

    useEffect(() => {
        if (user?.uid) {
            // Request notification permission and get FCM token
            requestNotificationPermission(user.uid);

            // Listen for foreground messages
            listenToForegroundMessages(navigate);
        }
    }, [user]);

    const { open, toggleSidebar, isMobile } = useSidebar();
    const isActuallyOpen = isMobile ? false : open;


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
        <header className=" fixed  top-0 right-0 left-0 z-40 w-full border-b bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/60 shadow-sm">
            <div className={`flex h-14 items-center justify-between ${isMobile ?'px-4':'px-2' }`}>
                {/* Left side - Hamburger Menu */}
                <div className="flex items-center">
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={toggleSidebar}
                        className={`
                            h-9 w-9 rounded-lg transition-all duration-300 ease-in-out
                            ${isActuallyOpen
                            ? 'hover:bg-red-50 text-red-600'
                            : 'hover:bg-gray-100 text-gray-700'
                        }
                        `}
                        aria-label={isActuallyOpen ? "Close sidebar" : "Open sidebar"}
                    >
                        <div className="relative w-5 h-5 overflow-hidden">
                            <RiMenuLine
                                className={`
                                    absolute inset-0 w-5 h-5 
                                    transition-all duration-300 ease-in-out
                                    ${isActuallyOpen
                                    ? 'opacity-0 rotate-90 scale-75 translate-x-2'
                                    : 'opacity-100 rotate-0 scale-100 translate-x-0'
                                }
                                `}
                            />
                            <RiCloseLine
                                className={`
                                    absolute inset-0 w-5 h-5 
                                    transition-all duration-300 ease-in-out
                                    ${isActuallyOpen
                                    ? 'opacity-100 rotate-0 scale-100 translate-x-0'
                                    : 'opacity-0 -rotate-90 scale-75 -translate-x-2'
                                }
                                `}
                            />
                        </div>
                    </Button>

                    {/* App Title/Logo - hidden on mobile */}
                    <h1 className="ml-3 text-lg font-semibold text-gray-800 hidden sm:block">
                        EasyBuka
                    </h1>
                </div>

                {/* Right side - notification bell + (mobile) quick-actions menu */}
                <div className="flex items-center gap-1">
                    <Link to="/notifications" className="relative" aria-label="Notifications">
                        <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg text-gray-700 hover:bg-gray-100">
                            <Bell className="w-5 h-5" />
                        </Button>
                        {notificationsCount > 0 && (
                            <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-semibold flex items-center justify-center">
                                {notificationsCount > 9 ? "9+" : notificationsCount}
                            </span>
                        )}
                    </Link>
                    {isMobile && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>

                                    <RiMore2Line className="text-gray-700 " size={20} />

                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-56">
                                {/*<DropdownMenuLabel>My Account</DropdownMenuLabel>*/}


                                <DropdownMenuItem onClick={handleSettingsClick}>
                                    <RiAddLine className="mr-2 h-4 w-4" />
                                    <span>Add Service</span>
                                </DropdownMenuItem>

                                <DropdownMenuSeparator />

                                <DropdownMenuItem onClick={handleNotificationsClick}>
                                    <RiGraduationCapFill className="mr-2 h-4 w-4" />
                                    <span>Be a Field Expert</span>
                                </DropdownMenuItem>

                                <DropdownMenuSeparator />

                                <DropdownMenuItem onClick={handleThemeToggle}>
                                    <RiCalendar2Fill className="mr-2 h-4 w-4" />
                                    <span>Host an Event</span>
                                </DropdownMenuItem>



                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </div>

            </div>
        </header>
    );
}

function DashboardLayout() {
    return (
        <SidebarProvider defaultOpen={false}>
            <AppSidebar />

            <div className="relative w-full min-h-screen">
                <DashboardHeader />
                <main className=" w-full mt-20">
                    <div className="w-full">

                        <Outlet />
                    </div>
                </main>
            </div>
        </SidebarProvider>
    );
}

function AuthLayout() {
    return (
        <div className="auth-layout">
            <Outlet />
        </div>
    );
}

function App() {
    return (
        <>
            <Toaster />
            <Suspense fallback={
                <div className="flex h-screen justify-center items-center">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"></div>
                </div>
            }>
                <Router>
                    <Routes>
                        {/* Auth routes — a signed-in provider is sent to the app instead */}
                        <Route element={<PublicRoute />}>
                            <Route path={'/'} element={<AuthLayout />}>
                                <Route index element={<SignInPage />} />
                                <Route path={'/sign-up'} element={<SignUpPage />} />
                                <Route path={'/forgot-password'} element={<ForgotPasswordPage />} />
                            </Route>
                        </Route>

                        {/* ================================================================
                            Everything below requires an authenticated Firebase user.
                            Unauthenticated visitors are redirected to "/" (sign-in) with
                            the page they wanted preserved in state.from.
                           ================================================================ */}
                        <Route element={<ProtectedRoute />}>

                        <Route path={'/dashboard'} element={<DashboardLayout />}>
                            <Route index element={<HomePage />} />
                            <Route path={'verify'} element={<VerifyPage />} />
                        </Route>

                        <Route path={'/service-provider'} element={<DashboardLayout />}>
                            <Route index element={<ServiceProviderPage />} />
                            <Route path={'/service-provider/service-verification'}>
                                <Route path={'/service-provider/service-verification/select-services'} element={<SelectServices/>}/>
                                <Route path={'/service-provider/service-verification/upload-work-proof'} element={<UploadWorkProof/>}/>

                            </Route>

                            <Route path={'/service-provider/service-details'} element={<ServiceDetails/>} />

                        </Route>



                        {/*field expert*/}
                        <Route path={'/field-experts'} element={<DashboardLayout />}>
                            <Route index element={<FieldExpertPage />} />
                            <Route path={'/field-experts/consultations'} element={<AllConsultationsPage />}/>
                            <Route path={'/field-experts/service-verification'}>
                                <Route index element={<SelectExpertise/>}/>
                                <Route path={'/field-experts/service-verification/add-details'} element={<AddDetailsPage/>}/>
                                <Route path={'/field-experts/service-verification/upload-course'} element={<UploadCoursePage/>}/>


                            </Route>
                            <Route path={'/field-experts/course-details/:id'} element={<CourseDetailsPage />}/>
                            <Route path={'/field-experts/consultation-details/:id'} element={<ConsultationDetailsPage />}/>
                            <Route path={'/field-experts/service-course'} element={<ServicesCourse />}/>
                            <Route path={'/field-experts/courses'} element={<ServicesCourse />}/>
                            <Route path={'/field-experts/upload-course'} element={<UploadCoursePage />}/>
                            <Route path={'/field-experts/create-consultation'} element={<CreateConsultation />}/>
                            <Route path={'/field-experts/edit-consultation'} element={<EditConsultation />}/>
                            <Route path={'/field-experts/grade-candidate'} element={<GradeCandidatePage />}/>

                        </Route>





                        {/*events*/}
                        <Route path={'/events'} element={<EventCreationProvider><DashboardLayout /></EventCreationProvider>}>
                            <Route index element={<EventPage />} />

                            <Route path={'/events/add-event'}>
                                <Route index element={<AddEvent />}/>
                                <Route path={'/events/add-event/step-2'} element={<AddEventPage2 />}/>
                                <Route path={'/events/add-event/step-3'} element={<AddEventPage3 />}/>
                            </Route>

                            <Route path={'/events/event-details/:id'} element={<EventDetails />}/>
                            <Route path={'/events/check-in-guest'} element={<CheckInGuest />}/>
                            <Route path={'/events/check-in-guest/:id'} element={<CheckInGuest />}/>
                            <Route path={'/events/create-ticket'} element={<CreateTicket />}/>


                            <Route path={'/events/edit-event'}>
                                <Route index element={<EditEventPage />}/>
                                <Route path={'/events/edit-event/step-2'} element={<EditEventPage2/>}/>
                                <Route path={'/events/edit-event/step-3'} element={<EditEventPage3 />}/>
                            </Route>

                        </Route>



                        {/*bookings route*/}
                        <Route path={'/bookings'} element={<DashboardLayout />}>
                            <Route index element={<BookingsPage/>}/>
                            <Route path={'services/:id'} element={<BookingDetailsPage/>}/>
                            <Route path={'consultations/:id'} element={<ConsultationDetails/>}/>
                            <Route path={'course/:id'} element={<CourseDetails/>}/>
                            <Route path={'grade-candidate'} element={<GradeCandidatePage/>}/>
                            <Route path={'message-client'} element={<MessageClientPage/>}/>
                            <Route path={'consultation-call'} element={<ConsultationCallPage/>}/>
                        </Route>

                        {/*messages inbox route*/}
                        <Route path={'/messages'} element={<DashboardLayout />}>
                            <Route index element={<MessagesInboxPage/>}/>
                        </Route>

                        {/*notifications route*/}
                        <Route path={'/notifications'} element={<DashboardLayout />}>
                            <Route index element={<NotificationsPage/>}/>
                        </Route>








                        {/*wallet route*/}
                        <Route path={'/wallet'} element={<DashboardLayout />}>
                            <Route index element={<WalletPage/>}/>
                            <Route path={'move-funds'} element={<MoveFundsPage/>}/>
                            <Route path={'withdraw-funds'} element={<WithdrawFundsPage/>}/>
                            <Route path={'topup-wallet'} element={<TopUpPage/>}/>

                        </Route>


                        {/*settings*/}
                        <Route path={'/settings'} element={<DashboardLayout />}>
                            <Route index element={<SettingsPage/>}/>
                        </Route>

                        {/* payment callback for wallet topup */}
                        <Route path={'/payment/callback'} element={<PaymentCallback />} />

                        </Route>{/* ← end of protected routes */}

                        {/* Unknown routes → back to sign-in */}
                        <Route path={'*'} element={<Navigate to="/" replace />} />
                    </Routes>
                </Router>
            </Suspense>
        </>
    )
}

export default App