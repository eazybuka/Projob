import React, { useState, useEffect } from "react";
import { PhoneVerificationCard } from "@/components/verification/phone-verification-card";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
    Calendar as CalendarIcon,
    Upload,
    X,
    Award,
    FileCheck2,
    Video,
    ShieldAlert,
    ShieldCheck,
    Sparkles,
    Trash2,
    CheckCircle2,
    Clock,
    FileText,
    ArrowRight,
    HelpCircle,
    UserCheck,
    AlertCircle,
    Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, isValidDate, performOCR } from "@/lib/utils";
import { collection, addDoc, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { toast } from "sonner";
import { z } from "zod";
import { documentFile, futureDate, notFutureDate, requiredFile, youtubeUrl } from "@/lib/validation";

const expertDetailsSchema = z.object({
    certifications: z
        .array(z.object({
            name: z.string().trim().min(2, "Please enter certification name").max(100, "Certification names must be at most 100 characters"),
            date: z.unknown().refine((d) => !!d, "Please select subscription date for all certifications"),
            file: requiredFile("Please upload certificate document"),
        }))
        .min(1, "At least one certification is required"),
    videoUrl: youtubeUrl,
    selectedIdType: z.string().min(1, "Please select a government ID type"),
    governmentIdFile: requiredFile("Please upload your government ID"),
    govIdExpiryDate: futureDate("Please enter government ID expiry date", "Government ID has expired. Please use a valid, non-expired document."),
    passportFile: requiredFile("Please upload your passport photograph"),
    utilityBillFile: requiredFile("Please upload a utility bill"),
    utilityBillDate: notFutureDate("Please enter utility bill issue date", "Utility bill issue date cannot be in the future."),
    bio: z.string().trim().min(20, "Please write a professional bio (at least 20 characters)").max(1500, "Bio must be at most 1,500 characters"),
});
import { VerificationStepper } from "@/components/verification/verification-stepper";
import type { ExpertisePayload } from "./select-expertise";

// Type Definitions — match services-catalog Firestore structure exactly
interface SubService {
    id: string;
    name: string;
    description?: string;
    price: number | null;
    currency: string;
    duration: string | null;
    addOn?: boolean;
}

interface Subcategory {
    id: string;
    name: string;
    description: string;
    subServices: SubService[];
}

interface Service {
    id: string;          // Firestore doc ID
    serviceName: string;
    description: string;
    image?: string;
    subcategories: Subcategory[];
}

interface DocumentUpload {
    file: File | null;
    preview: string | null;
    url: string | null;
    type?: string | null;
}

interface Certification {
    id: string;
    name: string;
    date: Date | undefined;
    dateString: string;
    document: DocumentUpload;
}

interface ExpertiseData {
    service: {
        id: string;
        name: string;
    };
    subcategories: Array<{
        id: string;
        name: string;
        subServices: Array<{
            id: string;
            name: string;
        }>;
    }>;
}

const NIGERIAN_ID_TYPES = [
    { value: "nin", label: "National Identity Number (NIN)" },
    { value: "drivers_license", label: "Driver's License" },
    { value: "voters_card", label: "Permanent Voter's Card (PVC)" },
    { value: "international_passport", label: "International Passport" },
];

function AddDetailsPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { user } = useAuth();

    // ── services-catalog data fetched from Firestore ──────────────────────────
    const [services, setServices] = useState<Service[]>([]);

    const [videoUrl, setVideoUrl] = useState("");

    const [certifications, setCertifications] = useState<Certification[]>([
        {
            id: "cert-1",
            name: "",
            date: new Date("2025-06-01"),
            dateString: formatDate(new Date("2025-06-01")),
            document: { file: null, preview: null, url: null, type: "certificate" },
        },
    ]);

    const [education, setEducation] = useState("");
    const [bio, setBio] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
    const [isExtractingDate, setIsExtractingDate] = useState(false);

    const [selectedIdType, setSelectedIdType] = useState("");
    const [governmentId, setGovernmentId] = useState<DocumentUpload>({
        file: null, preview: null, url: null, type: "governmentId",
    });
    const [govIdExpiryDate, setGovIdExpiryDate] = useState("");

    const [passport, setPassport] = useState<DocumentUpload>({
        file: null, preview: null, url: null, type: "passport",
    });
    const [passportExpiryDate, setPassportExpiryDate] = useState("");

    const [utilityBill, setUtilityBill] = useState<DocumentUpload>({
        file: null, preview: null, url: null, type: "utilityBill",
    });
    const [utilityBillDate, setUtilityBillDate] = useState("");

    const [selectedExpertiseData, setSelectedExpertiseData] = useState<{
        service: Service | null;
        subcategories: Subcategory[];
        subServices: SubService[];
    }>({
        service: null,
        subcategories: [],
        subServices: [],
    });

    // Consultation payload from SelectExpertisePage
    const [expertisePayload, setExpertisePayload] = useState<ExpertisePayload | null>(null);

    const [userData, setUserData] = useState<{
        userId: string;
        name: string;
        phoneNumber: string;
    } | null>(null);

    const [calendarStates, setCalendarStates] = useState<{
        [key: string]: { open: boolean; month: Date | undefined };
    }>({});

    // ── Step 1: fetch services-catalog from Firestore ─────────────────────────
    useEffect(() => {
        const fetchServices = async () => {
            try {
                const snap = await getDocs(collection(db, "services-catalog"));
                const data = snap.docs.map((d) => ({
                    id: d.id,
                    ...d.data(),
                })) as Service[];
                setServices(data);
            } catch (err) {
                console.error("Error fetching services-catalog:", err);
                toast.error("Failed to load services. Please refresh.");
            }
        };
        fetchServices();
    }, []);

    // ── Step 2: once services are loaded, resolve URL params ──────────────────
    useEffect(() => {
        if (!services.length) return;

        const serviceId = searchParams.get("service");
        const subcategoryIds = searchParams.get("subcategories")?.split(",").filter(Boolean) || [];
        const subServiceIds = searchParams.get("subservices")?.split(",").filter(Boolean) || [];

        const rawData = searchParams.get("data");
        if (rawData) {
            try {
                const parsed: ExpertisePayload = JSON.parse(rawData);
                setExpertisePayload(parsed);
            } catch {
                console.warn("Could not parse expertise payload from URL");
            }
        }

        if (!serviceId) {
            toast.error("No service selected. Redirecting...");
            navigate("/field-experts/service-verification");
            return;
        }

        const service = services.find((s) => s.id === serviceId);

        if (!service) {
            toast.error("Invalid service. Redirecting...");
            navigate("/field-experts/service-verification");
            return;
        }

        const subcategories = subcategoryIds.length > 0
            ? service.subcategories.filter((sub) => subcategoryIds.includes(sub.id))
            : service.subcategories;

        const subServices = subServiceIds.length > 0
            ? subcategories.flatMap((sub) =>
                sub.subServices.filter((ss) => subServiceIds.includes(ss.id))
            )
            : subcategories.flatMap((sub) => sub.subServices);

        setSelectedExpertiseData({ service, subcategories, subServices });

        fetchUserData();
    }, [services, searchParams, navigate]);

    const fetchUserData = async () => {
        try {
            if (!user) {
                toast.error("Please log in to continue");
                navigate("/login");
                return;
            }

            const userDoc = await getDoc(doc(db, "users", user.uid));
            if (userDoc.exists()) {
                const data = userDoc.data();
                setUserData({
                    userId: user.uid,
                    name: data.name || data.displayName || "",
                    phoneNumber: data.phoneNumber || data.phone || "",
                });
            } else {
                setUserData({
                    userId: user.uid,
                    name: user.displayName || user.email || "",
                    phoneNumber: user.phoneNumber || "",
                });
            }
        } catch (error) {
            console.error("Error fetching user data:", error);
            if (user) {
                setUserData({
                    userId: user.uid,
                    name: user.displayName || user.email || "",
                    phoneNumber: user.phoneNumber || "",
                });
            }
        }
    };

    const addCertification = () => {
        const newCert: Certification = {
            id: `cert-${Date.now()}`,
            name: "",
            date: undefined,
            dateString: "",
            document: { file: null, preview: null, url: null, type: "certificate" },
        };
        setCertifications([...certifications, newCert]);
    };

    const removeCertification = (id: string) => {
        if (certifications.length === 1) {
            toast.error("At least one certification is required");
            return;
        }
        setCertifications(certifications.filter((cert) => cert.id !== id));
    };

    const updateCertification = (id: string, field: keyof Certification, value: any) => {
        setCertifications(
            certifications.map((cert) =>
                cert.id === id ? { ...cert, [field]: value } : cert
            )
        );
    };

    const handleCertDocumentChange = async (
        e: React.ChangeEvent<HTMLInputElement>,
        certId: string
    ) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const parsedFile = documentFile.safeParse(file);
        if (!parsedFile.success) { toast.error(parsedFile.error.issues[0].message); return; }

        if (file.type.startsWith("image/")) {
            const reader = new FileReader();
            reader.onloadend = () => {
                updateCertification(certId, "document", { file, preview: reader.result as string, url: null, type: "certificate" });
            };
            reader.readAsDataURL(file);
        } else {
            updateCertification(certId, "document", { file, preview: null, url: null, type: "certificate" });
        }
    };

    const handleFileChange = async (
        e: React.ChangeEvent<HTMLInputElement>,
        setDocument: React.Dispatch<React.SetStateAction<DocumentUpload>>,
        documentType: "govId" | "passport" | "utility"
    ) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const parsedFile = documentFile.safeParse(file);
        if (!parsedFile.success) { toast.error(parsedFile.error.issues[0].message); return; }

        if (file.type.startsWith("image/")) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setDocument({ file, preview: reader.result as string, url: null, type: documentType });
            };
            reader.readAsDataURL(file);

            if (documentType === "govId") {
                await performOCR(file, setGovIdExpiryDate, setIsExtractingDate, toast);
            }
        } else {
            setDocument({ file, preview: null, url: null, type: documentType });
            toast.info("PDF uploaded. Please enter expiry date manually.");
        }
    };

    const handleRemoveFile = (
        setDocument: React.Dispatch<React.SetStateAction<DocumentUpload>>,
        documentType: "govId" | "passport" | "utility"
    ) => {
        setDocument({ file: null, preview: null, url: null, type: documentType });
        if (documentType === "govId") setGovIdExpiryDate("");
        else if (documentType === "passport") setPassportExpiryDate("");
        else if (documentType === "utility") setUtilityBillDate("");
    };

    const uploadFileToStorage = async (file: File, path: string): Promise<string> => {
        try {
            const storageRef = ref(storage, path);
            const metadata = {
                contentType: file.type,
                customMetadata: { uploadedBy: userData?.userId || "unknown" },
            };
            const snapshot = await uploadBytes(storageRef, file, metadata);
            return await getDownloadURL(snapshot.ref);
        } catch (error) {
            console.error("Upload error:", error);
            throw error;
        }
    };

    const prepareExpertiseData = (): ExpertiseData => {
        if (!selectedExpertiseData.service) throw new Error("No service selected");

        const subcategoriesWithServices = selectedExpertiseData.subcategories
            .map((subcategory) => {
                const subServicesForCategory = subcategory.subServices.filter((ss) =>
                    selectedExpertiseData.subServices.some((selected) => selected.id === ss.id)
                );
                return {
                    id: subcategory.id,
                    name: subcategory.name,
                    subServices: subServicesForCategory.map((ss) => ({ id: ss.id, name: ss.name })),
                };
            })
            .filter((sub) => sub.subServices.length > 0);

        return {
            service: {
                id: selectedExpertiseData.service.id,
                name: selectedExpertiseData.service.serviceName,
            },
            subcategories: subcategoriesWithServices,
        };
    };

    const validateForm = (): boolean => {
        const parsed = expertDetailsSchema.safeParse({
            certifications: certifications.map((cert) => ({ name: cert.name, date: cert.date, file: cert.document.file })),
            videoUrl,
            selectedIdType,
            governmentIdFile: governmentId.file,
            govIdExpiryDate,
            passportFile: passport.file,
            utilityBillFile: utilityBill.file,
            utilityBillDate,
            bio,
        });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || "Please check the form");
            return false;
        }
        return true;
    };

    const handleContinue = async () => {
        if (!validateForm()) return;
        if (!userData) { toast.error("User data not loaded. Please refresh the page."); return; }
        if (!verifiedPhone) {
            toast.error("Verify your phone number first.");
            return;
        }

        setIsSubmitting(true);

        try {
            const expertiseData = prepareExpertiseData();
            const timestamp = Date.now();

            toast.info("Uploading professional verification documents...");

            const certificationUploads = await Promise.all(
                certifications.map(async (cert) => {
                    if (!cert.document.file) return null;
                    const certUrl = await uploadFileToStorage(
                        cert.document.file,
                        `field-experts/${userData.userId}/certifications/${cert.id}_${timestamp}`
                    );
                    return {
                        id: cert.id,
                        name: cert.name,
                        subscriptionDate: cert.date?.toISOString(),
                        documentUrl: certUrl,
                        documentType: cert.document.file.type,
                    };
                })
            );

            const [govIdUrl, passportUrl, utilityBillUrl] = await Promise.all([
                governmentId.file ? uploadFileToStorage(governmentId.file, `field-experts/${userData.userId}/government_id_${timestamp}`) : Promise.resolve(""),
                passport.file ? uploadFileToStorage(passport.file, `field-experts/${userData.userId}/passport_${timestamp}`) : Promise.resolve(""),
                utilityBill.file ? uploadFileToStorage(utilityBill.file, `field-experts/${userData.userId}/utility_bill_${timestamp}`) : Promise.resolve(""),
            ]);

            toast.info("Submitting verification application...");

            const consultationData = expertisePayload
                ? {
                    offersConsultation: expertisePayload.offersConsultation,
                    consultationCategories: expertisePayload.categories.map((cat) => ({
                        id: cat.id,
                        name: cat.name,
                        offersConsultation: cat.offersConsultation,
                        subServices: cat.subServices.map((ss) => ({
                            id: ss.id,
                            name: ss.name,
                            offersConsultation: ss.offersConsultation,
                        })),
                    })),
                }
                : {
                    offersConsultation: false,
                    consultationCategories: [],
                };

            await addDoc(collection(db, "verification"), {
                userId: userData.userId,
                userName: userData.name,
                phoneNumber: verifiedPhone,
                expertise: expertiseData.service,
                subcategories: expertiseData.subcategories,
                certifications: certificationUploads.filter(Boolean),
                education: education.trim() || null,
                bio: bio.trim(),
                documents: {
                    governmentId: { type: selectedIdType, url: govIdUrl, expiryDate: govIdExpiryDate, status: "pending" },
                    passport: { url: passportUrl, expiryDate: passportExpiryDate || null, status: "pending" },
                    utilityBill: { url: utilityBillUrl, issueDate: utilityBillDate, status: "pending" },
                },
                videoUrl: videoUrl.trim(),
                videoStatus: "pending",
                ...consultationData,
                type: "expert",
                status: "pending",
                submittedAt: new Date(),
                createdAt: new Date(),
            });

            const expertDocRef = doc(db, "field-experts", userData.userId);
            const expertDoc = await getDoc(expertDocRef);

            const expertiseEntry = [{ id: expertiseData.service.id, name: expertiseData.service.name }];

            if (expertDoc.exists()) {
                await updateDoc(expertDocRef, {
                    verifying: true,
                    updatedAt: new Date(),
                    expertise: expertiseEntry,
                    offersConsultation: consultationData.offersConsultation,
                });
            } else {
                await setDoc(expertDocRef, {
                    userId: userData.userId,
                    verified: false,
                    verifying: true,
                    expertise: expertiseEntry,
                    offersConsultation: consultationData.offersConsultation,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                });
            }

            toast.success("Field expert verification application submitted successfully!");
            navigate("/field-experts");
        } catch (error) {
            console.error("Error submitting verification:", error);
            toast.error("Failed to submit verification request. Please try again.");
        } finally {
            setIsSubmitting(false);
        }
    };

    const toggleCalendar = (certId: string) => {
        setCalendarStates((prev) => ({
            ...prev,
            [certId]: { ...prev[certId], open: !prev[certId]?.open },
        }));
    };

    return (
        <div className="py-4 pb-20 px-2.5 sm:px-4 md:px-6 max-w-4xl mx-auto space-y-6">
            {/* Breadcrumb */}
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/dashboard">Dashboard</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/field-experts">Field Experts</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/field-experts/service-verification">Select Expertise</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage>KYC & Credentials</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            {/* Stepper */}
            <VerificationStepper
                currentStep={2}
                title="Work Proof & Identity Verification"
                subtitle="Provide verifiable documentation, portfolio video, and official KYC credentials to unlock field expert consultations."
            />

            <PhoneVerificationCard onVerifiedChange={setVerifiedPhone} disabled={isSubmitting} />

            {/* Important Notice Callout */}
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4 sm:p-5 flex items-start gap-3.5 shadow-2xs">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center shrink-0 mt-0.5">
                    <ShieldAlert className="w-5 h-5 text-amber-700" />
                </div>
                <div className="text-start">
                    <h4 className="text-sm font-bold text-amber-950">Accreditation Requirements</h4>
                    <p className="text-xs text-amber-800/90 mt-1 leading-relaxed">
                        To maintain high trust on EazyBuka, all certifications, government credentials, and video proofs
                        undergo automated OCR scan and manual audit by our compliance team before activation.
                    </p>
                </div>
            </div>

            {/* Selected Expertise Summary Card */}
            {selectedExpertiseData.service && (
                <Card className="rounded-3xl border-slate-200/90 shadow-2xs overflow-hidden bg-white">
                    <CardContent className="p-5 sm:p-6 space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2.5 text-start">
                                <Award className="w-5 h-5 text-amber-600 shrink-0" />
                                <div>
                                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Field Selected</span>
                                    <h3 className="text-base sm:text-lg font-black text-slate-900">
                                        {selectedExpertiseData.service.serviceName}
                                    </h3>
                                </div>
                            </div>
                            {expertisePayload && (
                                <Badge className={expertisePayload.offersConsultation ? "bg-amber-100 text-amber-900 border-amber-300 font-bold text-xs" : "bg-slate-100 text-slate-600 border-slate-200"}>
                                    {expertisePayload.offersConsultation ? "1-on-1 Consultation: Active" : "No Consultations"}
                                </Badge>
                            )}
                        </div>

                        {/* Subcategories list */}
                        <div className="space-y-3 pt-1">
                            {selectedExpertiseData.subcategories.map((subcategory) => {
                                const subServicesForCategory = subcategory.subServices.filter((ss) =>
                                    selectedExpertiseData.subServices.some((selected) => selected.id === ss.id)
                                );
                                if (subServicesForCategory.length === 0) return null;

                                const catConsultation = expertisePayload?.categories.find(
                                    (c) => c.id === subcategory.id
                                );

                                return (
                                    <div key={subcategory.id} className="p-3.5 rounded-2xl bg-slate-50/70 border border-slate-100 text-start">
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="font-bold text-sm text-slate-800">{subcategory.name}</span>
                                            {expertisePayload?.offersConsultation && catConsultation && (
                                                <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${catConsultation.offersConsultation ? "bg-amber-100 text-amber-900 border border-amber-300" : "bg-slate-200 text-slate-600"}`}>
                                                    {catConsultation.offersConsultation ? "Advisory Enabled" : "Off"}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {subServicesForCategory.map((subService) => (
                                                <span key={subService.id} className="text-xs bg-white px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 font-medium shadow-2xs">
                                                    {subService.name}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Section 1: Professional Certifications */}
            <div className="space-y-4">
                <div className="flex items-center justify-between text-start">
                    <div>
                        <h2 className="text-lg font-black text-slate-900">Professional Certifications</h2>
                        <p className="text-xs text-slate-500">Add recognized diplomas, trade credentials, or course completions.</p>
                    </div>
                    <Badge variant="outline" className="text-xs font-semibold text-slate-600 border-slate-200">
                        {certifications.length} {certifications.length === 1 ? "Credential" : "Credentials"}
                    </Badge>
                </div>

                {certifications.map((cert, index) => (
                    <Card key={cert.id} className="rounded-3xl border-slate-200/90 shadow-2xs overflow-hidden bg-white">
                        <CardContent className="p-5 sm:p-6 space-y-4">
                            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                                <div className="flex items-center gap-2">
                                    <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center font-bold text-xs border border-amber-200">
                                        {index + 1}
                                    </div>
                                    <h3 className="text-sm font-bold text-slate-800">Certification #{index + 1}</h3>
                                </div>
                                {certifications.length > 1 && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => removeCertification(cert.id)}
                                        disabled={isSubmitting}
                                        className="h-8 px-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                                    >
                                        <Trash2 className="w-4 h-4 mr-1" />
                                        <span className="text-xs font-semibold">Remove</span>
                                    </Button>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="text-start space-y-1.5">
                                    <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                        Certificate Title *
                                    </Label>
                                    <Input
                                        placeholder="e.g. Certified Auto Electrician, Licensed Plumber"
                                        value={cert.name}
                                        onChange={(e) => updateCertification(cert.id, "name", e.target.value)}
                                        disabled={isSubmitting}
                                        className="h-11 rounded-xl border-slate-200 text-sm"
                                    />
                                </div>

                                <div className="text-start space-y-1.5">
                                    <Label htmlFor={`date-${cert.id}`} className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                        Date Issued / Subscribed *
                                    </Label>
                                    <div className="relative">
                                        <Input
                                            id={`date-${cert.id}`}
                                            value={cert.dateString}
                                            placeholder="Select date"
                                            className="h-11 rounded-xl border-slate-200 text-sm pr-10"
                                            onChange={(e) => {
                                                const date = new Date(e.target.value);
                                                updateCertification(cert.id, "dateString", e.target.value);
                                                if (isValidDate(date)) {
                                                    updateCertification(cert.id, "date", date);
                                                    setCalendarStates((prev) => ({
                                                        ...prev,
                                                        [cert.id]: { ...prev[cert.id], month: date },
                                                    }));
                                                }
                                            }}
                                            disabled={isSubmitting}
                                        />
                                        <Popover
                                            open={calendarStates[cert.id]?.open || false}
                                            onOpenChange={() => toggleCalendar(cert.id)}
                                        >
                                            <PopoverTrigger asChild>
                                                <Button
                                                    variant="ghost"
                                                    className="absolute top-1/2 right-2 size-7 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                                                    disabled={isSubmitting}
                                                >
                                                    <CalendarIcon className="size-4" />
                                                    <span className="sr-only">Select date</span>
                                                </Button>
                                            </PopoverTrigger>
                                            <PopoverContent className="w-auto overflow-hidden p-0 rounded-2xl shadow-xl border-slate-200" align="end">
                                                <Calendar
                                                    mode="single"
                                                    selected={cert.date}
                                                    captionLayout="dropdown"
                                                    month={calendarStates[cert.id]?.month || cert.date}
                                                    onMonthChange={(month) =>
                                                        setCalendarStates((prev) => ({
                                                            ...prev,
                                                            [cert.id]: { ...prev[cert.id], month },
                                                        }))
                                                    }
                                                    onSelect={(date) => {
                                                        updateCertification(cert.id, "date", date);
                                                        updateCertification(cert.id, "dateString", formatDate(date));
                                                        toggleCalendar(cert.id);
                                                    }}
                                                />
                                            </PopoverContent>
                                        </Popover>
                                    </div>
                                </div>
                            </div>

                            {/* Document upload dropzone */}
                            <div className="text-start space-y-2 pt-1">
                                <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                                    Upload Certificate Document *
                                </Label>

                                {cert.document.preview ? (
                                    <div className="relative w-full max-w-sm rounded-2xl overflow-hidden border border-slate-200 shadow-xs">
                                        <img src={cert.document.preview} alt="Certificate Preview" className="w-full h-44 object-cover" />
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            size="icon"
                                            aria-label="Remove certificate document"
                                            className="absolute top-2.5 right-2.5 h-8 w-8 rounded-full shadow-md"
                                            onClick={() => updateCertification(cert.id, "document", { file: null, preview: null, url: null, type: "certificate" })}
                                            disabled={isSubmitting}
                                        >
                                            <X className="w-4 h-4" />
                                        </Button>
                                    </div>
                                ) : cert.document.file ? (
                                    <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                                        <div className="flex items-center gap-2.5 text-xs text-slate-700 font-medium">
                                            <FileText className="w-4 h-4 text-amber-600" />
                                            <span>{cert.document.file.name}</span>
                                        </div>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => updateCertification(cert.id, "document", { file: null, preview: null, url: null, type: "certificate" })}
                                            disabled={isSubmitting}
                                            className="text-rose-500 hover:text-rose-700 h-8 px-2"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </Button>
                                    </div>
                                ) : (
                                    <label
                                        htmlFor={`cert-upload-${cert.id}`}
                                        className="w-full h-32 border-2 border-dashed border-slate-200 rounded-2xl cursor-pointer hover:border-amber-400 hover:bg-amber-50/20 transition-all flex flex-col items-center justify-center gap-1.5 bg-slate-50/50"
                                    >
                                        <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 mb-0.5">
                                            <Upload className="w-4 h-4" />
                                        </div>
                                        <p className="text-xs font-bold text-slate-700">Click or drag certificate here</p>
                                        <p className="text-[11px] text-slate-400">JPG, PNG, PDF up to 5MB</p>
                                    </label>
                                )}

                                <input
                                    id={`cert-upload-${cert.id}`}
                                    type="file"
                                    onChange={(e) => handleCertDocumentChange(e, cert.id)}
                                    className="hidden"
                                    accept="image/*,.pdf"
                                    disabled={isSubmitting}
                                />
                            </div>
                        </CardContent>
                    </Card>
                ))}

                <Button
                    type="button"
                    variant="outline"
                    className="w-full h-12 rounded-2xl border-dashed border-amber-300 text-amber-800 hover:bg-amber-50 font-bold text-xs tracking-wide"
                    onClick={addCertification}
                    disabled={isSubmitting}
                >
                    + Add Another Certification
                </Button>
            </div>

            {/* Section 2: Work Proof Video */}
            <Card className="rounded-3xl border-slate-200/90 shadow-2xs overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-7 space-y-4 text-start">
                    <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                        <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-900 flex items-center justify-center font-bold shrink-0">
                            <Video className="w-5 h-5 text-amber-700" />
                        </div>
                        <div>
                            <h2 className="text-lg font-black text-slate-950">Work Proof Video *</h2>
                            <p className="text-xs text-slate-500">
                                Upload a video to YouTube demonstrating your practical work or hands-on mastery.
                            </p>
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                            YouTube Video Link *
                        </Label>
                        <Input
                            placeholder="e.g. https://www.youtube.com/watch?v=XXXXXXXXXXX"
                            value={videoUrl}
                            onChange={(e) => setVideoUrl(e.target.value)}
                            disabled={isSubmitting}
                            className="h-12 rounded-xl border-slate-200 text-sm"
                        />
                        <p className="text-[11px] text-slate-400">
                            Accepted formats: <code className="text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded">youtube.com/watch?v=...</code> or <code className="text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded">youtu.be/...</code>
                        </p>
                    </div>
                </CardContent>
            </Card>

            {/* Section 3: Government ID (KYC) */}
            <Card className="rounded-3xl border-slate-200/90 shadow-2xs overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-7 space-y-4 text-start">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-900 flex items-center justify-center font-bold shrink-0">
                                <ShieldCheck className="w-5 h-5 text-emerald-700" />
                            </div>
                            <div>
                                <h2 className="text-lg font-black text-slate-950">Government Issued ID *</h2>
                                <p className="text-xs text-slate-500">Official national identification with automated OCR validation.</p>
                            </div>
                        </div>
                        {isExtractingDate && (
                            <Badge className="bg-amber-100 text-amber-900 border-amber-300 animate-pulse text-xs font-bold flex items-center gap-1.5">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                OCR Scanning
                            </Badge>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="id-type" className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                                ID Type *
                            </Label>
                            <Select value={selectedIdType} onValueChange={setSelectedIdType} disabled={isSubmitting}>
                                <SelectTrigger id="id-type" className="w-full h-11 rounded-xl border-slate-200 text-sm">
                                    <SelectValue placeholder="Choose document type" />
                                </SelectTrigger>
                                <SelectContent className="rounded-xl shadow-lg border-slate-200">
                                    {NIGERIAN_ID_TYPES.map((idType) => (
                                        <SelectItem key={idType.value} value={idType.value} className="text-sm">
                                            {idType.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="gov-id-expiry" className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                                Expiry Date * {isExtractingDate && "(Extracting...)"}
                            </Label>
                            <Input
                                id="gov-id-expiry"
                                type="date"
                                value={govIdExpiryDate}
                                onChange={(e) => setGovIdExpiryDate(e.target.value)}
                                disabled={isSubmitting || isExtractingDate}
                                min={new Date().toISOString().split("T")[0]}
                                className="h-11 rounded-xl border-slate-200 text-sm"
                            />
                            <p className="text-[11px] text-slate-400">
                                {govIdExpiryDate ? `Extracted expiry: ${new Date(govIdExpiryDate).toLocaleDateString()}` : "Auto-extracted via OCR or enter manually"}
                            </p>
                        </div>
                    </div>

                    {/* ID Document file upload */}
                    <div className="space-y-2 pt-1">
                        <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                            Upload ID Document (Front) *
                        </Label>

                        {governmentId.preview ? (
                            <div className="relative w-full max-w-sm rounded-2xl overflow-hidden border border-slate-200 shadow-xs">
                                <img src={governmentId.preview} alt="Government ID" className="w-full h-44 object-cover" />
                                <Button
                                    type="button"
                                    variant="destructive"
                                    size="icon"
                                    aria-label="Remove government ID"
                                    className="absolute top-2.5 right-2.5 h-8 w-8 rounded-full shadow-md"
                                    onClick={() => handleRemoveFile(setGovernmentId, "govId")}
                                    disabled={isSubmitting}
                                >
                                    <X className="w-4 h-4" />
                                </Button>
                            </div>
                        ) : governmentId.file ? (
                            <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                                <div className="flex items-center gap-2.5 text-xs text-slate-700 font-medium">
                                    <FileCheck2 className="w-4 h-4 text-emerald-600" />
                                    <span>{governmentId.file.name}</span>
                                </div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleRemoveFile(setGovernmentId, "govId")}
                                    disabled={isSubmitting}
                                    className="text-rose-500 hover:text-rose-700 h-8 px-2"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </Button>
                            </div>
                        ) : (
                            <label
                                htmlFor="gov-id"
                                className="w-full h-32 border-2 border-dashed border-slate-200 rounded-2xl cursor-pointer hover:border-emerald-400 hover:bg-emerald-50/20 transition-all flex flex-col items-center justify-center gap-1.5 bg-slate-50/50"
                            >
                                <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 mb-0.5">
                                    <Upload className="w-4 h-4" />
                                </div>
                                <p className="text-xs font-bold text-slate-700">Click or drag Government ID here</p>
                                <p className="text-[11px] text-slate-400">JPG, PNG, PDF up to 5MB</p>
                            </label>
                        )}

                        <input
                            id="gov-id"
                            type="file"
                            accept="image/jpeg,image/jpg,image/png,application/pdf"
                            onChange={(e) => handleFileChange(e, setGovernmentId, "govId")}
                            disabled={isSubmitting || isExtractingDate}
                            className="hidden"
                        />
                    </div>
                </CardContent>
            </Card>

            {/* Section 4: Passport Photo & Utility Bill */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Passport Photo */}
                <Card className="rounded-3xl border-slate-200/90 shadow-2xs overflow-hidden bg-white">
                    <CardContent className="p-5 sm:p-6 space-y-4 text-start">
                        <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center shrink-0 font-bold">
                                <UserCheck className="w-5 h-5 text-amber-700" />
                            </div>
                            <div>
                                <h3 className="text-base font-black text-slate-900">Passport Photo *</h3>
                                <p className="text-[11px] text-slate-500">Recent photo with a plain white background.</p>
                            </div>
                        </div>

                        {passport.preview ? (
                            <div className="relative w-36 h-36 mx-auto rounded-2xl overflow-hidden border-2 border-amber-300 shadow-sm">
                                <img src={passport.preview} alt="Passport preview" className="w-full h-full object-cover" />
                                <Button
                                    type="button"
                                    variant="destructive"
                                    size="icon"
                                    aria-label="Remove passport photo"
                                    className="absolute top-2 right-2 h-7 w-7 rounded-full shadow-md"
                                    onClick={() => handleRemoveFile(setPassport, "passport")}
                                    disabled={isSubmitting}
                                >
                                    <X className="w-3.5 h-3.5" />
                                </Button>
                            </div>
                        ) : (
                            <label
                                htmlFor="passport"
                                className="w-full h-32 border-2 border-dashed border-slate-200 rounded-2xl cursor-pointer hover:border-amber-400 hover:bg-amber-50/20 transition-all flex flex-col items-center justify-center gap-1.5 bg-slate-50/50"
                            >
                                <Upload className="w-5 h-5 text-slate-400" />
                                <p className="text-xs font-bold text-slate-700">Upload Passport Photo</p>
                                <p className="text-[11px] text-slate-400">JPG, PNG up to 5MB</p>
                            </label>
                        )}

                        <input
                            id="passport"
                            type="file"
                            accept="image/jpeg,image/jpg,image/png"
                            onChange={(e) => handleFileChange(e, setPassport, "passport")}
                            disabled={isSubmitting}
                            className="hidden"
                        />
                    </CardContent>
                </Card>

                {/* Utility Bill */}
                <Card className="rounded-3xl border-slate-200/90 shadow-2xs overflow-hidden bg-white">
                    <CardContent className="p-5 sm:p-6 space-y-4 text-start">
                        <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center shrink-0 font-bold">
                                <FileText className="w-5 h-5 text-amber-700" />
                            </div>
                            <div>
                                <h3 className="text-base font-black text-slate-900">Utility Bill *</h3>
                                <p className="text-[11px] text-slate-500">Proof of address issued in the last 3 months.</p>
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="utility-date" className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                                Bill Issue Date *
                            </Label>
                            <Input
                                id="utility-date"
                                type="date"
                                value={utilityBillDate}
                                onChange={(e) => setUtilityBillDate(e.target.value)}
                                disabled={isSubmitting}
                                max={new Date().toISOString().split("T")[0]}
                                className="h-11 rounded-xl border-slate-200 text-sm"
                            />
                        </div>

                        {utilityBill.preview ? (
                            <div className="relative w-full rounded-2xl overflow-hidden border border-slate-200 shadow-xs">
                                <img src={utilityBill.preview} alt="Utility Bill" className="w-full h-28 object-cover" />
                                <Button
                                    type="button"
                                    variant="destructive"
                                    size="icon"
                                    aria-label="Remove utility bill"
                                    className="absolute top-2 right-2 h-7 w-7 rounded-full shadow-md"
                                    onClick={() => handleRemoveFile(setUtilityBill, "utility")}
                                    disabled={isSubmitting}
                                >
                                    <X className="w-3.5 h-3.5" />
                                </Button>
                            </div>
                        ) : utilityBill.file ? (
                            <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl">
                                <span className="text-xs text-slate-700 font-medium truncate">{utilityBill.file.name}</span>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleRemoveFile(setUtilityBill, "utility")}
                                    disabled={isSubmitting}
                                    className="text-rose-500 hover:text-rose-700 h-7 px-1.5"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                            </div>
                        ) : (
                            <label
                                htmlFor="utility-bill"
                                className="w-full h-24 border-2 border-dashed border-slate-200 rounded-2xl cursor-pointer hover:border-amber-400 hover:bg-amber-50/20 transition-all flex flex-col items-center justify-center gap-1 bg-slate-50/50"
                            >
                                <Upload className="w-4 h-4 text-slate-400" />
                                <p className="text-xs font-bold text-slate-700">Upload Utility Bill</p>
                                <p className="text-[11px] text-slate-400">JPG, PNG, PDF up to 5MB</p>
                            </label>
                        )}

                        <input
                            id="utility-bill"
                            type="file"
                            accept="image/jpeg,image/jpg,image/png,application/pdf"
                            onChange={(e) => handleFileChange(e, setUtilityBill, "utility")}
                            disabled={isSubmitting}
                            className="hidden"
                        />
                    </CardContent>
                </Card>
            </div>

            {/* Section 5: Education & Professional Bio */}
            <Card className="rounded-3xl border-slate-200/90 shadow-2xs overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-7 space-y-4 text-start">
                    <div className="space-y-1.5">
                        <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                            Highest Educational Qualification (Optional)
                        </Label>
                        <Input
                            placeholder="e.g. B.Eng Electrical Engineering, HND, City & Guilds"
                            value={education}
                            onChange={(e) => setEducation(e.target.value)}
                            disabled={isSubmitting}
                            className="h-11 rounded-xl border-slate-200 text-sm"
                        />
                    </div>

                    <div className="space-y-1.5 pt-2">
                        <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                            Professional Bio & Advisory Summary *
                        </Label>
                        <Textarea
                            placeholder="Introduce your background, trade achievements, and what clients will gain during your 1-on-1 consultations..."
                            className="min-h-[120px] rounded-xl border-slate-200 text-sm resize-none"
                            value={bio}
                            onChange={(e) => setBio(e.target.value)}
                            disabled={isSubmitting}
                        />
                        <p className="text-[11px] text-slate-400">
                            This bio appears on your public Field Expert profile card and consultation matching previews.
                        </p>
                    </div>
                </CardContent>
            </Card>

            {/* Submit Action CTA */}
            <div className="pt-4 pb-10">
                <Button
                    onClick={handleContinue}
                    disabled={isSubmitting || isExtractingDate || !verifiedPhone}
                    className="w-full h-14 rounded-2xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-base shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2"
                >
                    {isSubmitting ? (
                        <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span>Submitting Verification Application...</span>
                        </>
                    ) : isExtractingDate ? (
                        <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span>Processing ID OCR...</span>
                        </>
                    ) : (
                        <>
                            <ShieldCheck className="w-5 h-5" />
                            <span>Submit for Field Expert Verification</span>
                            <ArrowRight className="w-4 h-4 ml-1" />
                        </>
                    )}
                </Button>
                <p className="text-xs text-slate-400 text-center mt-3">
                    By submitting, you agree to EazyBuka's Field Expert Code of Conduct and Verification Policy.
                </p>
            </div>
        </div>
    );
}

export default AddDetailsPage;