

import { useState, useEffect } from 'react';
import { getCourseDetails } from '@/services/services.tsx';
import type { CourseDetailsData } from '../../interfaces/interfaces.ts';

interface UseCourseDetailsReturn extends CourseDetailsData {
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
}

export const useCourseDetails = (
    userId: string,
    courseId: string
): UseCourseDetailsReturn => {
    const [data, setData] = useState<CourseDetailsData>({
        course: null,
        upcomingExams: [],
        completedExams: [],
        copiesSold: 0,
        rating: 0,
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const fetchCourseDetails = async () => {
        if (!userId || !courseId) {
            setLoading(false);
            setError('User ID and Course ID are required');
            return;
        }

        try {
            setLoading(true);
            setError(null);
            const courseData = await getCourseDetails(userId, courseId);
            setData(courseData);
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Failed to fetch course details';
            setError(errorMessage);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchCourseDetails();
    }, [userId, courseId]);

    return {
        ...data,
        loading,
        error,
        refetch: fetchCourseDetails,
    };
};