import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthContext } from "../../../context/ContextExport";
import toast from "react-hot-toast";
import { Mail, Lock, Eye, EyeOff, ArrowRight, Loader2, KeyRound } from "lucide-react";

const Login = () => {
    const navigate = useNavigate();
    const { signIn } = useAuthContext();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState("");

    const handleSignIn = async (e) => {
        e.preventDefault();
        setErrorMessage("");

        if (!email.trim() || !password) {
            toast.error("Please enter both email and password");
            return;
        }

        try {
            setIsLoading(true);
            await signIn(email.trim(), password);
            toast.success("Welcome back! Redirecting to Dashboard...");
            navigate("/");
        } catch (err) {
            console.error("Admin sign-in error:", err);
            const msg = err.message || "Failed to sign in. Please verify your credentials.";
            setErrorMessage(msg);
            toast.error(msg);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="w-full bg-white rounded-3xl shadow-2xl p-6 sm:p-8 border border-slate-100 text-gray-900 space-y-6">
            <div className="space-y-1">
                <div className="flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-amber-500" />
                    <h2 className="text-xl sm:text-2xl font-black text-gray-950 tracking-tight">
                        Admin Sign In
                    </h2>
                </div>
                <p className="text-xs text-gray-500">
                    Enter your administrative email and password to access the EazyBuka dashboard.
                </p>
            </div>

            {errorMessage && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200/80 text-rose-700 text-xs font-semibold">
                    {errorMessage}
                </div>
            )}

            <form onSubmit={handleSignIn} className="space-y-4">
                {/* Email Address */}
                <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 block">
                        Admin Email Address
                    </label>
                    <div className="relative">
                        <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            id="email"
                            type="email"
                            required
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="eazybuka@gmail.com"
                            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-hidden focus:ring-2 focus:ring-amber-400/30 focus:border-amber-400 transition-all font-medium"
                        />
                    </div>
                </div>

                {/* Password */}
                <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-gray-700 block">
                            Password
                        </label>
                    </div>
                    <div className="relative">
                        <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            id="password"
                            type={showPassword ? "text" : "password"}
                            required
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••••••••"
                            className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 placeholder:text-gray-400 focus:outline-hidden focus:ring-2 focus:ring-amber-400/30 focus:border-amber-400 transition-all font-medium"
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1 cursor-pointer transition-colors"
                        >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                    </div>
                </div>

                {/* Submit Button */}
                <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-11 rounded-xl bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs shadow-md shadow-amber-500/10 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mt-2"
                >
                    {isLoading ? (
                        <>
                            <Loader2 className="w-4 h-4 animate-spin text-gray-950" />
                            <span>Authenticating...</span>
                        </>
                    ) : (
                        <>
                            <span>Sign In to Dashboard</span>
                            <ArrowRight className="w-4 h-4" />
                        </>
                    )}
                </button>
            </form>
        </div>
    );
};

export default Login;
