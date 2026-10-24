import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
    getCourseById,
    getUserCourseEnrollment,
    updateCourseLessonProgress,
    recordInVideoAnswer,
    checkInVideoAnswer,
    checkModuleQuizAnswers,
    recordModuleQuizResult,
    flagExamDispute
} from "@/services/courseService";
import { useAuth } from "@/context/auth-context";
import type {
    CourseDocument,
    CourseEnrollment,
    CourseInVideoQuestion
} from "@easybuka/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter
} from "@/components/ui/dialog";
import { ExamSchedulerModal } from "./exam-scheduler-modal";
import {
    Play,
    Pause,
    RotateCcw,
    Volume2,
    VolumeX,
    Maximize,
    Minimize,
    CheckCircle2,
    Circle,
    Award,
    Calendar,
    ArrowLeft,
    Sparkles,
    X,
    Tv,
    PanelRightClose,
    PanelRightOpen,
    Timer,
    HelpCircle,
    ArrowRight
} from "lucide-react";
import { toast } from "sonner";
import { freeText } from "@/lib/validation";

const gradeDisputeSchema = freeText(20, 2000, "Please describe why you're disputing this grade (at least 20 characters)");
import { BrandLoader } from "@/components/auth/BrandLoader";

function CoursePlayerPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();

    const [course, setCourse] = useState<CourseDocument | null>(null);
    const [enrollment, setEnrollment] = useState<CourseEnrollment | null>(null);
    const [loading, setLoading] = useState(true);

    // Current Navigation State
    const [currentModuleIndex, setCurrentModuleIndex] = useState(0);
    const [currentLessonIndex, setCurrentLessonIndex] = useState(0);
    const [activeTab, setActiveTab] = useState<"notes" | "moduleQuiz" | "exam" | "curriculum">("notes");

    // Layout View Modes
    const [isTheaterMode, setIsTheaterMode] = useState(false);
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);

    // Video Playback & Controls Visibility State
    const videoRef = useRef<HTMLVideoElement>(null);
    const playerContainerRef = useRef<HTMLDivElement>(null);
    const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [showControls, setShowControls] = useState(true);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [playbackRate, setPlaybackRate] = useState(1);
    const [isMuted, setIsMuted] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [isVideoBuffering, setIsVideoBuffering] = useState(false);

    // In-Video Checkpoint State (Legacy/Fallback)
    const [activeQuestion, setActiveQuestion] = useState<CourseInVideoQuestion | null>(null);
    const [selectedOption, setSelectedOption] = useState<number | null>(null);
    const [isSubmitted, setIsSubmitted] = useState(false);
    const [revealedCorrectIndex, setRevealedCorrectIndex] = useState<number | null>(null);
    const [isCheckingAnswer, setIsCheckingAnswer] = useState(false);
    const [answeredQuestionIds, setAnsweredQuestionIds] = useState<Set<string>>(new Set());
    const [triggeredQuestionIds, setTriggeredQuestionIds] = useState<Set<string>>(new Set());

    // End-of-Module Quiz State
    const [isModuleQuizOpen, setIsModuleQuizOpen] = useState(false);
    const [moduleQuizAnswers, setModuleQuizAnswers] = useState<Record<string, number>>({});
    const [isReviewCountdown, setIsReviewCountdown] = useState(false);
    const [countdownSeconds, setCountdownSeconds] = useState(20);
    const [quizResults, setQuizResults] = useState<Record<string, { isCorrect: boolean; correctOptionIndex: number }> | null>(null);
    const [quizScore, setQuizScore] = useState<number | null>(null);
    const [isAnswersRevealed, setIsAnswersRevealed] = useState(false);
    const [isEvaluatingQuiz, setIsEvaluatingQuiz] = useState(false);
    const countdownTimerRef = useRef<any>(null);
    const evalDataRef = useRef<{
        success: boolean;
        results: Record<string, { isCorrect: boolean; correctOptionIndex: number }>;
        scorePercentage: number;
        passed: boolean;
    } | null>(null);
    const evalPromiseRef = useRef<Promise<any> | null>(null);

    // Exam Scheduler Modal State
    const [isSchedulerOpen, setIsSchedulerOpen] = useState(false);

    // Exam Grade Dispute State
    const [isDisputeOpen, setIsDisputeOpen] = useState(false);
    const [disputeCategory, setDisputeCategory] = useState<string>("grading_error");
    const [selectedDisputedQuestions, setSelectedDisputedQuestions] = useState<string[]>([]);
    const [disputeReason, setDisputeReason] = useState("");
    const [isSubmittingDispute, setIsSubmittingDispute] = useState(false);

    const handleSubmitDispute = async () => {
        const parsedReason = gradeDisputeSchema.safeParse(disputeReason);
        if (!enrollment?.id || !parsedReason.success) {
            toast.error(parsedReason.success ? "Please describe why you're disputing this grade" : parsedReason.error.issues[0].message);
            return;
        }
        try {
            setIsSubmittingDispute(true);
            await flagExamDispute(
                enrollment.id,
                disputeReason.trim(),
                disputeCategory,
                selectedDisputedQuestions,
                {
                    providerId: course?.providerId || enrollment.providerId,
                    courseTitle: course?.title || enrollment.courseTitle,
                    userName: enrollment.userName,
                }
            );
            toast.success("Dispute submitted — our academic team will inspect the marking scheme.");
            setEnrollment((prev) =>
                prev
                    ? {
                          ...prev,
                          disputeStatus: "open",
                          disputeCategory: disputeCategory as any,
                          disputeReason: disputeReason.trim(),
                          disputedQuestionIds: selectedDisputedQuestions,
                      }
                    : prev
            );
            setIsDisputeOpen(false);
            setDisputeReason("");
            setSelectedDisputedQuestions([]);
        } catch (err: any) {
            toast.error(err?.message || "Failed to submit dispute");
        } finally {
            setIsSubmittingDispute(false);
        }
    };

    useEffect(() => {
        if (!id) return;
        loadPlayer(id);

        const handleFullscreenChange = () => {
            setIsFullscreen(!!document.fullscreenElement);
        };
        document.addEventListener("fullscreenchange", handleFullscreenChange);
        document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
        return () => {
            document.removeEventListener("fullscreenchange", handleFullscreenChange);
            document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
        };
    }, [id, user?.uid]);

    // Auto-hide controls logic
    const triggerShowControls = () => {
        setShowControls(true);
        if (controlsTimeoutRef.current) {
            clearTimeout(controlsTimeoutRef.current);
        }
        if (isPlaying) {
            controlsTimeoutRef.current = setTimeout(() => {
                setShowControls(false);
            }, 3500);
        }
    };

    useEffect(() => {
        if (!isPlaying) {
            setShowControls(true);
            if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
        } else {
            triggerShowControls();
        }
    }, [isPlaying]);

    // Keyboard Shortcuts (Space/K: Play, F: Fullscreen, T: Theater, M: Mute)
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName)) return;

            if (e.key === " " || e.key === "k" || e.key === "K") {
                e.preventDefault();
                togglePlay();
            } else if (e.key === "f" || e.key === "F") {
                e.preventDefault();
                toggleFullscreen();
            } else if (e.key === "t" || e.key === "T") {
                e.preventDefault();
                setIsTheaterMode((prev) => !prev);
            } else if (e.key === "m" || e.key === "M") {
                e.preventDefault();
                toggleMute();
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isPlaying, isMuted, isFullscreen, isTheaterMode]);

    const loadPlayer = async (courseId: string) => {
        try {
            setLoading(true);
            const courseData = await getCourseById(courseId);
            setCourse(courseData);

            if (!user?.uid) {
                toast.error("Please log in to access your enrolled course");
                navigate(`/courses/${courseId}`);
                return;
            }

            const enrollData = await getUserCourseEnrollment(user.uid, courseId);
            if (!enrollData || enrollData.paymentStatus !== "paid") {
                toast.error("You must enroll in this course to access lectures");
                navigate(`/courses/${courseId}`);
                return;
            }

            setEnrollment(enrollData);

            // Restore previously answered in-video question IDs
            if (enrollData.progress?.inVideoAnswers) {
                const prevAnswered = new Set(Object.keys(enrollData.progress.inVideoAnswers));
                setAnsweredQuestionIds(prevAnswered);
            }

            // Restore current module/lesson if saved
            if (enrollData.progress?.currentLessonId && courseData?.modules) {
                courseData.modules.forEach((mod, mIdx) => {
                    const lIdx = mod.lessons?.findIndex((l) => l.id === enrollData.progress.currentLessonId);
                    if (lIdx !== -1 && lIdx !== undefined) {
                        setCurrentModuleIndex(mIdx);
                        setCurrentLessonIndex(lIdx);
                    }
                });
            }
        } catch (error) {
            console.error("Error loading course player:", error);
            toast.error("Failed to load course player");
        } finally {
            setLoading(false);
        }
    };

    const currentModule = course?.modules?.[currentModuleIndex];
    const currentLesson = currentModule?.lessons?.[currentLessonIndex];
    const inVideoQuestions = currentLesson?.inVideoQuestions || [];

    // All questions for current module (either defined on module or aggregated from lessons)
    const currentModuleQuestions: CourseInVideoQuestion[] =
        currentModule?.quizQuestions && currentModule.quizQuestions.length > 0
            ? currentModule.quizQuestions
            : (currentModule?.lessons || []).flatMap((l) => l.inVideoQuestions || []);

    // Total lessons count across all modules
    const totalLessons = (course?.modules || []).reduce(
        (acc, m) => acc + (m.lessons?.length || 0),
        0
    );

    // Video Time Update (Smooth playback, uninterrupted by mid-video popups)
    const handleTimeUpdate = () => {
        if (!videoRef.current) return;
        const current = videoRef.current.currentTime;
        setCurrentTime(current);
    };

    // Video Ended -> Mark lesson completed & prompt End-of-Module Quiz if last lesson
    const handleVideoEnded = async () => {
        if (!user?.uid || !course || !currentLesson || !currentModule) return;
        try {
            await updateCourseLessonProgress(
                user.uid,
                course.id,
                currentLesson.id,
                currentModule.id,
                totalLessons
            );

            setEnrollment((prev) => {
                if (!prev) return prev;
                const completed = new Set([...prev.progress.completedLessonIds, currentLesson.id]);
                const pct = Math.round((completed.size / totalLessons) * 100);
                return {
                    ...prev,
                    progress: {
                        ...prev.progress,
                        completedLessonIds: Array.from(completed),
                        completionPercentage: pct,
                        isCourseCompleted: pct >= 100
                    }
                };
            });

            toast.success("Lesson completed! Progress saved.");

            // Check if this was the last lesson in the module and module has assessment questions
            const isLastLessonInModule = currentLessonIndex === (currentModule.lessons?.length || 1) - 1;
            if (isLastLessonInModule && currentModuleQuestions.length > 0) {
                toast.info(`You've finished ${currentModule.title}! Launching End-of-Module Assessment.`);
                setIsModuleQuizOpen(true);
            }
        } catch (error) {
            console.error("Failed to mark lesson complete:", error);
        }
    };

    // End-of-Module Quiz Handlers
    const handleSelectModuleQuizOption = (questionId: string, optionIdx: number) => {
        if (isAnswersRevealed) return;
        setModuleQuizAnswers((prev) => ({
            ...prev,
            [questionId]: optionIdx
        }));
    };

    const handleStartModuleQuizCountdown = async () => {
        if (!course || currentModuleQuestions.length === 0) return;

        // Check if all questions are answered
        const answeredCount = Object.keys(moduleQuizAnswers).length;
        if (answeredCount < currentModuleQuestions.length) {
            toast.warning(`Please answer all ${currentModuleQuestions.length} questions before submitting.`);
            return;
        }

        // Start countdown immediately for the 20-second reflection
        evalDataRef.current = null;
        setIsEvaluatingQuiz(false);
        setIsReviewCountdown(true);
        setCountdownSeconds(20);
        setIsAnswersRevealed(false);

        // Run evaluation in background with fallback to currentModuleQuestions marking scheme
        const evalPromise = (async () => {
            try {
                const res = await checkModuleQuizAnswers(course.id, moduleQuizAnswers, currentModuleQuestions);
                evalDataRef.current = res;
                setQuizResults(res.results);
                setQuizScore(res.scorePercentage);
                return res;
            } catch (err) {
                console.warn("Background quiz evaluation fallback triggered:", err);
                const results: Record<string, { isCorrect: boolean; correctOptionIndex: number }> = {};
                let correctCount = 0;
                currentModuleQuestions.forEach((q) => {
                    const studentPick = moduleQuizAnswers[q.id];
                    const correctIdx = typeof q.correctOptionIndex === "number" ? q.correctOptionIndex : 0;
                    const isCorrect = studentPick === correctIdx;
                    if (isCorrect) correctCount++;
                    results[q.id] = { isCorrect, correctOptionIndex: correctIdx };
                });
                const total = currentModuleQuestions.length;
                const scorePct = total > 0 ? Math.round((correctCount / total) * 100) : 0;
                const fallbackRes = {
                    success: true,
                    results,
                    scorePercentage: scorePct,
                    totalCount: total,
                    correctCount,
                    passed: scorePct >= 70
                };
                evalDataRef.current = fallbackRes;
                setQuizResults(fallbackRes.results);
                setQuizScore(fallbackRes.scorePercentage);
                return fallbackRes;
            }
        })();

        evalPromiseRef.current = evalPromise;

        // Start 20s review countdown timer
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        let timeLeft = 20;
        countdownTimerRef.current = setInterval(async () => {
            timeLeft -= 1;
            setCountdownSeconds(timeLeft);
            if (timeLeft <= 0) {
                if (countdownTimerRef.current) {
                    clearInterval(countdownTimerRef.current);
                    countdownTimerRef.current = null;
                }
                const res = evalDataRef.current || (await evalPromiseRef.current);
                if (res) {
                    revealQuizResults(res);
                }
            }
        }, 1000);
    };

    const handleSkipCountdown = async () => {
        if (countdownTimerRef.current) {
            clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
        }

        // 1. If evaluation already completed in background, reveal immediately
        if (evalDataRef.current) {
            revealQuizResults(evalDataRef.current);
            return;
        }

        // 2. If evaluation is still resolving, await it briefly
        if (evalPromiseRef.current) {
            try {
                setIsEvaluatingQuiz(true);
                const res = await evalPromiseRef.current;
                if (res) {
                    revealQuizResults(res);
                    return;
                }
            } catch (err) {
                console.warn("Error revealing quiz on skip:", err);
            } finally {
                setIsEvaluatingQuiz(false);
            }
        }

        // 3. Failsafe immediate local calculation from loaded questions
        const results: Record<string, { isCorrect: boolean; correctOptionIndex: number }> = {};
        let correctCount = 0;
        currentModuleQuestions.forEach((q) => {
            const studentPick = moduleQuizAnswers[q.id];
            const correctIdx = typeof q.correctOptionIndex === "number" ? q.correctOptionIndex : 0;
            const isCorrect = studentPick === correctIdx;
            if (isCorrect) correctCount++;
            results[q.id] = { isCorrect, correctOptionIndex: correctIdx };
        });
        const total = currentModuleQuestions.length;
        const scorePct = total > 0 ? Math.round((correctCount / total) * 100) : 0;
        revealQuizResults({
            results,
            scorePercentage: scorePct,
            passed: scorePct >= 70
        });
    };

    const revealQuizResults = (evalData: any) => {
        setIsReviewCountdown(false);
        setIsAnswersRevealed(true);
        setQuizResults(evalData.results);
        setQuizScore(evalData.scorePercentage);

        if (user?.uid && course?.id && currentModule?.id) {
            recordModuleQuizResult(
                user.uid,
                course.id,
                currentModule.id,
                moduleQuizAnswers,
                evalData.scorePercentage,
                evalData.passed
            );

            // Also update local enrollment state
            setEnrollment((prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    progress: {
                        ...prev.progress,
                        moduleQuizAnswers: {
                            ...(prev.progress?.moduleQuizAnswers || {}),
                            [currentModule.id]: {
                                answers: moduleQuizAnswers,
                                scorePercentage: evalData.scorePercentage,
                                passed: evalData.passed,
                                answeredAt: new Date().toISOString()
                            }
                        }
                    }
                };
            });
        }

        if (evalData.passed) {
            toast.success(`🎉 Module Quiz Passed with ${evalData.scorePercentage}%! Answers unlocked.`);
        } else {
            toast.info(`Module Quiz Completed: ${evalData.scorePercentage}%. Answers unlocked.`);
        }
    };

    const handleOpenModuleQuizModal = async () => {
        if (!currentModule?.id) return;
        const pastResult = enrollment?.progress?.moduleQuizAnswers?.[currentModule.id];
        if (pastResult) {
            setModuleQuizAnswers(pastResult.answers || {});
            setQuizScore(pastResult.scorePercentage);
            setIsAnswersRevealed(true);
            setIsReviewCountdown(false);
            if (course?.id) {
                try {
                    const evalResult = await checkModuleQuizAnswers(
                        course.id,
                        pastResult.answers || {},
                        currentModuleQuestions
                    );
                    setQuizResults(evalResult.results);
                } catch (e) {
                    // silently handle
                }
            }
        } else {
            setModuleQuizAnswers({});
            setQuizResults(null);
            setQuizScore(null);
            setIsAnswersRevealed(false);
            setIsReviewCountdown(false);
        }
        setIsModuleQuizOpen(true);
    };

    const handleProceedToNextModule = () => {
        setIsModuleQuizOpen(false);
        setModuleQuizAnswers({});
        setQuizResults(null);
        setQuizScore(null);
        setIsAnswersRevealed(false);
        setIsReviewCountdown(false);
        if (countdownTimerRef.current) {
            clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
        }
        if (currentModuleIndex < (course?.modules?.length || 1) - 1) {
            selectLesson(currentModuleIndex + 1, 0);
        }
    };

    const togglePlay = () => {
        if (!videoRef.current) return;
        if (isPlaying) {
            videoRef.current.pause();
            setIsPlaying(false);
            setShowControls(true);
        } else {
            videoRef.current
                .play()
                .then(() => {
                    setIsPlaying(true);
                    triggerShowControls();
                })
                .catch((e) => {
                    console.error("Playback error:", e);
                    setIsPlaying(false);
                });
        }
    };

    const handleVideoContainerClick = (e: React.MouseEvent) => {
        if ((e.target as HTMLElement).closest("button") || (e.target as HTMLElement).closest("input")) {
            return;
        }
        if (activeQuestion) return;

        if (!isPlaying) {
            togglePlay();
        } else {
            setShowControls((prev) => {
                const next = !prev;
                if (next) triggerShowControls();
                return next;
            });
        }
    };

    const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
        const time = Number(e.target.value);
        if (videoRef.current) {
            videoRef.current.currentTime = time;
            setCurrentTime(time);
            triggerShowControls();

            setTriggeredQuestionIds((prev) => {
                const next = new Set(prev);
                inVideoQuestions.forEach((q) => {
                    if (time < q.timestampSeconds - 1) {
                        next.delete(q.id);
                    }
                });
                return next;
            });
        }
    };

    const handleMarkerClick = (q: CourseInVideoQuestion) => {
        if (videoRef.current) {
            videoRef.current.currentTime = q.timestampSeconds;
            videoRef.current.pause();
            setIsPlaying(false);
            setCurrentTime(q.timestampSeconds);
            setActiveQuestion(q);
            setShowControls(true);
            setTriggeredQuestionIds((prev) => new Set(prev).add(q.id));

            const prevAns = enrollment?.progress?.inVideoAnswers?.[q.id];
            if (prevAns !== undefined) {
                setSelectedOption(Number(prevAns.selectedOptionIndex));
                setIsSubmitted(true);
            } else {
                setSelectedOption(null);
                setIsSubmitted(false);
            }
        }
    };

    const handleSpeedChange = (speed: number) => {
        if (videoRef.current) {
            videoRef.current.playbackRate = speed;
            setPlaybackRate(speed);
            triggerShowControls();
        }
    };

    const toggleMute = () => {
        if (videoRef.current) {
            videoRef.current.muted = !isMuted;
            setIsMuted(!isMuted);
            triggerShowControls();
        }
    };

    const toggleFullscreen = () => {
        const container = playerContainerRef.current;
        if (!container) return;

        if (!document.fullscreenElement) {
            const req =
                container.requestFullscreen ||
                (container as any).webkitRequestFullscreen ||
                (container as any).mozRequestFullScreen ||
                (container as any).msRequestFullscreen;

            if (req) {
                req.call(container).catch((err: any) => {
                    console.error("Fullscreen error:", err);
                });
            }
        } else {
            if (document.exitFullscreen) {
                document.exitFullscreen().catch((err) => {
                    console.error("Exit fullscreen error:", err);
                });
            }
        }
    };

    const handleSubmitInVideoAnswer = async () => {
        if (!user?.uid || !course || !activeQuestion || selectedOption === null) return;

        try {
            setIsCheckingAnswer(true);
            const { isCorrect, correctOptionIndex } = await checkInVideoAnswer(
                course.id,
                activeQuestion.id,
                selectedOption,
                activeQuestion.correctOptionIndex
            );
            setRevealedCorrectIndex(correctOptionIndex);
            setIsSubmitted(true);

            await recordInVideoAnswer(
                user.uid,
                course.id,
                activeQuestion.id,
                selectedOption,
                isCorrect
            );
            setAnsweredQuestionIds((prev) => new Set([...prev, activeQuestion.id]));
        } catch (error) {
            console.error("Failed to check/record in-video response:", error);
            toast.error("Failed to check your answer. Please try again.");
        } finally {
            setIsCheckingAnswer(false);
        }
    };

    const handleContinueVideo = () => {
        setActiveQuestion(null);
        setSelectedOption(null);
        setIsSubmitted(false);
        setRevealedCorrectIndex(null);
        if (videoRef.current) {
            videoRef.current.currentTime += 0.5;
            videoRef.current.play();
            setIsPlaying(true);
            triggerShowControls();
        }
    };

    const handleRewatchClip = () => {
        const targetQ = activeQuestion;
        setActiveQuestion(null);
        setSelectedOption(null);
        setIsSubmitted(false);
        if (videoRef.current) {
            const targetTime = Math.max(0, (targetQ?.timestampSeconds || currentTime) - 30);
            videoRef.current.currentTime = targetTime;
            setCurrentTime(targetTime);

            if (targetQ) {
                setTriggeredQuestionIds((prev) => {
                    const next = new Set(prev);
                    next.delete(targetQ.id);
                    return next;
                });
            }

            videoRef.current.play();
            setIsPlaying(true);
            triggerShowControls();
        }
    };

    // Lesson Selection
    const selectLesson = (mIdx: number, lIdx: number) => {
        if (mIdx !== currentModuleIndex) {
            setModuleQuizAnswers({});
            setQuizResults(null);
            setQuizScore(null);
            setIsAnswersRevealed(false);
            setIsReviewCountdown(false);
            if (countdownTimerRef.current) {
                clearInterval(countdownTimerRef.current);
                countdownTimerRef.current = null;
            }
        }
        setCurrentModuleIndex(mIdx);
        setCurrentLessonIndex(lIdx);
        setActiveQuestion(null);
        setSelectedOption(null);
        setIsSubmitted(false);
        setCurrentTime(0);
        setIsPlaying(false);
        setShowControls(true);
    };

    const formatSeconds = (sec: number) => {
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${s < 10 ? "0" : ""}${s}`;
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[70vh] bg-slate-950">
                <BrandLoader size="md" message="Entering interactive classroom..." />
            </div>
        );
    }

    if (!course || !currentLesson) {
        return (
            <div className="text-center py-20 bg-slate-950 text-slate-100 min-h-screen">
                <p className="text-gray-400">Unable to load course modules.</p>
                <Button className="mt-4 bg-[#FFDB58] text-gray-950 font-bold" onClick={() => navigate("/courses")}>
                    Back to Catalog
                </Button>
            </div>
        );
    }

    const completedLessonIds = new Set(enrollment?.progress?.completedLessonIds || []);
    const isCurrentLessonCompleted = completedLessonIds.has(currentLesson.id);
    const completionPercentage = enrollment?.progress?.completionPercentage || 0;

    // Curriculum List Component (used in sidebar and tab)
    const renderCurriculumList = () => (
        <div className="space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800/80">
                <div>
                    <h3 className="text-sm font-bold text-white uppercase tracking-wider text-slate-300">
                        Course Content
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                        {totalLessons} lessons • {completedLessonIds.size} completed
                    </p>
                </div>
            </div>

            {(course.modules || []).map((module, mIdx) => (
                <div key={module.id || mIdx} className="space-y-2">
                    <div className="text-xs font-bold text-slate-300 flex items-center justify-between bg-slate-800/50 p-2 rounded-lg border border-slate-700/40">
                        <span className="truncate pr-2">{module.title}</span>
                        <span className="text-[10px] text-slate-400 font-mono shrink-0">
                            {module.lessons?.filter((l) => completedLessonIds.has(l.id)).length || 0}/
                            {module.lessons?.length || 0}
                        </span>
                    </div>

                    <div className="space-y-1 pl-1">
                        {(module.lessons || []).map((lesson, lIdx) => {
                            const isCurrent =
                                currentModuleIndex === mIdx && currentLessonIndex === lIdx;
                            const isDone = completedLessonIds.has(lesson.id);

                            return (
                                <button
                                    key={lesson.id || lIdx}
                                    type="button"
                                    onClick={() => selectLesson(mIdx, lIdx)}
                                    className={`w-full text-left p-3 rounded-xl text-xs flex items-start gap-2.5 transition-all cursor-pointer ${
                                        isCurrent
                                            ? "bg-[#FFDB58] text-gray-950 font-bold shadow-md ring-2 ring-yellow-400"
                                            : "hover:bg-slate-800/80 text-slate-300 bg-slate-900/50 border border-slate-800/60"
                                    }`}
                                >
                                    <div className="mt-0.5 shrink-0">
                                        {isDone ? (
                                            <CheckCircle2
                                                className={`w-4 h-4 ${
                                                    isCurrent ? "text-gray-950" : "text-emerald-400"
                                                }`}
                                            />
                                        ) : (
                                            <Circle
                                                className={`w-4 h-4 ${
                                                    isCurrent ? "text-gray-950" : "text-slate-500"
                                                }`}
                                            />
                                        )}
                                    </div>

                                    <div className="flex-1 min-w-0">
                                        <p className="truncate font-medium">{lesson.title}</p>
                                        <div className="flex items-center gap-2 text-[10px] opacity-85 mt-0.5">
                                            <span>{lesson.durationMinutes || 10}m</span>
                                            {lesson.inVideoQuestions?.length > 0 && (
                                                <span className={isCurrent ? "text-gray-900 font-bold" : "text-amber-300"}>
                                                    • {lesson.inVideoQuestions.length} checkpoint{lesson.inVideoQuestions.length > 1 ? "s" : ""}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            ))}
        </div>
    );

    return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
            {/* Classroom Header Bar */}
            <header className="h-16 border-b border-slate-800 bg-slate-900/95 backdrop-blur px-3 sm:px-6 flex items-center justify-between z-30 shrink-0">
                <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                    <Button
                        variant="ghost"
                        size="sm"
                        className="text-slate-300 hover:text-white hover:bg-slate-800 shrink-0 px-2 sm:px-3 text-xs sm:text-sm"
                        onClick={() => navigate(`/courses/${course.id}`)}
                    >
                        <ArrowLeft className="w-4 h-4 mr-1 sm:mr-1.5" />
                        <span className="hidden sm:inline">Course Overview</span>
                        <span className="sm:hidden">Back</span>
                    </Button>
                    <div className="h-5 w-px bg-slate-700 hidden sm:block shrink-0" />
                    <h2 className="text-xs sm:text-base font-bold text-white truncate max-w-[170px] sm:max-w-xs md:max-w-md">
                        {course.title}
                    </h2>
                </div>

                <div className="flex items-center gap-2 sm:gap-4 shrink-0">
                    {/* Overall Course Progress */}
                    <div className="hidden md:flex items-center gap-2 text-xs text-slate-300">
                        <span>Progress:</span>
                        <div className="w-20 lg:w-28 h-2 bg-slate-800 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-[#FFDB58] rounded-full transition-all duration-300"
                                style={{ width: `${completionPercentage}%` }}
                            />
                        </div>
                        <span className="font-bold text-[#FFDB58]">{completionPercentage}%</span>
                    </div>

                    {/* Sidebar Collapse Toggle (Desktop) */}
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            if (isTheaterMode) setIsTheaterMode(false);
                            setIsSidebarOpen(!isSidebarOpen);
                        }}
                        className="hidden lg:flex items-center gap-1.5 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 text-xs"
                        title={isSidebarOpen ? "Collapse Syllabus Sidebar" : "Show Syllabus Sidebar"}
                    >
                        {isSidebarOpen ? (
                            <>
                                <PanelRightClose className="w-3.5 h-3.5" />
                                <span className="hidden xl:inline">Hide Content</span>
                            </>
                        ) : (
                            <>
                                <PanelRightOpen className="w-3.5 h-3.5" />
                                <span>Show Content</span>
                            </>
                        )}
                    </Button>

                    {enrollment?.passed && (
                        <Button
                            size="sm"
                            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow"
                            onClick={() => navigate(`/courses/${course.id}/certificate`)}
                        >
                            <Award className="w-4 h-4 mr-1 sm:mr-1.5" />
                            <span className="hidden sm:inline">Certificate</span>
                        </Button>
                    )}
                </div>
            </header>

            {/* Main Learning Workspace */}
            <div className="flex-1 grid lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
                {/* Center / Left: Video Player & Tabs */}
                <div
                    className={`${
                        isTheaterMode || !isSidebarOpen
                            ? "col-span-12"
                            : "lg:col-span-8 xl:col-span-9"
                    } flex flex-col overflow-y-auto max-h-none lg:max-h-[calc(100vh-4rem)]`}
                >
                    {/* Interactive Video Container - Sticky on mobile so it stays visible */}
                    <div
                        ref={playerContainerRef}
                        onClick={handleVideoContainerClick}
                        onMouseMove={triggerShowControls}
                        className={`sticky lg:static top-0 z-20 w-full ${
                            isFullscreen
                                ? "fixed inset-0 z-50 w-screen h-screen bg-black"
                                : isTheaterMode
                                ? "aspect-[21/9] sm:aspect-video min-h-[300px] sm:min-h-[420px] md:min-h-[520px] lg:min-h-[600px] xl:min-h-[680px] max-h-[82vh]"
                                : "aspect-video min-h-[220px] sm:min-h-[320px] md:min-h-[440px] lg:min-h-[520px] xl:min-h-[580px] 2xl:min-h-[640px] max-h-[78vh]"
                        } bg-black flex items-center justify-center select-none overflow-hidden group shadow-2xl transition-all duration-300`}
                    >
                        {currentLesson.videoUrl ? (
                            <video
                                ref={videoRef}
                                src={currentLesson.videoUrl}
                                poster={course.thumbnailUrl}
                                className="w-full h-full object-contain"
                                onTimeUpdate={handleTimeUpdate}
                                onLoadedMetadata={() => setDuration(videoRef.current?.duration || 0)}
                                onEnded={handleVideoEnded}
                                onWaiting={() => setIsVideoBuffering(true)}
                                onLoadStart={() => setIsVideoBuffering(true)}
                                onSeeking={() => setIsVideoBuffering(true)}
                                onPlaying={() => setIsVideoBuffering(false)}
                                onCanPlay={() => setIsVideoBuffering(false)}
                                onSeeked={() => setIsVideoBuffering(false)}
                                playsInline
                            />
                        ) : (
                            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950/95 backdrop-blur-sm z-10 space-y-3">
                                <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                                    <Play className="w-8 h-8 opacity-70" />
                                </div>
                                <h3 className="text-base sm:text-lg font-bold text-white">Lecture Video Being Prepared</h3>
                                <p className="text-xs sm:text-sm text-slate-400 max-w-md leading-relaxed">
                                    Your instructor is uploading the high-definition video lecture for "{currentLesson.title}". You can review the lesson notes and curriculum below in the meantime.
                                </p>
                            </div>
                        )}

                        {/* Video Buffering Spinner */}
                        {isVideoBuffering && !activeQuestion && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-[2px] z-20 pointer-events-none transition-all">
                                <div className="relative flex items-center justify-center">
                                    <div className="w-14 h-14 rounded-full border-4 border-yellow-400/20 border-t-yellow-400 animate-spin shadow-lg" />
                                    <Play className="w-5 h-5 text-yellow-400 fill-yellow-400 absolute ml-0.5 opacity-90" />
                                </div>
                                <p className="mt-3 text-xs font-bold text-yellow-300 uppercase tracking-widest animate-pulse">
                                    Buffering Lecture Video...
                                </p>
                            </div>
                        )}

                        {/* Big Center Play Button (when paused, mobile & desktop) */}
                        {!isPlaying && !isVideoBuffering && !activeQuestion && currentLesson.videoUrl && (
                            <div
                                onClick={togglePlay}
                                className="absolute inset-0 flex items-center justify-center bg-black/35 backdrop-blur-[1px] z-15 cursor-pointer transition-all"
                            >
                                <button
                                    type="button"
                                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#FFDB58] text-gray-950 flex items-center justify-center shadow-2xl hover:scale-110 active:scale-95 transition-transform cursor-pointer border-2 border-yellow-300 animate-in fade-in zoom-in-75 duration-200"
                                    aria-label="Play Lecture"
                                >
                                    <Play className="w-8 h-8 sm:w-10 sm:h-10 fill-gray-950 ml-1" />
                                </button>
                            </div>
                        )}

                        {/* ============================================================================ */}
                        {/* COURSERA IN-VIDEO CHECKPOINT MODAL OVERLAY */}
                        {/* ============================================================================ */}
                        {activeQuestion && (
                            <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 z-30 animate-in fade-in duration-200">
                                <div className="bg-slate-900 border border-amber-400/50 rounded-2xl p-4 sm:p-6 max-w-2xl w-[95%] shadow-2xl space-y-4 text-left max-h-[92%] flex flex-col overflow-hidden">
                                    {/* Header Badge & Close Button */}
                                    <div className="flex items-center justify-between border-b border-slate-800 pb-3 shrink-0">
                                        <div className="flex items-center gap-2 text-amber-400 text-xs sm:text-sm font-bold uppercase tracking-wider">
                                            <Sparkles className="w-4 h-4 text-amber-400" />
                                            <span>In-Video Knowledge Check</span>
                                        </div>
                                        <div className="flex items-center gap-2 sm:gap-3">
                                            <span className="text-[11px] sm:text-xs text-slate-400 font-mono bg-slate-800 px-2 sm:px-2.5 py-0.5 rounded-full border border-slate-700">
                                                At {formatSeconds(activeQuestion.timestampSeconds)}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={handleContinueVideo}
                                                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer transition-colors"
                                                title="Skip Checkpoint"
                                            >
                                                <X className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </div>

                                    {/* Scrollable Question & Options Body */}
                                    <div className="overflow-y-auto space-y-4 pr-1 flex-1">
                                        <p className="text-sm sm:text-base font-bold text-white leading-relaxed">
                                            {activeQuestion.question}
                                        </p>

                                        {/* Multiple Choice Options */}
                                        <div className="space-y-2.5">
                                            {activeQuestion.options.map((optionText, idx) => {
                                                const isSelected = selectedOption === idx;
                                                let optionClass = "border-slate-700/80 bg-slate-800/70 hover:bg-slate-800 text-slate-200";

                                                if (isSubmitted) {
                                                    if (idx === revealedCorrectIndex) {
                                                        optionClass = "border-emerald-500 bg-emerald-950/70 text-emerald-200 font-semibold";
                                                    } else if (isSelected && idx !== revealedCorrectIndex) {
                                                        optionClass = "border-rose-500 bg-rose-950/70 text-rose-200";
                                                    }
                                                } else if (isSelected) {
                                                    optionClass = "border-amber-400 bg-amber-950/50 text-amber-200 font-semibold";
                                                }

                                                return (
                                                    <button
                                                        key={idx}
                                                        type="button"
                                                        disabled={isSubmitted}
                                                        onClick={() => setSelectedOption(idx)}
                                                        className={`w-full text-left p-3 sm:p-3.5 rounded-xl border text-xs sm:text-sm font-medium flex items-center gap-3 transition-all cursor-pointer ${optionClass}`}
                                                    >
                                                        <span className="w-6 h-6 rounded-full border border-slate-600 flex items-center justify-center text-xs shrink-0 font-bold">
                                                            {String.fromCharCode(65 + idx)}
                                                        </span>
                                                        <span>{optionText}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {/* Explanation feedback after submit */}
                                        {isSubmitted && (
                                            <div
                                                className={`p-3.5 sm:p-4 rounded-xl text-xs sm:text-sm space-y-1.5 ${
                                                    selectedOption === revealedCorrectIndex
                                                        ? "bg-emerald-950/50 border border-emerald-500/50 text-emerald-300"
                                                        : "bg-rose-950/50 border border-rose-500/50 text-rose-300"
                                                }`}
                                            >
                                                <p className="font-bold text-sm flex items-center gap-1.5">
                                                    {selectedOption === revealedCorrectIndex
                                                        ? "✓ Correct Answer!"
                                                        : "✗ Incorrect"}
                                                </p>
                                                <p className="text-slate-300 leading-relaxed text-xs">
                                                    {activeQuestion.explanation ||
                                                        "Review this lecture concept to reinforce your mastery."}
                                                </p>
                                            </div>
                                        )}
                                    </div>

                                    {/* Action Buttons (Pinned at Bottom) */}
                                    <div className="pt-3 border-t border-slate-800 shrink-0">
                                        {!isSubmitted ? (
                                            <div className="flex items-center gap-3">
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    className="border-slate-700 text-slate-400 hover:text-white hover:bg-slate-800 text-xs py-2.5 px-4"
                                                    onClick={handleContinueVideo}
                                                    disabled={isCheckingAnswer}
                                                >
                                                    Skip Checkpoint
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    className="flex-1 bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400 text-xs sm:text-sm py-2.5 shadow-md"
                                                    onClick={handleSubmitInVideoAnswer}
                                                    disabled={selectedOption === null || isCheckingAnswer}
                                                >
                                                    {isCheckingAnswer ? "Checking..." : "Submit Answer"}
                                                </Button>
                                            </div>
                                        ) : (
                                            <div className="flex flex-wrap sm:flex-nowrap gap-2.5 w-full">
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    className="text-amber-400 hover:text-amber-300 hover:bg-slate-800 text-xs"
                                                    onClick={() => {
                                                        setIsSubmitted(false);
                                                        setSelectedOption(null);
                                                    }}
                                                >
                                                    Retake Question
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    className="border-slate-700 text-slate-300 hover:bg-slate-800 text-xs flex-1"
                                                    onClick={handleRewatchClip}
                                                >
                                                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                                                    Rewatch (-30s)
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    className="bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400 text-xs flex-1 shadow"
                                                    onClick={handleContinueVideo}
                                                >
                                                    Continue Video →
                                                </Button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Player Custom Controls Overlay */}
                        <div
                            className={`absolute bottom-0 left-0 right-0 p-3 sm:p-4 bg-gradient-to-t from-black/95 via-black/60 to-transparent transition-opacity duration-300 flex flex-col gap-2 z-20 ${
                                showControls || !isPlaying
                                    ? "opacity-100 pointer-events-auto"
                                    : "opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto"
                            }`}
                        >
                            {/* Seek Bar */}
                            <div className="relative w-full flex items-center py-1 group/slider">
                                <input
                                    type="range"
                                    min={0}
                                    max={duration || 100}
                                    value={currentTime}
                                    onChange={handleSeek}
                                    className="w-full h-1.5 sm:h-2 bg-slate-700/80 rounded-lg appearance-none cursor-pointer accent-[#FFDB58]"
                                />
                            </div>

                            {/* Control Buttons */}
                            <div className="flex items-center justify-between text-xs text-slate-300 pt-0.5 sm:pt-1">
                                <div className="flex items-center gap-2 sm:gap-3">
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            togglePlay();
                                        }}
                                        className="p-1.5 sm:p-2 rounded-full hover:bg-white/20 text-white cursor-pointer transition-colors"
                                        aria-label={isPlaying ? "Pause" : "Play"}
                                    >
                                        {isPlaying ? <Pause className="w-5 h-5 sm:w-6 sm:h-6" /> : <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-white" />}
                                    </button>

                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            toggleMute();
                                        }}
                                        className="p-1.5 rounded hover:bg-white/20 text-slate-300 hover:text-white cursor-pointer transition-colors"
                                        aria-label={isMuted ? "Unmute" : "Mute"}
                                    >
                                        {isMuted ? <VolumeX className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400" /> : <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />}
                                    </button>

                                    <span className="text-[10px] sm:text-xs font-mono text-slate-300">
                                        {formatSeconds(currentTime)} / {formatSeconds(duration)}
                                    </span>
                                </div>

                                <div className="flex items-center gap-1.5 sm:gap-2.5">
                                    {/* Speed Controls */}
                                    <div className="flex items-center bg-slate-800/80 rounded px-1 py-0.5 border border-slate-700">
                                        {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                                            <button
                                                key={rate}
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleSpeedChange(rate);
                                                }}
                                                className={`px-1 sm:px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-semibold cursor-pointer ${
                                                    playbackRate === rate
                                                        ? "bg-[#FFDB58] text-gray-950 font-bold"
                                                        : "text-slate-400 hover:text-white"
                                                }`}
                                            >
                                                {rate}x
                                            </button>
                                        ))}
                                    </div>

                                    {/* Theater Mode Toggle (Desktop) */}
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsTheaterMode(!isTheaterMode);
                                        }}
                                        className={`hidden md:flex p-1.5 rounded hover:bg-white/20 cursor-pointer transition-colors ${
                                            isTheaterMode ? "text-amber-400 font-bold" : "text-slate-300 hover:text-white"
                                        }`}
                                        title={isTheaterMode ? "Exit Theater Mode (T)" : "Theater Mode (T)"}
                                    >
                                        <Tv className="w-4 h-4 sm:w-5 sm:h-5" />
                                    </button>

                                    {/* Fullscreen Toggle */}
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            toggleFullscreen();
                                        }}
                                        className="p-1.5 rounded hover:bg-white/20 text-slate-300 hover:text-white cursor-pointer transition-colors"
                                        title={isFullscreen ? "Exit Fullscreen (F)" : "Enter Fullscreen (F)"}
                                    >
                                        {isFullscreen ? <Minimize className="w-4 h-4 sm:w-5 sm:h-5" /> : <Maximize className="w-4 h-4 sm:w-5 sm:h-5" />}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Lesson Meta Bar & Tabs */}
                    <div className="p-4 sm:p-6 bg-slate-900 border-b border-slate-800 flex-1 space-y-6">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div>
                                <span className="text-xs font-semibold text-amber-400 uppercase tracking-wider">
                                    {currentModule.title}
                                </span>
                                <h1 className="text-lg sm:text-2xl font-bold text-white mt-1">
                                    {currentLesson.title}
                                </h1>
                            </div>

                            <div className="flex items-center gap-3">
                                {isCurrentLessonCompleted ? (
                                    <Badge className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5 py-1 px-3 text-xs">
                                        <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Completed
                                    </Badge>
                                ) : (
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        className="border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white text-xs"
                                        onClick={handleVideoEnded}
                                    >
                                        Mark as Completed
                                    </Button>
                                )}
                            </div>
                        </div>

                        {/* Navigation Tabs */}
                        <div className="flex border-b border-slate-800 gap-3 sm:gap-6 text-xs sm:text-sm font-semibold overflow-x-auto no-scrollbar">
                            <button
                                type="button"
                                onClick={() => setActiveTab("notes")}
                                className={`pb-3 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                                    activeTab === "notes"
                                        ? "border-[#FFDB58] text-[#FFDB58]"
                                        : "border-transparent text-slate-400 hover:text-slate-200"
                                }`}
                            >
                                Overview & Notes
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("moduleQuiz")}
                                className={`pb-3 border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                                    activeTab === "moduleQuiz"
                                        ? "border-[#FFDB58] text-[#FFDB58]"
                                        : "border-transparent text-slate-400 hover:text-slate-200"
                                }`}
                            >
                                Module Assessment ({currentModuleQuestions.length})
                            </button>

                            {/* Always visible on mobile, or when sidebar is collapsed / in theater mode */}
                            <button
                                type="button"
                                onClick={() => setActiveTab("curriculum")}
                                className={`${
                                    !isSidebarOpen || isTheaterMode ? "flex" : "flex lg:hidden"
                                } pb-3 border-b-2 transition-colors items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                                    activeTab === "curriculum"
                                        ? "border-[#FFDB58] text-[#FFDB58]"
                                        : "border-transparent text-slate-400 hover:text-slate-200"
                                }`}
                            >
                                Course Content ({totalLessons})
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveTab("exam")}
                                className={`pb-3 border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                                    activeTab === "exam"
                                        ? "border-[#FFDB58] text-[#FFDB58]"
                                        : "border-transparent text-slate-400 hover:text-slate-200"
                                }`}
                            >
                                Certification Exam
                            </button>
                        </div>

                        {/* Tab Contents */}
                        {activeTab === "notes" && (
                            <div className="text-slate-300 text-sm leading-relaxed space-y-4">
                                <p className="text-slate-300">
                                    {currentLesson.notes ||
                                        course.description ||
                                        "Follow along carefully as we demonstrate core techniques, industry practices, and workflow principles."}
                                </p>
                                <div className="p-4 bg-slate-950 rounded-xl border border-slate-800/80 text-xs text-slate-400 space-y-1.5">
                                    <p className="font-semibold text-slate-200 flex items-center gap-1.5">
                                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                                        Instructor Pro Tip:
                                    </p>
                                    <p>
                                        Lectures play without mid-video interruption. All questions for this module
                                        appear together at the end of the module with a 20-second reflection review before answers unlock.
                                    </p>
                                </div>
                            </div>
                        )}

                        {activeTab === "moduleQuiz" && (() => {
                            const pastResult = currentModule?.id && enrollment?.progress?.moduleQuizAnswers?.[currentModule.id];
                            return (
                                <div className="p-5 sm:p-6 bg-slate-950 rounded-2xl border border-slate-800 space-y-4 text-left">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <div>
                                            <h3 className="text-base font-bold text-white">
                                                {currentModule.title} — Module Assessment
                                            </h3>
                                            <p className="text-xs text-slate-400 mt-0.5">
                                                {currentModuleQuestions.length} Questions • Answers reveal 20s after submission
                                            </p>
                                        </div>
                                        {pastResult && (
                                            <Badge
                                                className={
                                                    pastResult.passed
                                                        ? "bg-emerald-600/30 text-emerald-400 border border-emerald-500/40 text-xs py-1 px-3"
                                                        : "bg-amber-600/30 text-amber-400 border border-amber-500/40 text-xs py-1 px-3"
                                                }
                                            >
                                                {pastResult.passed ? "PASSED" : "COMPLETED"} ({pastResult.scorePercentage}%)
                                            </Badge>
                                        )}
                                    </div>

                                    {currentModuleQuestions.length === 0 ? (
                                        <p className="text-xs text-slate-400 py-3">
                                            No assessment questions configured for this module. Continue with your lessons to complete the course curriculum.
                                        </p>
                                    ) : (
                                        <div className="space-y-4">
                                            <p className="text-xs sm:text-sm text-slate-300">
                                                Assess your comprehension across all lessons in this module. Submit your answers to trigger a 20-second review timer before official answers and explanations are revealed.
                                            </p>
                                            <div className="flex flex-wrap gap-3">
                                                <Button
                                                    onClick={handleOpenModuleQuizModal}
                                                    className="bg-[#FFDB58] text-gray-950 hover:bg-yellow-400 font-bold text-xs sm:text-sm"
                                                >
                                                    {pastResult ? "View Assessment Results" : "Start Module Assessment"}
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })()}

                        {activeTab === "curriculum" && (
                            <div className="p-4 sm:p-5 bg-slate-950 rounded-2xl border border-slate-800">
                                {renderCurriculumList()}
                            </div>
                        )}

                        {activeTab === "exam" && (() => {
                            const scheduleType = course.examConfig?.scheduleType || "anytime";
                            const isFlexible = scheduleType === "anytime";
                            const todayStr = new Date().toISOString().split("T")[0];
                            const schedule = enrollment?.examSchedule;
                            const isScheduled = schedule?.status === "scheduled";
                            const scheduledForToday = isScheduled && schedule?.scheduledDate === todayStr;
                            const scheduledInFuture =
                                isScheduled && !!schedule?.scheduledDate && schedule.scheduledDate! > todayStr;
                            const canStartNow = isFlexible || scheduledForToday;

                            return (
                                <div className="p-5 sm:p-6 bg-slate-950 rounded-2xl border border-slate-800 space-y-4 text-left">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <div>
                                            <h3 className="text-base font-bold text-white">Course Final Certification Exam</h3>
                                            <p className="text-xs text-slate-400 mt-0.5">
                                                {course.examConfig?.durationMinutes || 60} minutes • Passing Grade:{" "}
                                                {course.examConfig?.passingScorePercentage || 70}%
                                            </p>
                                        </div>

                                        {enrollment?.passed ? (
                                            <Badge className="bg-emerald-600 text-white font-bold py-1 px-3">
                                                PASSED ({enrollment.finalGradePercentage}%)
                                            </Badge>
                                        ) : (
                                            <Badge variant="outline" className="border-amber-400 text-amber-400">
                                                {schedule?.status || "Not Scheduled"}
                                            </Badge>
                                        )}
                                    </div>

                                    <p className="text-xs text-slate-300 leading-relaxed">
                                        The final exam assesses your mastery across all course modules. Once you attain a passing
                                        grade of {course.examConfig?.passingScorePercentage || 70}%, your verified certificate is
                                        issued immediately.
                                        {!isFlexible && (
                                            <span className="block mt-1 text-amber-400">
                                                This instructor requires you to schedule your exam date in advance — you can
                                                only start the exam on the day you scheduled.
                                            </span>
                                        )}
                                    </p>

                                    {/* Scheduling / Taking Actions */}
                                    <div className="pt-2 flex flex-wrap gap-3">
                                        {enrollment?.passed ? (
                                            <Button
                                                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs sm:text-sm"
                                                onClick={() => navigate(`/courses/${course.id}/certificate`)}
                                            >
                                                <Award className="w-4 h-4 mr-2" />
                                                View Your Certificate
                                            </Button>
                                        ) : isScheduled ? (
                                            <div className="flex flex-wrap items-center gap-3 w-full">
                                                <div className="p-3 bg-amber-950/40 border border-amber-400/30 rounded-xl text-xs text-amber-300 flex items-center gap-2">
                                                    <Calendar className="w-4 h-4 text-amber-400" />
                                                    <span>
                                                        Scheduled for: {schedule!.scheduledDate} at{" "}
                                                        {schedule!.scheduledTime}
                                                        {scheduledInFuture && " • unlocks on this date"}
                                                    </span>
                                                </div>
                                                {canStartNow && (
                                                    <Button
                                                        className="bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400 text-xs sm:text-sm"
                                                        onClick={() => navigate(`/courses/${course.id}/exam`)}
                                                    >
                                                        Start Exam Now →
                                                    </Button>
                                                )}
                                                <Button
                                                    variant="outline"
                                                    className="border-slate-700 text-slate-300 hover:bg-slate-800 text-xs"
                                                    onClick={() => setIsSchedulerOpen(true)}
                                                >
                                                    Reschedule Date
                                                </Button>
                                            </div>
                                        ) : isFlexible ? (
                                            <div className="flex flex-wrap items-center gap-3">
                                                <Button
                                                    className="bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400 text-xs sm:text-sm"
                                                    onClick={() => setIsSchedulerOpen(true)}
                                                >
                                                    <Calendar className="w-4 h-4 mr-2" />
                                                    Schedule Exam Date
                                                </Button>
                                                <Button
                                                    variant="outline"
                                                    className="border-slate-700 text-slate-300 hover:bg-slate-800 text-xs sm:text-sm"
                                                    onClick={() => navigate(`/courses/${course.id}/exam`)}
                                                >
                                                    Take Exam Immediately →
                                                </Button>
                                            </div>
                                        ) : (
                                            <div className="flex flex-wrap items-center gap-3">
                                                <Button
                                                    className="bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400 text-xs sm:text-sm"
                                                    onClick={() => setIsSchedulerOpen(true)}
                                                >
                                                    <Calendar className="w-4 h-4 mr-2" />
                                                    Schedule Your Exam Date (Required)
                                                </Button>
                                            </div>
                                        )}
                                    </div>

                                    {/* Instructor-Graded Result & Dispute */}
                                    {schedule?.status === "graded" && (
                                        <div className="pt-4 border-t border-slate-800 space-y-3">
                                            <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-300 space-y-1.5">
                                                <p className="font-bold text-white">
                                                    Instructor-Graded Result: {enrollment?.finalGradePercentage ?? 0}%
                                                </p>
                                                {enrollment?.instructorFeedback && (
                                                    <p className="text-slate-400">"{enrollment.instructorFeedback}"</p>
                                                )}
                                            </div>
                                            {enrollment?.disputeStatus === "open" ? (
                                                <Badge variant="outline" className="border-amber-400 text-amber-400">
                                                    Dispute Under Review
                                                </Badge>
                                            ) : (
                                                <Button
                                                    variant="outline"
                                                    className="border-slate-700 text-slate-300 hover:bg-slate-800 text-xs"
                                                    onClick={() => setIsDisputeOpen(true)}
                                                >
                                                    Dispute This Grade
                                                </Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })()}
                    </div>
                </div>

                {/* Right Column: Coursera Curriculum Drawer (Desktop standard mode) */}
                {isSidebarOpen && !isTheaterMode && (
                    <div className="hidden lg:block lg:col-span-4 xl:col-span-3 border-l border-slate-800 bg-slate-900/70 overflow-y-auto max-h-[calc(100vh-4rem)] p-4 sm:p-5 space-y-6">
                        {renderCurriculumList()}
                    </div>
                )}
            </div>

            {/* Exam Scheduler Modal */}
            {user?.uid && (
                <ExamSchedulerModal
                    isOpen={isSchedulerOpen}
                    onClose={() => setIsSchedulerOpen(false)}
                    course={course}
                    userId={user.uid}
                    onScheduledSuccess={(date, time) => {
                        setEnrollment((prev) => {
                            if (!prev) return prev;
                            return {
                                ...prev,
                                examSchedule: {
                                    ...prev.examSchedule,
                                    status: "scheduled",
                                    scheduledDate: date,
                                    scheduledTime: time
                                }
                            };
                        });
                    }}
                />
            )}

            {/* End-of-Module Quiz Dialog */}
            <Dialog open={isModuleQuizOpen} onOpenChange={setIsModuleQuizOpen}>
                <DialogContent className="max-w-3xl w-full bg-slate-900 border border-slate-800 text-slate-100 rounded-2xl p-5 sm:p-7 max-h-[90vh] overflow-y-auto">
                    <DialogHeader className="text-left space-y-2 border-b border-slate-800 pb-4">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <div>
                                <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">
                                    {currentModule?.title} • Comprehensive Assessment
                                </span>
                                <DialogTitle className="text-xl sm:text-2xl font-bold text-white mt-0.5">
                                    {isReviewCountdown
                                        ? "Reviewing Your Answers..."
                                        : isAnswersRevealed
                                        ? "Assessment Results & Answer Key"
                                        : "End-of-Module Assessment"}
                                </DialogTitle>
                            </div>

                            {/* Status badge in header */}
                            {isReviewCountdown ? (
                                <Badge className="bg-amber-500/20 text-amber-400 border border-amber-500/40 font-mono text-xs px-3 py-1 flex items-center gap-1.5 animate-pulse">
                                    <Timer className="w-3.5 h-3.5 animate-spin" />
                                    Unlocking in {countdownSeconds}s
                                </Badge>
                            ) : isAnswersRevealed ? (
                                <Badge
                                    className={
                                        (quizScore ?? 0) >= 70
                                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs px-3 py-1 font-bold"
                                            : "bg-rose-500/20 text-rose-300 border border-rose-500/40 text-xs px-3 py-1 font-bold"
                                    }
                                >
                                    Score: {quizScore}% {(quizScore ?? 0) >= 70 ? "• Passed 🎉" : "• Needs Review"}
                                </Badge>
                            ) : (
                                <Badge className="bg-slate-800 text-slate-300 border border-slate-700 text-xs px-3 py-1">
                                    {currentModuleQuestions.length} Questions
                                </Badge>
                            )}
                        </div>

                        <DialogDescription className="text-xs text-slate-400">
                            {isReviewCountdown
                                ? "Take 20 seconds to reflect on your selected answers before the official answers and explanations unlock."
                                : isAnswersRevealed
                                ? "Review the correct answers and explanations below. Compare your selections against the official marking scheme."
                                : "Answer all questions below. After submitting, a 20-second reflection timer begins before answers and explanations unlock."}
                        </DialogDescription>
                    </DialogHeader>

                    {/* Countdown Banner */}
                    {isReviewCountdown && (
                        <div className="my-4 p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-amber-950/40 to-slate-900 border border-amber-500/30 text-left space-y-3">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2.5">
                                    <div className="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-amber-300 font-mono font-bold text-lg">
                                        {countdownSeconds}s
                                    </div>
                                    <div>
                                        <p className="text-sm font-bold text-amber-200">
                                            Reflection Pause in Progress
                                        </p>
                                        <p className="text-xs text-slate-400">
                                            Answers and explanations will appear automatically in {countdownSeconds} seconds.
                                        </p>
                                    </div>
                                </div>
                                <Button
                                    size="sm"
                                    onClick={handleSkipCountdown}
                                    className="bg-amber-400 text-gray-950 hover:bg-amber-300 font-bold text-xs"
                                >
                                    Reveal Answers Now
                                </Button>
                            </div>
                            {/* Animated progress bar */}
                            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-amber-400 transition-all duration-1000 ease-linear rounded-full"
                                    style={{ width: `${((20 - countdownSeconds) / 20) * 100}%` }}
                                />
                            </div>
                        </div>
                    )}

                    {/* Score summary banner when revealed */}
                    {isAnswersRevealed && quizScore !== null && (
                        <div
                            className={`my-4 p-4 rounded-xl border flex items-center justify-between flex-wrap gap-3 ${
                                quizScore >= 70
                                    ? "bg-emerald-950/30 border-emerald-500/30 text-emerald-200"
                                    : "bg-rose-950/30 border-rose-500/30 text-rose-200"
                            }`}
                        >
                            <div className="flex items-center gap-3">
                                <div
                                    className={`w-12 h-12 rounded-xl flex items-center justify-center font-bold text-lg border ${
                                        quizScore >= 70
                                            ? "bg-emerald-500/20 border-emerald-500 text-emerald-300"
                                            : "bg-rose-500/20 border-rose-500 text-rose-300"
                                    }`}
                                >
                                    {quizScore}%
                                </div>
                                <div>
                                    <p className="text-sm font-bold">
                                        {quizScore >= 70
                                            ? "Great job! You've mastered this module."
                                            : "Review the correct answers and explanations below to reinforce your understanding."}
                                    </p>
                                    <p className="text-xs opacity-80">
                                        Answer keys and explanations are now unlocked.
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Questions List */}
                    <div className="space-y-6 py-3">
                        {currentModuleQuestions.map((q, qIdx) => {
                            const userSelected = moduleQuizAnswers[q.id];
                            const qResult = quizResults?.[q.id];
                            const isCorrect = qResult?.isCorrect;
                            const correctIdx = qResult?.correctOptionIndex;

                            return (
                                <div
                                    key={q.id || qIdx}
                                    className={`p-4 sm:p-5 rounded-xl border transition-all text-left ${
                                        isAnswersRevealed
                                            ? isCorrect
                                                ? "bg-slate-950/80 border-emerald-500/30"
                                                : "bg-slate-950/80 border-rose-500/30"
                                            : "bg-slate-950/80 border-slate-800"
                                    }`}
                                >
                                    {/* Question Header */}
                                    <div className="flex items-start justify-between gap-3 mb-3">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold px-2 py-0.5 rounded bg-slate-800 text-amber-400">
                                                Q{qIdx + 1}
                                            </span>
                                            <span className="text-xs text-slate-400 font-mono">
                                                {q.points || 1} pt{q.points && q.points > 1 ? "s" : ""}
                                            </span>
                                        </div>

                                        {isAnswersRevealed && (
                                            <Badge
                                                className={
                                                    isCorrect
                                                        ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[10px]"
                                                        : "bg-rose-500/20 text-rose-400 border border-rose-500/40 text-[10px]"
                                                }
                                            >
                                                {isCorrect ? "Correct ✓" : "Incorrect ✗"}
                                            </Badge>
                                        )}
                                    </div>

                                    <p className="text-sm font-semibold text-slate-100 mb-4">
                                        {q.question}
                                    </p>

                                    {/* Options */}
                                    <div className="space-y-2">
                                        {q.options.map((opt, optIdx) => {
                                            const isSelected = userSelected === optIdx;
                                            const isThisCorrect = isAnswersRevealed && correctIdx === optIdx;
                                            const isThisWrongSelected = isAnswersRevealed && isSelected && !isCorrect;

                                            let optionClasses = "border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700";
                                            if (isAnswersRevealed) {
                                                if (isThisCorrect) {
                                                    optionClasses = "border-emerald-500 bg-emerald-500/20 text-emerald-200 font-semibold";
                                                } else if (isThisWrongSelected) {
                                                    optionClasses = "border-rose-500 bg-rose-500/20 text-rose-200 line-through";
                                                } else {
                                                    optionClasses = "border-slate-800/60 bg-slate-950/50 text-slate-500 opacity-60";
                                                }
                                            } else if (isSelected) {
                                                optionClasses = "border-amber-400 bg-amber-400/10 text-white font-medium ring-1 ring-amber-400/30";
                                            }

                                            return (
                                                <button
                                                    key={optIdx}
                                                    type="button"
                                                    disabled={isReviewCountdown || isAnswersRevealed}
                                                    onClick={() => handleSelectModuleQuizOption(q.id, optIdx)}
                                                    className={`w-full p-3 rounded-xl border text-left text-xs sm:text-sm flex items-center justify-between gap-3 transition-all cursor-pointer disabled:cursor-default ${optionClasses}`}
                                                >
                                                    <div className="flex items-center gap-3">
                                                        <span className="w-6 h-6 rounded-lg bg-slate-800 flex items-center justify-center font-bold text-[11px] text-slate-300 shrink-0">
                                                            {String.fromCharCode(65 + optIdx)}
                                                        </span>
                                                        <span>{opt}</span>
                                                    </div>

                                                    {isAnswersRevealed && isThisCorrect && (
                                                        <span className="text-[10px] uppercase font-bold text-emerald-400 shrink-0">
                                                            Correct Answer ✓
                                                        </span>
                                                    )}
                                                    {isAnswersRevealed && isThisWrongSelected && (
                                                        <span className="text-[10px] uppercase font-bold text-rose-400 shrink-0">
                                                            Your Choice ✗
                                                        </span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* Explanation note when revealed */}
                                    {isAnswersRevealed && q.explanation && (
                                        <div className="mt-3.5 p-3 rounded-lg bg-amber-950/20 border border-amber-500/30 text-xs text-amber-200 space-y-1">
                                            <p className="font-bold flex items-center gap-1.5 text-amber-300">
                                                <Sparkles className="w-3 h-3" />
                                                Official Explanation:
                                            </p>
                                            <p className="text-slate-300 leading-relaxed">{q.explanation}</p>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    <DialogFooter className="border-t border-slate-800 pt-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                        <div className="text-xs text-slate-400">
                            {!isAnswersRevealed && !isReviewCountdown && (
                                <span>
                                    {Object.keys(moduleQuizAnswers).length} of {currentModuleQuestions.length} answered
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-2.5 w-full sm:w-auto">
                            {!isAnswersRevealed && !isReviewCountdown ? (
                                <>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="border-slate-700 text-slate-300 hover:bg-slate-800 text-xs flex-1 sm:flex-none"
                                        onClick={() => setIsModuleQuizOpen(false)}
                                    >
                                        Review Video First
                                    </Button>
                                    <Button
                                        type="button"
                                        onClick={handleStartModuleQuizCountdown}
                                        disabled={
                                            isEvaluatingQuiz ||
                                            Object.keys(moduleQuizAnswers).length < currentModuleQuestions.length
                                        }
                                        className="bg-[#FFDB58] text-gray-950 hover:bg-yellow-400 font-bold text-xs flex-1 sm:flex-none disabled:opacity-50"
                                    >
                                        {isEvaluatingQuiz ? "Checking..." : "Submit Answers & Review"}
                                    </Button>
                                </>
                            ) : isReviewCountdown ? (
                                <Button
                                    type="button"
                                    onClick={handleSkipCountdown}
                                    className="bg-amber-400 text-gray-950 hover:bg-amber-300 font-bold text-xs w-full sm:w-auto"
                                >
                                    Reveal Answers Now ({countdownSeconds}s)
                                </Button>
                            ) : (
                                <>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="border-slate-700 text-slate-300 hover:bg-slate-800 text-xs flex-1 sm:flex-none"
                                        onClick={() => setIsModuleQuizOpen(false)}
                                    >
                                        Close
                                    </Button>
                                    {currentModuleIndex < (course?.modules?.length || 1) - 1 ? (
                                        <Button
                                            type="button"
                                            onClick={handleProceedToNextModule}
                                            className="bg-[#FFDB58] text-gray-950 hover:bg-yellow-400 font-bold text-xs flex-1 sm:flex-none"
                                        >
                                            Next Module <ArrowRight className="w-3.5 h-3.5 ml-1" />
                                        </Button>
                                    ) : (
                                        <Button
                                            type="button"
                                            onClick={() => {
                                                setIsModuleQuizOpen(false);
                                                setActiveTab("exam");
                                            }}
                                            className="bg-[#FFDB58] text-gray-950 hover:bg-yellow-400 font-bold text-xs flex-1 sm:flex-none"
                                        >
                                            Proceed to Final Exam <ArrowRight className="w-3.5 h-3.5 ml-1" />
                                        </Button>
                                    )}
                                </>
                            )}
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Dispute Exam Grade Dialog */}
            <Dialog open={isDisputeOpen} onOpenChange={setIsDisputeOpen}>
                <DialogContent className="max-w-lg w-full bg-white rounded-2xl p-5 sm:p-7 max-h-[85vh] overflow-y-auto">
                    <DialogHeader className="text-left space-y-1.5">
                        <DialogTitle className="text-xl font-bold text-gray-900">
                            Dispute Exam Grade
                        </DialogTitle>
                        <DialogDescription className="text-xs text-gray-500">
                            Our academic integrity team will compare your answers against the instructor's official marking scheme.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 pt-2">
                        {/* Dispute Category */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-800">Reason for Dispute</label>
                            <select
                                value={disputeCategory}
                                onChange={(e) => setDisputeCategory(e.target.value)}
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-xs text-gray-900 focus:outline-none focus:border-amber-400"
                            >
                                <option value="grading_error">Grading / Score Calculation Error</option>
                                <option value="answer_key_error">Answer Key Error in Marking Scheme</option>
                                <option value="ambiguous_question">Ambiguous or Unclear Question</option>
                                <option value="technical_issue">Technical Glitch / Interruption</option>
                                <option value="other">Other Academic Discrepancy</option>
                            </select>
                        </div>

                        {/* Contested Question Selection */}
                        {course?.examConfig?.questions && course.examConfig.questions.length > 0 && (
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-gray-800 flex items-center justify-between">
                                    <span>Which question(s) are you contesting?</span>
                                    <span className="text-[10px] text-gray-400 font-normal">Optional</span>
                                </label>
                                <div className="flex flex-wrap gap-1.5">
                                    {course.examConfig.questions.map((q, idx) => {
                                        const isSelected = selectedDisputedQuestions.includes(q.id);
                                        return (
                                            <button
                                                key={q.id || idx}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedDisputedQuestions((prev) =>
                                                        isSelected
                                                            ? prev.filter((id) => id !== q.id)
                                                            : [...prev, q.id]
                                                    );
                                                }}
                                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                                                    isSelected
                                                        ? "bg-amber-400 text-gray-950 font-bold shadow-xs"
                                                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                                                }`}
                                            >
                                                Q{idx + 1}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Detailed Description */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-800">
                                Detailed Justification
                            </label>
                            <textarea
                                rows={4}
                                value={disputeReason}
                                onChange={(e) => setDisputeReason(e.target.value)}
                                placeholder="Explain why your answer is correct or why the marking scheme was applied inaccurately..."
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-900 focus:outline-none focus:border-amber-400"
                            />
                        </div>
                    </div>

                    <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-3">
                        <Button
                            type="button"
                            variant="outline"
                            className="w-full sm:w-1/2"
                            onClick={() => setIsDisputeOpen(false)}
                            disabled={isSubmittingDispute}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            className="w-full sm:w-1/2 bg-[#FFDB58] text-gray-950 font-bold hover:bg-yellow-400"
                            onClick={handleSubmitDispute}
                            disabled={isSubmittingDispute}
                        >
                            {isSubmittingDispute ? "Submitting..." : "Submit Dispute"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

export default CoursePlayerPage;
