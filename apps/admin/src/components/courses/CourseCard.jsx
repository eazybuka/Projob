import { Link } from "react-router-dom";
import { useState } from "react";
import CustomButton from "../common/CustomButton";
import CustomModal from "../common/CustomModal";
import { useGlobalContext } from "../../context/ContextExport";

const STATUS_STYLES = {
    pendingReview: { label: "Pending Review", bg: "bg-amber-500" },
    published: { label: "Published", bg: "bg-green-600" },
    rejected: { label: "Rejected", bg: "bg-red-600" },
    unpublished: { label: "Unpublished", bg: "bg-gray-500" },
    draft: { label: "Draft", bg: "bg-gray-400" },
};

const CourseCard = ({ item }) => {
    const { isUpdatingCourse, approveCourse, rejectCourse } = useGlobalContext();
    const [actionId, setActionId] = useState("");
    const [reasonForReject, setReasonForReject] = useState("");
    const [showModal, setShowModal] = useState(false);

    const id = item?.id;
    const title = item?.title || "Untitled Course";
    const providerName = item?.providerName || "Unknown Provider";
    const thumbnailUrl =
        item?.thumbnailUrl ||
        "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=800&q=80";
    const price = Number(item?.price || 0);
    const enrolledCount = item?.enrolledCount || 0;
    const status = item?.status || "draft";
    const statusStyle = STATUS_STYLES[status] || { label: status, bg: "bg-gray-500" };

    const close = () => setShowModal(false);

    const handleApprove = async () => {
        setActionId(id);
        await approveCourse(id);
        setActionId("");
    };

    const handleRejectSubmit = async (event) => {
        event.preventDefault();
        setActionId(id);

        function successFunc() {
            setReasonForReject("");
            close();
        }

        await rejectCourse(id, reasonForReject);
        successFunc();
        setActionId("");
    };

    return (
        <div className="max-w-xs rounded overflow-hidden shadow-lg bg-white">
            <div className="relative">
                <img
                    className="w-full z-0 max-w-full relative min-h-[173px] object-cover"
                    src={thumbnailUrl}
                    alt={title}
                />
                <div
                    className={`absolute bottom-0 right-0 py-[0.3125rem] text-white font-semibold text-xs px-[0.75rem] rounded-tl-md ${statusStyle.bg}`}
                >
                    {statusStyle.label}
                </div>
            </div>
            <div className="px-3 py-4">
                <div className="font-bold text-md mb-1 noOfLine_2">{title}</div>
                <p className="text-gray-500 text-xs">By {providerName}</p>
                <div className="flex flex-col gap-1 mt-5">
                    <div className="flex items-center text-xs gap-2">
                        <div className="flex items-center text-xs gap-2 w-full">
                            <p className="text-gray-500">Price</p>
                            <p>₦{price.toLocaleString("en-NG")}</p>
                        </div>
                        <div className="flex items-center text-xs gap-2 w-full">
                            <p className="text-gray-500">Enrolled</p>
                            <p>{enrolledCount}</p>
                        </div>
                    </div>
                    <div className="flex mt-4 text-xs flex_center gap-2">
                        <Link to={`${id}`} className="border border-primary_b_dark px-3 py-3 w-full text-center">
                            <button className="font-semibold w-full">View</button>
                        </Link>
                        {status === "pendingReview" && (
                            <>
                                <CustomButton
                                    className="font-semibold border border-green_1 text-green_1 py-3 px-3 w-full"
                                    onClick={handleApprove}
                                    showAnimation={isUpdatingCourse && actionId === id}
                                    disabled={isUpdatingCourse}
                                    animationColor={"text-green_1"}
                                >
                                    Approve
                                </CustomButton>
                                <button
                                    type="button"
                                    className="font-semibold border border-red_1 text-red_1 py-3 px-3 w-full"
                                    onClick={() => setShowModal(true)}
                                >
                                    Reject
                                </button>
                            </>
                        )}
                    </div>
                </div>
            </div>

            <CustomModal isOpen={showModal} setIsOpen={setShowModal} title={"Reason for Rejection"}>
                <form onSubmit={handleRejectSubmit}>
                    <label>
                        <textarea
                            value={reasonForReject}
                            onChange={(event) => setReasonForReject(event.target.value)}
                            rows={3}
                            className="input bg-transparent text-white"
                            placeholder="Explain why this course did not pass review..."
                            required
                        />
                    </label>
                    <br />

                    <CustomButton
                        className="mt-4 inline-flex items-center gap-2 rounded-md bg-red-700 py-1.5 px-3 text-sm/6 font-semibold text-white shadow-inner shadow-white/10 focus:outline-none data-[hover]:bg-red-600 data-[focus]:outline-1 data-[focus]:outline-white data-[open]:bg-red-700"
                        type="submit"
                        showAnimation={isUpdatingCourse && actionId === id}
                        disabled={isUpdatingCourse}
                        animationColor={"text-red_1"}
                    >
                        Reject Course
                    </CustomButton>

                    <CustomButton className="ml-3 border px-3 py-1.5 rounded-md text-sm" type="button" onClick={close}>
                        Cancel
                    </CustomButton>
                </form>
            </CustomModal>
        </div>
    );
};

export default CourseCard;
