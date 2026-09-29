import { CiSearch } from "react-icons/ci";
import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import CoursePanel from "../../components/courses/CoursePanel";
import { useGlobalContext } from "../../context/ContextExport";
import { getOpenCourseDisputesFunc } from "../../lib/services";
import Loader from "../../components/common/Loader";

const TABS = [
    { key: "all", label: "All Courses" },
    { key: "disputed", label: "Exam Disputes" },
    { key: "pendingReview", label: "Pending Review" },
    { key: "published", label: "Published" },
    { key: "rejected", label: "Rejected" },
    { key: "unpublished", label: "Unpublished" },
];

export const Courses = () => {
    const { courses, isGettingCourses, getCourses } = useGlobalContext();
    const [openDisputes, setOpenDisputes] = useState([]);

    useEffect(() => {
        getCourses();
        getOpenCourseDisputesFunc().then((res) => {
            setOpenDisputes(res || []);
        });
    }, []);

    const [searchTerm, setSearchTerm] = useState("");
    const [activeTab, setActiveTab] = useState("all");
    const [filteredData, setFilteredData] = useState([]);

    const countByStatus = (status) => (courses || []).filter((item) => item?.status === status).length;

    const pendingCount = countByStatus("pendingReview");
    const publishedCount = countByStatus("published");
    const rejectedCount = countByStatus("rejected");
    const unpublishedCount = countByStatus("unpublished");

    const disputedCourseIds = new Set(openDisputes.map((d) => d.courseId));
    const disputedCount = openDisputes.length;

    const tabCounts = {
        all: courses?.length || 0,
        disputed: disputedCount,
        pendingReview: pendingCount,
        published: publishedCount,
        rejected: rejectedCount,
        unpublished: unpublishedCount,
    };

    // Filter data based on search term and active tab
    useEffect(() => {
        const query = searchTerm.toLowerCase();
        const results = (courses || []).filter((item) => {
            const title = (item?.title || "").toLowerCase();
            const providerName = (item?.providerName || "").toLowerCase();

            const matchesQuery = title.includes(query) || providerName.includes(query);
            if (!matchesQuery) return false;

            if (activeTab === "all") return true;
            if (activeTab === "disputed") return disputedCourseIds.has(item?.id);
            return item?.status === activeTab;
        });

        setFilteredData(results);
    }, [searchTerm, courses, activeTab, openDisputes]);

    const handleSearch = (e) => {
        setSearchTerm(e.target.value);
    };

    return (
        <div className="pb-10 text-left">
            <div>
                <p className="text-xl text-text_1 font-semibold">Courses Management</p>
                <p className="text-base text-text_2 mt-1">
                    Review provider course submissions, approve or reject, and monitor enrollments,
                    exam disputes, and certificates.
                </p>
            </div>

            <div className="mt-5">
                {/* Status Tabs and Search Input */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4">
                    {/* Filter Tabs */}
                    <div className="flex items-center gap-2 overflow-x-auto">
                        {TABS.map((tab) => (
                            <button
                                key={tab.key}
                                onClick={() => setActiveTab(tab.key)}
                                className={`px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                                    activeTab === tab.key
                                        ? tab.key === "disputed"
                                            ? "bg-rose-700 text-white shadow-sm"
                                            : tab.key === "pendingReview"
                                            ? "bg-amber-600 text-white shadow-sm"
                                            : tab.key === "published"
                                            ? "bg-green-700 text-white shadow-sm"
                                            : tab.key === "rejected" || tab.key === "unpublished"
                                            ? "bg-red-700 text-white shadow-sm"
                                            : "bg-primary_b text-white shadow-sm"
                                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                                }`}
                            >
                                {tab.label}
                                {tab.key === "disputed" && disputedCount > 0 ? (
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-600 text-white font-bold animate-pulse">
                                        {disputedCount}
                                    </span>
                                ) : tab.key === "pendingReview" && pendingCount > 0 ? (
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-600 text-white font-bold animate-pulse">
                                        {pendingCount}
                                    </span>
                                ) : (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/20">
                                        {tabCounts[tab.key]}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>

                    {/* Search Input */}
                    <div className="relative">
                        <input
                            name="search_courses"
                            type="text"
                            className="input pl-8 py-2 w-full sm:w-[260px] text-xs"
                            value={searchTerm}
                            onChange={handleSearch}
                            placeholder="Search by title or provider"
                        />
                        <CiSearch className="absolute top-1/2 -translate-y-1/2 text-lg left-2 text-gray-400" />
                    </div>
                </div>

                {/* Dispute Alert Callout Banner */}
                {disputedCount > 0 && activeTab !== "disputed" && (
                    <div className="mt-4 p-4 rounded-xl border border-rose-200 bg-rose-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                        <div className="flex items-center gap-3">
                            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
                            <div>
                                <p className="text-xs font-bold text-rose-900">
                                    {disputedCount} course exam grade dispute(s) require admin evidence review
                                </p>
                                <p className="text-[11px] text-rose-700 mt-0.5">
                                    Learners have disputed exam grades. Inspect provider marking schemes and student submissions to make a fair ruling.
                                </p>
                            </div>
                        </div>
                        <button
                            onClick={() => setActiveTab("disputed")}
                            className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 shrink-0 cursor-pointer shadow-xs self-start sm:self-auto"
                        >
                            Review Disputes ({disputedCount})
                        </button>
                    </div>
                )}

                {/* Pending Queue Attention Banner */}
                {activeTab === "pendingReview" && (
                    <div className="mt-4 p-4 rounded-xl border border-amber-300 bg-amber-50 shadow-sm">
                        <h4 className="font-bold text-amber-950 text-sm flex items-center gap-2">
                            ⚠️ Admin Approval Queue ({pendingCount} Course(s) Awaiting Review)
                        </h4>
                        <p className="text-xs text-amber-800 mt-1">
                            These courses were submitted by providers and require manual verification of
                            content, exam configuration, and certification setup before appearing in the
                            public catalog.
                        </p>
                    </div>
                )}

                {/* Cards Panel */}
                <div className="mt-4">
                    {isGettingCourses ? (
                        <div className="flex_center min-h-[30vh]">
                            <Loader />
                        </div>
                    ) : filteredData.length === 0 ? (
                        <div className="py-16 text-center border border-dashed rounded-xl bg-gray-50/50 mt-6">
                            <p className="text-gray-500 text-sm">
                                {activeTab === "pendingReview"
                                    ? "No courses currently pending review."
                                    : "No courses match the selected filter."}
                            </p>
                        </div>
                    ) : (
                        <CoursePanel filteredData={filteredData} />
                    )}
                </div>
            </div>
        </div>
    );
};

export default Courses;
