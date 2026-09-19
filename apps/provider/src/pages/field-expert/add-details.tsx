import React, {  useState, useEffect } from "react";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CalendarIcon,  Upload, X } from "lucide-react";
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
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, isValidDate, performOCR } from "@/lib/utils";
import { collection, addDoc, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { toast } from "sonner";
import { FaTrash } from "react-icons/fa6";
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

    const [videoUrl, setVideoUrl] = useState('');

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
        if (!services.length) return; // wait until Firestore data is ready

        const serviceId = searchParams.get("service");
        const subcategoryIds = searchParams.get("subcategories")?.split(",").filter(Boolean) || [];
        const subServiceIds = searchParams.get("subservices")?.split(",").filter(Boolean) || [];

        // Parse consultation payload sent from SelectExpertisePage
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

        // Filter subcategories — if IDs were provided use them, otherwise show all
        const subcategories = subcategoryIds.length > 0
            ? service.subcategories.filter((sub) => subcategoryIds.includes(sub.id))
            : service.subcategories;

        // Filter sub-services — if IDs were provided use them, otherwise show all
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

        if (file.size > 5 * 1024 * 1024) { toast.error("File size should not exceed 5MB"); return; }

        const validTypes = ["image/jpeg", "image/jpg", "image/png", "application/pdf"];
        if (!validTypes.includes(file.type)) { toast.error("Please upload a valid image (JPG, PNG) or PDF file"); return; }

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

        if (file.size > 5 * 1024 * 1024) { toast.error("File size should not exceed 5MB"); return; }

        const validTypes = ["image/jpeg", "image/jpg", "image/png", "application/pdf"];
        if (!validTypes.includes(file.type)) { toast.error("Please upload a valid image (JPG, PNG) or PDF file"); return; }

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
        for (const cert of certifications) {
            if (!cert.name.trim()) { toast.error("Please enter certification name"); return false; }
            if (!cert.date) { toast.error("Please select subscription date for all certifications"); return false; }
            if (!videoUrl.includes('youtube.com') && !videoUrl.includes('youtu.be')) {
                toast.error('Please enter a valid YouTube URL'); return false;
            }
            if (!cert.document.file) { toast.error("Please upload certificate document"); return false; }
        }
        if (!selectedIdType) { toast.error("Please select a government ID type"); return false; }
        if (!governmentId.file) { toast.error("Please upload your government ID"); return false; }
        if (!govIdExpiryDate) { toast.error("Please enter government ID expiry date"); return false; }
        if (!passport.file) { toast.error("Please upload your passport photograph"); return false; }
        if (!utilityBill.file) { toast.error("Please upload a utility bill"); return false; }
        if (!utilityBillDate) { toast.error("Please enter utility bill date"); return false; }
        if (!bio.trim()) { toast.error("Please write a bio"); return false; }

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (govIdExpiryDate) {
            const expiryDate = new Date(govIdExpiryDate);
            if (expiryDate <= today) { toast.error("Government ID has expired. Please use a valid document."); return false; }
        }
        return true;
    };

    const handleContinue = async () => {
        if (!validateForm()) return;
        if (!userData) { toast.error("User data not loaded. Please refresh the page."); return; }

        setIsSubmitting(true);

        try {
            const expertiseData = prepareExpertiseData();
            const timestamp = Date.now();

            toast.info("Uploading documents...");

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

            toast.info("Submitting verification request...");

            // Build consultation data from the payload — keeps existing structure intact
            // and simply adds the consultation fields alongside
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
                phoneNumber: userData.phoneNumber,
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
                videoStatus: 'pending',
                // Consultation fields — added without touching the original structure above
                ...consultationData,
                type: 'expert',
                status: "pending",
                submittedAt: new Date(),
                createdAt: new Date(),
            });

            const expertDocRef = doc(db, "field-experts", userData.userId);
            const expertDoc = await getDoc(expertDocRef);

            // expertise[] is what matching, the Top Experts list, and this dashboard
            // (`hasServices` in field-expert.tsx) all read — it must live on the
            // field-experts doc itself, not just the verification request.
            const expertiseEntry = [{ id: expertiseData.service.id, name: expertiseData.service.name }];

            if (expertDoc.exists()) {
                await updateDoc(expertDocRef, {
                    verifying: true,
                    updatedAt: new Date(),
                    expertise: expertiseEntry,
                    // Also store consultation preference on the expert doc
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

            toast.success("Field expert verification request submitted successfully!");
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
        <div className="py-4 pb-12 px-2.5 sm:px-4 md:px-6 lg:w-[65%]">
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts/service-verification">
                                Service Verification
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts/service-verification">
                                Select Expertise
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Add Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            {/* Important Notice */}
            <div className={"py-4"}>
                <Alert className={"border-[#E6C34F] bg-[#E6C34F]/10"}>
                    <AlertDescription className={"text-start"}>
                        <strong>Important:</strong> Please provide all required
                        certifications and documents for verification. All submissions will
                        be reviewed by our admin team.
                    </AlertDescription>
                </Alert>
            </div>

            {/* Display selected expertise summary */}
            {selectedExpertiseData.service && (
                <div className={"py-4"}>
                    <h2 className={"text-xl font-semibold text-start mb-4"}>
                        Selected Expertise Summary
                    </h2>
                    <Card className={"mb-4"}>
                        <CardContent className={"pt-6"}>
                            <h3 className={"text-lg font-semibold text-start mb-3"}>
                                {selectedExpertiseData.service.serviceName}
                            </h3>

                            {selectedExpertiseData.subcategories.map((subcategory) => {
                                const subServicesForCategory = subcategory.subServices.filter((ss) =>
                                    selectedExpertiseData.subServices.some((selected) => selected.id === ss.id)
                                );
                                if (subServicesForCategory.length === 0) return null;

                                // Check consultation status for this category from the payload
                                const catConsultation = expertisePayload?.categories.find(
                                    (c) => c.id === subcategory.id
                                );

                                return (
                                    <div key={subcategory.id} className={"mb-4 pl-4 border-l-2 border-[#E6C34F]"}>
                                        <div className={"flex items-center gap-2 mb-2"}>
                                            <h4 className={"font-semibold text-start"}>{subcategory.name}</h4>
                                            {expertisePayload?.offersConsultation && catConsultation && (
                                                <span
                                                    className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                                                        catConsultation.offersConsultation
                                                            ? "bg-[#E6C34F]/20 text-[#b89a2e]"
                                                            : "bg-gray-100 text-gray-500"
                                                    }`}
                                                >
                                                    {catConsultation.offersConsultation ? "Consultation on" : "No consultation"}
                                                </span>
                                            )}
                                        </div>
                                        <ul className={"list-disc list-inside text-start space-y-1"}>
                                            {subServicesForCategory.map((subService) => {
                                                const ssConsultation = catConsultation?.subServices.find(
                                                    (ss) => ss.id === subService.id
                                                );
                                                return (
                                                    <li key={subService.id} className={"text-gray-700 flex items-center gap-2"}>
                                                        <span>{subService.name}</span>
                                                        {expertisePayload?.offersConsultation && catConsultation?.offersConsultation && ssConsultation && (
                                                            <span
                                                                className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                                                                    ssConsultation.offersConsultation
                                                                        ? "bg-[#E6C34F]/20 text-[#b89a2e]"
                                                                        : "bg-gray-100 text-gray-400"
                                                                }`}
                                                            >
                                                                {ssConsultation.offersConsultation ? "On" : "Off"}
                                                            </span>
                                                        )}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                );
                            })}

                            {/* Show overall consultation status */}
                            {expertisePayload && (
                                <div className={"mt-3 pt-3 border-t border-gray-100 text-sm text-start"}>
                                    <span className={"text-muted-foreground"}>Consultations: </span>
                                    <span className={`font-medium ${expertisePayload.offersConsultation ? "text-[#b89a2e]" : "text-gray-500"}`}>
                                        {expertisePayload.offersConsultation ? "Enabled" : "Not offering"}
                                    </span>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Certifications Section */}
            <div className={"py-4"}>
                <h2 className={"text-xl font-semibold text-start mb-4"}>
                    Professional Certifications
                </h2>

                {certifications.map((cert, index) => (
                    <Card key={cert.id} className={"mb-6"}>
                        <CardContent className={"pt-6"}>
                            <div className={"flex justify-between items-center mb-4"}>
                                <h3 className={"text-lg font-semibold"}>Certification {index + 1}</h3>
                                {certifications.length > 1 && (
                                    <Button variant="ghost" size="sm" onClick={() => removeCertification(cert.id)} disabled={isSubmitting}>
                                        <FaTrash className={"w-4 h-4 text-red-500"} />
                                    </Button>
                                )}
                            </div>

                            <div className={"mb-4"}>
                                <Label className={"py-3 mt-3"}>Certification Name *</Label>
                                <Input
                                    placeholder={"Input Certification Name"}
                                    value={cert.name}
                                    onChange={(e) => updateCertification(cert.id, "name", e.target.value)}
                                    disabled={isSubmitting}
                                />
                            </div>

                            <div className="flex flex-col gap-3">
                                <Label htmlFor={`date-${cert.id}`} className="px-1 mt-3">Subscription Date *</Label>
                                <div className="relative">
                                    <Input
                                        id={`date-${cert.id}`}
                                        value={cert.dateString}
                                        placeholder="June 01, 2025"
                                        className="bg-background pr-10"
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
                                                className="absolute top-1/2 right-2 size-6 -translate-y-1/2"
                                                disabled={isSubmitting}
                                            >
                                                <CalendarIcon className="size-3.5" />
                                                <span className="sr-only">Select date</span>
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-auto overflow-hidden p-0" align="end" alignOffset={-8} sideOffset={10}>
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

                            <div className="w-full flex flex-col mt-5">
                                <Label className="block text-sm mb-3 text-start">Upload Certificate Document *</Label>

                                {cert.document.preview ? (
                                    <div className={"relative w-full max-w-sm mb-3"}>
                                        <img src={cert.document.preview} alt="Certificate Preview" className={"w-full h-auto rounded-lg border"} />
                                        <Button
                                            type="button" variant="destructive" size="icon"
                                            className={"absolute top-2 right-2"}
                                            onClick={() => updateCertification(cert.id, "document", { file: null, preview: null, url: null, type: "certificate" })}
                                            disabled={isSubmitting}
                                        >
                                            <X className={"w-4 h-4"} />
                                        </Button>
                                    </div>
                                ) : cert.document.file ? (
                                    <div className={"flex items-center justify-between p-3 bg-gray-100 rounded mb-3"}>
                                        <span className={"text-sm"}>{cert.document.file.name}</span>
                                        <Button
                                            type="button" variant="ghost" size="sm"
                                            onClick={() => updateCertification(cert.id, "document", { file: null, preview: null, url: null, type: "certificate" })}
                                            disabled={isSubmitting}
                                        >
                                            <FaTrash className={"w-4 h-4"} />
                                        </Button>
                                    </div>
                                ) : (
                                    <label
                                        htmlFor={`cert-upload-${cert.id}`}
                                        className="w-full h-32 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-gray-400 transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100"
                                    >
                                        <Upload className="w-8 h-8 text-gray-400" />
                                        <p className="text-sm text-gray-500 text-center">Click to upload a file</p>
                                        <p className="text-xs text-gray-400">PNG, JPG, PDF up to 5MB</p>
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
                                <p className={"text-xs text-gray-500 mt-1"}>Max file size: 5MB. Accepted formats: JPG, PNG, PDF</p>
                            </div>
                        </CardContent>
                    </Card>
                ))}

                <Button
                    className={"bg-[#FFEA99] px-6 py-5 mt-4 text-[#CCAB46] w-full"}
                    onClick={addCertification}
                    disabled={isSubmitting}
                >
                    Add Another Certification
                </Button>
            </div>

            {/* Work Proof Video */}
            <div className={'py-6'}>
                <Card className={'lg:max-w-[60%]'}>
                    <CardContent className={'flex flex-col gap-4 pt-6'}>
                        <div>
                            <h1 className={'text-lg text-start font-semibold mb-2'}>Work Proof Video</h1>
                            <p className={'text-sm text-start text-gray-600'}>
                                Provide a YouTube link showcasing your work for all selected services.
                            </p>
                        </div>
                        <div className={'w-full'}>
                            <Input
                                placeholder={'Enter YouTube Video URL (e.g., https://www.youtube.com/watch?v=...)'}
                                value={videoUrl}
                                onChange={(e) => setVideoUrl(e.target.value)}
                                disabled={isSubmitting}
                            />
                        </div>
                        <div className={'text-start text-sm text-gray-500'}>
                            <p className={'font-medium mb-1'}>Accepted formats:</p>
                            <ul className={'list-disc list-inside ml-2 space-y-1'}>
                                <li>https://www.youtube.com/watch?v=XXXXXXXXXXX</li>
                                <li>https://youtu.be/XXXXXXXXXXX</li>
                            </ul>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Government ID Upload */}
            <div className={"py-6"}>
                <Card>
                    <CardContent className={"flex flex-col gap-4 pt-6"}>
                        <div>
                            <h1 className={"text-lg text-start font-semibold mb-2"}>Government Issued ID *</h1>
                            <p className={"text-sm text-start text-gray-600"}>
                                Select your ID type and upload a clear copy. Expiry date will be extracted automatically.
                            </p>
                        </div>
                        <div className={"w-full space-y-4"}>
                            <div>
                                <Label htmlFor="id-type" className={"text-start block mb-2"}>ID Type *</Label>
                                <Select value={selectedIdType} onValueChange={setSelectedIdType} disabled={isSubmitting}>
                                    <SelectTrigger id="id-type" className="w-full">
                                        <SelectValue placeholder="Select ID type" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {NIGERIAN_ID_TYPES.map((idType) => (
                                            <SelectItem key={idType.value} value={idType.value}>{idType.label}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div>
                                <Label htmlFor="gov-id" className={"text-start block mb-2"}>Upload ID Document *</Label>
                                <Input
                                    id="gov-id" type="file" accept="image/jpeg,image/jpg,image/png,application/pdf"
                                    onChange={(e) => handleFileChange(e, setGovernmentId, "govId")}
                                    disabled={isSubmitting || isExtractingDate} className={"cursor-pointer"}
                                />
                                <p className={"text-xs text-gray-500 mt-1"}>Max file size: 5MB. Accepted formats: JPG, PNG, PDF</p>
                            </div>
                            {governmentId.preview && (
                                <div className={"relative w-full max-w-sm"}>
                                    <img src={governmentId.preview} alt="Government ID Preview" className={"w-full h-auto rounded-lg border"} />
                                    <Button type="button" variant="destructive" size="icon" className={"absolute top-2 right-2"} onClick={() => handleRemoveFile(setGovernmentId, "govId")} disabled={isSubmitting}>
                                        <FaTrash className={"w-4 h-4"} />
                                    </Button>
                                </div>
                            )}
                            {governmentId.file && !governmentId.preview && (
                                <div className={"flex items-center justify-between p-3 bg-gray-100 rounded"}>
                                    <span className={"text-sm"}>{governmentId.file.name}</span>
                                    <Button type="button" variant="ghost" size="sm" onClick={() => handleRemoveFile(setGovernmentId, "govId")} disabled={isSubmitting}>
                                        <FaTrash className={"w-4 h-4"} />
                                    </Button>
                                </div>
                            )}
                            <div>
                                <Label htmlFor="gov-id-expiry" className={"text-start block mb-2"}>
                                    Expiry Date * {isExtractingDate && "(Extracting...)"}
                                </Label>
                                <Input
                                    id="gov-id-expiry" type="date" value={govIdExpiryDate}
                                    onChange={(e) => setGovIdExpiryDate(e.target.value)}
                                    disabled={isSubmitting || isExtractingDate}
                                    min={new Date().toISOString().split("T")[0]}
                                />
                                <p className={"text-xs text-gray-500 mt-1"}>
                                    {govIdExpiryDate ? `Document expires on ${new Date(govIdExpiryDate).toLocaleDateString()}` : "Auto-extracted or enter manually"}
                                </p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Passport Photograph Upload */}
            <div className={"py-6"}>
                <Card>
                    <CardContent className={"flex flex-col gap-4 pt-6"}>
                        <div>
                            <h1 className={"text-lg text-start font-semibold mb-2"}>Passport Photograph *</h1>
                            <p className={"text-sm text-start text-gray-600"}>
                                Upload a recent passport-sized photograph with a clear background.
                            </p>
                        </div>
                        <div className={"w-full space-y-4"}>
                            <div>
                                <Label htmlFor="passport" className={"text-start block mb-2"}>Upload Passport Photo *</Label>
                                <Input
                                    id="passport" type="file" accept="image/jpeg,image/jpg,image/png"
                                    onChange={(e) => handleFileChange(e, setPassport, "passport")}
                                    disabled={isSubmitting} className={"cursor-pointer"}
                                />
                                <p className={"text-xs text-gray-500 mt-1"}>Max file size: 5MB. Accepted formats: JPG, PNG</p>
                            </div>
                            {passport.preview && (
                                <div className={"relative w-full max-w-xs"}>
                                    <img src={passport.preview} alt="Passport Preview" className={"w-full h-auto rounded-lg border"} />
                                    <Button type="button" variant="destructive" size="icon" className={"absolute top-2 right-2"} onClick={() => handleRemoveFile(setPassport, "passport")} disabled={isSubmitting}>
                                        <FaTrash className={"w-4 h-4"} />
                                    </Button>
                                </div>
                            )}
                            {passportExpiryDate && (
                                <div>
                                    <Label htmlFor="passport-expiry" className={"text-start block mb-2"}>Passport Expiry Date (Optional)</Label>
                                    <Input id="passport-expiry" type="date" value={passportExpiryDate} onChange={(e) => setPassportExpiryDate(e.target.value)} disabled={isSubmitting} />
                                </div>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Utility Bill Upload */}
            <div className={"py-6"}>
                <Card>
                    <CardContent className={"flex flex-col gap-4 pt-6"}>
                        <div>
                            <h1 className={"text-lg text-start font-semibold mb-2"}>Utility Bill *</h1>
                            <p className={"text-sm text-start text-gray-600"}>
                                Upload a recent utility bill (electricity, water, or gas) as proof of address.
                            </p>
                        </div>
                        <div className={"w-full space-y-4"}>
                            <div>
                                <Label htmlFor="utility-bill" className={"text-start block mb-2"}>Upload Utility Bill *</Label>
                                <Input
                                    id="utility-bill" type="file" accept="image/jpeg,image/jpg,image/png,application/pdf"
                                    onChange={(e) => handleFileChange(e, setUtilityBill, "utility")}
                                    disabled={isSubmitting} className={"cursor-pointer"}
                                />
                                <p className={"text-xs text-gray-500 mt-1"}>Max file size: 5MB. Accepted formats: JPG, PNG, PDF</p>
                            </div>
                            {utilityBill.preview && (
                                <div className={"relative w-full max-w-sm"}>
                                    <img src={utilityBill.preview} alt="Utility Bill Preview" className={"w-full h-auto rounded-lg border"} />
                                    <Button type="button" variant="destructive" size="icon" className={"absolute top-2 right-2"} onClick={() => handleRemoveFile(setUtilityBill, "utility")} disabled={isSubmitting}>
                                        <FaTrash className={"w-4 h-4"} />
                                    </Button>
                                </div>
                            )}
                            {utilityBill.file && !utilityBill.preview && (
                                <div className={"flex items-center justify-between p-3 bg-gray-100 rounded"}>
                                    <span className={"text-sm"}>{utilityBill.file.name}</span>
                                    <Button type="button" variant="ghost" size="sm" onClick={() => handleRemoveFile(setUtilityBill, "utility")} disabled={isSubmitting}>
                                        <FaTrash className={"w-4 h-4"} />
                                    </Button>
                                </div>
                            )}
                            <div>
                                <Label htmlFor="utility-date" className={"text-start block mb-2"}>Bill Issue Date *</Label>
                                <Input
                                    id="utility-date" type="date" value={utilityBillDate}
                                    onChange={(e) => setUtilityBillDate(e.target.value)}
                                    disabled={isSubmitting}
                                    max={new Date().toISOString().split("T")[0]}
                                />
                                <p className={"text-xs text-gray-500 mt-1"}>Bill must be from the last 3 months</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Education */}
            <div className={"py-4"}>
                <Label className={"py-3 mt-3"}>Education (optional)</Label>
                <Input
                    placeholder={"Education"}
                    value={education}
                    onChange={(e) => setEducation(e.target.value)}
                    disabled={isSubmitting}
                />
            </div>

            {/* Bio */}
            <div className={"py-4"}>
                <Label className={"py-3 mt-3"}>Write a bio *</Label>
                <Textarea
                    placeholder={"Write Something..."}
                    className={"h-[120px]"}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    disabled={isSubmitting}
                />
            </div>

            {/* Submit Button */}
            <div className={"flex w-full py-10"}>
                <Button
                    className={"bg-[#E6C34F] px-6 py-5 mt-4 w-full"}
                    onClick={handleContinue}
                    disabled={isSubmitting || isExtractingDate}
                >
                    {isSubmitting ? "Submitting..." : isExtractingDate ? "Processing..." : "Submit for Verification"}
                </Button>
            </div>
        </div>
    );
}

export default AddDetailsPage;