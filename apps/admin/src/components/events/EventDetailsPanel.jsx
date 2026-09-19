import { Link, useParams } from "react-router-dom";
import { GoCopy } from "react-icons/go";
import { formatDate, handleCopy } from "../../lib/func";
import { useEffect } from "react";
import { useGlobalContext } from "../../context/ContextExport";
import Loader from "../common/Loader";
import CustomButton from "../common/CustomButton";

const EventDetailsPanel = () => {
    const { userId } = useParams();
    const {
        getCurrentEvent,
        currentEventDetails: data,
        isGettingCurrentEventDetails,
        eventAttendees,
        getEventAttendee,
        updateEvent,
        isUpdatingEvent,
        deleteEvent,
        isDeletingEvent,
    } = useGlobalContext();

    useEffect(() => {
        getCurrentEvent(userId);
        getEventAttendee(userId);
    }, [userId]);

    const eventName = data?.title || data?.eventName || "Untitled Event";
    const eventDesc = data?.description || data?.eventDesc || "No description provided.";
    const eventBannerUrl = data?.bannerUrl || data?.eventBannerUrl || "";
    const status = data?.status || "published";
    const eventLocation = data?.venueName || data?.venueAddress || data?.eventLocation || (data?.eventType === "virtual" ? "Virtual Online Event" : "Venue TBA");
    const eventType = data?.category || data?.eventType || "General";
    const creatorName = data?.providerName || data?.creator?.creatorName || data?.eventHost || "Host";
    const totalTicket = data?.totalCapacity || data?.totalTicket || 0;
    const ticketSoldCount = data?.totalTicketsSold || data?.ticketSoldCount || 0;
    const grossRevenue = data?.grossRevenue || 0;
    const locationType = data?.eventType || data?.locationType || "In-Person";
    const dateCreated = data?.createdAt || data?.dateCreated;

    const handleApprove = async () => {
        await updateEvent(userId, { status: "published" });
        getCurrentEvent(userId);
    };

    const handleSuspend = async () => {
        if (confirm("Are you sure you want to suspend this event?")) {
            await updateEvent(userId, { status: "Suspended" });
            getCurrentEvent(userId);
        }
    };

    const handleDelete = async () => {
        if (confirm("Are you sure you want to delete this event? This action cannot be undone.")) {
            await deleteEvent(userId);
        }
    };

    const userData = [
        {
            id: 1,
            title: "Organizer / Creator",
            value: creatorName,
        },
        {
            id: 2,
            title: "Event Location / Venue",
            value: eventLocation,
        },
        {
            id: 3,
            title: "Category / Type",
            value: eventType,
        },
        {
            id: 4,
            title: "Date Created",
            value: dateCreated ? formatDate(dateCreated) : "Recently",
        },
        {
            id: 5,
            title: "Total Capacity (Tickets)",
            value: totalTicket,
        },
        {
            id: 6,
            title: "Tickets Sold",
            value: ticketSoldCount,
        },
        {
            id: 7,
            title: "Gross Revenue",
            value: `₦${Number(grossRevenue).toLocaleString()}`,
        },
        {
            id: 8,
            title: "Registered Attendees Count",
            value: eventAttendees?.length || 0,
        },
        {
            id: 9,
            title: "Format",
            value: locationType,
        },
    ];

    return (
        <div>
            {isGettingCurrentEventDetails ? (
                <div className="min-h-[50vh] flex_center">
                    <Loader />
                </div>
            ) : (
                <>
                    {/* Header Card */}
                    <div className="mt-5 p-5 flex flex-col md:flex-row border py-5 px-3 md:px-6 rounded-xl justify-between items-start md:items-center gap-4 bg-white shadow-sm">
                        <div className="flex flex-col md:flex-row gap-4 items-start md:items-center">
                            <Link
                                to={eventBannerUrl || "#"}
                                target={eventBannerUrl ? "_blank" : "_self"}
                            >
                                <img
                                    src={
                                        eventBannerUrl ||
                                        "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=400&q=80"
                                    }
                                    alt={eventName}
                                    className="w-28 h-28 md:w-36 md:h-36 object-cover rounded-lg shadow"
                                />
                            </Link>

                            <div className="text-left space-y-1">
                                <h2 className="text-lg font-bold text-gray-900">{eventName}</h2>
                                <p className="text-xs text-gray-500">By {creatorName}</p>
                                <div className="flex items-center gap-2 pt-1">
                                    <span
                                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                                            status === "Active" || status === "published"
                                                ? "bg-green-100 text-green-800"
                                                : status === "Suspended"
                                                ? "bg-red-100 text-red-800"
                                                : "bg-amber-100 text-amber-900 border border-amber-300"
                                        }`}
                                    >
                                        Status: {status === "pending_approval" || status === "Pending" ? "Pending Review" : status}
                                    </span>
                                </div>
                                <p className="text-xs text-gray-600 line-clamp-2 max-w-xl pt-1">
                                    {eventDesc}
                                </p>
                            </div>
                        </div>

                        {/* Admin Action Buttons */}
                        <div className="flex flex-wrap md:flex-col gap-2 w-full md:w-auto">
                            {(status !== "Active" && status !== "published") && (
                                <CustomButton
                                    className="bg-green-600 hover:bg-green-700 text-white text-xs font-semibold px-4 py-2 rounded-lg"
                                    onClick={handleApprove}
                                    showAnimation={isUpdatingEvent}
                                    disabled={isUpdatingEvent}
                                    animationColor={"text-white"}
                                >
                                    Approve & Publish
                                </CustomButton>
                            )}

                            {status !== "Suspended" && (
                                <CustomButton
                                    className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold px-4 py-2 rounded-lg"
                                    onClick={handleSuspend}
                                    showAnimation={isUpdatingEvent}
                                    disabled={isUpdatingEvent}
                                    animationColor={"text-white"}
                                >
                                    Suspend Event
                                </CustomButton>
                            )}

                            <CustomButton
                                className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold px-4 py-2 rounded-lg"
                                onClick={handleDelete}
                                showAnimation={isDeletingEvent}
                                disabled={isDeletingEvent}
                                animationColor={"text-white"}
                            >
                                Delete Event
                            </CustomButton>
                        </div>
                    </div>

                    {/* Pending Manual Review Banner */}
                    {(status === "pending_approval" || status === "Pending") && (
                        <div className="mt-5 p-4 rounded-xl border border-amber-300 bg-amber-50 text-left flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
                            <div>
                                <h4 className="font-bold text-amber-950 text-sm flex items-center gap-2">
                                    ⚠️ Manual Verification Required
                                </h4>
                                <p className="text-xs text-amber-800 mt-0.5 max-w-xl">
                                    This event was submitted by the organizer and is currently hidden from attendees. Please verify event date, venue/link, and ticket tiers. Approving will publish the event and enable public ticket checkout.
                                </p>
                            </div>
                            <CustomButton
                                className="bg-green-600 hover:bg-green-700 text-white text-xs font-bold px-5 py-2.5 rounded-lg shadow whitespace-nowrap cursor-pointer"
                                onClick={handleApprove}
                                showAnimation={isUpdatingEvent}
                                disabled={isUpdatingEvent}
                                animationColor={"text-white"}
                            >
                                ✓ Approve & Publish
                            </CustomButton>
                        </div>
                    )}

                    {/* Event Metrics & Details Grid */}
                    <div className="mt-8 border py-5 px-3 md:px-6 rounded-xl bg-white shadow-sm text-left">
                        <h3 className="text-[#393F4D] font-bold text-base">Event Overview</h3>

                        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {userData?.map(({ id, value, title }) => (
                                <div className="" key={id}>
                                    <label className="text-xs font-medium text-gray-500">
                                        {title}
                                    </label>
                                    <span className="block relative">
                                        <input
                                            type="text"
                                            className="input py-[10px] mt-1 text-sm bg-gray-50"
                                            disabled
                                            value={value ?? "N/A"}
                                        />
                                        <button
                                            className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                            onClick={() => handleCopy(String(value))}
                                            title="Copy value"
                                        >
                                            <GoCopy />
                                        </button>
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Registered Attendees Section */}
                    {eventAttendees && eventAttendees.length > 0 && (
                        <div className="mt-8 border py-5 px-3 md:px-6 rounded-xl bg-white shadow-sm text-left">
                            <h3 className="text-[#393F4D] font-bold text-base mb-4">
                                Registered Attendees ({eventAttendees.length})
                            </h3>

                            <div className="overflow-x-auto">
                                <table className="w-full text-xs text-left">
                                    <thead className="bg-gray-50 text-gray-600 uppercase text-[10px] tracking-wider border-b">
                                        <tr>
                                            <th className="py-2.5 px-3">Guest Name</th>
                                            <th className="py-2.5 px-3">Email</th>
                                            <th className="py-2.5 px-3">Tier</th>
                                            <th className="py-2.5 px-3">Amount</th>
                                            <th className="py-2.5 px-3">Check-in Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {eventAttendees.map((att, idx) => (
                                            <tr key={idx} className="hover:bg-gray-50">
                                                <td className="py-2.5 px-3 font-semibold text-gray-900">
                                                    {att.buyerName || att.attendeeName || "Guest"}
                                                </td>
                                                <td className="py-2.5 px-3 text-gray-500">
                                                    {att.email || "No email"}
                                                </td>
                                                <td className="py-2.5 px-3 font-medium text-gray-700">
                                                    {att.tierName || "General"}
                                                </td>
                                                <td className="py-2.5 px-3 font-semibold text-gray-900">
                                                    {Number(att.amount) > 0 ? `₦${Number(att.amount).toLocaleString()}` : "FREE"}
                                                </td>
                                                <td className="py-2.5 px-3">
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            att.checkedIn
                                                                ? "bg-green-100 text-green-800"
                                                                : "bg-gray-100 text-gray-600"
                                                        }`}
                                                    >
                                                        {att.checkedIn ? "Checked In" : "Pending"}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default EventDetailsPanel;
