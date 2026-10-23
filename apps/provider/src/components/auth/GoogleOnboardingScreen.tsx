import React, { useState } from "react";
import {
    ShieldCheck,
    Lock,
    Eye,
    EyeOff,
    ArrowRight,
    Sparkles,
    CheckCircle2,
} from "lucide-react";
import { FaGoogle} from "react-icons/fa6";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import PhoneInput from "react-phone-number-input";
import { isValidPhoneNumber } from "libphonenumber-js";
import "react-phone-number-input/style.css";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormMessage,
    FormLabel,
} from "@/components/ui/form";
import { BrandLoader } from "./BrandLoader";
import { PasswordStrengthMeter } from "./PasswordStrengthMeter";

const googleOnboardSchema = z
    .object({
        phone_number: z.string().refine((val) => isValidPhoneNumber(val || ""), {
            message: "Please enter a valid phone number.",
        }),
        password: z.string()
            .min(8, { message: "Password must be at least 8 characters." })
            .regex(/[A-Za-z]/, { message: "Password must include at least one letter." })
            .regex(/[0-9]/, { message: "Password must include at least one number." }),
        confirm_password: z.string().min(8, {
            message: "Password must be at least 8 characters.",
        }),
        gender: z.string().optional(),
        referral_code: z.string().optional(),
    })
    .refine((data) => data.password === data.confirm_password, {
        message: "Passwords do not match.",
        path: ["confirm_password"],
    });

export type GoogleOnboardFormValues = z.infer<typeof googleOnboardSchema>;

interface GoogleOnboardingScreenProps {
    googleFirstName: string;
    googleLastName: string;
    googleEmail: string;
    googlePhotoURL?: string;
    loading: boolean;
    onSubmit: (values: GoogleOnboardFormValues) => Promise<void> | void;
    onCancel?: () => void;
}

