import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Header } from "@/components/ui/header.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select.tsx";
import { Card } from "@/components/ui/card.tsx";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { useAuth } from "@/context/auth-context.tsx";
import { auth } from "@/config/firebase";
import { useServiceProvider } from "@/hooks/use-service-provider.tsx";
import { createCourseDocument, uploadCourseMedia } from "@/services/courseService";
import type {
    CourseModule,
    CourseLesson,
    CourseInVideoQuestion,
    CourseExamQuestion
} from "@easybuka/shared";
import {
    BookOpen,
    PlayCircle,
    Calendar,
    Award,
    Plus,
    Trash2,
    CheckCircle2,
    Sparkles,
    ArrowRight,
    ArrowLeft
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { imageFile, videoFile } from "@/lib/validation";

/** A unique id for a new module, lesson or question (`les_<time>_<random>`). `${Date.now()}` alone
 *  repeated within the same millisecond, and lesson progress is keyed by these ids (BUG-051). */
const newItemId = (prefix: string) => `${prefix}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
import { plural } from "@/lib/utils";

// The whole course is checked before publishing; the first problem is shown
// and the form jumps to the step it belongs to.
const answerOptions = z
    .array(z.string().trim().min(1, "Fill in every answer option").max(200, "Answer options must be at most 200 characters"))
    .min(2, "Each question needs at least 2 answer options")
    .max(6, "At most 6 answer options");

const quizQuestionSchema = z
    .object({
        question: z.string().trim().min(5, "Each question needs at least 5 characters").max(500, "Questions must be at most 500 characters"),
        options: answerOptions,
        correctOptionIndex: z.number().int().min(0, "Pick the correct answer"),
        timestampSeconds: z.number().int().min(0, "Timestamps can't be negative").optional(),
        explanation: z.string().trim().max(500, "Explanations must be at most 500 characters").optional(),
    })
    .refine((q) => q.correctOptionIndex < q.options.length, { path: ["correctOptionIndex"], message: "Pick the correct answer" });

const courseSchema = z
    .object({
        title: z.string().trim().min(5, "Please provide a course title (at least 5 characters)").max(120, "Course title must be at most 120 characters"),
        category: z.string().min(1, "Please select a course category"),
        price: z.string().trim().min(1, "Please enter a valid course price").transform(Number)
            .pipe(z.number({ error: "Please enter a valid course price" }).int("Use a whole naira amount").min(100, "Course price must be at least ₦100").max(10_000_000, "Course price is too high")),
        level: z.enum(["Beginner", "Intermediate", "Advanced"]),
        description: z.string().trim().min(20, "Describe the course (at least 20 characters)").max(5000, "Description must be at most 5,000 characters"),
        modules: z
            .array(z.object({
                title: z.string().trim().min(3, "Each module needs a title").max(120, "Module titles must be at most 120 characters"),
                description: z.string().trim().max(1000, "Module descriptions must be at most 1,000 characters").optional(),
                lessons: z
                    .array(z.object({
                        title: z.string().trim().min(3, "Each lesson needs a title").max(120, "Lesson titles must be at most 120 characters"),
                        durationMinutes: z.number({ error: "Enter the lesson length in minutes" }).int("Whole minutes only").min(1, "Lessons must be at least 1 minute").max(600, "Lessons must be at most 600 minutes"),
                        videoUrl: z.union([z.literal(""), z.url("Lesson video links must be valid URLs")]),
                        notes: z.string().max(5000, "Lesson notes must be at most 5,000 characters").optional(),
                        inVideoQuestions: z.array(quizQuestionSchema),
                    }))
                    .min(1, "Each module needs at least one lesson"),
                quizQuestions: z.array(quizQuestionSchema).optional(),
            }))
            .min(1, "Please add at least one module and lesson"),
        examTitle: z.string().trim().max(120, "Exam title must be at most 120 characters"),
        examDurationMinutes: z.number({ error: "Enter the exam length" }).int("Whole minutes only").min(5, "Exams must be at least 5 minutes").max(300, "Exams must be at most 300 minutes"),
        passingScorePercentage: z.number({ error: "Enter the pass mark" }).int("Whole percent only").min(1, "Pass mark must be at least 1%").max(100, "Pass mark can't be over 100%"),
        scheduleType: z.enum(["anytime", "specific_days"]),
        selectedDays: z.array(z.string()),
        examQuestions: z
            .array(z.object({
                question: z.string().trim().min(5, "Each exam question needs at least 5 characters").max(500, "Exam questions must be at most 500 characters"),
                type: z.enum(["multiple_choice", "single_choice", "open_ended"]),
                options: z.array(z.string()).optional(),
                correctOptionIndex: z.number().int().optional(),
                points: z.number({ error: "Give each exam question points" }).int("Whole points only").min(1, "Each exam question is worth at least 1 point").max(100, "At most 100 points per question"),
                explanation: z.string().trim().max(500, "Explanations must be at most 500 characters").optional(),
            }).superRefine((q, ctx) => {
                if (q.type === "open_ended") return;
                const options = answerOptions.safeParse(q.options ?? []);
                if (!options.success) ctx.addIssue({ code: "custom", path: ["options"], message: options.error.issues[0].message });
                else if (q.correctOptionIndex === undefined || q.correctOptionIndex < 0 || q.correctOptionIndex >= (q.options ?? []).length) {
                    ctx.addIssue({ code: "custom", path: ["correctOptionIndex"], message: "Pick the correct answer" });
                }
            }))
            .min(1, "Add at least one exam question"),
        certificateTitle: z.string().trim().min(3, "Enter the certificate title").max(120, "Certificate title must be at most 120 characters"),
        instructorSignatureName: z.string().trim().min(2, "Enter the name to sign the certificate").max(80, "Signature name must be at most 80 characters"),
    })
    .superRefine((v, ctx) => {
        if (v.scheduleType === "specific_days" && v.selectedDays.length === 0) {
            ctx.addIssue({ code: "custom", path: ["selectedDays"], message: "Pick at least one day students can take the exam" });
        }
    });

const STEP_OF_FIELD: Record<string, 1 | 2 | 3 | 4> = {
    title: 1, category: 1, price: 1, level: 1, description: 1,
    modules: 2,
    examTitle: 3, examDurationMinutes: 3, passingScorePercentage: 3, scheduleType: 3, selectedDays: 3, examQuestions: 3,
    certificateTitle: 4, instructorSignatureName: 4,
};

/**
 * @param path A zod issue path, e.g. ["modules", 0, "lessons", 1, "title"].
 * @returns Where in the course it is, e.g. "Module 1, lesson 2: ".
 */
function describeCoursePath(path: PropertyKey[]): string {
    const parts: string[] = [];
    for (let i = 0; i < path.length - 1; i++) {
        const next = path[i + 1];
        if (typeof next !== "number") continue;
        if (path[i] === "modules") parts.push(`Module ${next + 1}`);
        if (path[i] === "lessons") parts.push(`lesson ${next + 1}`);
        if (path[i] === "quizQuestions" || path[i] === "inVideoQuestions") parts.push(`question ${next + 1}`);
        if (path[i] === "examQuestions") parts.push(`Exam question ${next + 1}`);
    }
    return parts.length ? `${parts.join(", ")}: ` : "";
}

const DAYS_OF_WEEK = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday"
];

function UploadCoursePage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const providerId = user?.uid || auth.currentUser?.uid || "";

    const { service } = useServiceProvider(providerId);

    // Wizard Step State (1: Info, 2: Curriculum & Quizzes, 3: Exam & Schedule, 4: Certificate)
    const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

    // Step 1: Course Info
    const [title, setTitle] = useState("");
    const [category, setCategory] = useState("");
    const [price, setPrice] = useState("");
    const [level, setLevel] = useState<"Beginner" | "Intermediate" | "Advanced">("Beginner");
    const [description, setDescription] = useState("");
    const [trailerVideoUrl, setTrailerVideoUrl] = useState("");
    const [thumbnailUrl, setThumbnailUrl] = useState("");
    const [isUploadingMedia, setIsUploadingMedia] = useState(false);

    // Step 2: Curriculum & End-of-Module Quizzes
    const [modules, setModules] = useState<CourseModule[]>([
        {
            id: "mod_1",
            title: "Module 1: Introduction & Fundamentals",
            order: 1,
            lessons: [
                {
                    id: "les_1",
                    title: "Lesson 1: Getting Started",
                    durationMinutes: 15,
                    videoUrl: "",
                    inVideoQuestions: []
                }
            ],
            quizQuestions: [
                {
                    id: "q_1",
                    timestampSeconds: 0,
                    question: "What is the core principle taught in this module?",
                    options: [
                        "Understanding the baseline methodology",
                        "Skipping the prerequisites",
                        "Theory without practice",
                        "None of the above"
                    ],
                    correctOptionIndex: 0,
                    explanation: "Mastering the baseline is critical before moving to advanced applications."
                }
            ]
        }
    ]);

    // Step 3: Exam Rules & Days of Taking Exams
    const [examTitle, setExamTitle] = useState("");
    const [examDurationMinutes, setExamDurationMinutes] = useState(60);
    const [passingScorePercentage, setPassingScorePercentage] = useState(70);
    const [scheduleType, setScheduleType] = useState<"anytime" | "specific_days">("specific_days");
    const [selectedDays, setSelectedDays] = useState<string[]>([
        "Monday",
        "Wednesday",
        "Friday",
        "Saturday"
    ]);
    const [examQuestions, setExamQuestions] = useState<CourseExamQuestion[]>([
        {
            id: "ex_1",
            question: "Which of the following best represents the foundational best practice?",
            type: "multiple_choice",
            options: [
                "Strict adherence to industry standards",
                "Arbitrary trial and error",
                "Bypassing verification protocols",
                "Unmonitored execution"
            ],
            correctOptionIndex: 0,
            points: 10,
            explanation: "Industry standards ensure safety, quality, and repeatability."
        }
    ]);

    // Step 4: Certificate Settings
    const [certificateTitle, setCertificateTitle] = useState("Certificate of Professional Competency");
    const [instructorSignatureName, setInstructorSignatureName] = useState(user?.displayName || "Verified Expert");

    const [isSubmitting, setIsSubmitting] = useState(false);

    // File Upload Handlers for Trailer & Thumbnail
    const handleTrailerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const parsedFile = videoFile.safeParse(file);
        if (!parsedFile.success) {
            toast.error(parsedFile.error.issues[0].message);
            return;
        }

        const effectiveUid = user?.uid || auth.currentUser?.uid;
        if (!effectiveUid) {
            toast.error("Please ensure you are signed in before uploading media.");
            return;
        }

        try {
            setIsUploadingMedia(true);
            toast.info("Uploading trailer video...");
            const url = await uploadCourseMedia(effectiveUid, file, "trailers");
            setTrailerVideoUrl(url);
            toast.success("Trailer video uploaded!");
        } catch (err: any) {
            toast.error(err?.message || "Failed to upload trailer");
        } finally {
            setIsUploadingMedia(false);
        }
    };

    const handleThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const parsedFile = imageFile.safeParse(file);
        if (!parsedFile.success) {
            toast.error(parsedFile.error.issues[0].message);
            return;
        }

        const effectiveUid = user?.uid || auth.currentUser?.uid;
        if (!effectiveUid) {
            toast.error("Please ensure you are signed in before uploading media.");
            return;
        }

        try {
            setIsUploadingMedia(true);
            toast.info("Uploading course thumbnail...");
            const url = await uploadCourseMedia(effectiveUid, file, "thumbnails");
            setThumbnailUrl(url);
            toast.success("Thumbnail image uploaded!");
        } catch (err: any) {
            toast.error(err?.message || "Failed to upload thumbnail");
        } finally {
            setIsUploadingMedia(false);
        }
    };

    // Module Management
    const addModule = () => {
        const newModNum = modules.length + 1;
        setModules((prev) => [
            ...prev,
            {
                id: newItemId("mod"),
                title: `Module ${newModNum}: New Section`,
                order: newModNum,
                lessons: []
            }
        ]);
    };

    const removeModule = (mIdx: number) => {
        setModules((prev) => prev.filter((_, idx) => idx !== mIdx));
    };

    // Every update below copies what it changes. They used to assign into the module and lesson
    // objects shared with the previous state, so when React ran an updater twice (it always does
    // in development's StrictMode) the second run saw the first run's change: one click added two
    // lessons with the same `les_${Date.now()}` id, as in the live course "Dyeing" (BUG-051).
    const mapModule = (mIdx: number, change: (m: CourseModule) => CourseModule) =>
        setModules((prev) => prev.map((m, idx) => (idx === mIdx ? change(m) : m)));
    const mapLesson = (mIdx: number, lIdx: number, change: (l: CourseLesson) => CourseLesson) =>
        mapModule(mIdx, (m) => ({ ...m, lessons: (m.lessons || []).map((l, idx) => (idx === lIdx ? change(l) : l)) }));

    const updateModuleTitle = (mIdx: number, title: string) => {
        mapModule(mIdx, (m) => ({ ...m, title }));
    };

    // Lesson Management
    const addLesson = (mIdx: number) => {
        const id = newItemId("les");
        mapModule(mIdx, (m) => {
            const currentLessons = m.lessons || [];
            return {
                ...m,
                lessons: [
                    ...currentLessons,
                    {
                        id,
                        title: `Lesson ${currentLessons.length + 1}: Overview`,
                        durationMinutes: 15,
                        videoUrl: trailerVideoUrl || "",
                        inVideoQuestions: []
                    }
                ]
            };
        });
    };

    const removeLesson = (mIdx: number, lIdx: number) => {
        mapModule(mIdx, (m) => ({ ...m, lessons: (m.lessons || []).filter((_, idx) => idx !== lIdx) }));
    };

    const updateLesson = (mIdx: number, lIdx: number, field: keyof CourseLesson, value: any) => {
        mapLesson(mIdx, lIdx, (l) => ({ ...l, [field]: value }));
    };

    // End-of-Module Quiz Questions Management
    const addModuleQuizQuestion = (mIdx: number) => {
        const id = newItemId("mq");
        mapModule(mIdx, (m) => ({
            ...m,
            quizQuestions: [
                ...(m.quizQuestions || []),
                {
                    id,
                    timestampSeconds: 0,
                    question: "Module assessment: What is the primary takeaway?",
                    options: [
                        "Option A: Correct answer",
                        "Option B: Incorrect distractor",
                        "Option C: Another choice",
                        "Option D: None of the above"
                    ],
                    correctOptionIndex: 0,
                    explanation: "This explains why Option A is the correct response."
                }
            ]
        }));
    };

    const removeModuleQuizQuestion = (mIdx: number, qIdx: number) => {
        mapModule(mIdx, (m) => ({ ...m, quizQuestions: (m.quizQuestions || []).filter((_, idx) => idx !== qIdx) }));
    };

    const updateModuleQuizQuestion = (
        mIdx: number,
        qIdx: number,
        field: keyof CourseInVideoQuestion,
        value: any
    ) => {
        mapModule(mIdx, (m) => ({
            ...m,
            quizQuestions: (m.quizQuestions || []).map((q, idx) => (idx === qIdx ? { ...q, [field]: value } : q))
        }));
    };

    // Mid-Video Question Management
    const addInVideoQuestion = (mIdx: number, lIdx: number) => {
        const id = newItemId("q");
        mapLesson(mIdx, lIdx, (l) => ({
            ...l,
            inVideoQuestions: [
                ...(l.inVideoQuestions || []),
                {
                    id,
                    timestampSeconds: 120, // default 2 minutes
                    question: "Check your understanding: What is the main objective?",
                    options: [
                        "Option A: Correct answer",
                        "Option B: Incorrect answer",
                        "Option C: Another choice",
                        "Option D: None of the above"
                    ],
                    correctOptionIndex: 0,
                    explanation: "This explains why Option A is the correct response."
                }
            ]
        }));
    };

    const removeInVideoQuestion = (mIdx: number, lIdx: number, qIdx: number) => {
        mapLesson(mIdx, lIdx, (l) => ({ ...l, inVideoQuestions: (l.inVideoQuestions || []).filter((_, idx) => idx !== qIdx) }));
    };

    const updateInVideoQuestion = (
        mIdx: number,
        lIdx: number,
        qIdx: number,
        field: keyof CourseInVideoQuestion,
        value: any
    ) => {
        mapLesson(mIdx, lIdx, (l) => ({
            ...l,
            inVideoQuestions: (l.inVideoQuestions || []).map((q, idx) => (idx === qIdx ? { ...q, [field]: value } : q))
        }));
    };

    // Exam Questions Management
    const addExamQuestion = () => {
        setExamQuestions((prev) => [
            ...prev,
            {
                id: newItemId("ex"),
                question: "New Exam Question prompt",
                type: "multiple_choice",
                options: [
                    "Correct option",
                    "Distractor option 1",
                    "Distractor option 2",
                    "Distractor option 3"
                ],
                correctOptionIndex: 0,
                points: 10,
                explanation: "Explanation of why this answer is correct."
            }
        ]);
    };

    // A written answer has no options or answer key (left off the object, not set to
    // undefined, which Firestore rejects); the expert grades it after the exam.
    const setExamQuestionType = (qIdx: number, type: "multiple_choice" | "open_ended") => {
        setExamQuestions((prev) => {
            const next = [...prev];
            const { options: _options, correctOptionIndex: _correct, ...rest } = next[qIdx];
            next[qIdx] = type === "open_ended"
                ? { ...rest, type }
                : { ...rest, type, options: ["", "", "", ""], correctOptionIndex: 0 };
            return next;
        });
    };

    const removeExamQuestion = (qIdx: number) => {
        setExamQuestions((prev) => prev.filter((_, idx) => idx !== qIdx));
    };

    const updateExamQuestion = (qIdx: number, field: keyof CourseExamQuestion, value: any) => {
        setExamQuestions((prev) => {
            const next = [...prev];
            next[qIdx] = {
                ...next[qIdx],
                [field]: value
            };
            return next;
        });
    };

    const toggleDaySelection = (day: string) => {
        setSelectedDays((prev) =>
            prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
        );
    };

    // Final Publish Handler
    const handlePublishCourse = async () => {
        const parsed = courseSchema.safeParse({
            title,
            category,
            price: String(price ?? ""),
            level,
            description,
            modules,
            examTitle,
            examDurationMinutes: Number(examDurationMinutes),
            passingScorePercentage: Number(passingScorePercentage),
            scheduleType,
            selectedDays,
            examQuestions,
            certificateTitle,
            instructorSignatureName,
        });
        if (!parsed.success) {
            const issue = parsed.error.issues[0];
            toast.error(`${describeCoursePath(issue.path)}${issue.message}`);
            setCurrentStep(STEP_OF_FIELD[String(issue.path[0])] ?? 1);
            return;
        }

        const effectiveUid = user?.uid || auth.currentUser?.uid;
        if (!effectiveUid) {
            toast.error("You must be logged in to publish a course. Please log in.");
            return;
        }

        try {
            setIsSubmitting(true);
            toast.info("Publishing course to catalog...");

            const totalDurationHours = Math.max(
                1,
                Math.round(
                    modules.reduce(
                        (acc, m) =>
                            acc +
                            (m.lessons || []).reduce((lAcc, l) => lAcc + (l.durationMinutes || 0), 0),
                        0
                    ) / 60
                )
            );

            await createCourseDocument(effectiveUid, {
                providerId: effectiveUid,
                providerName: user?.displayName || auth.currentUser?.displayName || "Certified Instructor",
                providerAvatar: user?.photoURL || auth.currentUser?.photoURL || "",
                title: title.trim(),
                category,
                description: description.trim(),
                price: Number(price),
                thumbnailUrl:
                    thumbnailUrl ||
                    "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800",
                trailerVideoUrl: trailerVideoUrl || "",
                durationHours: totalDurationHours,
                level,
                modules,
                examConfig: {
                    examId: `exam_${Date.now()}`,
                    title: examTitle || `${title} Certification Exam`,
                    durationMinutes: Number(examDurationMinutes),
                    passingScorePercentage: Number(passingScorePercentage),
                    maxAttempts: 3,
                    cooldownHours: 24,
                    scheduleType,
                    availableDays: selectedDays,
                    availableTimeSlots: ["10:00 AM", "01:00 PM", "04:00 PM", "07:00 PM"],
                    questions: examQuestions
                },
                certificationEnabled: true,
                certificateTitle: certificateTitle.trim(),
                instructorSignatureUrl: instructorSignatureName.trim(),
                enrolledCount: 0,
                rating: 0,
                ratingCount: 0,
                status: "published"
            });

            toast.success("Course published successfully! Enrolled students can now take it.");
            navigate("/field-experts");
        } catch (error: any) {
            console.error("Publish error:", error);
            toast.error(error?.message || "Failed to publish course. Please try again.");
        } finally {
            setIsSubmitting(false);
        }
    };

    const verifiedServices = service?.verifiedServices || [];

    return (
        <div className="py-6 max-w-5xl mx-auto px-2.5 sm:px-4 md:px-6 space-y-8">
            <Header Title="Create & Publish Course" />

            {/* Stepper Wizard Bar */}
            <div className="grid grid-cols-4 gap-2 bg-white p-3 rounded-2xl border border-gray-200 shadow-sm text-xs font-bold">
                <button
                    type="button"
                    onClick={() => setCurrentStep(1)}
                    className={`py-2 px-3 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        currentStep === 1
                            ? "bg-[#FFDB58] text-gray-950 shadow-sm"
                            : "text-gray-500 hover:bg-gray-100"
                    }`}
                >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">1. Course Info</span>
                </button>

                <button
                    type="button"
                    onClick={() => setCurrentStep(2)}
                    className={`py-2 px-3 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        currentStep === 2
                            ? "bg-[#FFDB58] text-gray-950 shadow-sm"
                            : "text-gray-500 hover:bg-gray-100"
                    }`}
                >
                    <PlayCircle className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">2. Curriculum & Quizzes</span>
                </button>

                <button
                    type="button"
                    onClick={() => setCurrentStep(3)}
                    className={`py-2 px-3 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        currentStep === 3
                            ? "bg-[#FFDB58] text-gray-950 shadow-sm"
                            : "text-gray-500 hover:bg-gray-100"
                    }`}
                >
                    <Calendar className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">3. Exam & Schedule</span>
                </button>

                <button
                    type="button"
                    onClick={() => setCurrentStep(4)}
                    className={`py-2 px-3 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        currentStep === 4
                            ? "bg-[#FFDB58] text-gray-950 shadow-sm"
                            : "text-gray-500 hover:bg-gray-100"
                    }`}
                >
                    <Award className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">4. Certification</span>
                </button>
            </div>

            {/* STEP 1: Basic Info & Media */}
            {currentStep === 1 && (
                <Card className="p-6 sm:p-8 rounded-2xl bg-white border border-gray-200 shadow-sm space-y-6">
                    <div>
                        <h2 className="text-xl font-bold text-gray-900">Course Information & Trailer</h2>
                        <p className="text-xs text-gray-500 mt-1">
                            Set your course title, pricing, category, and free preview trailer video.
                        </p>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-5">
                        <div className="space-y-1.5">
                            <Label>Course Title</Label>
                            <Input
                                placeholder="e.g. Masterclass in Advanced Electrical Wiring"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label>Category</Label>
                            <Select value={category} onValueChange={setCategory}>
                                <SelectTrigger className="w-full bg-white">
                                    <SelectValue placeholder="Select Category" />
                                </SelectTrigger>
                                <SelectContent>
                                    {verifiedServices.length > 0 ? (
                                        verifiedServices.map((s) => (
                                            <SelectItem key={s.id} value={s.name}>
                                                {s.name}
                                            </SelectItem>
                                        ))
                                    ) : (
                                        <>
                                            <SelectItem value="Electrical">Electrical</SelectItem>
                                            <SelectItem value="Plumbing">Plumbing</SelectItem>
                                            <SelectItem value="Automotive">Automotive</SelectItem>
                                            <SelectItem value="Culinary & Catering">Culinary & Catering</SelectItem>
                                            <SelectItem value="General Technology">General Technology</SelectItem>
                                        </>
                                    )}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5">
                            <Label>Price (₦ NGN)</Label>
                            <Input
                                type="number"
                                placeholder="e.g. 25000"
                                value={price}
                                onChange={(e) => setPrice(e.target.value)}
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label>Skill Level</Label>
                            <Select
                                value={level}
                                onValueChange={(v: any) => setLevel(v)}
                            >
                                <SelectTrigger className="w-full bg-white">
                                    <SelectValue placeholder="Select Level" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="Beginner">Beginner</SelectItem>
                                    <SelectItem value="Intermediate">Intermediate</SelectItem>
                                    <SelectItem value="Advanced">Advanced</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <Label>Course Bio & Learning Objectives</Label>
                        <Textarea
                            rows={4}
                            placeholder="Describe what students will learn, course prerequisites, and career outcomes..."
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                        />
                    </div>

                    {/* Media Uploads */}
                    <div className="grid sm:grid-cols-2 gap-6 pt-4 border-t border-gray-100">
                        {/* Free Trailer Video */}
                        <div className="space-y-2">
                            <Label className="flex items-center gap-1.5">
                                <PlayCircle className="w-4 h-4 text-amber-500" />
                                Free Course Trailer Video
                            </Label>
                            <p className="text-xs text-gray-500">
                                This video is playable for free by potential learners before they buy.
                            </p>
                            <div className="flex flex-col gap-2">
                                <Input
                                    type="file"
                                    accept="video/*"
                                    onChange={handleTrailerUpload}
                                    disabled={isUploadingMedia}
                                />
                                <span className="text-[11px] text-gray-400">Or paste public streaming URL:</span>
                                <Input
                                    placeholder="https://example.com/trailer.mp4"
                                    value={trailerVideoUrl}
                                    onChange={(e) => setTrailerVideoUrl(e.target.value)}
                                />
                            </div>
                        </div>

                        {/* Thumbnail Image */}
                        <div className="space-y-2">
                            <Label>Thumbnail Image</Label>
                            <p className="text-xs text-gray-500">
                                16:9 banner image displayed in the course catalog.
                            </p>
                            <div className="flex flex-col gap-2">
                                <Input
                                    type="file"
                                    accept="image/*"
                                    onChange={handleThumbnailUpload}
                                    disabled={isUploadingMedia}
                                />
                                <span className="text-[11px] text-gray-400">Or paste image URL:</span>
                                <Input
                                    placeholder="https://images.unsplash.com/..."
                                    value={thumbnailUrl}
                                    onChange={(e) => setThumbnailUrl(e.target.value)}
                                />
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-end pt-4">
                        <Button
                            className="bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400 px-6"
                            onClick={() => setCurrentStep(2)}
                        >
                            Next: Curriculum & In-Video Quizzes
                            <ArrowRight className="w-4 h-4 ml-2" />
                        </Button>
                    </div>
                </Card>
            )}

            {/* STEP 2: Curriculum & Mid-Video Quizzes */}
            {currentStep === 2 && (
                <Card className="p-6 sm:p-8 rounded-2xl bg-white border border-gray-200 shadow-sm space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                            <h2 className="text-xl font-bold text-gray-900">
                                Curriculum & In-Video Checkpoint Quizzes
                            </h2>
                            <p className="text-xs text-gray-500 mt-1">
                                Structure your modules, upload lesson lectures, and insert Coursera-style in-video
                                questions at exact timestamps.
                            </p>
                        </div>

                        <Button
                            size="sm"
                            variant="outline"
                            className="border-amber-400 text-amber-800 hover:bg-amber-50 self-start text-xs font-bold"
                            onClick={addModule}
                        >
                            <Plus className="w-4 h-4 mr-1.5" />
                            Add Module
                        </Button>
                    </div>

                    {/* Modules Builder */}
                    <div className="space-y-6">
                        {modules.map((module, mIdx) => (
                            <div
                                key={module.id || mIdx}
                                className="border border-gray-200 rounded-2xl p-5 bg-gray-50/60 space-y-4"
                            >
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2 w-full max-w-md">
                                        <span className="w-7 h-7 rounded-full bg-amber-400 text-gray-950 font-bold text-xs flex items-center justify-center shrink-0">
                                            {mIdx + 1}
                                        </span>
                                        <Input
                                            value={module.title}
                                            onChange={(e) => updateModuleTitle(mIdx, e.target.value)}
                                            className="font-bold text-sm bg-white"
                                            placeholder="Module Title"
                                        />
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="text-xs text-amber-700 hover:bg-amber-100"
                                            onClick={() => addLesson(mIdx)}
                                        >
                                            <Plus className="w-3.5 h-3.5 mr-1" /> Add Lesson
                                        </Button>
                                        {modules.length > 1 && (
                                            <Button
                                                size="icon"
                                                aria-label="Remove module"
                                                variant="ghost"
                                                className="text-red-500 hover:bg-red-50 h-8 w-8"
                                                onClick={() => removeModule(mIdx)}
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </Button>
                                        )}
                                    </div>
                                </div>

                                {/* Lessons inside this module */}
                                <div className="space-y-4 pl-4 sm:pl-8 border-l-2 border-amber-300">
                                    {(module.lessons || []).map((lesson, lIdx) => (
                                        <div
                                            key={lesson.id || lIdx}
                                            className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm space-y-4"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <Input
                                                    value={lesson.title}
                                                    onChange={(e) =>
                                                        updateLesson(mIdx, lIdx, "title", e.target.value)
                                                    }
                                                    placeholder="Lesson Title"
                                                    className="font-semibold text-xs sm:text-sm"
                                                />
                                                <div className="w-28 shrink-0">
                                                    <Input
                                                        type="number"
                                                        value={lesson.durationMinutes}
                                                        onChange={(e) =>
                                                            updateLesson(
                                                                mIdx,
                                                                lIdx,
                                                                "durationMinutes",
                                                                Number(e.target.value)
                                                            )
                                                        }
                                                        placeholder="Mins"
                                                        className="text-xs"
                                                    />
                                                </div>
                                                <Button
                                                    size="icon"
                                                    aria-label="Remove lesson"
                                                    variant="ghost"
                                                    className="text-gray-400 hover:text-red-500 h-8 w-8"
                                                    onClick={() => removeLesson(mIdx, lIdx)}
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </Button>
                                            </div>

                                            {/* Lesson Lecture Video Upload / URL */}
                                            <div className="space-y-2 bg-slate-50 p-3 rounded-xl border border-gray-100">
                                                <div className="flex items-center justify-between">
                                                    <Label className="text-[11px] font-bold text-gray-700 flex items-center gap-1.5">
                                                        <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                                                        Lesson Lecture Video (Protected - Enrolled Students Only)
                                                    </Label>
                                                    {lesson.videoUrl && (
                                                        <span className="text-[10px] text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded font-medium">
                                                            ✓ Video Attached
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="grid sm:grid-cols-2 gap-2">
                                                    <div>
                                                        <span className="text-[10px] text-gray-500 block mb-1">Upload lecture video file:</span>
                                                        <Input
                                                            type="file"
                                                            accept="video/*"
                                                            disabled={isUploadingMedia}
                                                            onChange={async (e) => {
                                                                const file = e.target.files?.[0];
                                                                if (!file) return;
                                                                const parsedVideo = videoFile.safeParse(file);
                                                                if (!parsedVideo.success) {
                                                                    toast.error(parsedVideo.error.issues[0].message);
                                                                    return;
                                                                }
                                                                const effectiveUid = user?.uid || auth.currentUser?.uid;
                                                                if (!effectiveUid) {
                                                                    toast.error("Please log in first");
                                                                    return;
                                                                }
                                                                try {
                                                                    setIsUploadingMedia(true);
                                                                    toast.info(`Uploading video for ${lesson.title || "lesson"}...`);
                                                                    const url = await uploadCourseMedia(effectiveUid, file, "lessons");
                                                                    updateLesson(mIdx, lIdx, "videoUrl", url);
                                                                    toast.success("Lesson video uploaded!");
                                                                } catch (err: any) {
                                                                    toast.error(err?.message || "Failed to upload video");
                                                                } finally {
                                                                    setIsUploadingMedia(false);
                                                                }
                                                            }}
                                                            className="text-xs bg-white"
                                                        />
                                                    </div>
                                                    <div>
                                                        <span className="text-[10px] text-gray-500 block mb-1">Or paste streaming URL:</span>
                                                        <Input
                                                            value={lesson.videoUrl}
                                                            onChange={(e) =>
                                                                updateLesson(mIdx, lIdx, "videoUrl", e.target.value)
                                                            }
                                                            placeholder="https://example.com/lesson.mp4"
                                                            className="text-xs bg-white"
                                                        />
                                                    </div>
                                                </div>
                                            </div>

                                            {/* In-Video Questions Section */}
                                            <div className="pt-2 border-t border-gray-100 space-y-3">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-bold text-amber-700 flex items-center gap-1.5">
                                                        <Sparkles className="w-3.5 h-3.5" />
                                                        In-Video Checkpoint Questions ({lesson.inVideoQuestions?.length || 0})
                                                    </span>

                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        className="text-[11px] h-7 border-amber-300 text-amber-800 hover:bg-amber-50"
                                                        onClick={() => addInVideoQuestion(mIdx, lIdx)}
                                                    >
                                                        <Plus className="w-3 h-3 mr-1" /> Add In-Video Question
                                                    </Button>
                                                </div>

                                                {/* In-Video Questions List */}
                                                {(lesson.inVideoQuestions || []).map((q, qIdx) => (
                                                    <div
                                                        key={q.id || qIdx}
                                                        className="bg-amber-50/50 p-3.5 rounded-xl border border-amber-200/80 space-y-3 text-xs"
                                                    >
                                                        <div className="flex items-center justify-between gap-3">
                                                            <div className="flex items-center gap-2">
                                                                <span className="font-bold text-amber-900">
                                                                    Trigger at (seconds):
                                                                </span>
                                                                <Input
                                                                    type="number"
                                                                    value={q.timestampSeconds}
                                                                    onChange={(e) =>
                                                                        updateInVideoQuestion(
                                                                            mIdx,
                                                                            lIdx,
                                                                            qIdx,
                                                                            "timestampSeconds",
                                                                            Number(e.target.value)
                                                                        )
                                                                    }
                                                                    className="w-20 h-7 text-xs bg-white"
                                                                />
                                                                <span className="text-gray-500 text-[11px]">
                                                                    ({Math.floor(q.timestampSeconds / 60)}m {q.timestampSeconds % 60}s)
                                                                </span>
                                                            </div>

                                                            <button
                                                                type="button"
                                                                onClick={() => removeInVideoQuestion(mIdx, lIdx, qIdx)}
                                                                className="text-red-500 hover:text-red-700"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>

                                                        {/* Question Prompt */}
                                                        <div>
                                                            <Input
                                                                value={q.question}
                                                                onChange={(e) =>
                                                                    updateInVideoQuestion(
                                                                        mIdx,
                                                                        lIdx,
                                                                        qIdx,
                                                                        "question",
                                                                        e.target.value
                                                                    )
                                                                }
                                                                placeholder="Question prompt for learner..."
                                                                className="bg-white text-xs font-semibold"
                                                            />
                                                        </div>

                                                        {/* Options List with Correct Answer Radio */}
                                                        <div className="space-y-1.5">
                                                            <p className="text-[11px] font-semibold text-gray-600">
                                                                Options (Select the correct option):
                                                            </p>
                                                            {q.options.map((opt, oIdx) => (
                                                                <div key={oIdx} className="flex items-center gap-2">
                                                                    <input
                                                                        type="radio"
                                                                        name={`correct_${mIdx}_${lIdx}_${qIdx}`}
                                                                        checked={q.correctOptionIndex === oIdx}
                                                                        onChange={() =>
                                                                            updateInVideoQuestion(
                                                                                mIdx,
                                                                                lIdx,
                                                                                qIdx,
                                                                                "correctOptionIndex",
                                                                                oIdx
                                                                            )
                                                                        }
                                                                        className="w-3.5 h-3.5 accent-amber-500 cursor-pointer"
                                                                    />
                                                                    <Input
                                                                        value={opt}
                                                                        onChange={(e) => {
                                                                            const newOpts = [...q.options];
                                                                            newOpts[oIdx] = e.target.value;
                                                                            updateInVideoQuestion(
                                                                                mIdx,
                                                                                lIdx,
                                                                                qIdx,
                                                                                "options",
                                                                                newOpts
                                                                            );
                                                                        }}
                                                                        placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                                                                        className="h-7 text-xs bg-white"
                                                                    />
                                                                </div>
                                                            ))}
                                                        </div>

                                                        {/* Explanation */}
                                                        <div>
                                                            <Input
                                                                value={q.explanation}
                                                                onChange={(e) =>
                                                                    updateInVideoQuestion(
                                                                        mIdx,
                                                                        lIdx,
                                                                        qIdx,
                                                                        "explanation",
                                                                        e.target.value
                                                                    )
                                                                }
                                                                placeholder="Pedagogical explanation shown upon submission..."
                                                                className="h-7 text-xs bg-white text-gray-600"
                                                            />
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                {/* End-of-Module Quiz Section */}
                                <div className="mt-4 pt-4 border-t border-gray-200/80 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <span className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                                                <Award className="w-4 h-4 text-amber-600" />
                                                End-of-Module Quiz ({module.quizQuestions?.length || 0} Questions)
                                            </span>
                                            <p className="text-[11px] text-gray-500">
                                                Presented together when the student completes all lessons in this module.
                                            </p>
                                        </div>

                                        <Button
                                            size="sm"
                                            variant="outline"
                                            className="text-xs h-8 border-amber-400 text-amber-900 hover:bg-amber-50 font-bold"
                                            onClick={() => addModuleQuizQuestion(mIdx)}
                                        >
                                            <Plus className="w-3.5 h-3.5 mr-1 text-amber-600" /> Add Module Question
                                        </Button>
                                    </div>

                                    {/* Module Questions List */}
                                    {(module.quizQuestions || []).length === 0 ? (
                                        <p className="text-[11px] text-gray-400 italic bg-gray-50 p-2.5 rounded-lg border border-dashed border-gray-200">
                                            No questions added for this module yet. Click &quot;+ Add Module Question&quot; to test understanding at the end of the module.
                                        </p>
                                    ) : (
                                        (module.quizQuestions || []).map((q, qIdx) => (
                                            <div
                                                key={q.id || qIdx}
                                                className="bg-amber-50/40 p-4 rounded-xl border border-amber-200 space-y-3 text-xs"
                                            >
                                                <div className="flex items-center justify-between">
                                                    <span className="font-bold text-amber-950 flex items-center gap-1.5">
                                                        <span className="w-5 h-5 rounded-full bg-amber-200 text-amber-900 flex items-center justify-center text-[10px]">
                                                            {qIdx + 1}
                                                        </span>
                                                        Question {qIdx + 1}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => removeModuleQuizQuestion(mIdx, qIdx)}
                                                        className="text-red-500 hover:text-red-700 p-1"
                                                        title="Delete Question"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>

                                                <Input
                                                    value={q.question}
                                                    onChange={(e) =>
                                                        updateModuleQuizQuestion(mIdx, qIdx, "question", e.target.value)
                                                    }
                                                    placeholder="Enter question prompt..."
                                                    className="bg-white text-xs font-semibold"
                                                />

                                                {/* Options */}
                                                <div className="space-y-1.5">
                                                    <p className="text-[11px] font-semibold text-gray-700">
                                                        Options (Select correct answer):
                                                    </p>
                                                    {q.options.map((opt, oIdx) => (
                                                        <div key={oIdx} className="flex items-center gap-2">
                                                            <input
                                                                type="radio"
                                                                name={`mod_correct_${mIdx}_${qIdx}`}
                                                                checked={q.correctOptionIndex === oIdx}
                                                                onChange={() =>
                                                                    updateModuleQuizQuestion(
                                                                        mIdx,
                                                                        qIdx,
                                                                        "correctOptionIndex",
                                                                        oIdx
                                                                    )
                                                                }
                                                                className="w-3.5 h-3.5 accent-amber-500 cursor-pointer"
                                                            />
                                                            <Input
                                                                value={opt}
                                                                onChange={(e) => {
                                                                    const newOpts = [...q.options];
                                                                    newOpts[oIdx] = e.target.value;
                                                                    updateModuleQuizQuestion(mIdx, qIdx, "options", newOpts);
                                                                }}
                                                                placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                                                                className="h-7 text-xs bg-white"
                                                            />
                                                        </div>
                                                    ))}
                                                </div>

                                                <Input
                                                    value={q.explanation}
                                                    onChange={(e) =>
                                                        updateModuleQuizQuestion(mIdx, qIdx, "explanation", e.target.value)
                                                    }
                                                    placeholder="Explanation shown after the 15-second countdown reveal..."
                                                    className="h-7 text-xs bg-white text-gray-600"
                                                />
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="flex justify-between pt-4">
                        <Button variant="outline" onClick={() => setCurrentStep(1)}>
                            <ArrowLeft className="w-4 h-4 mr-2" /> Back to Info
                        </Button>
                        <Button
                            className="bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400"
                            onClick={() => setCurrentStep(3)}
                        >
                            Next: Exam & Schedule Rules
                            <ArrowRight className="w-4 h-4 ml-2" />
                        </Button>
                    </div>
                </Card>
            )}

            {/* STEP 3: Exam Rules & Days of Taking Exams */}
            {currentStep === 3 && (
                <Card className="p-6 sm:p-8 rounded-2xl bg-white border border-gray-200 shadow-sm space-y-6">
                    <div>
                        <h2 className="text-xl font-bold text-gray-900">
                            Certification Exam & Scheduling Logic
                        </h2>
                        <p className="text-xs text-gray-500 mt-1">
                            Set the days learners are permitted to take exams, passing thresholds, time duration, and question pool.
                        </p>
                    </div>

                    {/* Basic Exam Meta */}
                    <div className="grid sm:grid-cols-3 gap-5">
                        <div className="space-y-1.5">
                            <Label>Exam Title</Label>
                            <Input
                                value={examTitle}
                                onChange={(e) => setExamTitle(e.target.value)}
                                placeholder={`${title || "Course"} Certification Exam`}
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label>Duration (Minutes)</Label>
                            <Input
                                type="number"
                                value={examDurationMinutes}
                                onChange={(e) => setExamDurationMinutes(Number(e.target.value))}
                                placeholder="60"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label>Passing Threshold (%)</Label>
                            <Input
                                type="number"
                                value={passingScorePercentage}
                                onChange={(e) => setPassingScorePercentage(Number(e.target.value))}
                                placeholder="70"
                            />
                        </div>
                    </div>

                    {/* Days of Taking Exams Configuration */}
                    <div className="p-5 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-4">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="font-bold text-amber-950 text-sm flex items-center gap-2">
                                    <Calendar className="w-4 h-4 text-amber-600" />
                                    Allowed Days of Taking Exams
                                </h3>
                                <p className="text-xs text-amber-800 mt-0.5">
                                    Configure which days of the week learners can book or write their final exams.
                                </p>
                            </div>

                            <Select
                                value={scheduleType}
                                onValueChange={(v: any) => setScheduleType(v)}
                            >
                                <SelectTrigger className="w-40 bg-white">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="specific_days">Specific Days</SelectItem>
                                    <SelectItem value="anytime">Any Day (24/7)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        {scheduleType === "specific_days" && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 pt-2">
                                {DAYS_OF_WEEK.map((day) => {
                                    const isSelected = selectedDays.includes(day);
                                    return (
                                        <button
                                            key={day}
                                            type="button"
                                            onClick={() => toggleDaySelection(day)}
                                            className={`p-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                                isSelected
                                                    ? "bg-[#FFDB58] text-gray-950 border-amber-400 shadow-sm"
                                                    : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
                                            }`}
                                        >
                                            {day.slice(0, 3)}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Questions Pool */}
                    <div className="space-y-4 pt-4 border-t border-gray-100">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="font-bold text-gray-900 text-sm">
                                    Exam Questions Pool ({examQuestions.length})
                                </h3>
                                <p className="text-xs text-gray-500 mt-0.5">
                                    Questions scored automatically against the answer key.
                                </p>
                            </div>

                            <Button
                                size="sm"
                                variant="outline"
                                className="border-amber-400 text-amber-800 text-xs font-bold hover:bg-amber-50"
                                onClick={addExamQuestion}
                            >
                                <Plus className="w-4 h-4 mr-1.5" /> Add Exam Question
                            </Button>
                        </div>

                        {/* Questions List */}
                        <div className="space-y-4">
                            {examQuestions.map((q, qIdx) => (
                                <div
                                    key={q.id || qIdx}
                                    className="p-5 bg-gray-50 border border-gray-200 rounded-2xl space-y-4"
                                >
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="flex items-center gap-2">
                                            <span className="w-6 h-6 rounded-full bg-slate-900 text-white font-bold text-xs flex items-center justify-center">
                                                {qIdx + 1}
                                            </span>
                                            <span className="text-xs font-bold text-gray-700">Question {qIdx + 1}</span>
                                        </div>

                                        <div className="flex items-center gap-3">
                                            <div className="flex items-center gap-1.5 text-xs text-gray-500">
                                                <span>Points:</span>
                                                <Input
                                                    type="number"
                                                    value={q.points}
                                                    onChange={(e) =>
                                                        updateExamQuestion(qIdx, "points", Number(e.target.value))
                                                    }
                                                    className="w-16 h-7 text-xs bg-white"
                                                />
                                            </div>

                                            {examQuestions.length > 1 && (
                                                <Button
                                                    size="icon"
                                                    aria-label="Remove exam question"
                                                    variant="ghost"
                                                    className="text-red-500 hover:bg-red-50 h-7 w-7"
                                                    onClick={() => removeExamQuestion(qIdx)}
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </Button>
                                            )}
                                        </div>
                                    </div>

                                    {/* Question Text */}
                                    <Input
                                        value={q.question}
                                        onChange={(e) => updateExamQuestion(qIdx, "question", e.target.value)}
                                        placeholder="Enter the question prompt..."
                                        className="bg-white font-semibold text-sm"
                                    />

                                    <div className="flex items-center gap-2">
                                        <Label className="text-xs text-gray-600">Answer type:</Label>
                                        <Select
                                            value={q.type === "open_ended" ? "open_ended" : "multiple_choice"}
                                            onValueChange={(v) => setExamQuestionType(qIdx, v as "multiple_choice" | "open_ended")}
                                        >
                                            <SelectTrigger className="w-56 h-8 text-xs bg-white" aria-label={`Question ${qIdx + 1} answer type`}>
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="multiple_choice">Multiple choice (marked automatically)</SelectItem>
                                                <SelectItem value="open_ended">Written answer (you grade it)</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    {q.type === "open_ended" ? (
                                        <p className="text-xs text-gray-500 bg-amber-50 border border-amber-200 rounded-lg p-3">
                                            Students type their answer. After they submit, the exam waits for you under
                                            Grade Candidates; the certificate is issued once you grade it and they pass.
                                        </p>
                                    ) : (
                                    /* Options with Correct Answer Selector */
                                    <div className="space-y-2">
                                        <Label className="text-xs text-gray-600">
                                            Answer Options (Select correct option):
                                        </Label>
                                        {(q.options || []).map((opt, optIdx) => (
                                            <div key={optIdx} className="flex items-center gap-2">
                                                <input
                                                    type="radio"
                                                    name={`exam_correct_${qIdx}`}
                                                    checked={q.correctOptionIndex === optIdx}
                                                    onChange={() =>
                                                        updateExamQuestion(qIdx, "correctOptionIndex", optIdx)
                                                    }
                                                    className="w-4 h-4 accent-amber-500 cursor-pointer"
                                                />
                                                <Input
                                                    value={opt}
                                                    onChange={(e) => {
                                                        const newOpts = [...(q.options || [])];
                                                        newOpts[optIdx] = e.target.value;
                                                        updateExamQuestion(qIdx, "options", newOpts);
                                                    }}
                                                    placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                                                    className="h-8 text-xs bg-white"
                                                />
                                            </div>
                                        ))}
                                    </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="flex justify-between pt-4">
                        <Button variant="outline" onClick={() => setCurrentStep(2)}>
                            <ArrowLeft className="w-4 h-4 mr-2" /> Back to Curriculum
                        </Button>
                        <Button
                            className="bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400"
                            onClick={() => setCurrentStep(4)}
                        >
                            Next: Certificate Settings
                            <ArrowRight className="w-4 h-4 ml-2" />
                        </Button>
                    </div>
                </Card>
            )}

            {/* STEP 4: Certificate Settings & Publish */}
            {currentStep === 4 && (
                <Card className="p-6 sm:p-8 rounded-2xl bg-white border border-gray-200 shadow-sm space-y-6">
                    <div>
                        <h2 className="text-xl font-bold text-gray-900">Certificate Customization</h2>
                        <p className="text-xs text-gray-500 mt-1">
                            Issued automatically to students upon achieving $\ge${passingScorePercentage}% on the final exam.
                        </p>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-5">
                        <div className="space-y-1.5">
                            <Label>Certificate Title</Label>
                            <Input
                                value={certificateTitle}
                                onChange={(e) => setCertificateTitle(e.target.value)}
                                placeholder="Certificate of Completion"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label>Instructor Signature / Sign-off Name</Label>
                            <Input
                                value={instructorSignatureName}
                                onChange={(e) => setInstructorSignatureName(e.target.value)}
                                placeholder="e.g. Engr. Babatunde Adeyemi"
                            />
                        </div>
                    </div>

                    {/* Summary Preview Box */}
                    <div className="p-6 bg-slate-900 text-white rounded-2xl space-y-4">
                        <h3 className="font-bold text-sm text-[#FFDB58] uppercase tracking-wider">
                            Course Launch Summary
                        </h3>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                            <div>
                                <p className="text-slate-400">Price</p>
                                <p className="text-base font-extrabold text-white mt-1">
                                    ₦{Number(price || 0).toLocaleString()}
                                </p>
                            </div>
                            <div>
                                <p className="text-slate-400">Modules / Lessons</p>
                                <p className="text-base font-extrabold text-white mt-1">
                                    {plural(modules.length, "Module")} •{" "}
                                    {plural(modules.reduce((a, m) => a + (m.lessons?.length || 0), 0), "Lesson")}
                                </p>
                            </div>
                            <div>
                                <p className="text-slate-400">Exam Window</p>
                                <p className="text-base font-extrabold text-white mt-1">
                                    {scheduleType === "specific_days"
                                        ? `${selectedDays.length} Days/Wk`
                                        : "Anytime"}
                                </p>
                            </div>
                            <div>
                                <p className="text-slate-400">Passing Grade</p>
                                <p className="text-base font-extrabold text-emerald-400 mt-1">
                                    {passingScorePercentage}%
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-between pt-4">
                        <Button variant="outline" onClick={() => setCurrentStep(3)}>
                            <ArrowLeft className="w-4 h-4 mr-2" /> Back to Exam Rules
                        </Button>
                        <Button
                            className="bg-[#FFDB58] text-gray-950 font-extrabold hover:bg-yellow-400 text-base py-6 px-8 rounded-xl shadow-lg cursor-pointer"
                            onClick={handlePublishCourse}
                            disabled={isSubmitting}
                        >
                            {isSubmitting ? (
                                <>
                                    <MiniSpinner size="sm" className="mr-2" />
                                    Publishing Course...
                                </>
                            ) : (
                                <>
                                    <CheckCircle2 className="w-5 h-5 mr-2" />
                                    Publish Course to Catalog
                                </>
                            )}
                        </Button>
                    </div>
                </Card>
            )}
        </div>
    );
}

export default UploadCoursePage;