import { Button } from "@headlessui/react";
import { Link, useParams } from "react-router-dom";
import { GoCopy, GoDotFill } from "react-icons/go";
import { formatDate, formatTime, handleCopy } from "../../lib/func";
import { FiBox } from "react-icons/fi";

import { useGlobalContext } from "../../context/ContextExport";
import { useEffect } from "react";
import Loader from "../common/Loader";



const OrderDetails = () => {
    const { orderId } = useParams()
    const { getOrderDoc, currentOrder: data, isGettingCurrentOrder, } = useGlobalContext()
    useEffect(() => {
        getOrderDoc(orderId)
    }, []);
    // console.log('====================================');
    // console.log("currentOrder", data);
    // console.log('====================================');


    // console.log('====================================');
    // console.log("data", data);
    // console.log('====================================');
    const {
        creator,
        // coupon,
        services,
        // geoPoint,
        dateCreated,
        createdBy,
        phone,
        name,
        timeline,
        location,
        // id,
        time,
        // status,
        matchedProviderDetails
    } = data;

    const creatorData = [
        {
            id: 1,
            title: "Creator Id",
            value: createdBy,
        },
        {
            id: 2,
            title: "Full Name",
            value: creator,
        },
        {
            id: 3,
            title: "Service Needed",
            value: name,
        },
        {
            id: 4,
            title: "Creator Number",
            value: phone,
        },
        {
            id: 5,
            title: "Order Created date",
            value: `${formatDate(dateCreated)} ${time}`,
        },
        {
            id: 6,
            title: "Location",
            value: location,
        },

    ];

    const orderData = services && Object.values(services)


    // console.log("orderData", orderData)


    return (
        <div className="pb-20" >
            <h2 className="text-xl font-semibold">Order Information</h2>

            {isGettingCurrentOrder ?
                <div className="min-h-[50vh] flex_center">
                    <Loader />
                </div>
                : <>

                    <div className="mt-5 py-5  rounded-xl grid grid-cols-1 sm:grid-cols-2 ">
                        {timeline?.map((item, i) => {
                            return (
                                <div key={i} className="p-4 border ronded-lg border-[#E6E9FA]">
                                    <div className="flex justify-between items-center">
                                        <div className="flex gap-3 items-center">
                                            <button className="w-[2.25rem] h-[2.25rem] bg-primary_b_dark flex items-center justify-center text-white rounded-xl" >
                                                <FiBox />
                                            </button>
                                            <p className="font-semibold text-sm ">{item?.action}</p>
                                        </div>

                                        <button className={` rounded-[1rem] h-fit flex items-center text-sm  px-2 py-[0.125rem] gap-2 ${item?.done ? "bg-[#ECFDF3] text-[#44B649]" : "bg-[#FFFAEB] text-[#FFC22E]"}`}>
                                            <GoDotFill />
                                            <span className="text-xs py-0">

                                                {item?.done ? item?.action?.split(" ")?.[1] : `Not ${item?.action?.split(" ")?.[1]}`}

                                            </span>
                                        </button>
                                    </div>
                                    {item?.time && <div className="text-sm mt-3">
                                        <p className="">
                                            Date:
                                        </p>
                                        <p className="text-xs text-[#667085]">
                                            {formatDate(item?.time)}, {" "}
                                            Time of day ({formatTime(item?.time)})
                                        </p>
                                    </div>}
                                </div>

                            )
                        })

                        }
                    </div>





                    {/* Services Needed  */}
                    <div className="mt-10 border py-5 px-3 md:px-6 rounded-xl ">
                        <h3 className="text-[#393F4D] font-medium">Services Needed</h3>

                        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {orderData?.map((item, i) => {
                                return (
                                    <div key={i} className="border rounded py-4">
                                        <h2 className="text-lg font-semibold px-4">Services No:  <b className="font-semibold">{i + 1}</b> </h2>
                                        <div className="px-4 mt-3">

                                            <p>
                                                Services Name: {item?.name}
                                            </p>
                                            <p>
                                                Services Price: {item?.price}
                                            </p>
                                            <p>
                                                Order Quantity: {item?.quantity}
                                            </p>
                                            <p>
                                                Services Duration: {item?.duration}
                                            </p>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>

                    </div>

                    {/* Match providers  */}
                    <div className="mt-10 border py-5 px-3 md:px-6 rounded-xl">
                        <h3 className="text-[#393F4D] font-medium">Match Provider Details</h3>

                        {matchedProviderDetails ? <div className="mt-5 flex flex-col md:flex-row items-center justify-between">
                            <div className=" flex flex-col md:flex-row items-center gap-4">
                                <Link
                                    to={
                                        matchedProviderDetails?.imageUrl || "#"
                                    }
                                    target="_blank"
                                >
                                    <img
                                        src={
                                            matchedProviderDetails?.imageUrl ||
                                            "https://thumbs.dreamstime.com/b/vector-illustration-avatar-dummy-logo-collection-image-icon-stock-isolated-object-set-symbol-web-137160339.jpg"
                                        }
                                        alt="user"
                                        className="w-20 h-20 md:w-20 md:h-20 rounded-full object-cover shadow"
                                    />
                                </Link>
                                <div className="text-center md:text-left ">
                                    <h2 className="text-2xl font-semibold">{matchedProviderDetails?.name
                                    }</h2>
                                    <p className="mt-[2px] text-text_4 capitalize ">
                                        {matchedProviderDetails?.specialization
                                        }
                                    </p>
                                    <p className="mt-[2px] text-text_4 " >
                                        {matchedProviderDetails?.id}
                                    </p>

                                </div>
                            </div>

                            <div className="">
                                <div className=" mt-5 ">
                                    <Link to={`/verify/${matchedProviderDetails?.id}`}>
                                        <Button className="rounded-lg border bg-primary_b_dark text-white border-light_b  flex items-center gap-2  px-4 py-2 shadow">
                                            <p className="">View Provider</p>
                                        </Button>
                                    </Link>
                                </div>
                            </div>
                        </div>
                            :
                            <div className="mt-5 text-center">
                                <p>No provider have been matched </p>
                            </div>
                        }
                    </div>

                    {/* creator details */}
                    <div className="mt-10 border py-5 px-3 md:px-6 rounded-xl ">
                        <h3 className="text-[#393F4D] font-medium">Order Creator Details</h3>

                        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {creatorData?.map(({ id, value, title
                            }) => {
                                return (
                                    <div className="" key={id
                                    }>
                                        <label
                                            htmlFor=""
                                            className="text-sm text-text_3"
                                        >
                                            {title
                                            }
                                        </label>
                                        <span className="block relative">
                                            <input
                                                type="text"
                                                className="input py-[10px] mt-1"
                                                disabled
                                                value={value
                                                }
                                            />

                                            <button
                                                className="absolute right-4 top-1/2 -translate-y-1/2"
                                                onClick={() => handleCopy(value)
                                                }
                                            >
                                                <GoCopy className="" />
                                            </button>
                                        </span>
                                    </div>
                                );
                            })
                            }
                        </div>
                    </div>
                </>}

        </div>
    );
};
export default OrderDetails;
