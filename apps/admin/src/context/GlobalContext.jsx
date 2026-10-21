import {useRef, useState, useCallback} from "react";
import { GlobalContext } from "./ContextExport";
import {
    deleteEventFunc,
    deleteUsersFunc,
    getActiveUsers,
    getEventAttendeesFunc,
    getEventFunc,
    getOrdersFunc,
    getProvidersFunc,
    getRecentUsers,
    getSingleDoc,
    getSingleEventFunc,
    getTotalOrders,
    getTotalProviders,
    getTotalUsers,
    getTransactionFunc,
    getUsers,
    getUserWalletFunc,
    getUserWorkProof,
    getWithdrawalFunc,
    updateEventDetails,
    updateFunc,
    updateWithdrawalStatus,
    updateWorkProofDocument,
    updateSingleDocument,
    updateCertificateStatus,
    batchUpdateEntireVerification,
    subscribeToAllVerifications,
    getProviderUserProfile,
    getCoursesFunc,
    getCourseByIdFunc,
    getCourseEnrollmentsFunc,
    getCourseCertificatesFunc,
    approveCourseFn,
    rejectCourseFn,
    unpublishCourseFn,
    revokeCertificateFn,
    resolveExamDisputeFn,
    getCourseAnswerKeyFunc
} from "../lib/services";
import toast from "react-hot-toast";

