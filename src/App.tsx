import {BrowserRouter as Router, Outlet, Route, Routes} from "react-router-dom";
import SignInPage from "@/pages/auth/sign-in.tsx";
import SignUpPage from "@/pages/auth/sign-up.tsx";
import ForgotPasswordPage from "@/pages/auth/forgot-password.tsx";
import './App.css'
import {Toaster} from "@/components/ui/sonner.tsx";
import {SidebarProvider, SidebarTrigger} from "@/components/ui/sidebar.tsx";
import {AppSidebar} from "@/components/ui/app-sidebar.tsx";
import {Suspense} from "react";
import HomePage from "@/pages/dashboard/home.tsx";
import VerifyPage from "@/pages/dashboard/verify.tsx";
function DashboardLayout() {



    return (
        <SidebarProvider
            // defaultOpen={defaultOpen}
            // onOpenChange={handleOpenChange}
        >
            <AppSidebar />
            <SidebarTrigger />

            <main className={'mt-8 w-full'} >
                <div >
                    <Outlet />
                </div>
            </main>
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
