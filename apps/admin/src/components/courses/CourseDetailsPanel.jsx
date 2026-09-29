import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { GoCopy } from "react-icons/go";
import { format, isValid } from "date-fns";
import { handleCopy } from "../../lib/func";
import { useGlobalContext } from "../../context/ContextExport";
import Loader from "../common/Loader";
import CustomButton from "../common/CustomButton";
import CustomModal from "../common/CustomModal";
import ExamDisputeDossierModal from "./ExamDisputeDossierModal";

const formatTs = (ts) => {
    if (!ts) return "—";
    if (ts.toDate && typeof ts.toDate === "function") {
        return format(ts.toDate(), "MMM d, yyyy 'at' h:mm a");
    }
    if (ts.seconds) {
        return format(new Date(ts.seconds * 1000), "MMM d, yyyy 'at' h:mm a");
    }
    const d = new Date(ts);
    if (isValid(d)) {
        return format(d, "MMM d, yyyy 'at' h:mm a");
    }
    return "—";
};

const STATUS_STYLES = {
    pendingReview: { label: "Pending Review", bg: "bg-amber-100 text-amber-900 border border-amber-300" },
    published: { label: "Published", bg: "bg-green-100 text-green-800" },
    rejected: { label: "Rejected", bg: "bg-red-100 text-red-800" },
    unpublished: { label: "Unpublished", bg: "bg-gray-200 text-gray-800" },
    draft: { label: "Draft", bg: "bg-gray-100 text-gray-600" },
};

