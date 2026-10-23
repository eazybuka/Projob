import { Link } from "react-router-dom";
import CustomButton from "../common/CustomButton";
import CustomModal from "../common/CustomModal";
import { useState } from "react";
import { useGlobalContext } from "../../context/ContextExport";

// import {Link} from 'react-r'
const EventCard = ({ item }) => {
    const { isUpdatingEvent, updateEvent, isDeletingEvent, deleteEvent } = useGlobalContext()
    const [updateId, setUpdateId] = useState("");
    // console.log("item", item)
    const eventName = item?.title || item?.eventName || "Untitled Event";
    const eventDesc = item?.description || item?.eventDesc || "";
    const eventBannerUrl = item?.bannerUrl || item?.eventBannerUrl || "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=800&q=80";
    const status = item?.status || "published";
    const totalTicket = item?.totalCapacity || item?.totalTicket || 0;
    const ticketSoldCount = item?.totalTicketsSold || item?.ticketSoldCount || 0;
    const id = item?.id;
    const [reasonForReject, setReasonForReject] = useState('');
    const [showModal, setShowModal] = useState(false);

    const handleReasonChange = (event) => {
        setReasonForReject(event.target.value);
    };

    const handleShowModal = () => {
        setShowModal(true)
        // await handleUpdateWorkProofDocument(userId, section, doc.name, updates);
    };

    const close = () => {
        setShowModal(false)

    }
    const handleApprove = async () => {
        setUpdateId(item?.id);
        const updates = {
            status: "published",
            notes: ""
        };
        await updateEvent(item?.id, updates);
    };

    const handleDeclineSubmit = async (event, status) => {
        event.preventDefault();
        const updates = {
            status: status,
            notes: reasonForReject
        };

        function successFunc() {
            setReasonForReject("")
            close()
        }
        await updateEvent(item?.id, updates, successFunc);

        console.log('Rejection reason:', updates);
    };

    const handleDelete = () => {
        // Firestore rules refuse this too: buyers' money is tied to an event that sold paid tickets.
        if (Number(item?.grossRevenue) > 0) {
            alert("This event has sold paid tickets, so it can't be deleted. Open it and use \"Cancel & Refund Buyers\" instead.");
            return;
        }
        if (confirm("Are you sure you want to delete this?")) {
            setUpdateId(item?.id)
            deleteEvent(item?.id)
        }
        // deleteEvent(item?.id)
    }
    return (
        <div className="max-w-xs rounded overflow-hidden shadow-lg">
            <div className="relative">
                <img
                    className="w-full z-0 max-w-full relative min-h-[173px]"
                    src={
                        eventBannerUrl ||
                        "https://gratisography.com/wp-content/uploads/2024/10/gratisography-cool-cat-800x525.jpg"
                    }
                    alt={eventName}
                />
                <div
                    className={`absolute bottom-0 right-0 py-[0.3125rem] text-white font-semibold text-xs px-[0.75rem] rounded-tl-md ${
                        status === "Active" || status === "published"
                            ? "bg-green-600"
                            : status === "Pending" || status === "pending_approval"
                            ? "bg-amber-500"
                            : "bg-red-600"
                    }`}
                >
                    {status === "pending_approval" || status === "Pending"
                        ? "Pending Review"
                        : status === "published" || status === "Active"
                        ? "Published"
                        : status}
                </div>
                <CustomButton
                    onClick={() => handleDelete()} className="absolute top-0 left-0 py-[0.3125rem] text-white font-semibold text-sm px-[1rem] bg-red_1"
                    showAnimation={isDeletingEvent && updateId === item?.id}
                    disabled={isDeletingEvent}
                    animationColor={"text-white"}
                >
                    Delete
                </CustomButton>
            </div>
            <div className="px-3 py-4">
                <div className="font-bold text-md mb-2">{eventName}</div>
                <p className="text-gray-700 text-sm noOfLine_2">{eventDesc}</p>
                <div className="flex flex-col gap-1 mt-5 ">
                    {/* <div className="flex items-center  text-xs gap-2 ">
                        <ImLocation2 className="text-gray-500" />{" "}
                        <p>{eventLocation}</p>
                    </div> */}
                    <div className="flex items-center text-xs gap-2 ">
                        <div className="flex items-center text-xs gap-2 w-full ">
                            <p className="text-gray-500">Ticket No.</p>
                            <p>{totalTicket}</p>
                        </div>
                        <div className="flex items-center  text-xs gap-2 w-full ">
                            <p className="text-gray-500">Sold Ticket</p>
                            <p>{ticketSoldCount}</p>
                        </div>
                    </div>
                    <div className="flex mt-4 text-xs  flex_center gap-4 ">
                        <Link to={`${id}`} className="border border-primary_b_dark px-3 py-3 w-full" >
                            <button className="font-semibold w-full">View</button>
                        </Link>
                        <CustomButton className="font-semibold border border-green_1 text-green_1 py-3 px-3  w-full"
                            onClick={handleApprove}
                            showAnimation={isUpdatingEvent && updateId === item?.id}
                            disabled={isUpdatingEvent}
                            animationColor={"text-green_1"}
                        >
                            Approve
                        </CustomButton>
                        <button className="font-semibold border border-red_1 text-red_1 py-3 px-3  w-full"
                            onClick={handleShowModal}
                        >
                            Cancel
                        </button>

                    </div>
                </div>
            </div>

            <CustomModal
                isOpen={showModal}
                setIsOpen={setShowModal}
                title={'Reason for Rejection'}
            // reasonForReject={reasonForReject}
            // setReasonForReject={setReasonForReject}
            >

                <form onSubmit={(e) => handleDeclineSubmit(e, "Cancelled")}>
                    <label>

                        <textarea
                            value={reasonForReject}
                            onChange={handleReasonChange}
                            rows={2}
                            // cols={30}
                            className="input bg-transparent text-white"
                            required
                        />
                    </label>
                    <br />


                    <CustomButton
                        className="mt-4 inline-flex items-center gap-2 rounded-md bg-red-700 py-1.5 px-3 text-sm/6 font-semibold text-white shadow-inner shadow-white/10 focus:outline-none data-[hover]:bg-red-600 data-[focus]:outline-1 data-[focus]:outline-white data-[open]:bg-red-700  "
                        type="submit"
                        // onClick={handleSubmit}

                        showAnimation={isUpdatingEvent}
                        disabled={isUpdatingEvent}
                        animationColor={"text-red_1"}
                    // loaderSize={"14px"}
                    >
                        Reject
                    </CustomButton>

                    <CustomButton
                        className="ml-3 border px-3 py-1.5 rounded-md text-sm"
                        onClick={close}
                    >
                        Cancel
                    </CustomButton>
                </form>
                {/* <p className="">
                </p> */}
            </CustomModal>
        </div >
    );
};

export default EventCard;
