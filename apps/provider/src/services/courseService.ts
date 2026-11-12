import {
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    query,
    where,
    serverTimestamp,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { httpsCallable } from "firebase/functions";
import { db, storage, functions, auth } from "@/config/firebase";
import type {
    CourseDocument,
    CourseEnrollment
} from "@easybuka/shared";
import { compressImage } from "@/lib/compress-image";

const COURSES_COLLECTION = "courses";
const ENROLLMENTS_COLLECTION = "courseEnrollments";
const FIELD_EXPERTS_COLLECTION = "field-experts";

/**
 * Upload a media file (image or video) to Firebase Storage
 */
export const uploadCourseMedia = async (
    providerId: string,
    file: File,
    folder: "thumbnails" | "trailers" | "lessons"
): Promise<string> => {
    try {
        const effectiveProviderId = auth.currentUser?.uid || providerId;
        if (!effectiveProviderId) {
            throw new Error("You must be logged in as a provider to upload course media.");
        }
        const fileExt = file.name.split(".").pop();
        const path = `courses/${effectiveProviderId}/${folder}/${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${fileExt}`;
        const fileRef = ref(storage, path);

        // Images (thumbnails) are shrunk; videos and documents pass through unchanged.
        const snapshot = await uploadBytes(fileRef, await compressImage(file));
        const downloadUrl = await getDownloadURL(snapshot.ref);
        return downloadUrl;
    } catch (error) {
        console.error("Error uploading course media:", error);
        throw error;
    }
};

/**
 * Create a full Course with curriculum, in-video questions, exam rules, and certificate settings
 */
export const createCourseDocument = async (
    providerId: string,
    courseData: Omit<CourseDocument, "id" | "createdAt" | "updatedAt">
): Promise<string> => {
    try {
        const effectiveProviderId = auth.currentUser?.uid || providerId;
        if (!effectiveProviderId) {
            throw new Error("You must be logged in as a provider to publish a course.");
        }

        const courseId = `course_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        const courseRef = doc(db, COURSES_COLLECTION, courseId);

        const fullCourse: CourseDocument = {
            id: courseId,
            ...courseData,
            providerId: effectiveProviderId,
            enrolledCount: 0,
            rating: 0,
            ratingCount: 0,
            status: "pendingReview",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
        };

        // The final exam's answer key must never live in the publicly-readable
        // `courses` doc (any signed-in user could read it and score 100%). Split
        // it into the provider/admin-only `courseAnswerKeys` collection and strip
        // it from what gets published.
        const examQuestions = fullCourse.examConfig?.questions || [];
        const answerKeyEntries = examQuestions
            .filter((q) => q.correctOptionIndex !== undefined)
            .map((q) => ({ id: q.id, correctOptionIndex: q.correctOptionIndex as number }));

        // End-of-module quiz questions and in-video checkpoint quizzes have the same
        // exposure risk — strip their answer keys into courseAnswerKeys (checked
        // server-side via checkModuleQuizAnswers / checkInVideoAnswer callables).
        const inVideoAnswerKeyEntries: { id: string; correctOptionIndex: number }[] = [];
        const moduleQuizAnswerKeyEntries: { id: string; correctOptionIndex: number }[] = [];

        const publicModules = (fullCourse.modules || []).map((mod) => {
            const publicQuizQuestions = (mod.quizQuestions || []).map((q) => {
                if (q.correctOptionIndex !== undefined) {
                    moduleQuizAnswerKeyEntries.push({ id: q.id, correctOptionIndex: q.correctOptionIndex });
                }
                const { correctOptionIndex, ...rest } = q;
                return rest;
            });

            return {
                ...mod,
                quizQuestions: publicQuizQuestions,
                lessons: (mod.lessons || []).map((lesson) => ({
                    ...lesson,
                    inVideoQuestions: (lesson.inVideoQuestions || []).map((q) => {
                        if (q.correctOptionIndex !== undefined) {
                            inVideoAnswerKeyEntries.push({ id: q.id, correctOptionIndex: q.correctOptionIndex });
                        }
                        const { correctOptionIndex, ...rest } = q;
                        return rest;
                    }),
                })),
            };
        });

        const publicCourse: CourseDocument = {
            ...fullCourse,
            modules: publicModules as typeof fullCourse.modules,
            examConfig: {
                ...fullCourse.examConfig,
                questions: examQuestions.map(({ correctOptionIndex, ...rest }) => rest) as typeof examQuestions,
            },
        };

        await setDoc(courseRef, publicCourse);

        if (answerKeyEntries.length > 0 || inVideoAnswerKeyEntries.length > 0 || moduleQuizAnswerKeyEntries.length > 0) {
            const answerKeyRef = doc(db, "courseAnswerKeys", courseId);
            await setDoc(answerKeyRef, {
                providerId: effectiveProviderId,
                courseId,
                questions: answerKeyEntries,
                inVideoQuestions: inVideoAnswerKeyEntries,
                moduleQuizQuestions: moduleQuizAnswerKeyEntries,
                updatedAt: serverTimestamp(),
            });
        }

        // Mirror to field-experts/{providerId}.courses for backward compatibility
        try {
            const expertRef = doc(db, FIELD_EXPERTS_COLLECTION, effectiveProviderId);
            const expertSnap = await getDoc(expertRef);
            if (expertSnap.exists()) {
                const expertData = expertSnap.data();
                const existingCourses = expertData.courses || [];
                await updateDoc(expertRef, {
                    courses: [
                        ...existingCourses,
                        {
                            id: courseId,
                            title: courseData.title,
                            category: courseData.category,
                            price: courseData.price,
                            videoUrl: courseData.trailerVideoUrl,
                            bio: courseData.description,
                            createdAt: new Date(),
                            updatedAt: new Date(),
                        }
                    ],
                    updatedAt: serverTimestamp(),
                });
            }
        } catch (mirrorError) {
            console.warn("Could not mirror to field-experts document:", mirrorError);
        }

        return courseId;
    } catch (error) {
        console.error("Error creating course document:", error);
        throw error;
    }
};

/**
 * Update an existing course
 */
export const updateCourseDocument = async (
    courseId: string,
    courseData: Partial<CourseDocument>
): Promise<void> => {
    try {
        const courseRef = doc(db, COURSES_COLLECTION, courseId);
        await updateDoc(courseRef, {
            ...courseData,
            updatedAt: serverTimestamp(),
        });
    } catch (error) {
        console.error("Error updating course:", error);
        throw error;
    }
};

/**
 * Fetch a single course by ID
 */
export const getCourseById = async (courseId: string): Promise<CourseDocument | null> => {
    try {
        const courseRef = doc(db, COURSES_COLLECTION, courseId);
        const snap = await getDoc(courseRef);
        if (snap.exists()) {
            return { ...(snap.data() as CourseDocument), id: snap.id };
        }
        return null;
    } catch (error) {
        console.error("Error fetching course by ID:", error);
        throw error;
    }
};

/**
 * Delete a course document
 */
export const deleteCourseDocument = async (courseId: string): Promise<void> => {
    try {
        const courseRef = doc(db, COURSES_COLLECTION, courseId);
        await deleteDoc(courseRef);
    } catch (error) {
        console.error("Error deleting course:", error);
        throw error;
    }
};

/**
 * Fetch all courses for a specific provider
 */
export const getProviderCourses = async (providerId: string): Promise<CourseDocument[]> => {
    try {
        const q = query(
            collection(db, COURSES_COLLECTION),
            where("providerId", "==", providerId)
        );
        const snap = await getDocs(q);
        const courses: CourseDocument[] = [];

        snap.forEach((d) => {
            courses.push({ ...(d.data() as CourseDocument), id: d.id });
        });

        // If none in top-level collection, fallback to field-experts array
        if (courses.length === 0) {
            const expertRef = doc(db, FIELD_EXPERTS_COLLECTION, providerId);
            const expertSnap = await getDoc(expertRef);
            if (expertSnap.exists()) {
                const expertData = expertSnap.data();
                const expCourses = expertData.courses || [];
                expCourses.forEach((c: any) => {
                    courses.push({
                        id: c.id,
                        providerId,
                        providerName: expertData.userName || "Expert",
                        title: c.title,
                        category: c.category,
                        description: c.bio || "",
                        price: c.price || 0,
                        thumbnailUrl: "",
                        trailerVideoUrl: c.videoUrl || "",
                        durationHours: 2,
                        level: "Beginner",
                        modules: [],
                        examConfig: {
                            examId: `exam_${c.id}`,
                            title: `${c.title} Exam`,
                            durationMinutes: 45,
                            passingScorePercentage: 70,
                            maxAttempts: 3,
                            cooldownHours: 24,
                            scheduleType: "anytime",
                            questions: []
                        },
                        certificationEnabled: true,
                        enrolledCount: 0,
                        rating: 0,
                        ratingCount: 0,
                        status: "published"
                    });
                });
            }
        }

        return courses;
    } catch (error) {
        console.error("Error fetching provider courses:", error);
        throw error;
    }
};

/**
 * Get all student enrollments for a provider's courses (Gradebook)
 */
export const getProviderEnrollments = async (
    providerId: string,
    courseId?: string
): Promise<CourseEnrollment[]> => {
    try {
        let q = query(
            collection(db, ENROLLMENTS_COLLECTION),
            where("providerId", "==", providerId)
        );

        if (courseId) {
            q = query(
                collection(db, ENROLLMENTS_COLLECTION),
                where("providerId", "==", providerId),
                where("courseId", "==", courseId)
            );
        }

        const snap = await getDocs(q);
        const enrollments: CourseEnrollment[] = [];

        snap.forEach((d) => {
            enrollments.push({ ...(d.data() as CourseEnrollment), id: d.id });
        });

        return enrollments;
    } catch (error) {
        console.error("Error fetching enrollments for provider:", error);
        throw error;
    }
};

/**
 * Grade a student's exam submission
 */
export const gradeStudentExam = async (
    enrollmentId: string,
    finalScorePercentage: number,
    feedback?: string
): Promise<{ success: boolean; certificateId?: string }> => {
    try {
        const gradeFn = httpsCallable(functions, "gradeStudentCourseExam");
        const res: any = await gradeFn({
            enrollmentId,
            finalScorePercentage,
            feedback: feedback || ""
        });
        return res.data;
    } catch (error) {
        console.error("Error grading student exam:", error);
        throw error;
    }
};

/**
 * Submit instructor rebuttal / clarification for a disputed exam grade
 */
export const submitCourseDisputeRebuttal = async (
    enrollmentId: string,
    rebuttal: string
): Promise<{ success: boolean; message: string }> => {
    try {
        const rebuttalFn = httpsCallable(functions, "submitCourseDisputeRebuttal");
        const res: any = await rebuttalFn({ enrollmentId, rebuttal });
        return res.data;
    } catch (error) {
        console.error("Error submitting dispute rebuttal:", error);
        throw error;
    }
};