export const GoogleOnboardingScreen: React.FC<GoogleOnboardingScreenProps> = ({
    googleFirstName,
    googleEmail,
    googlePhotoURL,
    loading,
    onSubmit,
    onCancel,
}) => {
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const form = useForm<GoogleOnboardFormValues>({
        resolver: zodResolver(googleOnboardSchema),
        defaultValues: {
            phone_number: "",
            password: "",
            confirm_password: "",
            gender: undefined,
            referral_code: "",
        },
    });

    const watchedPassword = form.watch("password");

    return (
        <div className="w-full max-w-md mx-auto space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
            {/* Google Profile Card */}
            <div className="relative overflow-hidden rounded-2xl border border-gray-200 bg-gradient-to-br from-white via-gray-50/50 to-amber-50/30 p-5 shadow-xs">
                {/* Subtle decorative gradient circle */}
                <div className="absolute -top-10 -right-10 w-28 h-28 rounded-full bg-gradient-to-br from-amber-200/30 to-yellow-100/20 blur-2xl pointer-events-none" />
                <div className="absolute -bottom-6 -left-6 w-20 h-20 rounded-full bg-gradient-to-tr from-emerald-100/20 to-teal-50/10 blur-xl pointer-events-none" />

                <div className="relative flex items-center gap-4">
                    {/* Avatar */}
                    <div className="shrink-0">
                        {googlePhotoURL ? (
                            <img
                                src={googlePhotoURL}
                                alt={googleFirstName}
                                className="w-14 h-14 rounded-2xl object-cover border-2 border-white shadow-sm"
                            />
                        ) : (
                            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-400 to-yellow-500 flex items-center justify-center text-white text-xl font-bold shadow-sm border-2 border-white">
                                {googleFirstName.charAt(0).toUpperCase()}
                            </div>
                        )}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                            <h3 className="text-base font-bold text-gray-900 truncate">
                                Welcome, {googleFirstName}!
                            </h3>
                            <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                        </div>
                        <p className="text-xs text-gray-500 truncate">
                            {googleEmail}
                        </p>
                        <div className="inline-flex items-center gap-1.5 mt-1.5 px-2 py-0.5 rounded-full bg-white/80 border border-gray-200/80 text-[10px] font-bold text-gray-600">
                            <FaGoogle className="w-2.5 h-2.5 text-[#4285F4]" />
                            <span>Google Connected</span>
                            <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        </div>
                    </div>
                </div>
            </div>

            {/* Header */}
            <div className="space-y-1">
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-gray-900">
                    Complete your provider profile
                </h2>
                <p className="text-sm text-gray-500">
                    Just a few more details to secure your provider account and start accepting bookings.
                </p>
            </div>

            {/* Form */}
            <Form {...form}>
                <form
                    onSubmit={form.handleSubmit(onSubmit)}
                    className="space-y-4"
                >
                    {/* Phone Number */}
                    <FormField
                        control={form.control}
                        name="phone_number"
                        render={({ field }) => (
                            <FormItem>
                                <div className="flex items-center justify-between">
                                    <FormLabel className="text-xs font-bold text-gray-700">
                                        Phone Number
                                    </FormLabel>
                                    <span className="text-[10px] font-bold text-amber-700 flex items-center gap-1">
                                        <ShieldCheck className="w-3 h-3 text-amber-600" />
                                        Requires SMS Confirmation
                                    </span>
                                </div>
                                <FormControl>
                                    <div className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-300/40 transition-all">
                                        <PhoneInput
                                            international
                                            defaultCountry="NG"
                                            disabled={loading}
                                            placeholder="Enter mobile number"
                                            value={field.value}
                                            onChange={field.onChange}
                                            className="phone-input flex h-7 w-full bg-transparent text-sm outline-none"
                                        />
                                    </div>
                                </FormControl>
                                <FormMessage className="text-[11px]" />
                            </FormItem>
                        )}
                    />

                    {/* Gender (Optional) */}
                    <FormField
                        control={form.control}
                        name="gender"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="text-xs font-bold text-gray-700">
                                    Gender (Optional)
                                </FormLabel>
                                <FormControl>
                                    <RadioGroup
                                        onValueChange={field.onChange}
                                        value={field.value}
                                        className="grid grid-cols-2 gap-3"
                                    >
                                        <label
                                            htmlFor="google-provider-male-option"
                                            className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                                                field.value === "Male"
                                                    ? "border-amber-500 bg-amber-50/50 text-gray-900"
                                                    : "border-gray-200 hover:border-gray-300 text-gray-600"
                                            }`}
                                        >
                                            <RadioGroupItem
                                                value="Male"
                                                id="google-provider-male-option"
                                            />
                                            <span>Male</span>
                                        </label>

                                        <label
                                            htmlFor="google-provider-female-option"
                                            className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                                                field.value === "Female"
                                                    ? "border-amber-500 bg-amber-50/50 text-gray-900"
                                                    : "border-gray-200 hover:border-gray-300 text-gray-600"
                                            }`}
                                        >
                                            <RadioGroupItem
                                                value="Female"
                                                id="google-provider-female-option"
                                            />
                                            <span>Female</span>
                                        </label>
                                    </RadioGroup>
                                </FormControl>
                            </FormItem>
                        )}
                    />

                    {/* Password */}
                    <FormField
                        control={form.control}
                        name="password"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="text-xs font-bold text-gray-700">
                                    Create Password
                                </FormLabel>
                                <FormControl>
                                    <div className="relative">
                                        <Input
                                            placeholder="Create a strong password"
                                            type={
                                                showPassword
                                                    ? "text"
                                                    : "password"
                                            }
                                            disabled={loading}
                                            leftIcon={
                                                <Lock className="w-3.5 h-3.5 text-gray-400" />
                                            }
                                            className="h-10 rounded-xl border-gray-200 pr-10 focus:border-amber-400"
                                            {...field}
                                        />
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setShowPassword(!showPassword)
                                            }
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                                        >
                                            {showPassword ? (
                                                <EyeOff className="w-4 h-4" />
                                            ) : (
                                                <Eye className="w-4 h-4" />
                                            )}
                                        </button>
                                    </div>
                                </FormControl>
                                <PasswordStrengthMeter
                                    password={watchedPassword}
                                />
                                <FormMessage className="text-[11px]" />
                            </FormItem>
                        )}
                    />

                    {/* Confirm Password */}
                    <FormField
                        control={form.control}
                        name="confirm_password"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="text-xs font-bold text-gray-700">
                                    Confirm Password
                                </FormLabel>
                                <FormControl>
                                    <div className="relative">
                                        <Input
                                            placeholder="Re-enter password"
                                            type={
                                                showConfirmPassword
                                                    ? "text"
                                                    : "password"
                                            }
                                            disabled={loading}
                                            leftIcon={
                                                <Lock className="w-3.5 h-3.5 text-gray-400" />
                                            }
                                            className="h-10 rounded-xl border-gray-200 pr-10 focus:border-amber-400"
                                            {...field}
                                        />
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setShowConfirmPassword(
                                                    !showConfirmPassword
                                                )
                                            }
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                                        >
                                            {showConfirmPassword ? (
                                                <EyeOff className="w-4 h-4" />
                                            ) : (
                                                <Eye className="w-4 h-4" />
                                            )}
                                        </button>
                                    </div>
                                </FormControl>
                                <FormMessage className="text-[11px]" />
                            </FormItem>
                        )}
                    />

                    {/* Referral Code (Optional) */}
                    <FormField
                        control={form.control}
                        name="referral_code"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel className="text-xs font-bold text-gray-700">
                                    Referral Code{" "}
                                    <span className="text-gray-400 font-normal">
                                        (Optional)
                                    </span>
                                </FormLabel>
                                <FormControl>
                                    <Input
                                        placeholder="e.g. FRIEND20"
                                        disabled={loading}
                                        className="h-10 rounded-xl border-gray-200 focus:border-amber-400 uppercase"
                                        {...field}
                                    />
                                </FormControl>
                                <FormMessage className="text-[11px]" />
                            </FormItem>
                        )}
                    />

                    {/* Submit */}
                    <Button
                        type="submit"
                        disabled={loading || form.formState.isSubmitting}
                        className="w-full h-11 bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:brightness-105 text-gray-950 font-bold shadow-md shadow-amber-500/20 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 mt-2"
                    >
                        {loading ? (
                            <BrandLoader size="sm" />
                        ) : (
                            <>
                                <span>Continue to Phone Verification</span>
                                <ArrowRight className="w-4 h-4" />
                            </>
                        )}
                    </Button>
                </form>
            </Form>

            {/* Cancel option */}
            {onCancel && (
                <div className="text-center">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={loading}
                        className="text-xs font-semibold text-gray-400 hover:text-gray-700 transition-colors cursor-pointer"
                    >
                        Cancel & start over
                    </button>
                </div>
            )}

            {/* Trust footer */}
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center gap-2.5 text-xs text-gray-500">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                    Your Google credentials and phone number are encrypted and linked securely to your EazyBuka provider account.
                </span>
            </div>
        </div>
    );
};

export default GoogleOnboardingScreen;
