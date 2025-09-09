import {BrowserRouter as Router, Outlet, Route, Routes} from "react-router-dom";
import SignInPage from "@/pages/auth/sign-in.tsx";
import SignUpPage from "@/pages/auth/sign-up.tsx";
import ForgotPasswordPage from "@/pages/auth/forgot-password.tsx";
import './App.css'
import {Toaster} from "@/components/ui/sonner.tsx";
import {SidebarProvider, useSidebar } from "@/components/ui/sidebar.tsx";
import {AppSidebar} from "@/components/ui/app-sidebar.tsx";
import {Suspense} from "react";
import HomePage from "@/pages/dashboard/home.tsx";
import VerifyPage from "@/pages/dashboard/verify.tsx";
import {
    RiMenuLine,
    RiCloseLine,
} from "react-icons/ri";
import {Button} from "@/components/ui/button.tsx";


function DashboardLayout() {

    function CustomSidebarTrigger() {
        const { open, toggleSidebar, isMobile } = useSidebar();


        const isActuallyOpen = isMobile ? false : open;

        return (
            <Button
                variant="ghost"
                size="icon"
                onClick={toggleSidebar}
                className={`
                 ${isMobile ?'fixed left-10':'absolute left-2'}  top-2  z-100 h-10 w-10 rounded-lg border shadow-sm
                transition-all duration-300 ease-in-out
                ${isActuallyOpen
                    ? 'bg-white hover:bg-red-50 border-red-200 text-red-600'
                    : 'bg-white hover:bg-gray-50 border-gray-200 text-gray-700'
                }
                hover:shadow-md active:scale-95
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
        );
    }

    return (
        <SidebarProvider defaultOpen={false}>
            <AppSidebar />

            <div className="relative w-full">
                <CustomSidebarTrigger/>

                <main className="pt-12 px-3 w-full">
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
            <Toaster/>
            <Suspense fallback={
                <div className="flex h-screen justify-center items-center">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"></div>
                </div>
            }>
                <Router>
                    <Routes>
                        <Route path={'/'} element={<AuthLayout/>}>
                            <Route index element={<SignInPage/>}/>
                            <Route path={'/sign-up'} element={<SignUpPage/>}/>
                            <Route path={'/forgot-password'} element={<ForgotPasswordPage/>}/>
                        </Route>

                        {/*dashboard layout*/}

                        <Route path={'/dashboard'} element={<DashboardLayout/>}>
                            <Route index element={<HomePage/>}/>
                            <Route path={'/dashboard/verify'} element={<VerifyPage/>}/>
                        </Route>

                    </Routes>
                </Router>
            </Suspense>
        </>
    )
}

export default App