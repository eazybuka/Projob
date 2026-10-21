import { collection, deleteDoc, doc, getDoc, getDocs, updateDoc, query, orderBy, limit, where, onSnapshot, setDoc, addDoc, serverTimestamp, arrayUnion, increment } from "firebase/firestore"
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../config/firebase"

export const getUsers = async () => {
    const url = collection(db, "users")
    try {
        const response = await getDocs(url)
        return response;
    } catch (err) {
        return err;
    }
}
export const getSingleDoc = async (docName, docId, queryParams = null) => {
    try {
        if (queryParams) {
            const colRef = collection(db, docName);
            const constraints = Object.entries(queryParams).map(([field, value]) =>
                where(field, "==", value)
            );

            const q = query(colRef, ...constraints);
            const querySnapshot = await getDocs(q);

            if (!querySnapshot.empty) {
                return querySnapshot.docs[0];
            }
            return null;
        } else if (docId) {
            // Direct document fetch
            const itemDoc = doc(db, docName, docId);
            return await getDoc(itemDoc);
        } else {
            throw new Error("Either docId or queryParams must be provided");
        }
    } catch (err) {
        console.error("Error fetching document:", err);
        throw err;
    }
}

export const deleteUsersFunc = async (docName, docId) => {
    const usersDoc = doc(db, docName, docId)
    try {
        const response = await deleteDoc(usersDoc)
        return response;
    } catch (err) {
        console.log(err)
        return err;
    }
}


export const updateFunc = async (docName, itemId, updateContent) => {
    const getUpdateDoc = doc(db, docName, itemId)
    try {
        const response = await updateDoc(getUpdateDoc, updateContent)
        return response?.data;
    } catch (err) {
        return err;
    }
}
// get recent users 
export const getRecentUsers = async (limitNumber = 5) => {
    const usersRef = collection(db, "users");
    const recentUsersQuery = query(usersRef, orderBy("dateCreated", "desc"), limit(limitNumber));

    try {
        const querySnapshot = await getDocs(recentUsersQuery);
        const recentUsersData = querySnapshot.docs.map((doc) => ({
            ...doc.data(),
            id: doc.id,
        }));
        return recentUsersData;
    } catch (error) {
        console.error("Error fetching recent users:", error);
        throw new Error(error.message);
    }
};

// get active users 
export const getActiveUsers = async () => {
    const usersRef = collection(db, "users");
    const activeUsersQuery = query(usersRef, where("verified", "==", true));

    try {
        const querySnapshot = await getDocs(activeUsersQuery);
        const activeUsersData = querySnapshot.docs.map((doc) => ({
            ...doc.data(),
            id: doc.id,
        }));
        return activeUsersData;
    } catch (error) {
        console.error("Error fetching active users:", error);
        throw new Error(error.message);
    }
};

// // get providers

export const getProvidersFunc = async () => {
    const usersRef = collection(db, "users");
    const providerQuery = query(usersRef, where("role", "==", "provider"));
    // const providerQuery = query(usersRef, where("isCertified", "==", true));

    try {
        const querySnapshot = await getDocs(providerQuery);
        const providerData = querySnapshot.docs.map((doc) => ({
            ...doc.data(),
            id: doc.id,
        }));
        return providerData;
    } catch (error) {
        throw new Error(error.message);
    }
};

/**
 * Calculate overall verification status based on all document statuses
 */
const calculateVerificationStatus = (documents, videoStatus, certificationsStatus = []) => {
    const docStatuses = Object.values(documents).map(doc => doc.status);
    const allStatuses = [...docStatuses, videoStatus, ...certificationsStatus];

    // If any document is rejected, overall status is rejected
    if (allStatuses.includes('rejected') || allStatuses.includes('declined')) {
        return { verified: false, status: 'rejected' };
    }

    // If any document is pending, overall status is pending
    if (allStatuses.includes('pending')) {
        return { verified: false, status: 'pending' };
    }

    // If all documents are approved, overall status is approved
    if (allStatuses.every(status => status === 'approved')) {
        return { verified: true, status: 'approved' };
    }

    // Default fallback
    return { verified: false, status: 'pending' };
};

/**
 * Update a single document's verification status
 * Works for both service providers and field experts in verification collection
 */
