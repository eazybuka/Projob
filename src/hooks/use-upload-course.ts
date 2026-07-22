import { useState } from 'react';
import { uploadCourse } from '@/services/services.tsx';
import type { UploadCourseData } from '../../interfaces/interfaces.ts';

interface UseCourseUploadReturn {
    uploadCourseData: (userId: string, data: UploadCourseData) => Promise<void>;
    loading: boolean;
    error: string | null;
    success: boolean;
    courseId: string | null;
}

export const useCourseUpload = (): UseCourseUploadReturn => {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [courseId, setCourseId] = useState<string | null>(null);

    const uploadCourseData = async (
        userId: string,
        data: UploadCourseData
    ): Promise<void> => {
        setLoading(true);
        setError(null);
        setSuccess(false);
        setCourseId(null);

        try {
            const result = await uploadCourse(userId, data);
            console.log('result for course upload..',result)
            setSuccess(true);
            setCourseId(result.courseId);
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'An error occurred';
            setError(errorMessage);
            setSuccess(false);
        } finally {
            setLoading(false);
        }
    };

    return {
        uploadCourseData,
        loading,
        error,
        success,
        courseId,
    };
};