const GlobalContextProvider = ({ children }) => {
    // Get all users
    const [users, setUsers] = useState([]);
    const [isGettingUsers, setIsGettingUsers] = useState(true);
    const getAlluser = async () => {
        setIsGettingUsers(true);
        try {
            const res = await getUsers();
            const fData = res?.docs?.map((doc) => ({
                ...doc.data(), id: doc.id
            }));
            setUsers(fData);
            // console.log("user ", users)
        } catch (error) {
            console.error("Error fetching users:", error);
            toast.error("Failed to fetch users.");
        } finally {
            setIsGettingUsers(false);
        }
    };

    // Get single user
    const [currentUser, setCurrentUser] = useState([]);
    const [isGettingCurrentUser, setIsGettingCurrentUser] = useState(true);

    const getSingleUser = async (userId) => {
        setIsGettingCurrentUser(true);
        try {
            const res = await getSingleDoc("users", userId);
            if (res.exists()) {
                const userData = res.data();
                setCurrentUser(userData); // Update the state with the user's data
            } else {
                console.log("No such document!");
                setCurrentUser([]); // Reset state if no document found
            }
        } catch (error) {
            console.error("Error fetching user:", error);
            toast.error("Failed to fetch user.");
            setCurrentUser(null); // Reset state on error
        } finally {
            setIsGettingCurrentUser(false);
        }
    };

    // Delete item
    const [deleteItemId, setDeleteItemId] = useState(0);

    const deleteItem = async (deletePath, deleteId, successFunc = () => { }, finalFunc = () => { }) => {
        setDeleteItemId(deleteId);
        try {
            await deleteUsersFunc(deletePath, deleteId);
            toast.success("Item deleted successfully.");
            successFunc();
        } catch (error) {
            console.error("Error deleting item:", error);
            toast.error("Failed to delete item.");
        } finally {
            setDeleteItemId(0);
            finalFunc();
        }
    };

    // Update item
    const updateItem = async (updatePath, updateId, itemUpdate) => {
        try {
            await updateFunc(updatePath, updateId, itemUpdate);
            toast.success("Item updated successfully.");
        } catch (error) {
            console.error("Error updating item:", error);
            toast.error("Failed to update item.");
        }
    };

    // get recent users
    const [recentUsers, setRecentUsers] = useState([]);
    const [isGettingRecentUsers, setIsGettingRecentUsers] = useState(true);

    const fetchRecentUsers = async (limitNumber = 5) => {
        setIsGettingRecentUsers(true);
        try {
            const recentUsersData = await getRecentUsers(limitNumber);
            console.log("recentUsersData", recentUsersData)
            setRecentUsers(recentUsersData);
        } catch (error) {
            console.error("Error fetching recent users:", error);
            toast.error("Failed to fetch recent users.");
        } finally {
            setIsGettingRecentUsers(false);
        }
    };

    // State for active users
    const [activeUsers, setActiveUsers] = useState([]);
    const [isGettingActiveUsers, setIsGettingActiveUsers] = useState(true);

    const fetchActiveUsers = async () => {
        setIsGettingActiveUsers(true);
        try {
            const activeUsersData = await getActiveUsers();
            setActiveUsers(activeUsersData);
        } catch (error) {
            console.error("Error fetching active users:", error);
            toast.error("Failed to fetch active users.");
        } finally {
            setIsGettingActiveUsers(false);
        }
    };

    // getProvidersFunc
    const [providers, setProviders] = useState([])
    const [isGettingProviders, setIsGettingProviders] = useState(true);

    const getAllProviders = async () => {
        setIsGettingProviders(true);
        try {
            const res = await getProvidersFunc();
            console.log("res", res)

            setProviders(res);
        } catch (error) {
            console.error("Error fetching Providers:", error);
            toast.error("Failed to fetch Providers.");
        } finally {
            setIsGettingProviders(false);
        }
    };

    // Get  provider documents 
    const [currentProvider, setCurrentProvider] = useState([]);
    const [isGettingCurrentProvider, setIsGettingCurrentProvider] = useState(true);

    const getProviderDoc = async (docId, userId) => {
        setIsGettingCurrentProvider(true);
        try {
            const res = await getSingleDoc("verification", docId || null, userId ? { userId: userId } : null);
            if (res && (typeof res.exists === "function" ? res.exists() : Boolean(res))) {
                const userData = typeof res.data === "function" ? res.data() : res;
                setCurrentProvider(userData); // Update the state with the user's data
            } else {
                console.log("No such document!");
                setCurrentProvider([]); // Reset state if no document found
            }
        } catch (error) {
            console.error("Error fetching Provider doc:", error);
            setCurrentProvider(null); // Reset state on error
        } finally {
            setIsGettingCurrentProvider(false);
        }
    };

    // update verification documents
    const [updatingState, setUpdatingState] = useState(false);



    const handleUpdateCertificate = async (
        verificationDocId,
        certificateId,
        newStatus,
        rejectionNotes = ""
    ) => {
        setUpdatingState(true);
        try {
            const result = await updateCertificateStatus(
                verificationDocId,
                certificateId,
                newStatus,
                rejectionNotes
            );

            const statusLabel = newStatus === "approved" ? "approved" : "rejected";
            toast.success(`Certificate ${statusLabel} successfully!`);

            if (result.overallStatus) {
                const { verified, status } = result.overallStatus;

                if (verified && status === 'approved') {
                    toast.success("🎉 All documents and certificates approved! Field expert verification complete.");
                } else if (status === 'rejected') {
                    toast.info("Note: Overall verification status is now rejected.");
                } else if (status === 'pending') {
                    toast.info("Overall verification status remains pending.");
                }
            }

            // Refresh the verification data
            await subscribeToWorkProof(userId);

        } catch (e) {
            console.error(`Failed to update certificate. ${e.message}`);
        } finally {
            setUpdatingState(false);
        }
    };

    const handleUpdateSingleDocument = async (
        docId,
        documentType,
        newStatus,
        rejectionNotes = "",
        userId
    ) => {
        setUpdatingState(true);
        try {
            const result = await updateSingleDocument(
                docId,
                documentType,
                newStatus,
                rejectionNotes,
                userId
            );

            // Generate appropriate success message
            const documentTypeLabel = {
                governmentId: "Government ID",
                passport: "Passport Photo",
                utilityBill: "Utility Bill",
                video: "Work Proof Video"
            }[documentType] || "Document";

            const statusLabel = newStatus === "approved" ? "approved" : "rejected";

            toast.success(`${documentTypeLabel} ${statusLabel} successfully!`);

            if (result.overallStatus) {
                const { verified, status } = result.overallStatus;

                if (verified && status === 'approved') {
                    const collectionLabel = result.collectionType === "field-experts"
                        ? "Field Expert"
                        : "Service Provider";
                    toast.success(`🎉 All documents approved! ${collectionLabel} verification complete.`);
                } else if (status === 'rejected') {
                    toast.info("Note: Overall verification status is now rejected.");
                } else if (status === 'pending') {
                    toast.info("Overall verification status remains pending.");
                }
            }

            // // Refresh the verification document data
            // await getProviderDoc(docId);

        } catch (e) {
            console.error(`Failed to update ${documentType}. ${e.message}`);
        } finally {
            setUpdatingState(false);
        }
    };

    /**
     * Update all documents at once (legacy function)
     * Use this when you want to approve/reject everything together
     */
    const handleUpdateAllVerifications = async (
        docId,
        newStatus,
        isVerified,
        rejectionNotes = "",
        userId
    ) => {
        setUpdatingState(true);
        try {
            await updateAllVerifications(docId, newStatus, isVerified, rejectionNotes, userId);

            const successMessage = newStatus === "approved"
                ? "All documents approved successfully!"
                : "All documents rejected.";

            toast.success(successMessage);
            // await getProviderDoc(docId);

        } catch (error) {
            console.error("Failed to update verifications.",error);
        } finally {
            setUpdatingState(false);
        }
    };

    // Real-time all verifications feed
    const [allVerifications, setAllVerifications] = useState([]);
    const [isGettingAllVerifications, setIsGettingAllVerifications] = useState(true);
    const allVerificationsUnsubRef = useRef(null);

    const subscribeToAllVerificationsListener = () => {
        if (allVerificationsUnsubRef.current) {
            allVerificationsUnsubRef.current();
            allVerificationsUnsubRef.current = null;
        }

        setIsGettingAllVerifications(true);
        const unsubscribe = subscribeToAllVerifications(
            (list) => {
                setAllVerifications(list);
                setIsGettingAllVerifications(false);
            },
            (err) => {
                console.error("Error subscribing to verifications:", err);
                setIsGettingAllVerifications(false);
            }
        );
        allVerificationsUnsubRef.current = unsubscribe;
    };

    const handleBatchUpdateVerification = async (verificationDocId, newStatus, rejectionNotes = "", userId) => {
        setUpdatingState(true);
        try {
            const result = await batchUpdateEntireVerification(
                verificationDocId,
                newStatus,
                rejectionNotes,
                userId
            );

            if (newStatus === "approved") {
                toast.success("Dossier successfully approved! Provider permissions granted.");
            } else {
                toast.success("Dossier has been marked as rejected.");
            }

            // Refresh individual provider view if subscribed
            if (userId) {
                subscribeToWorkProof(userId);
            }
            return result;
        } catch (error) {
            console.error("Batch update error:", error);
            toast.error(error?.message || "Failed to update dossier status.");
            throw error;
        } finally {
            setUpdatingState(false);
        }
    };



    // get current provider work proof
    const [currentProviderWorkProof, setCurrentProviderWorkProof] = useState([]);
    const [isGettingCurrentProviderWorkProof, setIsGettingCurrentProviderWorkProof] = useState(true);


    const workProofUnsubscribeRef = useRef(null);

    const subscribeToWorkProof = (userId) => {
        // Cleanup existing subscription
        if (workProofUnsubscribeRef.current) {
            workProofUnsubscribeRef.current();
            workProofUnsubscribeRef.current = null;
        }

        if (!userId) {
            setCurrentProviderWorkProof([]);
            return;
        }

        setIsGettingCurrentProviderWorkProof(true);

        // Call the service with callback functions
        const unsubscribe = getUserWorkProof(
            userId,
            (workProofs) => {
                // This function is called when data updates
                setCurrentProviderWorkProof(workProofs);
                setIsGettingCurrentProviderWorkProof(false);
            },
            () => {
                // This function is called on error
                toast.error("Failed to fetch work proof.");
                setCurrentProviderWorkProof([]);
                setIsGettingCurrentProviderWorkProof(false);
            }
        );

        workProofUnsubscribeRef.current = unsubscribe;
    };

    const unsubscribeFromWorkProof = () => {
        if (workProofUnsubscribeRef.current) {
            workProofUnsubscribeRef.current();
            workProofUnsubscribeRef.current = null;
        }
        setCurrentProviderWorkProof([]);
    };

    const [updatingWorkProof, setUpdatingWorkProof] = useState(false);
    const handleUpdateWorkProofDocument = async (userId, section, name, updates, successFunc = () => {}) => {
        setUpdatingWorkProof(true);
        try {
            await updateWorkProofDocument(userId, section, name, updates);
            toast.success("Successfully updated.");
            successFunc();
        } catch (error) {
            toast.error(error?.message || "Failed to update");
        } finally {
            setUpdatingWorkProof(false);
        }
    };


    // get provider certification 
    const [userCertificate, setUserCertificate] = useState([]);
    const [isGettingUserCert, setIsGettingUserCert] = useState(true);
    const getProviderCertificate = async (docId, userId) => {
        setIsGettingUserCert(true);
        try {
            const res = await getSingleDoc("verification", docId || null, userId ? { userId: userId } : null);
            if (res && (typeof res.exists === "function" ? res.exists() : Boolean(res))) {
                const userData = typeof res.data === "function" ? res.data() : res;
                console.log("user data for certifications from context", userData);
                setUserCertificate(userData);
            } else {
                console.log("No such document!");
                setUserCertificate([]); // Reset state if no document found
            }
        } catch (error) {
            console.error("Error fetching Provider certificate:", error);
            setUserCertificate(null); // Reset state on error
        } finally {
            setIsGettingUserCert(false);
        }
    };


    // getUserWalletFunc
    const [walletUsers, setWalletUsers] = useState([]);
    const [isGettingWalletUsers, setIsGettingWalletUsers] = useState(false);
    const getUserWallet = async () => {
        setIsGettingWalletUsers(true);

        try {
            const recentUsersData = await getUserWalletFunc();
            // console.log("user with wallet", recentUsersData)

            setWalletUsers(recentUsersData);
        } catch (error) {
            console.error("Error fetching recent users:", error);
            toast.error("Failed to fetch data.");
        } finally {
            setIsGettingWalletUsers(false);
        }
    };

    // get user wallet 
    const [providerWallet, setProviderWallet] = useState([]);
    const [isGettingProviderWallet, setIsGettingProviderWallet] = useState(false);
    const getProviderWallet = async (userId) => {
        setIsGettingProviderWallet(true);
        try {
            const res = await getSingleDoc("wallets", userId);
            if (res.exists()) {
                const userData = res.data();

                setProviderWallet(userData);
                // console.log(userData);
            } else {
                console.log("No such document!");
                setProviderWallet([]); // Reset state if no document found
            }
        } catch (error) {
            console.error("Error fetching Provider:", error);
            toast.error("Failed to fetch Provider.");
            setProviderWallet([]); // Reset state on error
        } finally {
            setIsGettingProviderWallet(false);
        }
    };

    // get withdrawal 
    const [withdrawal, setWithdrawal] = useState([]);
    const [isGettingWithdrawal, setIsGettingWithdrawal] = useState(false);
    const getWithdrawal = async (userId) => {
        setIsGettingWithdrawal(true);
        try {
            const res = await getWithdrawalFunc(userId);
            const fData = res?.docs?.map((doc) => ({
                ...doc.data(), id: doc.id
            }));
            setWithdrawal(fData)
            // console.log('====================================');
            // console.log(fData);
            // console.log('====================================');

        } catch (error) {
            console.error("Error fetching Provider:", error);
            toast.error("Failed to fetch Provider.");
            setCurrentProvider(null); // Reset state on error
        } finally {
            setIsGettingWithdrawal(false);
        }
    }

    // update wallet 
    const [isUpdatingWithdrawal, setIsUpdatingWithdrawal] = useState(false);

    const updateWithdrawal = async (userId, withdrawalId, status, notesOrReason = "") => {
        setIsUpdatingWithdrawal(true);

        try {
            await updateWithdrawalStatus(userId, withdrawalId, status, notesOrReason);
            getWithdrawal(userId);
            getProviderWallet(userId);
            toast.success(`Withdrawal ${status === "completed" || status === "approved" ? "approved" : "cancelled"} successfully`);
        } catch (error) {
            console.error("Error updating withdrawal:", error);
            toast.error(error.message || "Failed to update withdrawal status.");
        } finally {
            setIsUpdatingWithdrawal(false);
        }
    };



    // get transaction 
    const [transaction, setTransaction] = useState([]);
    const [isGettingTransaction, setIsGettingTransaction] = useState(false);

    const getTransaction = async (userId) => {
        setIsGettingTransaction(true);
        try {
            const res = await getTransactionFunc(userId);
            const fData = res?.docs?.map((doc) => ({
                ...doc.data(), id: doc.id
            }));
            setTransaction(fData)

        } catch (error) {
            console.error("Error fetching Provider:", error);
            toast.error("Failed to fetch Provider.");
            setCurrentProvider(null); // Reset state on error
        } finally {
            setIsGettingTransaction(false);
        }
    }

    // get All Event func

    const [event, setEvent] = useState([]);
    const [isGettingEvent, setIsGettingEvent] = useState(true);
    const getEvent = async () => {
        setIsGettingEvent(true);
        try {
            const res = await getEventFunc();
            const data = res?.docs?.map((doc) => ({
                ...doc.data(), id: doc.id
            }));
            setEvent(data);

        } catch (error) {
            console.error("Error fetching Event:", error);
            toast.error("Failed to fetch Event.");
        } finally {
            setIsGettingEvent(false);
        }
    };
    // get all event  attendees
    const [eventAttendees, setEventAttendees] = useState([]);
    const getEventAttendee = async (eventId) => {
        // setIsGettingEvent(true);
        try {
            const res = await getEventAttendeesFunc(eventId);
            const data = res?.docs?.map((doc) => ({
                ...doc.data(), id: doc.id
            }));

            setEventAttendees(data);

        } catch (error) {
            console.error("Error fetching Event:", error);
            toast.error("Failed to fetch Event.");
        } finally {
            // setIsGettingEvent(false);
        }
    };



    // Get single event 
    const [currentEventDetails, setCurrentEventDetails] = useState({});
    const [isGettingCurrentEventDetails, setIsGettingCurrentEventDetails] = useState(true);

    const getCurrentEvent = async (userId) => {
        setIsGettingCurrentEventDetails(true);
        try {
            const res = await getSingleEventFunc(userId);
            if (res.exists()) {
                const userData = res.data();
                setCurrentEventDetails(userData);
            } else {
                console.log("No such document!");
                setCurrentEventDetails([]); // Reset state if no document found
            }
        } catch (error) {
            console.error("Error fetching Provider:", error);
            toast.error("Failed to fetch Provider.");
            setCurrentEventDetails([]); // Reset state on error
        } finally {
            setIsGettingCurrentEventDetails(false);
        }
    };
    // edit event 
    const [isUpdatingEvent, setIsUpdatingEvent] = useState(false);

    const updateEvent = async (eventId, newStatus, successFunc = () => { }) => {
        setIsUpdatingEvent(true);
        try {
            await updateEventDetails(eventId, newStatus);

            successFunc()
            getEvent()
        } catch (error) {
            console.error("Error updating event:", error);
            toast.error("Failed to update event.");
        } finally {
            setIsUpdatingEvent(false);
        }
    };

    // delete event 
    const [isDeletingEvent, setIsDeletingEvent] = useState(false);

    const deleteEvent = async (eventId, successCallback = () => { }) => {
        setIsDeletingEvent(true);
        try {
            const response = await deleteEventFunc(eventId);
            // if (response.success) {
            toast.success(response.message);
            successCallback();
            // } else {
            //     toast.error(response.message);
            // }
            getEvent()
        } catch (error) {
            console.error("Error deleting event:", error);
            toast.error("Failed to delete event.");
        } finally {
            setIsDeletingEvent(false);
        }
    };




    // get getOrdersFunc 
    const [orders, setOrders] = useState([]);
    const [isGettingOrders, setIsGettingOrders] = useState(true);
    const getOrders = async () => {
        setIsGettingOrders(true);
        try {
            const res = await getOrdersFunc();
            const fData = res?.docs?.map((doc) => ({
                ...doc.data(), id: doc.id
            }));
            setOrders(fData);
            // console.log("user ", orders)
        } catch (error) {
            console.error("Error fetching orders:", error);
            toast.error("Failed to fetch orders.");
        } finally {
            setIsGettingOrders(false);
        }
    };

    // get single order details 
    const [currentOrder, setCurrentOrder] = useState([]);
    const [isGettingCurrentOrder, setIsGettingCurrentOrder] = useState(true);

    const getOrderDoc = async (orderId) => {
        setIsGettingCurrentOrder(true);
        try {
            const res = await getSingleDoc("orders", orderId);
            if (res.exists()) {
                const userData = { id: res.id, ...res.data() };
                setCurrentOrder(userData); // Update the state with the user's data
            } else {
                console.log("No such document!");
                setCurrentOrder([]); // Reset state if no document found
            }
        } catch (error) {
            console.error("Error fetching Order:", error);
            toast.error("Failed to fetch Order.");
            setCurrentOrder(null); // Reset state on error
        } finally {
            setIsGettingCurrentOrder(false);
        }
    };

    // ============ COURSES (moderation) ============

    // get all courses
    const [courses, setCourses] = useState([]);
    const [isGettingCourses, setIsGettingCourses] = useState(true);
    const getCourses = async () => {
        setIsGettingCourses(true);
        try {
            const res = await getCoursesFunc();
            const fData = res?.docs?.map((doc) => ({
                ...doc.data(), id: doc.id
            }));
            setCourses(fData);
        } catch (error) {
            console.error("Error fetching courses:", error);
            toast.error("Failed to fetch courses.");
        } finally {
            setIsGettingCourses(false);
        }
    };

    // get single course (plus its enrollments + certificates for the detail view)
    const [currentCourse, setCurrentCourse] = useState(null);
    const [isGettingCurrentCourse, setIsGettingCurrentCourse] = useState(true);
    const [courseEnrollments, setCourseEnrollments] = useState([]);
    const [courseCertificates, setCourseCertificates] = useState([]);
    const [courseAnswerKey, setCourseAnswerKey] = useState(null);

    const getCurrentCourse = async (courseId, silent = false) => {
        if (!silent) {
            setIsGettingCurrentCourse(true);
        }
        try {
            const [courseRes, enrollmentsRes, certificatesRes, answerKeyRes] = await Promise.all([
                getCourseByIdFunc(courseId),
                getCourseEnrollmentsFunc(courseId),
                getCourseCertificatesFunc(courseId),
                getCourseAnswerKeyFunc(courseId),
            ]);

            if (courseRes?.exists && courseRes.exists()) {
                setCurrentCourse({ ...courseRes.data(), id: courseRes.id });
            } else if (!silent) {
                console.log("No such course!");
                setCurrentCourse(null);
            }

            setCourseEnrollments(
                enrollmentsRes?.docs?.map((doc) => ({ ...doc.data(), id: doc.id })) || []
            );
            setCourseCertificates(
                certificatesRes?.docs?.map((doc) => ({ ...doc.data(), id: doc.id })) || []
            );
            setCourseAnswerKey(answerKeyRes || null);
        } catch (error) {
            console.error("Error fetching course:", error);
            if (!silent) {
                toast.error("Failed to fetch course.");
                setCurrentCourse(null);
            }
        } finally {
            if (!silent) {
                setIsGettingCurrentCourse(false);
            }
        }
    };

    // approve / reject / unpublish course
    const [isUpdatingCourse, setIsUpdatingCourse] = useState(false);

    const approveCourse = async (courseId) => {
        setIsUpdatingCourse(true);
        try {
            const res = await approveCourseFn(courseId);
            toast.success(res?.message || "Course approved successfully");
            await getCurrentCourse(courseId);
            await getCourses();
        } catch (error) {
            console.error("Error approving course:", error);
            toast.error(error.message || "Failed to approve course.");
        } finally {
            setIsUpdatingCourse(false);
        }
    };

    const rejectCourse = async (courseId, reason) => {
        setIsUpdatingCourse(true);
        try {
            const res = await rejectCourseFn(courseId, reason);
            toast.success(res?.message || "Course rejected");
            await getCurrentCourse(courseId);
            await getCourses();
        } catch (error) {
            console.error("Error rejecting course:", error);
            toast.error(error.message || "Failed to reject course.");
        } finally {
            setIsUpdatingCourse(false);
        }
    };

    const unpublishCourse = async (courseId, reason) => {
        setIsUpdatingCourse(true);
        try {
            const res = await unpublishCourseFn(courseId, reason);
            toast.success(res?.message || "Course unpublished");
            await getCurrentCourse(courseId);
            await getCourses();
        } catch (error) {
            console.error("Error unpublishing course:", error);
            toast.error(error.message || "Failed to unpublish course.");
        } finally {
            setIsUpdatingCourse(false);
        }
    };

    // revoke certificate
    const [isRevokingCertificate, setIsRevokingCertificate] = useState(false);
    const revokeCertificate = async (certificateId, reason, courseId) => {
        setIsRevokingCertificate(true);
        try {
            const res = await revokeCertificateFn(certificateId, reason);
            toast.success(res?.message || "Certificate revoked");
            if (courseId) await getCurrentCourse(courseId);
        } catch (error) {
            console.error("Error revoking certificate:", error);
            toast.error(error.message || "Failed to revoke certificate.");
        } finally {
            setIsRevokingCertificate(false);
        }
    };

    // resolve an open exam-grade dispute
    const [isResolvingDispute, setIsResolvingDispute] = useState(false);
    const resolveExamDispute = async (enrollmentId, resolution, overrideScorePercentage, adminNotes, courseId) => {
        setIsResolvingDispute(true);
        try {
            const res = await resolveExamDisputeFn(enrollmentId, resolution, overrideScorePercentage, adminNotes);
            toast.success(res?.message || "Dispute resolved");
            if (courseId) await getCurrentCourse(courseId, true);
        } catch (error) {
            console.error("Error resolving dispute:", error);
            toast.error(error.message || "Failed to resolve dispute.");
        } finally {
            setIsResolvingDispute(false);
        }
    };

    // get total users
    const [totalUsers, setTotalUsers] = useState(0);
    const [totalOrders, setTotalOrders] = useState(0);
    const [totalProviders, setTotalProviders] = useState(0);
    const [isGettingCounts, setIsGettingCounts] = useState(false);

    const fetchCounts = useCallback(async () => {
        setIsGettingCounts(true);
        try {
            const [users, orders, providers] = await Promise.all([
                getTotalUsers(),
                getTotalOrders(),
                getTotalProviders(),
            ]);
            setTotalUsers(users);
            setTotalOrders(orders);
            setTotalProviders(providers);
        } catch (error) {
            console.error("Error fetching counts:", error);
            toast.error("Failed to fetch counts.");
        } finally {
            setIsGettingCounts(false);
        }
    }, []);

    return (
        <GlobalContext.Provider value={{
            // CRUD operations
            deleteItemId,
            deleteItem,
            updateItem,
            // Users 
            users,
            getAlluser,
            isGettingUsers,
            currentUser,
            getSingleUser,
            isGettingCurrentUser,
            // recent users
            recentUsers,
            isGettingRecentUsers,
            fetchRecentUsers,
            // active users
            activeUsers,
            fetchActiveUsers,
            isGettingActiveUsers,
            // Providers
            providers,
            isGettingProviders,
            getAllProviders,
            // all verifications feed
            allVerifications,
            isGettingAllVerifications,
            subscribeToAllVerificationsListener,
            handleBatchUpdateVerification,
            // current proiverd
            currentProvider,
            isGettingCurrentProvider,
            getProviderDoc,
            // accept or reject  docs
            updatingState,
            handleUpdateAllVerifications,
            // workproff
            // getCurrentWorkProof,
            currentProviderWorkProof,
            isGettingCurrentProviderWorkProof,
            handleUpdateWorkProofDocument,
            handleUpdateSingleDocument,
            handleUpdateCertificate,
            updatingWorkProof,
            // cetisfied professional
            getProviderCertificate,
            userCertificate,
            isGettingUserCert,
            // get user with wallet
            walletUsers,
            getUserWallet,
            // get  wallet details
            isGettingWalletUsers,
            getProviderWallet,
            providerWallet,
            isGettingProviderWallet,
            // get withdrawal funcrion
            getWithdrawal,
            withdrawal,
            isGettingWithdrawal,
            // update withdrwal
            isUpdatingWithdrawal,
            updateWithdrawal,
            // get transaction
            transaction,
            isGettingTransaction,
            getTransaction,
            // all event 
            event,
            isGettingEvent,
            getEvent,
            // single event 
            currentEventDetails,
            isGettingCurrentEventDetails,
            getCurrentEvent,
            // edit event
            isUpdatingEvent,
            updateEvent,
            // delete event 
            isDeletingEvent,
            deleteEvent,
            // event attendeee
            eventAttendees,
            getEventAttendee,
            // get orders
            orders,
            isGettingOrders,
            getOrders,
            // get single order
            currentOrder,
            isGettingCurrentOrder,
            getOrderDoc,
            // courses (moderation)
            courses,
            isGettingCourses,
            getCourses,
            currentCourse,
            isGettingCurrentCourse,
            courseEnrollments,
            courseCertificates,
            courseAnswerKey,
            getCurrentCourse,
            isUpdatingCourse,
            approveCourse,
            rejectCourse,
            unpublishCourse,
            isRevokingCertificate,
            revokeCertificate,
            isResolvingDispute,
            resolveExamDispute,
            // get counts
            totalUsers,
            totalOrders,
            totalProviders,
            isGettingCounts,
            fetchCounts,

            //subscription
            unsubscribeFromWorkProof,
            subscribeToWorkProof
        }}>
            {children}
        </GlobalContext.Provider>
    );
};

export default GlobalContextProvider;