export const updateSingleDocument = async (
    verificationDocId,
    documentType,
    newStatus, // 'approved', 'rejected', 'pending'
    rejectionNotes = '',
    userId
) => {
    try {
        // Get document from verification collection
        const verificationDocRef = doc(db, "verification", verificationDocId);
        const verificationDoc = await getDoc(verificationDocRef);

        if (!verificationDoc.exists()) {
            throw new Error("Verification document does not exist.");
        }

        const verificationData = verificationDoc.data();
        const isFieldExpert = verificationData.type === "expert";

        // Prepare update payload
        const updatePayload = {
            updatedAt: new Date(),
        };

        // Update specific document type
        if (documentType === 'video') {
            updatePayload.videoStatus = newStatus;
            if (newStatus === 'rejected' && rejectionNotes) {
                updatePayload.videoRejectionNotes = rejectionNotes;
            }
        } else {
            // Update specific document in documents object
            if (!verificationData.documents || !verificationData.documents[documentType]) {
                throw new Error(`Document type ${documentType} does not exist.`);
            }

            updatePayload[`documents.${documentType}.status`] = newStatus;

            if (newStatus === 'rejected' && rejectionNotes) {
                updatePayload[`documents.${documentType}.rejectionNotes`] = rejectionNotes;
            }
        }

        // Calculate new overall verification status
        const updatedDocuments = { ...verificationData.documents };
        if (documentType !== 'video') {
            updatedDocuments[documentType] = {
                ...updatedDocuments[documentType],
                status: newStatus
            };
        }

        const updatedVideoStatus = documentType === 'video' ? newStatus : verificationData.videoStatus;

        // For field experts, also check certifications status
        const certificationsStatus = isFieldExpert && verificationData.certifications
            ? verificationData.certifications.map(cert => cert.status || 'pending')
            : [];

        const overallStatus = calculateVerificationStatus(
            updatedDocuments,
            updatedVideoStatus,
            certificationsStatus
        );

        updatePayload.verified = overallStatus.verified;
        updatePayload.status = overallStatus.status;

        // Update verification document
        await updateDoc(verificationDocRef, updatePayload);

        // If overall verification is now approved, update appropriate collection
        if (overallStatus.verified && overallStatus.status === 'approved') {
            if (isFieldExpert) {
                // Field expert - move to field-experts collection
                await moveFieldExpertToMainCollection(userId, verificationData, verificationDocId);
            } else {
                // Service provider - update services collection
                await updateServicesOnApproval(userId, verificationData);
            }
        }

        return { success: true, overallStatus, type: isFieldExpert ? 'expert' : 'service' };

    } catch (error) {
        throw error;
    }
};

/**
 * Update services collection when a service provider is approved
 */
const updateServicesOnApproval = async (userId, verificationData) => {
    try {
        const servicesRef = collection(db, "services");
        const q = query(servicesRef, where("userId", "==", userId));
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            console.warn('No services document found for userId:', userId);
            return;
        }

        const serviceDocSnapshot = querySnapshot.docs[0];
        const servicesData = serviceDocSnapshot.data();
        const serviceDocRef = doc(db, "services", serviceDocSnapshot.id);

        const verifiedService = verificationData.service;

        if (!verifiedService) {
            return;
        }

        const serviceToAdd = {
            id: verifiedService.id,
            name: verifiedService.name,
            subcategories: verificationData.subcategories || [],
            verifiedAt: new Date(),
        };

        const currentVerifiedServices = servicesData.verifiedServices || [];

        const serviceExists = currentVerifiedServices.some(
            (service) => service.id === serviceToAdd.id
        );

        const servicesUpdatePayload = {
            verified: true,
            verifying: false,
            updatedAt: new Date(),
        };

        if (!serviceExists) {
            servicesUpdatePayload.verifiedServices = [
                ...currentVerifiedServices,
                serviceToAdd
            ];
        }

        await updateDoc(serviceDocRef, servicesUpdatePayload);

    } catch (error) {
        throw error;
    }
};

/**
 * Move field expert to field-experts collection when approved
 */
