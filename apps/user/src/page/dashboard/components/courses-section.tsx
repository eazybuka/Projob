import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Award, Clock, Star, Users } from "lucide-react";
import type { CourseDocument } from "@easybuka/shared";
import { getAllCourses } from "@/services/courseService";
import { ScrollGrid, ScrollGridItem, SectionHeader } from "./dashboard-section";

const FALLBACK_THUMB = "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=600&q=60";

export function CoursesSection() {
    const [courses, setCourses] = useState<CourseDocument[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        getAllCourses()
            .then((list) => {
                if (cancelled) return;
                setCourses(
                    [...list]
                        .sort((a, b) => (b.enrolledCount || 0) - (a.enrolledCount || 0) || (b.rating || 0) - (a.rating || 0))
                        .slice(0, 3)
                );
            })
            .catch((err) => console.error("Dashboard: could not load courses:", err))
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    if (!loading && courses.length === 0) return null;

    return (
        <section aria-labelledby="courses-title">
            <SectionHeader id="courses-title" title="Learn something new" actionHref="/courses" />

            {loading ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
                    {[0, 1, 2].map((n) => (
                        <div key={n} className="h-72 animate-pulse rounded-2xl bg-muted" />
                    ))}
                </div>
            ) : (
                <ScrollGrid label="Courses" className="sm:grid-cols-2 lg:grid-cols-3">
                    {courses.map((course) => (
                        <ScrollGridItem key={course.id}>
                        <Link
                            to={`/courses/${course.id}`}
                            className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition hover:-translate-y-1 hover:border-amber-300 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                        >
                            <div className="relative aspect-video overflow-hidden">
                                <img
                                    src={course.thumbnailUrl || FALLBACK_THUMB}
                                    alt=""
                                    className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                                    onError={(e) => {
                                        const img = e.currentTarget;
                                        img.onerror = null;
                                        img.src = FALLBACK_THUMB;
                                    }}
                                />
                                {course.level && (
                                    <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-bold text-gray-900 shadow-sm">
                                        {course.level}
                                    </span>
                                )}
                                <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-gray-900/80 px-2 py-0.5 text-[10px] font-semibold text-[#FFDB58] backdrop-blur-sm">
                                    <Award className="h-3 w-3" aria-hidden />
                                    Certificate
                                </span>
                            </div>
                            <div className="flex flex-1 flex-col gap-2 p-4">
                                {course.category && (
                                    <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-700">{course.category}</p>
                                )}
                                <h3 className="line-clamp-2 font-bold leading-snug text-foreground group-hover:text-amber-700">
                                    {course.title}
                                </h3>
                                <p className="text-xs text-muted-foreground">by {course.providerName || "Verified instructor"}</p>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                    {course.ratingCount > 0 && (
                                        <span className="inline-flex items-center gap-1">
                                            <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" aria-hidden />
                                            <span className="font-semibold text-foreground">{course.rating.toFixed(1)}</span>
                                            ({course.ratingCount})
                                        </span>
                                    )}
                                    <span className="inline-flex items-center gap-1">
                                        <Clock className="h-3.5 w-3.5" aria-hidden />
                                        {course.durationHours ? `${course.durationHours} hrs` : "Self-paced"}
                                    </span>
                                    {course.enrolledCount > 0 && (
                                        <span className="inline-flex items-center gap-1">
                                            <Users className="h-3.5 w-3.5" aria-hidden />
                                            {course.enrolledCount.toLocaleString("en-NG")} learners
                                        </span>
                                    )}
                                </div>
                                <div className="mt-auto flex items-center justify-between border-t border-border pt-3">
                                    <span className="text-sm font-bold text-foreground">
                                        {!course.price ? "Free" : `₦${course.price.toLocaleString("en-NG")}`}
                                    </span>
                                    <span className="text-xs font-semibold text-amber-700">View course →</span>
                                </div>
                            </div>
                        </Link>
                        </ScrollGridItem>
                    ))}
                </ScrollGrid>
            )}
        </section>
    );
}
