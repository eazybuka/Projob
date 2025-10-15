import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { FaEnvelope , FaEye  } from "react-icons/fa6";
import { Button } from "@/components/ui/button.tsx"
import {useNavigate , Link} from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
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
    email: z.string().min(2, {
        message: "email must be at least 2 characters.",
    }),
    password: z.string().min(2, {
        message: "password must be at least 2 characters.",
    }),
})

function SignInPage() {
    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            email: "",
            password: ""
        },
    })
    const[loading , setLoading ]= useState(false)
    const navigate = useNavigate();
    async function onSubmit(values: z.infer<typeof formSchema>) {
        try {
            setLoading(true)
            console.log(values)
            navigate("/dashboard" , {replace:true})
            toast.success('login successfully')
        }catch (e:any) {
            toast.error(e)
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
                        <h1 className={'font-semibold text-gray-700 text-start text-2xl mb-20'}>Sign in</h1>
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





                        {/* for password */}
                        <FormField
                            disabled={loading}
                            control={form.control}
                            name="password"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Password</FormLabel>

                                    <FormControl>
                                        <Input placeholder="*****" {...field}
                                               icon={<FaEye/>}
                                               type={'password'}
                                        />


                                    </FormControl>

                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <div className="flex justify-end">
                            <Button variant={'link'} className={'cursor-pointer '}
                                    onClick={()=>{
                                        navigate('/forgot-password')
                                    }}
                            >
                                forgot password ?
                            </Button>
                        </div>
                        <Button type="submit"
                                variant={'default'}
                                className={'bg-[#FFDB58] w-full cursor-pointer '}
                                disabled={loading}

                        >{loading ?
                            'loading..'
                            : "Login"}</Button>
                    </form>

                </Form>
                <div className="flex items-center gap-3">
                    <Checkbox className={'border-gray-300'}/>
                    <Label htmlFor="terms">Keep me signed in ?</Label>
                </div>
                <div className={'absolute bottom-10'}>
                    <h2>Don't have an account <Link to={'/sign-up'} className={'text-[#FFDB58] font-bold cursor-pointer '}>Sign up</Link> </h2>

                </div>
            </div>


            {/*picture*/}
            <div className={'h-screen overflow-hidden hidden lg:block'}>
                <img src={'https://placehold.co/600x700'} alt={'img'} className={'object-fit'}/>
            </div>
        </div>
    )
}


export default SignInPage;