const moveFieldExpertToMainCollection = async (userId, verificationData, verificationDocId) => {
    try {
        // Check if field expert already exists
        const fieldExpertsRef = collection(db, "field-experts");
        const q = query(fieldExpertsRef, where("userId", "==", userId));
        const querySnapshot = await getDocs(q);

        const expertData = {
            userId: userId,
            expertise: verificationData.expertise ? [verificationData.expertise] : [],
            subcategories: verificationData.subcategories || [],
            certifications: verificationData.certifications || [],
            education: verificationData.education,
            bio: verificationData.bio,
            phoneNumber: verificationData.phoneNumber,
            videoUrl: verificationData.videoUrl,
            userName: verificationData.userName || "",
            verified: true,
            verifiedAt: new Date(),
            updatedAt: new Date(),
            verificationDocId: verificationDocId, // Reference to original verification doc
            upcomingConsultations: [],
        };

        if (querySnapshot.empty) {
            // Create new field expert document
            const newDocRef = doc(fieldExpertsRef);
            await setDoc(newDocRef, expertData);
        } else {
            // Update existing field expert document
            const existingDocRef = doc(db, "field-experts", querySnapshot.docs[0].id);
            await updateDoc(existingDocRef, expertData);
        }

    } catch (error) {
        throw error;
    }
};

/**
 * Handle certificate approval for field experts
 * Updates certificate status in the verification collection
 */
export const updateCertificateStatus = async (
    verificationDocId,
    certificateId,
    newStatus,
    rejectionNotes = ''
) => {
    try {
        // Get document from verification collection
        const verificationDocRef = doc(db, "verification", verificationDocId);
        const verificationDoc = await getDoc(verificationDocRef);

        if (!verificationDoc.exists()) {
            throw new Error("Verification document does not exist.");
        }

        const verificationData = verificationDoc.data();

        // Ensure this is a field expert
        if (verificationData.type !== "expert") {
            throw new Error("This verification is not for a field expert.");
        }

        const certifications = verificationData.certifications || [];

        // Find and update the specific certificate
        const updatedCertifications = certifications.map(cert => {
            if (cert.id === certificateId) {
                return {
                    ...cert,
                    status: newStatus,
                    reviewedAt: new Date(),
                    ...(newStatus === 'rejected' && rejectionNotes && { rejectionNotes })
                };
            }
            return cert;
        });

        // Check if certificate was found
        const certUpdated = updatedCertifications.some(cert =>
            cert.id === certificateId && cert.status === newStatus
        );

        if (!certUpdated) {
            throw new Error("Certificate not found.");
        }

        // Calculate overall verification status including certificates
        const certificationsStatus = updatedCertifications.map(cert => cert.status || 'pending');
        const overallStatus = calculateVerificationStatus(
            verificationData.documents,
            verificationData.videoStatus,
            certificationsStatus
        );

        // Update the verification document
        await updateDoc(verificationDocRef, {
            certifications: updatedCertifications,
            verified: overallStatus.verified,
            status: overallStatus.status,
            updatedAt: new Date()
        });

        // If everything is now approved, move to field-experts collection
        if (overallStatus.verified && overallStatus.status === 'approved') {
            const updatedVerificationData = {
                ...verificationData,
                certifications: updatedCertifications
            };
            await moveFieldExpertToMainCollection(
                verificationData.userId,
                updatedVerificationData,
                verificationDocId
            );
        }

        return { success: true, overallStatus };

    } catch (error) {
        throw error;
    }
};

// get provider workproof
export const getUserWorkProof = (userId, onUpdate, onError) => {
    try {
        const q = query(
            collection(db, "verification"),
            where("userId", "==", userId)
        );

        // Set up real-time listener
        const unsubscribe = onSnapshot(
            q,
            (querySnapshot) => {
                const workProofs = [];

                querySnapshot.forEach((doc) => {
                    workProofs.push({
                        id: doc.id,
                        ...doc.data()
                    });
                });

                // Call the callback with updated data
                if (typeof onUpdate === "function") {
                    onUpdate(workProofs);
                }
            },
            (error) => {
                // Handle errors
                if (typeof onError === "function") {
                    onError(error);
                }
            }
        );

        // Return unsubscribe function to clean up listener
        return unsubscribe;
    } catch (err) {
        if (onError) onError(err);
        return () => {};
    }
};

/**
 * Real-time listener for all verification submissions
 */
