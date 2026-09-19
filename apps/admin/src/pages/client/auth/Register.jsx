import { useState } from "react";
import AuthHeader from "../../../components/common/AuthHeader"

const Register = () => {
    const [activeNo, setActiveNo] = useState(1);
    const handleActiveRegPage = (num) => {
        setActiveNo(num)
    }
    return (
        <>
            {/* pagination buttons */}
            <div className=" mb-[1.1875rem] flex justify-end ">
                <div className="flex items-center gap-[0.3125rem]">
                    <button
                        className={`w-6 h-6 rounded-full border-[0.0625rem] cursor-pointer text-xs  ${activeNo === 1 ? "border-white text-white bg-primary_b_dark" : "border-transparent text-primary_b_dark bg-white"
                            }`}
                        onClick={() => handleActiveRegPage(1)}
                    >
                        1
                    </button>
                    <button
                        className={`w-6 h-6 rounded-full border-[0.0625rem] cursor-pointer text-xs  ${activeNo === 2 ? "border-white text-white bg-primary_b_dark" : "border-transparent text-primary_b_dark bg-white"
                            }`}
                        onClick={() => handleActiveRegPage(2)}
                    >
                        2
                    </button>
                </div>
            </div>

            <AuthHeader title={"Get started with us"} des={"Sign up to create your FluxMart account"} >
                <div>register</div>
            </AuthHeader>


        </>
    )
}

export default Register