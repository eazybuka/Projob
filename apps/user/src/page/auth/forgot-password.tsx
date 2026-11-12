import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FaEnvelope } from "react-icons/fa6";
import { ArrowLeft, CheckCircle2, KeyRound, Sparkles, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate, Link } from "react-router-dom";
import { SIGN_IN_PATH } from "@/lib/return-to";
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormMessage,
    FormLabel,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useState } from "react";
import { functions } from "@/config/firebase";
import { httpsCallable } from "firebase/functions";
import { getVisitorId } from "@/lib/fingerprint";
import { BrandLogo } from "@/components/auth/BrandLogo";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { AuthVisualShowcase } from "@/components/auth/AuthVisualShowcase";

const formSchema = z.object({
    email: z.string().email({
        message: "Please enter a valid email address.",
    }),
});

export function ForgotPasswordPage() {
    const [loading, setLoading] = useState(false);
    const [isSubmitted, setIsSubmitted] = useState(false);
    const [submittedEmail, setSubmittedEmail] = useState("");
    const navigate = useNavigate();

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            email: "",
        },
    });

    async function onSubmit(values: z.infer<typeof formSchema>) {
        console.log("[email][forgotPassword] status: submit triggered", { email: values.email });
        try {
            setLoading(true);
            console.log("[email][forgotPassword] status: computing device fingerprint");
            const fingerprintId = await getVisitorId();
            console.log("[email][forgotPassword] status: fingerprint ready", { fingerprintId });

            const sendReset = httpsCallable<{ email: string; fingerprintId?: string }, { success: boolean }>(
                functions,
                "sendPasswordResetLink"
            );
            console.log("[email][forgotPassword] status: calling sendPasswordResetLink callable");
            const response = await sendReset({ email: values.email, fingerprintId });
            console.log("[email][forgotPassword] status: callable resolved", response.data);

            // Always show success to prevent email enumeration
            setSubmittedEmail(values.email);
            setIsSubmitted(true);
            toast.success("If an account exists, a reset link has been dispatched.");
        } catch (e: any) {
            console.error("[email][forgotPassword] status: FAILED", { code: e.code, message: e.message, details: e.details, raw: e });
            if (e.code === "functions/resource-exhausted") {
                toast.error(e.message || "Too many requests. Please try again later.");
            } else if (e.message?.includes("invalid-argument")) {
                toast.error("Please enter a valid email address.");
            } else {
                toast.error("Failed to send reset link. Please try again.");
            }
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="min-h-screen w-full flex bg-[#FAFAFA]">
            {/* Left Column: Interaction Area */}
            <div className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14 overflow-y-auto">
                {/* Brand Header */}
                <div className="flex items-center justify-between w-full max-w-md mx-auto">
                    <BrandLogo variant="portal" size="md" onClick={() => navigate("/dashboard")} />
                    <Link
                        to={SIGN_IN_PATH}
                        className="text-xs sm:text-sm font-semibold text-amber-700 hover:text-amber-900 transition-colors"
                    >
                        Back to sign in
                    </Link>
                </div>

                {/* Center Content Box */}
                <div className="w-full max-w-md mx-auto my-auto py-8">
                    {isSubmitted ? (
                        /* Success View */
                        <div className="space-y-6 text-center animate-in fade-in zoom-in-95 duration-300">
                            <div className="mx-auto w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shadow-xs">
                                <Mail className="w-8 h-8 text-emerald-600 animate-bounce" />
                            </div>

                            <div className="space-y-2">
                                <h1 className="text-2xl font-extrabold tracking-tight text-gray-900">
                                    Check your inbox
                                </h1>
                                <p className="text-sm text-gray-500 max-w-sm mx-auto leading-relaxed">
                                    We sent password reset instructions to{" "}
                                    <span className="font-semibold text-gray-900">{submittedEmail}</span>.
                                    Follow the link in the email to set a new password.
                                </p>
                            </div>

                            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 space-y-1 text-left">
                                <p className="font-bold flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-amber-600" />
                                    Didn't receive the email?
                                </p>
                                <p className="text-amber-800">
                                    Please check your Spam/Junk folder or wait up to 2 minutes. You can also request a new reset email below.
                                </p>
                            </div>

                            <div className="space-y-2 pt-2">
                                <Button
                                    type="button"
                                    onClick={() => setIsSubmitted(false)}
                                    variant="outline"
                                    className="w-full h-11 border-gray-200 font-semibold rounded-xl hover:bg-gray-50 cursor-pointer"
                                >
                                    Resend to a different email
                                </Button>

                                <Button
                                    type="button"
                                    onClick={() => navigate(SIGN_IN_PATH)}
                                    className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl cursor-pointer"
                                >
                                    Return to Sign In
                                </Button>
                            </div>
                        </div>
                    ) : (
                        /* Request Reset Form */
                        <div className="space-y-6">
                            <button
                                type="button"
                                onClick={() => navigate(SIGN_IN_PATH)}
                                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-gray-500 hover:text-gray-900 transition-colors cursor-pointer group"
                            >
                                <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                                <span>Back to sign in</span>
                            </button>

                            <div className="space-y-2">
                                <div className="w-12 h-12 rounded-2xl bg-amber-100/70 border border-amber-200 flex items-center justify-center shadow-xs">
                                    <KeyRound className="w-6 h-6 text-amber-700" />
                                </div>
                                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
                                    Forgot password?
                                </h1>
                                <p className="text-sm text-gray-500">
                                    Enter your registered email address and we'll send you a link to reset your password.
                                </p>
                            </div>

                            <Form {...form}>
                                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                                    <FormField
                                        control={form.control}
                                        name="email"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel className="text-xs font-bold text-gray-700">Email Address</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        placeholder="name@example.com"
                                                        type="email"
                                                        autoComplete="email"
                                                        disabled={loading}
                                                        leftIcon={<FaEnvelope className="w-4 h-4 text-gray-400" />}
                                                        className="h-11 rounded-xl border-gray-200 focus:border-amber-400 focus:ring-amber-300"
                                                        {...field}
                                                    />
                                                </FormControl>
                                                <FormMessage className="text-xs" />
                                            </FormItem>
                                        )}
                                    />

                                    <Button
                                        type="submit"
                                        disabled={loading}
                                        className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2"
                                    >
                                        {loading ? <BrandLoader size="sm" /> : "Send Reset Link"}
                                    </Button>
                                </form>
                            </Form>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="w-full max-w-md mx-auto flex items-center justify-between text-[11px] text-gray-400 border-t border-gray-100 pt-4">
                    <span>© {new Date().getFullYear()} EazyBuka Technologies</span>
                    <span className="flex items-center gap-1 text-gray-500">
                        <Sparkles className="w-3 h-3 text-amber-500" />
                        Account Security
                    </span>
                </div>
            </div>

            {/* Right Column: Visual Showcase */}
            <AuthVisualShowcase portalType="user" className="flex-1" />
        </div>
    );
}

export default ForgotPasswordPage;