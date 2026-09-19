import { Link, useNavigate, useParams } from "react-router-dom";
import { GoCopy } from "react-icons/go";
import { handleCopy } from "../../lib/func";
import { useGlobalContext } from "../../context/ContextExport";
import { useEffect, useState } from "react";
import CustomButton from "../common/CustomButton";
import Loader from "../common/Loader";

const UserDetailsPanel = () => {
    const { userId } = useParams()
    const navigate = useNavigate()
    const [isDeleting, setIsDeleting] = useState(false);
    const { currentUser: data, deleteItem, getSingleUser, isGettingCurrentUser } = useGlobalContext();

    // get user details
    useEffect(() => {
        getSingleUser(userId)
    }, []);
    // Destructure user details 
    const {
        currentAddress,
        currentLoc,
        email,
        fullName,
        gender,
        isCertified,
        onboardingLevel,
        phoneNumber,
        profilePhoto,
        role,
        userType,
    } = data;
    // loopable user data
    const userData = [
        {
            id: 1,
            title: "Full Name",
            value: fullName,
        },
        {
            id: 2,
            title: "Email",
            value: email,
        },
        {
            id: 3,
            title: "Phone Number",
            value: phoneNumber,
        },
        {
            id: 4,
            title: "Role",
            value: role,
        },
        {
            id: 5,
            title: "Certified",
            value: isCertified,
        },
        {
            id: 6,
            title: "Gender",
            value: gender,
        },
        {
            id: 7,
            title: "Current Address",
            value: currentAddress,
        },
        {
            id: 8,
            title: "OnboardingLevel",
            value: onboardingLevel,
        },
        {
            id: 9,
            title: "Current Location",
            value: currentLoc,
        },
    ];
    // delete user fucntion
    const handleDelete = (userId) => {
        if (confirm(`Are you sure you want to delete this ${data?.userType || 'user'}`)) {
            setIsDeleting(true)
            deleteItem("users", userId, () => navigate("/users")
                , () => setIsDeleting(false))
            // console.log("yes")
        }
    }
    return (
        <div>


            {isGettingCurrentUser
                ? <div className="h-[40vh] flex_center"> <Loader /> </div>
                :
                <div>
                    <div className="mt-5 p-5 flex flex-col md:flex-row items-center justify-between">
                        <div className=" flex flex-col md:flex-row items-center gap-4">
                            <Link
                                to={
                                    profilePhoto ||
                                    "https://thumbs.dreamstime.com/b/vector-illustration-avatar-dummy-logo-collection-image-icon-stock-isolated-object-set-symbol-web-137160339.jpg"
                                }
                                target="_blank"
                            >
                                <img
                                    src={
                                        profilePhoto ||
                                        "https://thumbs.dreamstime.com/b/vector-illustration-avatar-dummy-logo-collection-image-icon-stock-isolated-object-set-symbol-web-137160339.jpg"
                                    }
                                    alt="user"
                                    className="w-20 h-20 md:w-20 md:h-20 rounded-full object-cover shadow"
                                />
                            </Link>
                            <div className="text-center md:text-left ">
                                <h2 className="text-2xl font-semibold">{fullName}</h2>
                                <p className="mt-[2px] text-text_4 capitalize ">
                                    {userType}
                                </p>
                                <p className="text-text_4 text-xs ">{currentAddress}</p>
                            </div>
                        </div>

                        <div className="">
                            <div className=" mt-5 ">
                                <CustomButton showAnimation={isDeleting} className="rounded-lg border bg-red-500 text-white border-light_b  flex items-center gap-2  px-3 py-2 shadow text-xs" onClick={() => handleDelete(data?.userId)} disabled={isDeleting} >
                                    <p className="">Delete</p>
                                </CustomButton>
                            </div>
                        </div>
                    </div>

                    <div className="mt-10 border py-5 px-3 md:px-6 rounded-xl ">
                        <h3 className="text-[#393F4D] font-medium">User Details</h3>

                        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {userData?.map(({ id, value, title }) => {
                                return (
                                    <div className="" key={id}>
                                        <label
                                            htmlFor=""
                                            className="text-sm text-text_3"
                                        >
                                            {title}
                                        </label>
                                        <span className="block relative">
                                            <input
                                                type="text"
                                                className="input py-[10px] mt-1"
                                                disabled
                                                value={value}
                                            />

                                            <button
                                                className="absolute right-4 top-1/2 -translate-y-1/2"
                                                onClick={() => handleCopy(value)}
                                            >
                                                <GoCopy className="" />
                                            </button>
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                </div>


            }

        </div>
    );
};

export default UserDetailsPanel;
