import React from "react";
import { Link } from "react-router-dom";
import { ShieldAlert, ArrowLeft } from "lucide-react";

const Register = () => {
    return (
        <div className="w-full bg-white rounded-3xl shadow-2xl p-6 sm:p-8 border border-slate-100 text-gray-900 space-y-5 text-center">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
            </div>

            <div className="space-y-1.5">
                <h2 className="text-xl font-black text-gray-950">
                    Restricted Registration
                </h2>
                <p className="text-xs text-gray-500 max-w-sm mx-auto leading-relaxed">
                    Administrative accounts cannot be self-registered. If you are an authorized team member, please contact your Super Admin to provision your credentials.
                </p>
            </div>

            <div className="pt-2">
                <Link
                    to="/auth/login"
                    className="inline-flex items-center justify-center gap-2 w-full h-11 rounded-xl bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs shadow-md shadow-amber-500/10 transition-all cursor-pointer"
                >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Return to Admin Sign In</span>
                </Link>
            </div>
        </div>
    );
};

export default Register;