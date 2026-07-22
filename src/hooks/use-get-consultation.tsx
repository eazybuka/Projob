import { useState, useEffect } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";

export interface Consultation {
    id: string;
    title: string;
    bio: string;
    category: string;
    price: number;
    rating: number;
    imageUrl: string;
    createdAt: any;
    updatedAt: any;
    providerId: string;
    providerName: string;
    expertise: Array<{ id: string; name: string }>;
}

interface UseConsultationsReturn {
    consultations: Consultation[];
    filteredConsultations: Consultation[];
    loading: boolean;
    error: string | null;
    searchByTerm: (term: string) => void;
    filterByCategory: (category: string) => void;
}

export const useConsultations = (): UseConsultationsReturn => {
    const [consultations, setConsultations] = useState<Consultation[]>([]);
    const [filteredConsultations, setFilteredConsultations] = useState<Consultation[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {

        const unsub = onSnapshot(
            collection(db, "field-experts"),
            (snap) => {
                const all: Consultation[] = [];

                snap.forEach((docSnap) => {
                    const data = docSnap.data();

                    if (!data.verified) return;

                    const consultationsArray: any[] = data.consultations ?? [];

                    consultationsArray.forEach((c) => {
                        all.push({
                            id: c.id,
                            title: c.title ?? "",
                            bio: c.bio ?? "",
                            category: c.category ?? "",
                            price: c.price ?? 0,
                            rating: c.rating ?? 0,
                            imageUrl: c.imageUrl ?? "",
                            createdAt: c.createdAt,
                            updatedAt: c.updatedAt,
                            // attach provider info from the parent doc
                            providerId: docSnap.id,
                            providerName: data.userName ?? "",
                            expertise: data.expertise ?? [],
                        });
                    });
                });

                setConsultations(all);
                setFilteredConsultations(all);
                setLoading(false);
            },
            (err) => {
                console.error("useConsultations error:", err);
                setError("Failed to load consultations. Please try again.");
                setLoading(false);
            }
        );

        return () => unsub();
    }, []);

    const searchByTerm = (term: string) => {
        if (!term.trim()) {
            setFilteredConsultations(consultations);
            return;
        }
        const lower = term.toLowerCase();
        setFilteredConsultations(
            consultations.filter(
                (c) =>
                    c.title.toLowerCase().includes(lower) ||
                    c.bio.toLowerCase().includes(lower) ||
                    c.providerName.toLowerCase().includes(lower) ||
                    c.category.toLowerCase().includes(lower)
            )
        );
    };

    const filterByCategory = (category: string) => {
        if (!category || category === "all") {
            setFilteredConsultations(consultations);
            return;
        }
        setFilteredConsultations(
            consultations.filter(
                (c) => c.category.toLowerCase() === category.toLowerCase()
            )
        );
    };

    return {
        consultations,
        filteredConsultations,
        loading,
        error,
        searchByTerm,
        filterByCategory,
    };
};