export const subscribeToAllVerifications = (onUpdate, onError) => {
    try {
        const q = query(collection(db, "verification"), orderBy("submittedAt", "desc"));
        const unsubscribe = onSnapshot(
            q,
            (querySnapshot) => {
                const list = [];
                querySnapshot.forEach((doc) => {
                    list.push({ id: doc.id, ...doc.data() });
                });
                onUpdate(list);
            },
            (error) => {
                console.warn("Ordered verification query failed, falling back to base collection:", error);
                const fallbackQ = collection(db, "verification");
                const fallbackUnsub = onSnapshot(
                    fallbackQ,
                    (snap) => {
                        const list = [];
                        snap.forEach((doc) => {
                            list.push({ id: doc.id, ...doc.data() });
                        });
                        onUpdate(list);
                    },
                    (fbErr) => {
                        console.error("Base verification subscription failed:", fbErr);
                        if (onError) onError(fbErr);
                    }
                );
                return fallbackUnsub;
            }
        );
        return unsubscribe;
    } catch (err) {
        if (onError) onError(err);
        return () => {};
    }
};

/**
 * Fetch provider's user profile directly from users collection
 */
export const getProviderUserProfile = async (userId) => {
    if (!userId) return null;
    try {
        const userDocRef = doc(db, "users", userId);
        const userSnap = await getDoc(userDocRef);
        if (userSnap.exists()) {
            return { id: userSnap.id, ...userSnap.data() };
        }
        return null;
    } catch (error) {
        console.error("Error fetching provider user profile:", error);
        return null;
    }
};

/**
 * Batch approve or reject an entire verification dossier
 */
export const batchUpdateEntireVerification = async (
    verificationDocId,
    newStatus, // 'approved' | 'rejected'
    rejectionNotes = '',
    userId
) => {
    try {
        const verificationDocRef = doc(db, "verification", verificationDocId);
        const verificationDoc = await getDoc(verificationDocRef);

        if (!verificationDoc.exists()) {
            throw new Error("Verification record not found.");
        }

        const verificationData = verificationDoc.data();
        const isFieldExpert = verificationData.type === "expert";
        const isApproved = newStatus === "approved";

        const updatePayload = {
            status: newStatus,
            verified: isApproved,
            updatedAt: new Date(),
        };

        if (newStatus === "rejected") {
            updatePayload.rejectionNotes = rejectionNotes;
        }

        // Update document statuses
        if (verificationData.documents) {
            const updatedDocs = {};
            Object.keys(verificationData.documents).forEach((key) => {
                updatedDocs[`documents.${key}.status`] = newStatus;
                if (!isApproved && rejectionNotes) {
                    updatedDocs[`documents.${key}.rejectionNotes`] = rejectionNotes;
                }
            });
            Object.assign(updatePayload, updatedDocs);
        }

        // Update video status
        if (verificationData.videoUrl || verificationData.videoStatus) {
            updatePayload.videoStatus = newStatus;
            if (!isApproved && rejectionNotes) {
                updatePayload.videoRejectionNotes = rejectionNotes;
            }
        }

        // Update certifications if expert
        if (isFieldExpert && verificationData.certifications) {
            updatePayload.certifications = verificationData.certifications.map((cert) => ({
                ...cert,
                status: newStatus,
                reviewedAt: new Date(),
                ...(!isApproved && rejectionNotes && { rejectionNotes }),
            }));
        }

        await updateDoc(verificationDocRef, updatePayload);

        // Sync to users collection
        if (userId) {
            const userDocRef = doc(db, "users", userId);
            await setDoc(
                userDocRef,
                {
                    verified: isApproved,
                    isCertified: isApproved,
                    updatedAt: new Date(),
                },
                { merge: true }
            );
        }

        // If approved, sync to corresponding collection
        if (isApproved) {
            if (isFieldExpert) {
                await moveFieldExpertToMainCollection(userId, { ...verificationData, ...updatePayload }, verificationDocId);
            } else {
                await updateServicesOnApproval(userId, { ...verificationData, ...updatePayload });
            }
        }

        return { success: true, status: newStatus, verified: isApproved, type: isFieldExpert ? "expert" : "service" };
    } catch (error) {
        console.error("Error in batchUpdateEntireVerification:", error);
        throw error;
    }
};

export const updateAllVerifications = batchUpdateEntireVerification;

// update provider document status
export const updateWorkProofDocument = async (userId, section, name, updates) => {
    try {
        // Reference the Firestore document
        const userDocRef = doc(db, "workProof", userId);
        const userDoc = await getDoc(userDocRef);



        const data = userDoc.data();



        // Find the index of the object to update
        const index = data[section].findIndex((item) => item.name === name);


        // Update the specific object
        data[section][index] = {
            ...data[section][index],
            ...updates,
        };

        // Update the document in Firestore
        await updateDoc(userDocRef, {
            [section]: data[section],
        });

    } catch (error) {
        throw new error
    }
};