const CourseDetailsPanel = () => {
    const { courseId } = useParams();
    const {
        getCurrentCourse,
        currentCourse: data,
        isGettingCurrentCourse,
        courseEnrollments,
        courseCertificates,
        courseAnswerKey,
        approveCourse,
        rejectCourse,
        unpublishCourse,
        revokeCertificate,
        resolveExamDispute,
        isUpdatingCourse,
        isRevokingCertificate,
        isResolvingDispute,
    } = useGlobalContext();

    useEffect(() => {
        if (courseId) getCurrentCourse(courseId);
    }, [courseId]);

    // Reject course modal
    const [showRejectModal, setShowRejectModal] = useState(false);
    const [rejectReason, setRejectReason] = useState("");

    // Unpublish course modal
    const [showUnpublishModal, setShowUnpublishModal] = useState(false);
    const [unpublishReason, setUnpublishReason] = useState("");

    // Revoke certificate modal
    const [revokeTargetId, setRevokeTargetId] = useState(null);
    const [revokeReason, setRevokeReason] = useState("");

    // Resolve dispute modal
    const [disputeTarget, setDisputeTarget] = useState(null);

    if (isGettingCurrentCourse) {
        return (
            <div className="min-h-[50vh] flex_center">
                <Loader />
            </div>
        );
    }

    if (!data) {
        return (
            <div className="py-12 text-center">
                <p className="text-gray-500">Course not found.</p>
                <Link to="/courses" className="text-blue-600 font-medium text-sm mt-2 inline-block">
                    ← Back to Courses
                </Link>
            </div>
        );
    }

    const status = data?.status || "draft";
    const statusStyle = STATUS_STYLES[status] || { label: status, bg: "bg-gray-100 text-gray-700" };
    const examConfig = data?.examConfig || {};

    const handleApprove = async () => {
        await approveCourse(courseId);
    };

    const handleRejectSubmit = async (event) => {
        event.preventDefault();
        await rejectCourse(courseId, rejectReason);
        setRejectReason("");
        setShowRejectModal(false);
    };

    const handleUnpublishSubmit = async (event) => {
        event.preventDefault();
        await unpublishCourse(courseId, unpublishReason);
        setUnpublishReason("");
        setShowUnpublishModal(false);
    };

    const handleRevokeSubmit = async (event) => {
        event.preventDefault();
        await revokeCertificate(revokeTargetId, revokeReason, courseId);
        setRevokeReason("");
        setRevokeTargetId(null);
    };

    const openDisputeModal = (enrollment) => {
        setDisputeTarget(enrollment);
    };

    const handleResolveFromDossier = async (resolution, overrideScore, adminNotes) => {
        if (!disputeTarget) return;
        await resolveExamDispute(
            disputeTarget.id,
            resolution,
            overrideScore,
            adminNotes,
            courseId
        );
        setDisputeTarget(null);
    };

    const courseInfo = [
        { id: 1, title: "Provider", value: data?.providerName || "—" },
        { id: 2, title: "Category", value: data?.category || "—" },
        { id: 3, title: "Level", value: data?.level || "—" },
        { id: 4, title: "Price", value: `₦${Number(data?.price || 0).toLocaleString("en-NG")}` },
        { id: 5, title: "Duration (hours)", value: data?.durationHours ?? "—" },
        { id: 6, title: "Enrolled Count", value: data?.enrolledCount ?? 0 },
        { id: 7, title: "Rating", value: `${data?.rating ?? 0} (${data?.ratingCount ?? 0} ratings)` },
        { id: 8, title: "Certification Enabled", value: data?.certificationEnabled ? "Yes" : "No" },
    ];

    const examInfo = [
        { id: 1, title: "Exam Title", value: examConfig?.title || "—" },
        { id: 2, title: "Duration (minutes)", value: examConfig?.durationMinutes ?? "—" },
        { id: 3, title: "Passing Score (%)", value: examConfig?.passingScorePercentage ?? "—" },
        { id: 4, title: "Max Attempts", value: examConfig?.maxAttempts ?? "—" },
        { id: 5, title: "Cooldown (hours)", value: examConfig?.cooldownHours ?? "—" },
        { id: 6, title: "Schedule Type", value: examConfig?.scheduleType || "—" },
        { id: 7, title: "Question Count", value: examConfig?.questions?.length ?? 0 },
    ];

    return (
        <div>
            {/* Header Card */}
            <div className="mt-5 p-5 flex flex-col md:flex-row border py-5 px-3 md:px-6 rounded-xl justify-between items-start md:items-center gap-4 bg-white shadow-sm">
                <div className="flex flex-col md:flex-row gap-4 items-start md:items-center">
                    <img
                        src={
                            data?.thumbnailUrl ||
                            "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4?auto=format&fit=crop&w=400&q=80"
                        }
                        alt={data?.title}
                        className="w-28 h-28 md:w-36 md:h-36 object-cover rounded-lg shadow"
                    />

                    <div className="text-left space-y-1">
                        <h2 className="text-lg font-bold text-gray-900">{data?.title || "Untitled Course"}</h2>
                        <p className="text-xs text-gray-500">By {data?.providerName || "Unknown Provider"}</p>
                        <div className="flex items-center gap-2 pt-1">
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${statusStyle.bg}`}>
                                Status: {statusStyle.label}
                            </span>
                        </div>
                        <p className="text-xs text-gray-600 line-clamp-2 max-w-xl pt-1">
                            {data?.description || "No description provided."}
                        </p>
                    </div>
                </div>

                {/* Admin Action Buttons */}
                <div className="flex flex-wrap md:flex-col gap-2 w-full md:w-auto">
                    {status === "pendingReview" && (
                        <>
                            <CustomButton
                                className="bg-green-600 hover:bg-green-700 text-white text-xs font-semibold px-4 py-2 rounded-lg"
                                onClick={handleApprove}
                                showAnimation={isUpdatingCourse}
                                disabled={isUpdatingCourse}
                                animationColor={"text-white"}
                            >
                                Approve & Publish
                            </CustomButton>
                            <CustomButton
                                className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold px-4 py-2 rounded-lg"
                                onClick={() => setShowRejectModal(true)}
                                disabled={isUpdatingCourse}
                            >
                                Reject
                            </CustomButton>
                        </>
                    )}

                    {status === "published" && (
                        <CustomButton
                            className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold px-4 py-2 rounded-lg"
                            onClick={() => setShowUnpublishModal(true)}
                            disabled={isUpdatingCourse}
                        >
                            Unpublish Course
                        </CustomButton>
                    )}
                </div>
            </div>

            {/* Pending Review Banner */}
            {status === "pendingReview" && (
                <div className="mt-5 p-4 rounded-xl border border-amber-300 bg-amber-50 text-left flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
                    <div>
                        <h4 className="font-bold text-amber-950 text-sm flex items-center gap-2">
                            ⚠️ Manual Verification Required
                        </h4>
                        <p className="text-xs text-amber-800 mt-0.5 max-w-xl">
                            This course was submitted by the provider and is hidden from the public catalog. Review
                            the modules, exam configuration, and certification setup before approving.
                        </p>
                    </div>
                </div>
            )}

            {/* Rejection Info */}
            {status === "rejected" && (
                <div className="mt-5 p-4 rounded-xl border border-red-200 bg-red-50 text-left shadow-sm">
                    <h4 className="font-bold text-red-900 text-sm">Rejected</h4>
                    <p className="text-xs text-red-800 mt-1">Reason: {data?.rejectionReason || "—"}</p>
                    <p className="text-[11px] text-red-700 mt-1">
                        By {data?.rejectedBy || "—"} on {formatTs(data?.rejectedAt)}
                    </p>
                </div>
            )}

            {/* Unpublish Info */}
            {status === "unpublished" && (
                <div className="mt-5 p-4 rounded-xl border border-gray-300 bg-gray-50 text-left shadow-sm">
                    <h4 className="font-bold text-gray-900 text-sm">Unpublished</h4>
                    <p className="text-xs text-gray-800 mt-1">Reason: {data?.unpublishReason || "—"}</p>
                    <p className="text-[11px] text-gray-700 mt-1">
                        By {data?.unpublishedBy || "—"} on {formatTs(data?.unpublishedAt)}
                    </p>
                </div>
            )}

            {/* Course Overview */}
            <div className="mt-8 border py-5 px-3 md:px-6 rounded-xl bg-white shadow-sm text-left">
                <h3 className="text-[#393F4D] font-bold text-base">Course Overview</h3>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {courseInfo.map(({ id, value, title }) => (
                        <div key={id}>
                            <label className="text-xs font-medium text-gray-500">{title}</label>
                            <span className="block relative">
                                <input
                                    type="text"
                                    className="input py-[10px] mt-1 text-sm bg-gray-50"
                                    disabled
                                    value={value ?? "N/A"}
                                />
                            </span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Exam Config Summary */}
            <div className="mt-8 border py-5 px-3 md:px-6 rounded-xl bg-white shadow-sm text-left">
                <h3 className="text-[#393F4D] font-bold text-base">Exam Configuration</h3>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {examInfo.map(({ id, value, title }) => (
                        <div key={id}>
                            <label className="text-xs font-medium text-gray-500">{title}</label>
                            <span className="block relative">
                                <input
                                    type="text"
                                    className="input py-[10px] mt-1 text-sm bg-gray-50"
                                    disabled
                                    value={value ?? "N/A"}
                                />
                            </span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Enrollments Table */}
            <div className="mt-8 border py-5 px-3 md:px-6 rounded-xl bg-white shadow-sm text-left">
                <h3 className="text-[#393F4D] font-bold text-base mb-4">
                    Enrollments ({courseEnrollments?.length || 0})
                </h3>

                {courseEnrollments && courseEnrollments.length > 0 ? (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                            <thead className="bg-gray-50 text-gray-600 uppercase text-[10px] tracking-wider border-b">
                                <tr>
                                    <th className="py-2.5 px-3">Learner</th>
                                    <th className="py-2.5 px-3">Payment</th>
                                    <th className="py-2.5 px-3">Exam Status</th>
                                    <th className="py-2.5 px-3">Score</th>
                                    <th className="py-2.5 px-3">Passed</th>
                                    <th className="py-2.5 px-3">Dispute</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {courseEnrollments.map((en) => (
                                    <tr key={en.id} className="hover:bg-gray-50 align-top">
                                        <td className="py-2.5 px-3">
                                            <p className="font-semibold text-gray-900">{en.userName || "Learner"}</p>
                                            <p className="text-[10px] text-gray-500">{en.userEmail || "—"}</p>
                                        </td>
                                        <td className="py-2.5 px-3">
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                    en.paymentStatus === "paid"
                                                        ? "bg-green-100 text-green-800"
                                                        : "bg-gray-100 text-gray-600"
                                                }`}
                                            >
                                                {en.paymentStatus || "unpaid"}
                                            </span>
                                        </td>
                                        <td className="py-2.5 px-3 text-gray-700">
                                            {en.examSchedule?.status || "not_scheduled"}
                                        </td>
                                        <td className="py-2.5 px-3 font-semibold text-gray-900">
                                            {en.finalGradePercentage !== undefined && en.finalGradePercentage !== null
                                                ? `${en.finalGradePercentage}%`
                                                : "—"}
                                        </td>
                                        <td className="py-2.5 px-3">
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                    en.passed
                                                        ? "bg-green-100 text-green-800"
                                                        : "bg-gray-100 text-gray-600"
                                                }`}
                                            >
                                                {en.passed ? "Passed" : "Not Passed"}
                                            </span>
                                        </td>
                                        <td className="py-2.5 px-3">
                                            {en.disputeStatus === "open" ? (
                                                <div className="space-y-1.5">
                                                    <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800">
                                                        Disputed
                                                    </span>
                                                    <p className="text-[10px] text-gray-600 max-w-[220px]">
                                                        &quot;{en.disputeReason}&quot;
                                                    </p>
                                                    <button
                                                        type="button"
                                                        className="text-[10px] font-semibold bg-blue-600 text-white px-2 py-1 rounded"
                                                        onClick={() => openDisputeModal(en)}
                                                    >
                                                        Resolve Dispute
                                                    </button>
                                                </div>
                                            ) : en.disputeStatus === "resolved" ? (
                                                <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                                                    Resolved
                                                </span>
                                            ) : (
                                                <span className="text-gray-400">—</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="text-xs text-gray-500">No enrollments yet.</p>
                )}
            </div>

            {/* Certificates */}
            <div className="mt-8 border py-5 px-3 md:px-6 rounded-xl bg-white shadow-sm text-left">
                <h3 className="text-[#393F4D] font-bold text-base mb-4">
                    Certificates ({courseCertificates?.length || 0})
                </h3>

                {courseCertificates && courseCertificates.length > 0 ? (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                            <thead className="bg-gray-50 text-gray-600 uppercase text-[10px] tracking-wider border-b">
                                <tr>
                                    <th className="py-2.5 px-3">Certificate ID</th>
                                    <th className="py-2.5 px-3">Student</th>
                                    <th className="py-2.5 px-3">Final Grade</th>
                                    <th className="py-2.5 px-3">Status</th>
                                    <th className="py-2.5 px-3">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {courseCertificates.map((cert) => (
                                    <tr key={cert.id} className="hover:bg-gray-50">
                                        <td className="py-2.5 px-3 font-mono text-gray-700">
                                            <div className="flex items-center gap-1">
                                                {cert.id}
                                                <button onClick={() => handleCopy(cert.id)}>
                                                    <GoCopy className="w-3 h-3 text-gray-400 hover:text-gray-600" />
                                                </button>
                                            </div>
                                        </td>
                                        <td className="py-2.5 px-3 font-semibold text-gray-900">
                                            {cert.studentName || "—"}
                                        </td>
                                        <td className="py-2.5 px-3 font-semibold text-gray-900">
                                            {cert.finalGrade ?? "—"}%
                                        </td>
                                        <td className="py-2.5 px-3">
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                    cert.isValid === false
                                                        ? "bg-red-100 text-red-800"
                                                        : "bg-green-100 text-green-800"
                                                }`}
                                            >
                                                {cert.isValid === false ? "Revoked" : "Valid"}
                                            </span>
                                            {cert.isValid === false && cert.revokeReason && (
                                                <p className="text-[10px] text-gray-500 mt-1 max-w-[180px]">
                                                    {cert.revokeReason}
                                                </p>
                                            )}
                                        </td>
                                        <td className="py-2.5 px-3">
                                            {cert.isValid !== false && (
                                                <button
                                                    type="button"
                                                    className="text-[10px] font-semibold bg-red-600 text-white px-2 py-1 rounded"
                                                    onClick={() => setRevokeTargetId(cert.id)}
                                                >
                                                    Revoke
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="text-xs text-gray-500">No certificates issued yet.</p>
                )}
            </div>

            {/* Reject Course Modal */}
            <CustomModal isOpen={showRejectModal} setIsOpen={setShowRejectModal} title={"Reason for Rejection"}>
                <form onSubmit={handleRejectSubmit}>
                    <label>
                        <textarea
                            value={rejectReason}
                            onChange={(event) => setRejectReason(event.target.value)}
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
                        showAnimation={isUpdatingCourse}
                        disabled={isUpdatingCourse}
                        animationColor={"text-red_1"}
                    >
                        Reject Course
                    </CustomButton>

                    <CustomButton
                        type="button"
                        className="ml-3 border px-3 py-1.5 rounded-md text-sm"
                        onClick={() => setShowRejectModal(false)}
                    >
                        Cancel
                    </CustomButton>
                </form>
            </CustomModal>

            {/* Unpublish Course Modal */}
            <CustomModal isOpen={showUnpublishModal} setIsOpen={setShowUnpublishModal} title={"Reason for Unpublishing"}>
                <form onSubmit={handleUnpublishSubmit}>
                    <label>
                        <textarea
                            value={unpublishReason}
                            onChange={(event) => setUnpublishReason(event.target.value)}
                            rows={3}
                            className="input bg-transparent text-white"
                            placeholder="Explain why this course is being removed from the catalog..."
                            required
                        />
                    </label>
                    <br />

                    <CustomButton
                        className="mt-4 inline-flex items-center gap-2 rounded-md bg-amber-700 py-1.5 px-3 text-sm/6 font-semibold text-white shadow-inner shadow-white/10 focus:outline-none"
                        type="submit"
                        showAnimation={isUpdatingCourse}
                        disabled={isUpdatingCourse}
                        animationColor={"text-white"}
                    >
                        Unpublish Course
                    </CustomButton>

                    <CustomButton
                        type="button"
                        className="ml-3 border px-3 py-1.5 rounded-md text-sm"
                        onClick={() => setShowUnpublishModal(false)}
                    >
                        Cancel
                    </CustomButton>
                </form>
            </CustomModal>

            {/* Revoke Certificate Modal */}
            <CustomModal
                isOpen={!!revokeTargetId}
                setIsOpen={() => setRevokeTargetId(null)}
                title={"Reason for Revoking Certificate"}
            >
                <form onSubmit={handleRevokeSubmit}>
                    <label>
                        <textarea
                            value={revokeReason}
                            onChange={(event) => setRevokeReason(event.target.value)}
                            rows={3}
                            className="input bg-transparent text-white"
                            placeholder="Explain why this certificate is being revoked..."
                            required
                        />
                    </label>
                    <br />

                    <CustomButton
                        className="mt-4 inline-flex items-center gap-2 rounded-md bg-red-700 py-1.5 px-3 text-sm/6 font-semibold text-white shadow-inner shadow-white/10 focus:outline-none"
                        type="submit"
                        showAnimation={isRevokingCertificate}
                        disabled={isRevokingCertificate}
                        animationColor={"text-white"}
                    >
                        Revoke Certificate
                    </CustomButton>

                    <CustomButton
                        type="button"
                        className="ml-3 border px-3 py-1.5 rounded-md text-sm"
                        onClick={() => setRevokeTargetId(null)}
                    >
                        Cancel
                    </CustomButton>
                </form>
            </CustomModal>

            {/* Resolve Exam Dispute Dossier Modal */}
            <ExamDisputeDossierModal
                isOpen={!!disputeTarget}
                onClose={() => setDisputeTarget(null)}
                enrollment={disputeTarget}
                course={data}
                answerKey={courseAnswerKey}
                onResolve={handleResolveFromDossier}
                isResolving={isResolvingDispute}
            />
        </div>
    );
};

export default CourseDetailsPanel;
