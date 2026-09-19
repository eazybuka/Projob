export interface CourseInVideoQuestion {
    id: string;
    timestampSeconds: number; // e.g. 195 (3 min 15s)
    question: string;
    options: string[];
    correctOptionIndex: number;
    explanation: string;
}

export interface CourseLesson {
    id: string;
    title: string;
    durationMinutes: number;
    videoUrl: string;
    notes?: string;
    inVideoQuestions: CourseInVideoQuestion[];
}

export interface CourseModule {
    id: string;
    title: string;
    description?: string;
    order: number;
    lessons: CourseLesson[];
}

export interface CourseExamQuestion {
    id: string;
    question: string;
    type: "multiple_choice" | "single_choice" | "open_ended";
    options?: string[];
    correctOptionIndex?: number;
    points: number;
    explanation?: string;
}

export interface CourseExamConfig {
    examId: string;
    title: string;
    durationMinutes: number; // e.g. 60
    passingScorePercentage: number; // e.g. 70
    maxAttempts: number; // e.g. 3
    cooldownHours: number; // e.g. 24
    scheduleType: "anytime" | "specific_days" | "date_range";
    availableDays?: string[]; // e.g. ["Monday", "Wednesday", "Friday"]
    allowedDaysOfWeek?: string[]; // alias for availableDays
    availableTimeSlots?: string[]; // e.g. ["10:00 AM", "02:00 PM", "06:00 PM"]
    startDate?: string;
    endDate?: string;
    questions: CourseExamQuestion[];
}

export interface CourseDocument {
    id: string;
    providerId: string;
    providerName: string;
    providerAvatar?: string;
    title: string;
    category: string;
    description: string;
    bio?: string;
    price: number; // in NGN
    thumbnailUrl: string;
    trailerVideoUrl: string; // playable for free before payment
    durationHours: number;
    level: "Beginner" | "Intermediate" | "Advanced";
    modules: CourseModule[];
    examConfig: CourseExamConfig;
    certificationEnabled: boolean;
    certificateTitle?: string;
    instructorSignatureUrl?: string;
    enrolledCount: number;
    rating: number;
    ratingCount: number;
    status: "published" | "draft";
    createdAt?: any;
    updatedAt?: any;
}

export interface CourseEnrollment {
    id: string; // `${userId}_${courseId}`
    userId: string;
    userName: string;
    userEmail: string;
    courseId: string;
    courseTitle: string;
    providerId: string;
    providerName?: string;
    paymentStatus: "paid" | "unpaid";
    paymentReference: string;
    amountPaid: number;
    enrolledAt?: any;
    status?: string;
    examScore?: number;
    instructorFeedback?: string;

    // Progress Tracking
    progress: {
        completedLessonIds: string[];
        currentModuleId: string;
        currentLessonId: string;
        lastPlaybackPositionSeconds: number;
        inVideoAnswers: Record<string, {
            selectedOptionIndex: number;
            isCorrect: boolean;
            answeredAt?: any;
        }>;
        completionPercentage: number;
        isCourseCompleted: boolean;
    };

    // Exam Booking & Scheduling
    examSchedule: {
        status: "not_scheduled" | "scheduled" | "in_progress" | "submitted" | "needs_review" | "graded";
        scheduledDate?: string; // YYYY-MM-DD
        scheduledTime?: string; // e.g. "10:00 AM"
        scheduledTimestamp?: any;
    };

    // Exam Submissions & Attempts
    examAttempts: Array<{
        attemptNumber: number;
        startedAt?: any;
        submittedAt?: any;
        answers: Record<string, any>; // questionId -> answer (number index or text)
        objectiveScore: number;
        subjectiveScore?: number;
        totalScorePercentage: number;
        passed: boolean;
        gradedBy: "auto" | string;
        instructorFeedback?: string;
        gradedAt?: any;
    }>;

    finalGradePercentage?: number;
    passed: boolean;
    certificateId?: string;
    certificateIssuedAt?: any;
    createdAt?: any;
    updatedAt?: any;
}

export interface CertificateDocument {
    id: string; // e.g. EB-CERT-2026-7842
    userId: string;
    studentName: string;
    courseId: string;
    courseTitle: string;
    providerId: string;
    providerName: string;
    instructorSignatureUrl?: string;
    issueDate: any;
    finalGrade: number;
    enrollmentId: string;
    verificationUrl: string;
    isValid: boolean;
}