// get a single user wallet 
export const getUserWalletFunc = async () => {
    const usersRef = collection(db, "wallets");
    // const activeUsersQuery = query(usersRef, where("isPhoneVerified", "==", true));

    try {
        const res = await getDocs(usersRef);
        const fData = res?.docs?.map((doc) => ({
            ...doc.data(), id: doc.id
        }));
        return fData;
    } catch (error) {
        console.error("Error fetching active users:", error);
        throw new Error(error.message);
    }
};

// get WITHDRWAL 
export const getWithdrawalFunc = async (docId) => {
    const subcollectionRef = collection(db, "wallets", docId, "withdrawal");

    try {
        const response = await getDocs(subcollectionRef)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}

// update wallet withdrawal via Cloud Functions (ensures atomic ledger & balance transfer)
export const updateWithdrawalStatus = async (walletId, withdrawalId, status, notesOrReason = "") => {
    try {
        if (status === "completed" || status === "approved") {
            const approveFn = httpsCallable(functions, "approveWithdrawal");
            const res = await approveFn({
                withdrawalId,
                adminNotes: notesOrReason || "Approved by Administrator",
            });
            return res.data;
        } else {
            const rejectFn = httpsCallable(functions, "rejectWithdrawal");
            const res = await rejectFn({
                withdrawalId,
                reason: notesOrReason || "Cancelled by Administrator",
            });
            return res.data;
        }
    } catch (error) {
        console.error("Error updating withdrawal status via cloud function:", error);
        throw error;
    }
};



// get wallet transaction 
export const getTransactionFunc = async (docId) => {
    const subcollectionRef = collection(db, "wallets", docId, "transactions");

    try {
        const response = await getDocs(subcollectionRef)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}



// get event 
export const getEventFunc = async () => {
    const subcollectionRef = collection(db, "events",);

    try {
        const response = await getDocs(subcollectionRef)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}

// get event attendes
export const getEventAttendeesFunc = async (eventId) => {
    const subcollectionRef = collection(db, "events", eventId, "attendees");

    try {
        const response = await getDocs(subcollectionRef)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}

// update event 
export const updateEventDetails = async (eventId, newStatus) => {
    const eventDocRef = doc(db, "events", eventId);

    try {
        await updateDoc(eventDocRef, newStatus);
        return { success: true, message: `Event updated to ${newStatus}.` };
    } catch (error) {
        console.error("Error updating event details:", error);
        return { success: false, message: error.message };
    }
};

// delete event 
export const deleteEventFunc = async (eventId) => {
    const eventDocRef = doc(db, "events", eventId);

    try {
        await deleteDoc(eventDocRef);
        return { success: true, message: "Event deleted successfully." };
    } catch (error) {
        console.error("Error deleting event:", error);
        return { success: false, message: error.message };
    }
};


// get singe event
export const getSingleEventFunc = async (userId) => {
    // const subcollectionRef = collection(db, "events", userId);
    const itemDoc = doc(db, "events", userId)
    try {

        const response = await getDoc(itemDoc)
        //  const response = await getDocs(subcollectionRef)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}

// get orders
export const getOrdersFunc = async () => {
    const subcollectionRef = collection(db, "orders");

    try {
        const response = await getDocs(subcollectionRef)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}


// ============ COURSES (moderation) ============

// get all courses
export const getCoursesFunc = async () => {
    const coursesRef = collection(db, "courses");

    try {
        const response = await getDocs(coursesRef)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}

// get single course
export const getCourseByIdFunc = async (courseId) => {
    const courseDoc = doc(db, "courses", courseId)
    try {
        const response = await getDoc(courseDoc)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}

// get enrollments for a course
export const getCourseEnrollmentsFunc = async (courseId) => {
    const enrollmentsRef = collection(db, "courseEnrollments");
    const q = query(enrollmentsRef, where("courseId", "==", courseId));

    try {
        const response = await getDocs(q)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}

// get certificates issued for a course
export const getCourseCertificatesFunc = async (courseId) => {
    const certificatesRef = collection(db, "certificates");
    const q = query(certificatesRef, where("courseId", "==", courseId));

    try {
        const response = await getDocs(q)
        return response;
    } catch (err) {
        console.log("err", err);
        return err;
    }
}

// get answer key for a course (admin only)
export const getCourseAnswerKeyFunc = async (courseId) => {
    const keyDoc = doc(db, "courseAnswerKeys", courseId);
    try {
        const response = await getDoc(keyDoc);
        if (response.exists()) {
            return { ...response.data(), id: response.id };
        }
        return null;
    } catch (err) {
        console.error("Error fetching course answer key:", err);
        return null;
    }
};

// get all open course exam disputes (admin only)
export const getOpenCourseDisputesFunc = async () => {
    const enrollmentsRef = collection(db, "courseEnrollments");
    const q = query(enrollmentsRef, where("disputeStatus", "==", "open"));
    try {
        const response = await getDocs(q);
        return response.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
    } catch (err) {
        console.error("Error fetching open course disputes:", err);
        return [];
    }
};

// approve a pending-review course via Cloud Function
export const approveCourseFn = async (courseId) => {
    try {
        const approveFn = httpsCallable(functions, "approveCourse");
        const res = await approveFn({ courseId });
        return res.data;
    } catch (error) {
        console.error("Error approving course via cloud function:", error);
        throw error;
    }
};

// reject a pending-review course via Cloud Function
export const rejectCourseFn = async (courseId, reason) => {
    try {
        const rejectFn = httpsCallable(functions, "rejectCourse");
        const res = await rejectFn({ courseId, reason });
        return res.data;
    } catch (error) {
        console.error("Error rejecting course via cloud function:", error);
        throw error;
    }
};

// unpublish a live course via Cloud Function
export const unpublishCourseFn = async (courseId, reason) => {
    try {
        const unpublishFn = httpsCallable(functions, "unpublishCourse");
        const res = await unpublishFn({ courseId, reason });
        return res.data;
    } catch (error) {
        console.error("Error unpublishing course via cloud function:", error);
        throw error;
    }
};

// revoke a certificate via Cloud Function
export const revokeCertificateFn = async (certificateId, reason) => {
    try {
        const revokeFn = httpsCallable(functions, "revokeCertificate");
        const res = await revokeFn({ certificateId, reason });
        return res.data;
    } catch (error) {
        console.error("Error revoking certificate via cloud function:", error);
        throw error;
    }
};

// resolve an open exam-grade dispute via Cloud Function with direct Firestore fallback
export const resolveExamDisputeFn = async (enrollmentId, resolution, overrideScorePercentage, adminNotes) => {
    try {
        const resolveFn = httpsCallable(functions, "resolveExamGradeDispute");
        const res = await resolveFn({ enrollmentId, resolution, overrideScorePercentage, adminNotes });
        return res.data;
    } catch (cfError) {
        console.warn("Cloud function resolveExamGradeDispute failed, executing direct Firestore fallback:", cfError);

        const enrollmentRef = doc(db, "courseEnrollments", enrollmentId);
        const enSnap = await getDoc(enrollmentRef);
        if (!enSnap.exists()) {
            throw new Error("Enrollment document not found");
        }

        const enData = enSnap.data();
        const updatePayload = {
            disputeStatus: "resolved",
            disputeResolution: {
                resolvedBy: "admin",
                resolvedAt: serverTimestamp(),
                adminNotes: adminNotes || "",
                resolution,
                overrode: resolution === "override",
                grantedRetake: resolution === "grant_retake",
                overrideScore: resolution === "override" ? Number(overrideScorePercentage) : null,
            },
            updatedAt: serverTimestamp(),
        };

        if (resolution === "override") {
            const newScore = Number(overrideScorePercentage);
            let passingScore = 70;
            if (enData.courseId) {
                try {
                    const cSnap = await getDoc(doc(db, "courses", enData.courseId));
                    if (cSnap.exists()) {
                        passingScore = cSnap.data()?.examConfig?.passingScorePercentage || 70;
                    }
                } catch (cErr) {
                    console.warn("Could not check passingScore:", cErr);
                }
            }
            const passed = newScore >= passingScore;
            updatePayload.finalGradePercentage = newScore;
            updatePayload.passed = passed;

            // Issue certificate if passed and not yet minted
            let certId = enData.certificateId;
            if (passed && !certId) {
                certId = `EB-CERT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
                await setDoc(doc(db, "certificates", certId), {
                    id: certId,
                    userId: enData.userId,
                    studentName: enData.userName || "Learner",
                    courseId: enData.courseId,
                    courseTitle: enData.courseTitle || "Course",
                    providerId: enData.providerId || "",
                    issueDate: serverTimestamp(),
                    finalGrade: newScore,
                    enrollmentId,
                    verificationUrl: `/verify-certificate/${certId}`,
                    isValid: true,
                    createdAt: serverTimestamp(),
                });
                updatePayload.certificateId = certId;
                updatePayload.certificateIssuedAt = serverTimestamp();
            }

            const historyEntry = {
                finalScorePercentage: newScore,
                passed,
                feedback: adminNotes || "Dispute resolution override by admin",
                gradedBy: "admin",
                gradedAt: new Date().toISOString(),
                previousScore: enData.finalGradePercentage || 0,
            };
            updatePayload.gradeHistory = arrayUnion(historyEntry);
        } else if (resolution === "grant_retake") {
            updatePayload["examSchedule.status"] = "not_scheduled";
            updatePayload.additionalMaxAttempts = increment(1);
            updatePayload.passed = false;
            const historyEntry = {
                finalScorePercentage: enData.finalGradePercentage || 0,
                passed: Boolean(enData.passed),
                feedback: adminNotes || "Free retake granted by admin following dispute review",
                gradedBy: "admin",
                gradedAt: new Date().toISOString(),
                action: "grant_retake",
            };
            updatePayload.gradeHistory = arrayUnion(historyEntry);
        }

        await updateDoc(enrollmentRef, updatePayload);

        // Notify learner
        if (enData.userId) {
            try {
                await addDoc(collection(db, "users", enData.userId, "notifications"), {
                    title: resolution === "grant_retake"
                        ? "🎉 Exam Retake Granted"
                        : resolution === "override"
                        ? "✅ Exam Grade Revised"
                        : "📋 Exam Dispute Decision",
                    body: resolution === "grant_retake"
                        ? `Admin has granted you a free exam retake in "${enData.courseTitle || "your course"}". You can now take the exam again.`
                        : resolution === "override"
                        ? `Admin reviewed your exam dispute and revised your score to ${overrideScorePercentage}%.`
                        : `Admin has reviewed the marking scheme and upheld the original score.`,
                    category: "system",
                    type: "exam_dispute_resolved",
                    link: `/courses/${enData.courseId}/learn`,
                    read: false,
                    createdAt: serverTimestamp(),
                });
            } catch (notifErr) {
                console.warn("Could not dispatch student resolution notification:", notifErr);
            }
        }

        // Notify provider
        if (enData.providerId) {
            try {
                await addDoc(collection(db, "users", enData.providerId, "notifications"), {
                    title: "⚖️ Exam Dispute Resolved by Admin",
                    body: `Admin resolved the dispute for learner ${enData.userName || "Student"} with outcome: "${resolution}".`,
                    category: "system",
                    type: "exam_dispute_resolved",
                    link: `/bookings/grade-candidate?enrollmentId=${enrollmentId}`,
                    read: false,
                    createdAt: serverTimestamp(),
                });
            } catch (notifErr) {
                console.warn("Could not dispatch provider resolution notification:", notifErr);
            }
        }

        return { success: true, message: `Dispute resolved successfully (${resolution})` };
    }
};



// getTotal user
export const getTotalUsers = async () => {
    const usersRef = collection(db, "users");
    try {
        const querySnapshot = await getDocs(usersRef);
        return querySnapshot.size;
    } catch (error) {
        console.error("Error fetching total users:", error);
        throw new Error(error.message);
    }
};
// get total 
export const getTotalOrders = async () => {
    const ordersRef = collection(db, "orders");
    try {
        const querySnapshot = await getDocs(ordersRef);
        return querySnapshot.size; // Returns the total count
    } catch (error) {
        console.error("Error fetching total orders:", error);
        throw new Error(error.message);
    }
};
// get total  provider
export const getTotalProviders = async () => {
    const providersRef = collection(db, "verifications");
    try {
        const querySnapshot = await getDocs(providersRef);
        return querySnapshot.size; // Returns the total count
    } catch (error) {
        console.error("Error fetching total providers:", error);
        throw new Error(error.message);
    }
};

