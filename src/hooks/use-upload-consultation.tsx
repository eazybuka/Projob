// hooks/useConsultationUpload.ts

import { useState } from 'react';
import { uploadConsultation } from '@/services/services.tsx';
import type { UploadConsultationData } from '../../interfaces/interfaces.ts';

interface UseConsultationUploadReturn {
    uploadConsultationData: (userId: string, data: UploadConsultationData) => Promise<void>;
    loading: boolean;
    error: string | null;
    success: boolean;
    consultationId: string | null;
}

export const useConsultationUpload = (): UseConsultationUploadReturn => {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [consultationId, setConsultationId] = useState<string | null>(null);

    const uploadConsultationData = async (
        userId: string,
        data: UploadConsultationData
    ): Promise<void> => {
        setLoading(true);
        setError(null);
        setSuccess(false);
        setConsultationId(null);

        try {
            const result = await uploadConsultation(userId, data);
            console.log('Consultation upload result:', result);
            setSuccess(true);
            setConsultationId(result.consultationId);
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'An error occurred';
            setError(errorMessage);
            setSuccess(false);
        } finally {
            setLoading(false);
        }
    };

    return {
        uploadConsultationData,
        loading,
        error,
        success,
        consultationId,
    };
};