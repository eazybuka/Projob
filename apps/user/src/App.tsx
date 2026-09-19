import './App.css'
import {useEffect} from "react";
import { BrowserRouter as Router, Outlet, Route, Routes, Navigate, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import ProtectedRoute from "@/components/protected-route.tsx";
import PublicRoute from "@/components/public-route.tsx";
import SignIn from "@/page/auth/sign-in.tsx";
import SignUp from "@/page/auth/sign-up.tsx";
import ForgotPassword from "@/page/auth/forgot-password.tsx";
import { Toaster } from "@/components/ui/sonner.tsx";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar.tsx";
import { AppSidebar } from "@/components/ui/app-sidebar.tsx";
import { lazy, Suspense } from "react";
import { FaUserCircle, FaWallet, FaUniversity, FaCog, FaGift, FaSignOutAlt} from "react-icons/fa";
import {
    RiMenuLine,
    RiCloseLine,
    RiMore2Line,
} from "react-icons/ri";
import { Button } from "@/components/ui/button.tsx";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,

} from "@/components/ui/dropdown-menu.tsx";
import HomePage from "@/page/dashboard/home.tsx";
import Services from "@/page/services/services.tsx";
import ServiceDetails from "@/page/services/service-details.tsx";
import BookServicePage from "@/page/services/book-service.tsx";
import PaymentSummary from "@/page/services/payment-summary.tsx";
import ServiceMatchResult from "@/page/services/service-match-result.tsx";
import EventPage from "@/page/event/event.tsx";
import EventDetailsPage from "@/page/event/event-details.tsx";
import EventCheckoutPage from "@/page/event/event-checkout.tsx";
import EventDetailPage from "@/page/order/event-details.tsx";
import FieldExpertPage from "@/page/field-expert/field-expert.tsx";
import FieldExpertDetails from "@/page/field-expert/field-expert-details.tsx";
import BookConsultationPage from "@/page/field-expert/book-consultation.tsx";
import MessageExpert from "@/page/field-expert/message-expert.tsx";
// Lazy — pulls in the heavy Stream Video SDK only when a call actually starts,
// keeping it out of the main bundle (and the PWA precache).
const ConsultationCall = lazy(() => import("@/page/field-expert/consultation-call.tsx"));
import OrderPage from "@/page/order/order.tsx";
import OrderDetailsPage from "@/page/order/order-details.tsx";
import ConsultationDetails from "@/page/order/consultation details.tsx";
import CoursesPage from "@/page/courses/courses.tsx";
import CourseDetailsPage from "@/page/courses/course-details.tsx";
import CoursePlayerPage from "@/page/courses/course-player.tsx";
import CourseExamPage from "@/page/courses/course-exam.tsx";
import ExamResultPage from "@/page/courses/exam-result.tsx";
import CertificateViewPage from "@/page/courses/certificate-view.tsx";
import { requestNotificationPermission, listenToForegroundMessages } from '@/services/fcmServices.ts';
import { useAuth } from '@/context/auth-context';
import PaymentCallback from "@/payment/payment.tsx";
import ConsultationMatchResult from "@/page/field-expert/consultation-match-result.tsx";

function DashboardHeader() {
    const { user, signOut } = useAuth();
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

    const handleSignOut = async () => {
        try {
            await signOut();
            toast.success("Signed out");
            navigate("/", { replace: true });
        } catch (e: any) {
            console.error("Error signing out:", e);
            toast.error(e?.message || "Failed to sign out. Please try again.");
        }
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

                {/* Right side - Three dots dropdown */}
                {
                    isMobile && (<div className="flex items-center">
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild className={'cursor-pointer'}>
                                <RiMore2Line className="text-gray-700 " size={20} />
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

                                <DropdownMenuItem onClick={handleSignOut}>
                                    <FaSignOutAlt className="mr-2 h-4 w-4" />
                                    <span>Logout</span>
                                </DropdownMenuItem>

                            </DropdownMenuContent>
                        </DropdownMenu>




                    </div>)
                }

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
                        {/* Public auth routes — a signed-in user is sent to the app instead */}
                        <Route element={<PublicRoute />}>
                            <Route path={'/'} element={<AuthLayout />}>
                                <Route index element={<SignIn />} />
                                <Route path={'/sign-up'} element={<SignUp />} />
                                <Route path={'/forgot-password'} element={<ForgotPassword />} />
                            </Route>
                        </Route>


                        {/* Protected routes — require an authenticated Firebase user */}
                        <Route element={<ProtectedRoute />}>
                            <Route path={'/dashboard'} element={<DashboardLayout />}>
                                <Route index element={<HomePage/>} />
                            </Route>


                            <Route path={'/services'} element={<DashboardLayout />}>
                                <Route index element={<Services/>} />
                                <Route path={'book-service'} element={<BookServicePage/>}/>
                                <Route path={'payment-summary'} element={<PaymentSummary/>}/>
                                <Route path={'match-result/:id'} element={<ServiceMatchResult/>}/>
                                <Route path={'service/:id'} element={<ServiceDetails/>}/>
                            </Route>


                            <Route path={'/events'} element={<DashboardLayout />}>
                                <Route index element={<EventPage/>} />
                                <Route path={':id'} element={<EventDetailsPage/>}/>
                                <Route path={'checkout/:id'} element={<EventCheckoutPage/>}/>
                            </Route>


                            <Route path= {'/payment/callback'} element={<DashboardLayout />}>
                                <Route index element={<PaymentCallback/>} />
                            </Route>


                            <Route path={'/field-experts'} element={<DashboardLayout />}>
                                <Route index element={<FieldExpertPage/>} />
                                <Route path={':id'} element={<FieldExpertDetails/>}/>
                                <Route path={'book-consultation'} element={<BookConsultationPage/>}/>
                                <Route path={'message-expert'} element={<MessageExpert/>}/>
                                <Route path={'match-result/:id'} element={<ConsultationMatchResult/>}/>
                            </Route>

                            {/* Bare full-screen route (no DashboardLayout chrome) so the
                                Stream video call renders edge-to-edge like the provider app. */}
                            <Route path={'/field-experts/consultation-call'} element={<ConsultationCall/>}/>


                            <Route path={'/order'} element={<DashboardLayout />}>
                                <Route index element={<OrderPage/>} />
                                <Route path={':id'} element={<OrderDetailsPage/>}/>
                                <Route path={'event/:id'} element={<EventDetailPage/>}/>
                                <Route path={'consultation/:id'} element={<ConsultationDetails/>}/>
                            </Route>


                            <Route path={'/courses'} element={<DashboardLayout />}>
                                <Route index element={<CoursesPage/>} />
                                <Route path={':id'} element={<CourseDetailsPage/>}/>
                            </Route>

                            {/* Full-bleed course classroom, exam & certificate routes */}
                            <Route path={'/courses/:id/learn'} element={<CoursePlayerPage />} />
                            <Route path={'/courses/:id/exam'} element={<CourseExamPage />} />
                            <Route path={'/courses/:id/exam/result'} element={<ExamResultPage />} />
                            <Route path={'/courses/:id/certificate'} element={<CertificateViewPage />} />
                            <Route path={'/verify-certificate/:id'} element={<CertificateViewPage />} />
                        </Route>

                        {/* Public verification fallback */}
                        <Route path={'/verify-certificate/:id'} element={<CertificateViewPage />} />

                        {/* Unknown routes → back to sign-in */}
                        <Route path={'*'} element={<Navigate to="/" replace />} />

                    </Routes>
                </Router>
            </Suspense>
        </>
    )
}

export default App