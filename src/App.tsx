import {BrowserRouter as Router , Route , Routes} from "react-router-dom";
import SignInPage from "@/pages/auth/sign-in.tsx";
import SignUpPage from "@/pages/auth/sign-up.tsx";
import ForgotPasswordPage from "@/pages/auth/forgot-password.tsx";
import './App.css'
import {Toaster} from "@/components/ui/sonner.tsx";

function App() {

  return (
      <>
          <Toaster/>
   <Router>
       <Routes>
<Route index element={<SignInPage/>}/>
           <Route path={'/sign-up'} element={<SignUpPage/>}/>
           <Route path={'/forgot-password'} element={<ForgotPasswordPage/>}/>

       </Routes>
   </Router>
      </>
  )
}

export default App
