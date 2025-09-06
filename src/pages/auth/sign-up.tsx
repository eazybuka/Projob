import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import {FaAddressBook, FaEnvelope,  FaEyeSlash, FaRegUser} from "react-icons/fa6";
import { Button } from "../../components/ui/button.tsx"
import {useNavigate , Link} from "react-router-dom";
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormMessage,
    FormLabel
} from "../../components/ui/form"
import { Input } from "../../components/ui/input"
import {toast} from "sonner";
import {useState} from "react";

const formSchema = z.object({
    first_name: z.string().min(2, {
        message: "First name must be at least 2 characters.",
    }),
    last_name: z.string().min(2, {
        message: "Last name must be at least 2 characters.",
    }),
    gender: z.enum(["Male", "Female"], {
        required_error: "Please select a gender.",
    }),
    email: z.string().email({
        message: "Please enter a valid email address.",
    }),
    phone_number: z.string().min(10, {
        message: "Phone number must be at least 10 characters.",
    }),
    password: z.string().min(6, {
        message: "Password must be at least 6 characters.",
    }),
    confirm_password: z.string().min(6, {
        message: "Password must be at least 6 characters.",
    }),
    referral_code: z.string().optional(),
}).refine((data) => data.password === data.confirm_password, {
    message: "Passwords don't match",
    path: ["confirm_password"],
});

function SignUpPage() {
    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            email: "",
            password: "",
            first_name: '',
            last_name: '',
            confirm_password: '',
            gender: '',
            referral_code: '',
            phone_number: ''
        },
    })
    const[loading , setLoading ]= useState(false)
    // const navigate = useNavigate();

    async function onSubmit(values: z.infer<typeof formSchema>) {
        try {
            setLoading(true)
            console.log(values)
            // navigate("/dashboard" , {replace:true})
            toast.success('login successfully')
        }catch (e:any) {
            toast.error(e)
        }finally {
            setLoading(false)
        }
    }

    return (
        <div className={'h-screen flex-row flex w-full relative overflow-hidden px-2'}>
            <div className={'flex-col flex flex-1 h-full overflow-y-auto scrollbar-hide py-4 px-4 justify-between'}>

                <div className={'flex-1 flex flex-col justify-center'}>
                    <Form {...form} >
                        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 rounded-lg w-full lg:w-[400px] ">
                            <h1 className={'font-semibold text-gray-700 text-start text-2xl '}>Sign up</h1>
                            <h2 className={'mb-10 text-start'}>Sign up to provide your services.</h2>

                            {/*first name*/}
                            <FormField
                                disabled={loading}
                                control={form.control}
                                name={'first_name'}
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>First Name</FormLabel>
                                        <FormControl>
                                            <Input placeholder="Input first name" {...field}
                                                   icon={<FaRegUser />} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            {/*last name*/}
                            <FormField
                                disabled={loading}
                                control={form.control}
                                name={'last_name'}
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Last Name</FormLabel>
                                        <FormControl>
                                            <Input placeholder="Input last name" {...field}
                                                   icon={<FaRegUser />} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <FormField
                                disabled={loading}
                                control={form.control}
                                name={'email'}
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Email</FormLabel>
                                        <FormControl>
                                            <Input placeholder="Input email" {...field}
                                                   icon={<FaEnvelope/>}
                                                   type={'email'} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            {/*gender*/}
                            <FormField
                                disabled={loading}
                                control={form.control}
                                name={'gender'}
                                render={({ field }) => (
                                    <FormItem>
                                        <FormControl>
                                            <>
                                                <Label className={'mb-4'}>Gender</Label>
                                                <RadioGroup defaultValue=" "  className={'flex '}
                                                            onValueChange={field.onChange}
                                                            value={field.value}>
                                                    <div className="flex items-center space-x-2">
                                                        <RadioGroupItem value="Male" id="Male" />
                                                        <Label >Male</Label>
                                                    </div>
                                                    <div className="flex items-center space-x-2">
                                                        <RadioGroupItem value="Female" id="Female" />
                                                        <Label >Female</Label>
                                                    </div>
                                                </RadioGroup>
                                            </>
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <FormField
                                disabled={loading}
                                control={form.control}
                                name={'phone_number'}
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Phone Number</FormLabel>
                                        <FormControl>
                                            <Input placeholder="Input phone number" {...field}
                                                   icon={<FaAddressBook />}
                                                   type={'tel'} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            {/* for password */}
                            <FormField
                                disabled={loading}
                                control={form.control}
                                name="password"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Password</FormLabel>
                                        <FormControl>
                                            <Input placeholder="******" {...field}
                                                   icon={<FaEyeSlash />}
                                                   type={'password'} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            {/* for confirm password */}
                            <FormField
                                disabled={loading}
                                control={form.control}
                                name="confirm_password"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Confirm Password</FormLabel>
                                        <FormControl>
                                            <Input placeholder="*****" {...field}
                                                   icon={<FaEyeSlash />}
                                                   type={'password'} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            {/* Referral code */}
                            <FormField
                                disabled={loading}
                                control={form.control}
                                name="referral_code"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Referral Code </FormLabel>
                                        <FormControl>
                                            <Input placeholder="Input referral code" {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <Button type="submit"
                                    variant={'default'}
                                    className={'bg-[#FFDB58] w-full cursor-pointer '}
                                    disabled={loading}>
                                {loading ? 'loading..' : "Sign up"}
                            </Button>
                        </form>
                    </Form>
                </div>

                <div className={'flex justify-start mt-4'}>
                    <h2>Already have an account <Link to={'/'} className={'text-[#FFDB58] font-bold cursor-pointer '}>Login</Link> </h2>
                </div>

            </div>

            {/*picture*/}
            <div className={'h-full overflow-hidden hidden lg:block flex-1'}>
                <img src={'https://placehold.co/600x900'} alt={'img'}
                     className={'object-cover w-full h-full'}/>
            </div>

        </div>
    )
}

export default SignUpPage;