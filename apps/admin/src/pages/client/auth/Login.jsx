import { useNavigate } from "react-router-dom";
import AuthHeader from "../../../components/common/AuthHeader";
import { useAuthContext } from "../../../context/ContextExport";
import { useState } from "react";
import toast from "react-hot-toast";
import { FaEye, FaEyeSlash } from "react-icons/fa";
import CustomButton from "../../../components/common/CustomButton";

const Login = () => {

    const navigate = useNavigate();
    const { signIn } = useAuthContext();
    const [email, setEmail] = useState("");
    const [show, setShow] = useState(false);
    const [password, setPassword] = useState("");
    const [isLaoding, setIsLaoding] = useState(false);

    const handleSignIn = async (e) => {
        e.preventDefault();
        try {
            setIsLaoding(true);
            await signIn(email, password);
            toast.success("Sign-in successful!");
            navigate("/");
        } catch (err) {
            toast.error(err.message);
        } finally {
            setIsLaoding(false);
        }
    };





    return (
        <div className="mt-10 sm:mx-auto sm:w-full sm:max-w-sm">
            <AuthHeader title={"Welcome back "} des={"Login to continue"}>
                <form onSubmit={handleSignIn} className="space-y-6">
                    <div>
                        <label
                            htmlFor="email"
                            className="block text-sm/6 font-medium text-gray-900"
                        >
                            Email address
                        </label>
                        <div className="mt-2">
                            <input
                                id="email"
                                name="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                type="email"
                                required
                                autoComplete="email"
                                className="block w-full rounded-md bg-white px-3 py-1.5 text-base text-gray-900 outline outline-1 -outline-offset-1 outline-gray-300 placeholder:text-gray-400 focus:outline focus:outline-2 focus:-outline-offset-2 focus:outline-indigo-600 sm:text-sm/6"
                            />
                        </div>
                    </div>

                    <div>
                        <div className="flex items-center justify-between">
                            <label
                                htmlFor="password"
                                className="block text-sm/6 font-medium text-gray-900"
                            >
                                Password
                            </label>
                        </div>
                        <div className="mt-2 relative">
                            <input
                                id="password"
                                name="password"
                                type={show ? "text" : "password"}
                                required
                                autoComplete="current-password"
                                className="input"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                            />
                            <button
                                type="button"
                                onClick={() => setShow(!show)}
                                className="absolute top-1/2 -translate-y-1/2 right-4 "
                            >
                                {show ? (
                                    <FaEyeSlash className="" />
                                ) : (
                                    <FaEye className="" />
                                )}
                            </button>
                        </div>
                    </div>

                    <div>
                        <CustomButton
                            showAnimation={isLaoding}
                            disabled={isLaoding}
                            animationColor={"text-white"}

                            type="submit"
                            className="flex w-full justify-center rounded-md bg-indigo-600 px-3 py-1.5 text-sm/6 font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                        >
                            Sign in
                        </CustomButton>
                    </div>
                </form>
            </AuthHeader>
        </div>
    );
};

export default Login;
