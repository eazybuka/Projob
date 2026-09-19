// import Logo from "../assets/logo.png";
import { Outlet } from "react-router-dom";

const AuthLayout = () => {
    return (
        <div className="min-h-screen px-5 authLinePattern bg-primary_b_dark flex items-center justify-center">
            <div className="w-full md:max-w-[32.125rem]">
                {/* logo */}
                {/* <img
                    src={Logo}
                    className="w-[9.25rem] md:w-[11.125rem] block mx-auto mb-8 "
                    alt="prop"
                /> */}

                {/* form section */}

                <Outlet />
            </div>
        </div>
    );
};

export default AuthLayout;
