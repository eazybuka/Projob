import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { FaEnvelope  } from "react-icons/fa6";
import { Button } from "../../components/ui/button.tsx"
import {useNavigate } from "react-router-dom";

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
import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from "@/config/firebase.ts";
const formSchema = z.object({
    email: z.string().email({
        message: "Please enter a valid email address.",
    }),
})

function ForgotPasswordPage() {
    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            email: "",
        },
    })
    const[loading , setLoading ]= useState(false)
    const navigate = useNavigate();
    async function onSubmit(values: z.infer<typeof formSchema>) {
        try {
            setLoading(true)
            await sendPasswordResetEmail(auth, values.email)
            toast.success('If an account exists for that email, a password reset link has been sent.')
            navigate("/" , {replace:true})
        }catch (e:any) {
            // Don't reveal whether the email exists (auth/user-not-found) —
            // show the same success message either way to avoid account
            // enumeration via the forgot-password form.
            if (e.code === 'auth/user-not-found') {
                toast.success('If an account exists for that email, a password reset link has been sent.')
                navigate("/" , {replace:true})
            } else if (e.code === 'auth/invalid-email') {
                toast.error('Please enter a valid email address.')
            } else if (e.code === 'auth/too-many-requests') {
                toast.error('Too many requests. Please try again later.')
            } else {
                toast.error(e.message || 'Failed to send reset email')
            }
        }finally {
            setLoading(false)
        }
    }

    return (
        <div className={'h-screen flex-row flex  p-2 w-full relative '}>
            <div className={'flex-col flex gap-2 flex-1'}>


                <Form {...form} >
                    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4  pt-10  rounded-lg  w-full lg:w-[400px] "

                    >
                        <h1 className={'font-semibold text-gray-700 text-start text-2xl mb-20'}>Forgot Password ?</h1>
                        <FormField
                            disabled={loading}
                            control={form.control}
                            name={'email'}
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Email</FormLabel>

                                    <FormControl>
                                        <Input placeholder="Email" {...field}
                                               icon={<FaEnvelope/>}
                                               type={'email'}

                                        />


                                    </FormControl>

                                    <FormMessage />
                                </FormItem>
                            )}
                        />







                        <Button type="submit"
                                variant={'default'}
                                className={'bg-[#FFDB58] w-full cursor-pointer '}
                                disabled={loading}

                        >{loading ?
                            'loading..'
                            : "Send Code"}</Button>

                        <div className="flex justify-center">
                            <Button variant={'link'} className={'cursor-pointer '} onClick={()=>{
                                navigate('/')
                            }}>
                                Back to login
                            </Button>
                        </div>
                    </form>

                </Form>
               

            </div>


            {/*picture*/}
            <div className={'h-screen overflow-hidden hidden lg:block'}>
                <img src={'https://placehold.co/600x700'} alt={'img'} className={'object-fit'}/>
            </div>
        </div>
    )
}


export default ForgotPasswordPage;