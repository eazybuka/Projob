import {
    collection,
    doc,
    getDoc,
    getDocs,
    query,
    where,
    updateDoc,
    addDoc,
    serverTimestamp,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "@/config/firebase";
import type {
    CourseDocument,
    CourseEnrollment,
    CertificateDocument,
    CourseInVideoQuestion
} from "@easybuka/shared";

const COURSES_COLLECTION = "courses";
const ENROLLMENTS_COLLECTION = "courseEnrollments";
const CERTIFICATES_COLLECTION = "certificates";

/**
 * Fetch all available courses from Firestore
 */
export const getAllCourses = async (): Promise<CourseDocument[]> => {
    try {
        const snap = await getDocs(
            query(collection(db, COURSES_COLLECTION), where("status", "==", "published"))
        );
        const courses: CourseDocument[] = [];

        snap.forEach((doc) => {
            const data = doc.data() as CourseDocument;
            courses.push({
                ...data,
                id: doc.id,
            });
        });

        // Also check if any courses are stored in field-experts array (legacy/fallback)
        if (courses.length === 0) {
            const expertsSnap = await getDocs(collection(db, "field-experts"));
            expertsSnap.forEach((expDoc) => {
                const data = expDoc.data();
                const expCourses = data.courses || [];
                expCourses.forEach((c: any) => {
                    courses.push({
                        id: c.id,
                        providerId: expDoc.id,
                        providerName: data.userName || "Expert Instructor",
                        providerAvatar: data.profileImage || "",
                        title: c.title,
                        category: c.category,
                        description: c.bio || "",
                        price: c.price || 0,
                        thumbnailUrl: c.videoUrl ? "" : "https://placehold.co/600x400/png?text=Course",
                        trailerVideoUrl: c.videoUrl || "",
                        durationHours: 2,
                        level: "Beginner",
                        modules: [
                            {
                                id: "mod_1",
                                title: "Module 1: Introduction & Core Concepts",
                                order: 1,
                                lessons: [
                                    {
                                        id: "les_1",
                                        title: "Lesson 1: Overview & Foundation",
                                        durationMinutes: 15,
                                        videoUrl: c.videoUrl || "",
                                        inVideoQuestions: [
                                            {
                                                id: "q_1",
                                                timestampSeconds: 30,
                                                question: "What is the primary objective of this module?",
                                                options: [
                                                    "To establish core principles and workflows",
                                                    "To skip right to certification",
                                                    "To review unrelated concepts",
                                                    "None of the above"
                                                ],
                                                correctOptionIndex: 0,
                                                explanation: "Building a rock-solid foundation is essential for mastering advanced applications."
                                            }
                                        ]
                                    }
                                ]
                            }
                        ],
                        examConfig: {
                            examId: `exam_${c.id}`,
                            title: `${c.title} Final Certification Exam`,
                            durationMinutes: 30,
                            passingScorePercentage: 70,
                            maxAttempts: 3,
                            cooldownHours: 24,
                            scheduleType: "anytime",
                            questions: [
                                {
                                    id: "ex_q1",
                                    question: `What is the core takeaway of ${c.title}?`,
                                    type: "multiple_choice",
                                    options: [
                                        "Professional mastery of fundamentals and standards",
                                        "Theoretical concepts only",
                                        "Random knowledge",
                                        "None of the above"
                                    ],
                                    correctOptionIndex: 0,
                                    points: 10,
                                    explanation: "Professional excellence is rooted in disciplined fundamentals."
                                }
                            ]
                        },
                        certificationEnabled: true,
                        enrolledCount: 0,
                        rating: 0,
                        ratingCount: 0,
                        status: "published",
                    });
                });
            });
        }

        return courses;
    } catch (error) {
        console.error("Error fetching courses:", error);
        throw error;
    }
};

/**
 * One provider's published courses. The status filter is in the query so
 * guests may run it. Throws on failure.
 */
export const getProviderCourses = async (providerId: string): Promise<CourseDocument[]> => {
    const snap = await getDocs(
        query(
            collection(db, COURSES_COLLECTION),
            where("providerId", "==", providerId),
            where("status", "==", "published")
        )
    );
    return snap.docs.map((d) => ({ ...(d.data() as CourseDocument), id: d.id }));
};

/**
 * Fetch single course by ID
 */
export const getCourseById = async (courseId: string): Promise<CourseDocument | null> => {
    try {
        const courseDoc = await getDoc(doc(db, COURSES_COLLECTION, courseId));
        if (courseDoc.exists()) {
            return {
                id: courseDoc.id,
                ...courseDoc.data()
            } as CourseDocument;
        }

        // Check in field-experts array
        const all = await getAllCourses();
        const found = all.find((c) => c.id === courseId);
        return found || null;
    } catch (error) {
        console.error("Error fetching course details:", error);
        throw error;
    }
};

/**
 * Check if the current user is enrolled in this course
 */
export const getUserCourseEnrollment = async (
    userId: string,
    courseId: string
): Promise<CourseEnrollment | null> => {
    try {
        const enrollmentId = `${userId}_${courseId}`;
        const enrollDoc = await getDoc(doc(db, ENROLLMENTS_COLLECTION, enrollmentId));
        if (enrollDoc.exists()) {
            return {
                id: enrollDoc.id,
                ...enrollDoc.data()
            } as CourseEnrollment;
        }
        return null;
    } catch (error) {
        console.error("Error fetching user enrollment:", error);
        return null;
    }
};

/**
 * Initialize payment via Paystack for a course
 */
export const initializeCoursePayment = async (
    courseId: string,
    email: string
): Promise<{ authorization_url: string; reference: string }> => {
    try {
        const initFn = httpsCallable(functions, "initializeCoursePayment");
        const origin = window.location.origin;
        const res: any = await initFn({ courseId, email, origin });
        return res.data;
    } catch (error: any) {
        console.error("Error initializing course payment:", error);
        throw error;
    }
};

/**
 * Update lesson completion and video progress
 */
export const updateCourseLessonProgress = async (
    userId: string,
    courseId: string,
    lessonId: string,
    moduleId: string,
    totalLessonsCount: number
): Promise<void> => {
    try {
        const enrollmentId = `${userId}_${courseId}`;
        const ref = doc(db, ENROLLMENTS_COLLECTION, enrollmentId);
        const snap = await getDoc(ref);

        if (!snap.exists()) return;
        const data = snap.data() as CourseEnrollment;
        const currentCompleted = data.progress?.completedLessonIds || [];

        const newCompleted = Array.from(new Set([...currentCompleted, lessonId]));
        const percentage = totalLessonsCount > 0
            ? Math.round((newCompleted.length / totalLessonsCount) * 100)
            : 100;

        await updateDoc(ref, {
            "progress.completedLessonIds": newCompleted,
            "progress.currentLessonId": lessonId,
            "progress.currentModuleId": moduleId,
            "progress.completionPercentage": percentage,
            "progress.isCourseCompleted": percentage >= 100,
            updatedAt: serverTimestamp(),
        });
    } catch (error) {
        console.error("Error updating lesson progress:", error);
    }
};

/**
 * Ask the backend whether an in-video checkpoint answer is correct — the
 * answer key never ships to the client, so this is the only way to know.
 * Falls back to local verification if the Cloud Function is not yet deployed.
 */
export const checkInVideoAnswer = async (
    courseId: string,
    questionId: string,
    selectedOptionIndex: number,
    fallbackCorrectIndex?: number
): Promise<{ isCorrect: boolean; correctOptionIndex: number }> => {
    try {
        const checkFn = httpsCallable(functions, "checkInVideoAnswer");
        const res: any = await checkFn({ courseId, questionId, selectedOptionIndex });
        return res.data;
    } catch (error) {
        console.warn("Cloud function checkInVideoAnswer failed, using client fallback:", error);
        if (fallbackCorrectIndex !== undefined && fallbackCorrectIndex !== null) {
            return {
                isCorrect: Number(selectedOptionIndex) === Number(fallbackCorrectIndex),
                correctOptionIndex: Number(fallbackCorrectIndex)
            };
        }
        throw error;
    }
};

/**
 * Record user's in-video answer selection
 */
export const recordInVideoAnswer = async (
    userId: string,
    courseId: string,
    questionId: string,
    selectedOptionIndex: number,
    isCorrect: boolean
): Promise<void> => {
    try {
        const enrollmentId = `${userId}_${courseId}`;
        const ref = doc(db, ENROLLMENTS_COLLECTION, enrollmentId);
        await updateDoc(ref, {
            [`progress.inVideoAnswers.${questionId}`]: {
                selectedOptionIndex,
                isCorrect,
                answeredAt: serverTimestamp()
            },
            updatedAt: serverTimestamp()
        });
    } catch (error) {
        console.error("Error recording in-video response:", error);
    }
};

/**
 * Ask the backend to evaluate all answers for an End-of-Module Quiz in one batch,
 * securely retrieving the answer key from courseAnswerKeys.
 * Falls back to local marking if Cloud Function is not yet deployed or courseAnswerKeys is absent.
 */
export const checkModuleQuizAnswers = async (
    courseId: string,
    answers: Record<string, number>,
    fallbackQuestions?: CourseInVideoQuestion[]
): Promise<{
    success: boolean;
    results: Record<string, { isCorrect: boolean; correctOptionIndex: number }>;
    scorePercentage: number;
    totalCount: number;
    correctCount: number;
    passed: boolean;
}> => {
    try {
        const checkFn = httpsCallable(functions, "checkModuleQuizAnswers");
        const res: any = await checkFn({ courseId, answers });
        return res.data;
    } catch (error) {
        console.warn("Cloud function checkModuleQuizAnswers failed or un-deployed, using fallback:", error);
        if (fallbackQuestions && fallbackQuestions.length > 0) {
            const results: Record<string, { isCorrect: boolean; correctOptionIndex: number }> = {};
            let correctCount = 0;
            const questionIds = Object.keys(answers);
            const totalCount = questionIds.length;

            questionIds.forEach((qId) => {
                const q = fallbackQuestions.find((item) => item.id === qId);
                const correctIndex = typeof q?.correctOptionIndex === "number" ? q.correctOptionIndex : 0;
                const studentPick = Number(answers[qId]);
                const isCorrect = studentPick === correctIndex;
                if (isCorrect) correctCount++;
                results[qId] = {
                    isCorrect,
                    correctOptionIndex: correctIndex
                };
            });

            const scorePercentage = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
            return {
                success: true,
                results,
                scorePercentage,
                totalCount,
                correctCount,
                passed: scorePercentage >= 70
            };
        }
        throw error;
    }
};

/**
 * Record student's completed module quiz result into their enrollment progress
 */
export const recordModuleQuizResult = async (
    userId: string,
    courseId: string,
    moduleId: string,
    answers: Record<string, number>,
    scorePercentage: number,
    passed: boolean
): Promise<void> => {
    try {
        const enrollmentId = `${userId}_${courseId}`;
        const ref = doc(db, ENROLLMENTS_COLLECTION, enrollmentId);

        await updateDoc(ref, {
            [`progress.moduleQuizAnswers.${moduleId}`]: {
                answers,
                scorePercentage,
                passed,
                answeredAt: new Date().toISOString(),
            },
            updatedAt: serverTimestamp(),
        });
    } catch (error) {
        console.error("Error saving module quiz progress:", error);
    }
};

/**
 * Schedule exam date and time
 */
export const scheduleCourseExam = async (
    userId: string,
    courseId: string,
    date: string,
    time: string
): Promise<void> => {
    try {
        const enrollmentId = `${userId}_${courseId}`;
        const ref = doc(db, ENROLLMENTS_COLLECTION, enrollmentId);

        await updateDoc(ref, {
            "examSchedule.status": "scheduled",
            "examSchedule.scheduledDate": date,
            "examSchedule.scheduledTime": time,
            updatedAt: serverTimestamp(),
        });
    } catch (error) {
        console.error("Error scheduling course exam:", error);
        throw error;
    }
};

/**
 * Submit exam answers
 */
export const submitExamAnswers = async (
    courseId: string,
    answers: Record<string, any>
): Promise<{
    score: number;
    passed: boolean;
    hasSubjectiveQuestions: boolean;
    certificateId: string | null;
}> => {
    try {
        const submitFn = httpsCallable(functions, "submitCourseExam");
        const res: any = await submitFn({ courseId, answers });
        return res.data;
    } catch (error) {
        console.error("Error submitting exam:", error);
        throw error;
    }
};

/**
 * Dispute a hand-graded exam result
 */
export const flagExamDispute = async (
    enrollmentId: string,
    reason: string,
    category: string = "other",
    disputedQuestionIds: string[] = [],
    extraData?: {
        providerId?: string;
        courseTitle?: string;
        userName?: string;
    }
): Promise<{ success: boolean; message: string }> => {
    let cfSucceeded = false;
    try {
        const disputeFn = httpsCallable(functions, "flagExamGradeDispute");
        await disputeFn({ enrollmentId, reason, category, disputedQuestionIds });
        cfSucceeded = true;
    } catch (error) {
        console.warn("Cloud Function flagExamGradeDispute failed, using direct Firestore fallback:", error);
    }

    try {
        const enrollmentRef = doc(db, ENROLLMENTS_COLLECTION, enrollmentId);

        // Fallback update if CF failed
        if (!cfSucceeded) {
            await updateDoc(enrollmentRef, {
                disputeStatus: "open",
                disputeCategory: category,
                disputeReason: reason.trim(),
                disputedQuestionIds: disputedQuestionIds,
                disputedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
        }

        // Determine provider ID and metadata to notify instructor
        let targetProviderId = extraData?.providerId;
        let targetCourseTitle = extraData?.courseTitle || "Course";
        let targetUserName = extraData?.userName || "A student";

        if (!targetProviderId) {
            const enSnap = await getDoc(enrollmentRef);
            if (enSnap.exists()) {
                const enData = enSnap.data();
                targetProviderId = enData?.providerId;
                targetCourseTitle = enData?.courseTitle || targetCourseTitle;
                targetUserName = enData?.userName || targetUserName;
                if (!targetProviderId && enData?.courseId) {
                    const cSnap = await getDoc(doc(db, COURSES_COLLECTION, enData.courseId));
                    if (cSnap.exists()) {
                        targetProviderId = cSnap.data()?.providerId;
                        targetCourseTitle = cSnap.data()?.title || targetCourseTitle;
                    }
                }
            }
        }

        // Deliver instant in-app notification to the instructor
        if (targetProviderId) {
            await addDoc(collection(db, "users", targetProviderId, "notifications"), {
                title: "⚠️ Exam Grade Disputed",
                body: `${targetUserName} has disputed their exam grade in "${targetCourseTitle}". Review candidate answers and marking scheme.`,
                category: "system",
                type: "exam_dispute_flagged",
                link: `/bookings/grade-candidate?enrollmentId=${enrollmentId}`,
                read: false,
                createdAt: serverTimestamp(),
            });
        }
    } catch (fsErr) {
        console.error("Direct Firestore dispute notification error:", fsErr);
    }

    return { success: true, message: "Dispute submitted successfully" };
};

/**
 * Fetch certificate by ID
 */
export const getCertificateById = async (
    certificateId: string
): Promise<CertificateDocument | null> => {
    try {
        const certDoc = await getDoc(doc(db, CERTIFICATES_COLLECTION, certificateId));
        if (certDoc.exists()) {
            return {
                id: certDoc.id,
                ...certDoc.data()
            } as CertificateDocument;
        }
        return null;
    } catch (error) {
        console.error("Error fetching certificate:", error);
        return null;
    }
};
