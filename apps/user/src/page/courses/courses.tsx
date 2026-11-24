import { useState, useEffect, useMemo } from "react";
import { Header } from "@/components/ui/header.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { useNavigate } from "react-router-dom";
import { getAllCourses, getUserPaidCourseIds } from "@/services/courseService";
import { useAuth } from "@/context/auth-context";
import type { CourseDocument } from "@easybuka/shared";
import {
    Lock,
    PlayCircle,
    BookOpen,
    Award,
    CheckCircle2
} from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { plural } from "@/lib/utils";
import { ProviderByline } from "@/components/provider/provider-byline";

function CoursesPage() {
    const navigate = useNavigate();
    const { user } = useAuth();

    const [courses, setCourses] = useState<CourseDocument[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [selectedCategory, setSelectedCategory] = useState("all");
    const [enrolledCourseIds, setEnrolledCourseIds] = useState<Set<string>>(new Set());

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                setLoading(true);
                const data = await getAllCourses();
                if (!cancelled) setCourses(data);
            } catch (error) {
                console.error("Error loading courses:", error);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, []);

    // Enrolled badges fill in after the catalog shows; one query, not one per course.
    useEffect(() => {
        if (!user?.uid) {
            setEnrolledCourseIds(new Set());
            return;
        }
        let cancelled = false;
        getUserPaidCourseIds(user.uid)
            .then((ids) => { if (!cancelled) setEnrolledCourseIds(ids); })
            .catch((error) => console.error("Error loading course enrollments:", error));
        return () => { cancelled = true; };
    }, [user?.uid]);

    const categories = useMemo(() => {
        const set = new Set<string>();
        courses.forEach((c) => {
            if (c.category) set.add(c.category);
        });
        return Array.from(set);
    }, [courses]);

    const filteredCourses = useMemo(() => {
        return courses.filter((c) => {
            const matchesSearch =
                c.title.toLowerCase().includes(search.toLowerCase()) ||
                c.category.toLowerCase().includes(search.toLowerCase()) ||
                (c.providerName || "").toLowerCase().includes(search.toLowerCase());

            const matchesCategory =
                selectedCategory === "all" ||
                c.category.toLowerCase() === selectedCategory.toLowerCase();

            return matchesSearch && matchesCategory;
        });
    }, [courses, search, selectedCategory]);

    return (
        <div className="w-full pb-12 px-2.5 sm:px-4 md:px-6">
            {/* Search Header */}
            <Header
                leftSide={
                    <div className="w-full max-w-md">
                        <Input
                            placeholder="Search courses, skills, instructors..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            rightIcon={
                                search ? (
                                    <FaX
                                        size={12}
                                        className="cursor-pointer text-gray-400 hover:text-gray-600"
                                        onClick={() => setSearch("")}
                                    />
                                ) : null
                            }
                            leftIcon={<FaSearch size={15} className="text-gray-400" />}
                        />
                    </div>
                }
            />

            {/* Title & Filter Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4 border-b border-gray-100">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Available Courses</h1>
                    <p className="text-sm text-gray-500 mt-1">
                        Master specialized skills with video lectures, in-video checkpoint quizzes, and accredited certifications.
                    </p>
                </div>

                <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                    <SelectTrigger className="w-full sm:w-[220px] bg-white">
                        <SelectValue placeholder="All Categories" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All Categories</SelectItem>
                        {categories.map((cat) => (
                            <SelectItem key={cat} value={cat}>
                                {cat}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            {/* Loading State */}
            {loading ? (
                <div className="flex flex-col items-center justify-center py-24">
                    <BrandLoader size="md" message="Loading courses catalog..." />
                </div>
            ) : filteredCourses.length === 0 ? (
                <div className="text-center py-20 bg-gray-50/50 rounded-2xl mt-6 border border-dashed border-gray-200">
                    <BookOpen className="mx-auto h-12 w-12 text-gray-300" />
                    <h3 className="mt-3 text-lg font-semibold text-gray-700">No courses found</h3>
                    <p className="text-sm text-gray-500 mt-1">
                        Try clearing your search filters or check back later for new programs.
                    </p>
                </div>
            ) : (
                /* Course Cards Grid */
                <div className="grid lg:grid-cols-3 md:grid-cols-2 grid-cols-1 gap-6 pt-6">
                    {filteredCourses.map((course) => {
                        const isEnrolled = enrolledCourseIds.has(course.id);
                        const lessonCount = (course.modules || []).reduce(
                            (acc, m) => acc + (m.lessons?.length || 0),
                            0
                        );

                        return (
                            <Card
                                key={course.id}
                                className="card-modern rounded-2xl group overflow-hidden transition-all duration-300 flex flex-col cursor-pointer bg-white"
                                onClick={() => navigate(`/courses/${course.id}`)}
                            >
                                <CardContent className="p-0 flex flex-col flex-1">
                                    {/* Thumbnail Preview Banner */}
                                    <div className="relative aspect-video w-full bg-slate-900 overflow-hidden">
                                        <img
                                            src={
                                                course.thumbnailUrl ||
                                                "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=600&q=60"
                                            }
                                            alt={course.title}
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                            onError={(e) => {
                                                const img = e.currentTarget;
                                                img.onerror = null;
                                                img.src = "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=600&q=60";
                                            }}
                                        />
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

                                        {/* Status Badges */}
                                        <div className="absolute top-3 left-3 flex flex-wrap gap-2">
                                            {isEnrolled ? (
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-green-500 text-white shadow-sm">
                                                    <CheckCircle2 className="w-3.5 h-3.5" /> Enrolled
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-black/60 backdrop-blur-md text-yellow-300 border border-yellow-400/30">
                                                    <Lock className="w-3 h-3 text-yellow-300" /> Locked Content
                                                </span>
                                            )}
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-white/90 text-gray-800">
                                                {course.level || "All Levels"}
                                            </span>
                                        </div>

                                        {/* Trailer Badge */}
                                        {course.trailerVideoUrl && (
                                            <div className="absolute bottom-3 right-3 flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/90 backdrop-blur text-xs font-semibold text-gray-900 shadow-sm">
                                                <PlayCircle className="w-4 h-4 text-red-500" /> Free Trailer
                                            </div>
                                        )}
                                    </div>

                                    {/* Course Information */}
                                    <div className="p-5 flex flex-col flex-1 justify-between">
                                        <div>
                                            <div className="flex items-center justify-between text-xs text-gray-500 mb-2">
                                                <span className="font-semibold text-[#B8860B] uppercase tracking-wider text-[11px]">
                                                    {course.category}
                                                </span>
                                            </div>

                                            <h3 className="font-bold text-gray-900 text-base line-clamp-2 group-hover:text-[#D4AF37] transition-colors leading-snug">
                                                {course.title}
                                            </h3>

                                            <p className="text-xs text-gray-500 mt-2 line-clamp-2 leading-relaxed">
                                                {course.description || course.bio || "Comprehensive masterclass featuring hands-on practice, in-video quizzes, and an accredited certification exam."}
                                            </p>

                                            {course.providerId && (
                                                <ProviderByline
                                                    providerId={course.providerId}
                                                    name={course.providerName}
                                                    avatar={course.providerAvatar}
                                                    tab="courses"
                                                    size="sm"
                                                    className="mt-3 w-fit max-w-full"
                                                />
                                            )}
                                        </div>

                                        {/* Metadata Footer */}
                                        <div className="pt-4 mt-4 border-t border-gray-100 flex items-center justify-between">
                                            <div className="flex items-center gap-3 text-xs text-gray-500">
                                                <span className="flex items-center gap-1">
                                                    <BookOpen className="w-3.5 h-3.5 text-gray-400" />
                                                    {plural(lessonCount, "Lesson")}
                                                </span>
                                                <span className="flex items-center gap-1">
                                                    <Award className="w-3.5 h-3.5 text-gray-400" />
                                                    Certificate
                                                </span>
                                            </div>

                                            <div className="text-right">
                                                <span className="text-base font-extrabold text-gray-900">
                                                    ₦{Number(course.price || 0).toLocaleString()}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default CoursesPage;