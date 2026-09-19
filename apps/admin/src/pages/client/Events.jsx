import { CiSearch } from "react-icons/ci";
import { useEffect, useState } from "react";
import EventPanel from "../../components/events/EventPanel";
import { useGlobalContext } from "../../context/ContextExport";
import Loader from "../../components/common/Loader";

export const Events = () => {
    const {
        event,
        isGettingEvent,
        getEvent
    } = useGlobalContext();

    useEffect(() => {
        getEvent();
    }, []);

    const [searchTerm, setSearchTerm] = useState("");
    const [activeTab, setActiveTab] = useState("all");
    const [filteredData, setFilteredData] = useState([]);

    const pendingEventsCount = (event || []).filter(
        (item) => item?.status === "pending_approval" || item?.status === "Pending"
    ).length;

    const publishedEventsCount = (event || []).filter(
        (item) => item?.status === "published" || item?.status === "Active"
    ).length;

    const suspendedEventsCount = (event || []).filter(
        (item) =>
            item?.status === "Suspended" ||
            item?.status === "Cancelled" ||
            item?.status === "suspended" ||
            item?.status === "cancelled"
    ).length;

    // Filter data based on search term and active tab
    useEffect(() => {
        const query = searchTerm.toLowerCase();
        const results = (event || []).filter((item) => {
            const name = (item?.title || item?.eventName || "").toLowerCase();
            const type = (item?.category || item?.eventType || "").toLowerCase();
            const host = (item?.providerName || item?.creator?.creatorName || item?.eventHost || "").toLowerCase();

            const matchesQuery = name.includes(query) || type.includes(query) || host.includes(query);
            if (!matchesQuery) return false;

            const st = item?.status;
            if (activeTab === "pending") {
                return st === "pending_approval" || st === "Pending";
            }
            if (activeTab === "published") {
                return st === "published" || st === "Active";
            }
            if (activeTab === "suspended") {
                return (
                    st === "Suspended" ||
                    st === "Cancelled" ||
                    st === "suspended" ||
                    st === "cancelled"
                );
            }
            return true;
        });

        setFilteredData(results);
    }, [searchTerm, event, activeTab]);

    const handleSearch = (e) => {
        setSearchTerm(e.target.value);
    };

    return (
        <div className="pb-10 text-left">
            <div>
                <p className="text-xl text-text_1 font-semibold">Events Management</p>
                <p className="text-base text-text_2 mt-1">
                    Review organizer submissions, approve published events, and audit attendance.
                </p>
            </div>

            <div className="mt-5">
                {/* Status Tabs and Search Input */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4">
                    {/* Filter Tabs */}
                    <div className="flex items-center gap-2 overflow-x-auto">
                        <button
                            onClick={() => setActiveTab("all")}
                            className={`px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                                activeTab === "all"
                                    ? "bg-primary_b text-white shadow-sm"
                                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                            }`}
                        >
                            All Events
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/20">
                                {event?.length || 0}
                            </span>
                        </button>

                        <button
                            onClick={() => setActiveTab("pending")}
                            className={`px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                                activeTab === "pending"
                                    ? "bg-amber-600 text-white shadow-sm"
                                    : "bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100"
                            }`}
                        >
                            Pending Review
                            {pendingEventsCount > 0 && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-600 text-white font-bold animate-pulse">
                                    {pendingEventsCount}
                                </span>
                            )}
                        </button>

                        <button
                            onClick={() => setActiveTab("published")}
                            className={`px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                                activeTab === "published"
                                    ? "bg-green-700 text-white shadow-sm"
                                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                            }`}
                        >
                            Active / Published
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-800">
                                {publishedEventsCount}
                            </span>
                        </button>

                        <button
                            onClick={() => setActiveTab("suspended")}
                            className={`px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                                activeTab === "suspended"
                                    ? "bg-red-700 text-white shadow-sm"
                                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                            }`}
                        >
                            Suspended / Rejected
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-800">
                                {suspendedEventsCount}
                            </span>
                        </button>
                    </div>

                    {/* Search Input */}
                    <div className="relative">
                        <input
                            name="search_events"
                            type="text"
                            className="input pl-8 py-2 w-full sm:w-[260px] text-xs"
                            value={searchTerm}
                            onChange={handleSearch}
                            placeholder="Search by title, host, category"
                        />
                        <CiSearch className="absolute top-1/2 -translate-y-1/2 text-lg left-2 text-gray-400" />
                    </div>
                </div>

                {/* Pending Queue Attention Banner */}
                {activeTab === "pending" && (
                    <div className="mt-4 p-4 rounded-xl border border-amber-300 bg-amber-50 shadow-sm">
                        <h4 className="font-bold text-amber-950 text-sm flex items-center gap-2">
                            ⚠️ Admin Approval Queue ({pendingEventsCount} Event(s) Awaiting Review)
                        </h4>
                        <p className="text-xs text-amber-800 mt-1">
                            These events were submitted by organizers and strictly require manual verification before appearing in the public catalog or accepting ticket purchases. Review each event's venue, pricing, and perks before approving.
                        </p>
                    </div>
                )}

                {/* Cards Panel */}
                <div className="mt-4">
                    {isGettingEvent ? (
                        <div className="flex_center min-h-[30vh]">
                            <Loader />
                        </div>
                    ) : filteredData.length === 0 ? (
                        <div className="py-16 text-center border border-dashed rounded-xl bg-gray-50/50 mt-6">
                            <p className="text-gray-500 text-sm">
                                {activeTab === "pending"
                                    ? "No events currently pending review."
                                    : "No events match the selected filter."}
                            </p>
                        </div>
                    ) : (
                        <EventPanel filteredData={filteredData} />
                    )}
                </div>
            </div>
        </div>
    );
};
